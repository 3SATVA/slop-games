"""Copy approved MICTLAN sprites into assets/, cut skeleton gore chunks, write assets/manifest.json."""
import json, glob, os, shutil
import numpy as np
from PIL import Image
SRC='/workspace/pixel_cast'; OUT=os.path.join(os.path.dirname(__file__),'..','assets'); OUT=os.path.abspath(OUT)
RED=(200,40,30); WHITE=(245,238,220)

def lowest_row(img):
    a=np.array(img.convert('RGBA'))[:,:,3]>0; return int(np.where(a.any(1))[0].max())

HERO={  # name: (glob pattern, anchorX = helmet/body centre measured from the frames, loop?)
 'idle':('frame_{}_128px.png',70,True),
 'walk_slow':('frame_{}.png',73,True),
 'run':('frame_{}.png',92,True),
 'crawl':('frame_{}.png',100,True),
 'jump':('frame_{}.png',71,False),
 'attack':('frame_{}.png',71,False),
}
ONESHOT_MS={'jump':[120,260,80,100,260,120,220,240],'attack':[90,220,60,70,80,200,140,160]}
manifest={'bpm':172,'bar_ms':1395,'hero':{},'skeleton':{},'gore':[]}
for name,(pat,ax,loop) in HERO.items():
    d=f'{SRC}/hero_anims/approved/{name}'; od=f'{OUT}/hero/{name}'; os.makedirs(od,exist_ok=True)
    n=len(glob.glob(f'{d}/frame_*.png')); files=[]; ground=0
    for i in range(1,n+1):
        im=Image.open(f'{d}/{pat.format(i)}').convert('RGBA'); im.save(f'{od}/f{i}.png'); files.append(f'hero/{name}/f{i}.png')
        ground=max(ground,lowest_row(im)); W,H=im.size
    e={'frames':files,'w':W,'h':H,'anchorX':ax,'groundY':ground+1,'loop':loop}
    if loop:
        t=json.load(open(f'{d}/timing_172bpm.json'))
        e['sequence']=[{'frame':s['frame'],'ms':s['ms'],'label':s.get('label','')} for s in t['sequence']]
    else:
        e['sequence']=[{'frame':i+1,'ms':ms} for i,ms in enumerate(ONESHOT_MS[name])]
    manifest['hero'][name]=e

# skeleton skank (default faces left) + mirrored face_right
d=f'{SRC}/skeleton_anims/approved/enemy_skank'
for face,sub in [('left',''),('right','face_right/')]:
    od=f'{OUT}/skeleton/skank_{face}'; os.makedirs(od,exist_ok=True); files=[]
    for i in range(1,9):
        im=Image.open(f'{d}/{sub}frame_{i}.png').convert('RGBA'); im.save(f'{od}/f{i}.png'); files.append(f'skeleton/skank_{face}/f{i}.png')
    W,H=im.size
    manifest['skeleton']['skank_'+face]={'frames':files,'w':W,'h':H,'anchorX':89 if face=='left' else W-1-89,'groundY':145}
t=json.load(open(f'{d}/timing_172bpm.json'))
manifest['skeleton']['sequence']=[{'frame':s['frame'],'ms':s['ms'],'label':s.get('label','')} for s in t['sequence']]
stand=Image.open(f'{SRC}/skeleton_warrior_v4_2clubs_128px.png').convert('RGBA'); stand.save(f'{OUT}/skeleton/standing.png')

# ---- gore chunks: partition the standing sprite by priority rectangles ----
A=np.array(stand); op=A[:,:,3]>0; H,W=op.shape
RECTS=[('skull',(20,12,68,60)),('club_arm_back',(0,0,24,72)),('club_arm_front',(66,0,95,60)),
       ('ribcage',(10,58,72,88)),('thigh_front',(56,86,95,100)),('pelvis',(18,86,56,100)),
       ('leg_back',(0,96,46,134)),('leg_front',(46,96,95,134))]
lab=np.full((H,W),-1)
for k,(n,(x0,y0,x1,y1)) in enumerate(RECTS):
    m=(lab==-1)&op; m[:y0]=False; m[y1:]=False; m[:,:x0]=False; m[:,x1:]=False; lab[m]=k
from scipy import ndimage
for k in range(len(RECTS)):   # keep only the biggest connected blob per chunk; strays get re-assigned
    cc,n=ndimage.label(lab==k)
    if n>1:
        sizes=ndimage.sum(np.ones_like(cc),cc,range(1,n+1)); big=1+int(np.argmax(sizes)); lab[(cc>0)&(cc!=big)]=-1
# leftovers -> nearest label (by dilation)
while ((lab==-1)&op).any():
    L2=lab.copy()
    for dy,dx in [(0,1),(0,-1),(1,0),(-1,0)]:
        sh=np.roll(np.roll(lab,dy,0),dx,1); fill=(L2==-1)&op&(sh>=0); L2[fill]=sh[fill]
    lab=L2
gd=f'{OUT}/gore'; os.makedirs(gd,exist_ok=True)
for k,(n,_) in enumerate(RECTS):
    m=lab==k
    if not m.any(): continue
    ys,xs=np.where(m); x0,y0,x1,y1=xs.min(),ys.min(),xs.max()+1,ys.max()+1
    P=np.zeros((y1-y0,x1-x0,4),np.uint8); sub=m[y0:y1,x0:x1]; P[sub]=A[y0:y1,x0:x1][sub]
    # cut edge: pixels touching another chunk become a red band (stylized wound), with white bone dots
    cut=np.zeros_like(m)
    for dy,dx in [(0,1),(0,-1),(1,0),(-1,0)]:
        sh=np.roll(np.roll(lab,dy,0),dx,1); cut|=m&(sh>=0)&(sh!=k)
    cy,cx=np.where(cut[y0:y1,x0:x1])
    for i,(yy,xx) in enumerate(zip(cy,cx)):
        P[yy,xx,:3]=WHITE if i%7==3 else RED; P[yy,xx,3]=255
    Image.fromarray(P).save(f'{gd}/{n}.png')
    manifest['gore'].append({'name':n,'file':f'gore/{n}.png','x':int(x0),'y':int(y0),'w':int(x1-x0),'h':int(y1-y0)})
manifest['gore_src']={'w':W,'h':H}
json.dump(manifest,open(f'{OUT}/manifest.json','w'),indent=1)
# preview sheet of gore chunks
sheet=Image.new('RGBA',(sum(g['w']+6 for g in manifest['gore']),140),(60,10,10,255)); x=0
for g in manifest['gore']:
    im=Image.open(f"{OUT}/{g['file']}"); sheet.alpha_composite(im,(x,4)); x+=g['w']+6
sheet.resize((sheet.width*3,sheet.height*3),Image.NEAREST).save('/tmp/gore_sheet_v3.png')
cols=[(255,0,0),(0,255,0),(0,0,255),(255,255,0),(255,0,255),(0,255,255),(255,128,0),(128,0,255)]
V=np.zeros((H,W,3),np.uint8)
for k in range(len(RECTS)): V[lab==k]=cols[k]
Image.fromarray(V).resize((W*4,H*4),Image.NEAREST).save('/tmp/gore_labels_v3.png')
print(json.dumps({k:(v['w'],v['h'],v['anchorX'],v['groundY']) for k,v in manifest['hero'].items()}))
open(f'{OUT}/manifest.js','w').write('// generated by tools/prepare_assets.py\nwindow.MICTLAN_MANIFEST='+json.dumps(manifest)+';\n')
