"""Headless test for MICTLAN test level v2.
1) real keyboard checks (start, walk->run, jump, strike, crawl, crawl-under-overhang)
2) full autopilot playthrough (same virtual keys a player presses) -> must reach LEVEL CLEAR, screenshots saved to screens/
3) optional: --video records the playthrough to gameplay.mp4
Usage: python3 tools/test_headless.py [--url http://127.0.0.1:18431/index.html] [--video]
"""
import asyncio, sys, os, subprocess, shutil, glob, time
from playwright.async_api import async_playwright
ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),'..'))
URL=sys.argv[sys.argv.index('--url')+1] if '--url' in sys.argv else 'http://127.0.0.1:18431/index.html'
SC=os.path.join(ROOT,'screens'); os.makedirs(SC,exist_ok=True)
CHROME='/usr/bin/google-chrome'
errs=[]
def hook(pg):
    pg.on('pageerror',lambda e: errs.append('pageerror: '+str(e)))
    pg.on('console',lambda m: errs.append(f'console.{m.type}: {m.text}') if m.type in ('error','warning') else None)
def ok(cond,msg):
    print(('PASS ' if cond else 'FAIL ')+msg, flush=True)
    if not cond: errs.append('ASSERT '+msg)
H='MICTLAN.hero'
async def st(pg): return await pg.evaluate(f'({{x:{H}.x,y:{H}.y,vx:{H}.vx,h:{H}.h,crouch:{H}.crouch,atk:{H}.atk,hp:{H}.hp,state:MICTLAN.state,kills:MICTLAN.kills}})')

async def keyboard_checks(b):
    pg=await b.new_page(viewport={'width':960,'height':540}); hook(pg)
    await pg.goto(URL); await pg.wait_for_timeout(900)
    ok((await st(pg))['state']=='title','title screen on load')
    await pg.screenshot(path=f'{SC}/01_title.png')
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
    ok((await st(pg))['state']=='play','Enter starts the game')
    await pg.screenshot(path=f'{SC}/02_start.png')
    await pg.keyboard.down('ArrowRight'); await pg.wait_for_timeout(1000)
    s=await st(pg); ok(60<abs(s['vx'])<=125,f"keys: single press held 1s = tip-toe walk, no auto-run (vx={s['vx']:.0f})")
    await pg.keyboard.up('ArrowRight'); await pg.evaluate('MICTLAN.teleport(60,0)'); await pg.wait_for_timeout(400)
    await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(120); await pg.keyboard.down('ArrowRight'); await pg.wait_for_timeout(400)
    s=await st(pg); ok(abs(s['vx'])>250,f"keys: double-tap ArrowRight (held) = run (vx={s['vx']:.0f})"); await pg.keyboard.up('ArrowRight')
    await pg.evaluate('MICTLAN.teleport(380,0)'); await pg.wait_for_timeout(400)
    await pg.keyboard.press('a'); await pg.wait_for_timeout(120); await pg.keyboard.down('a'); await pg.wait_for_timeout(400)
    s=await st(pg); ok(s['vx']<-250,f"keys: double-tap A (held) = run left (vx={s['vx']:.0f})"); await pg.keyboard.up('a')
    await pg.evaluate('MICTLAN.teleport(60,0)'); await pg.wait_for_timeout(300)
    await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(450); await pg.keyboard.down('ArrowRight'); await pg.wait_for_timeout(400)
    s=await st(pg); ok(60<abs(s['vx'])<=125,f"keys: two presses 450ms apart = still walk (vx={s['vx']:.0f})"); await pg.keyboard.up('ArrowRight')
    await pg.evaluate('MICTLAN.teleport(60,0)'); await pg.wait_for_timeout(300); await pg.keyboard.down('Shift'); await pg.keyboard.down('ArrowRight'); await pg.wait_for_timeout(150)
    s=await st(pg); ok(abs(s['vx'])>200,f"Shift = run immediately (vx={s['vx']:.0f})"); await pg.keyboard.up('ArrowRight'); await pg.keyboard.up('Shift')
    await pg.wait_for_timeout(300)
    await pg.keyboard.down('Space'); await pg.wait_for_timeout(250); s=await st(pg); await pg.keyboard.up('Space')
    ok(s['y']<-100,f"Space jumps (y={s['y']:.0f})"); await pg.wait_for_timeout(900)
    await pg.keyboard.press('j'); await pg.wait_for_timeout(100); s=await st(pg); ok(s['atk']>=0,'J starts the sword strike')
    await pg.wait_for_timeout(1100)
    await pg.keyboard.down('ArrowDown'); await pg.wait_for_timeout(150); s=await st(pg); ok(s['crouch'] and s['h']<70,'Down = crawl (low hitbox)')
    await pg.keyboard.up('ArrowDown')
    # overhang: standing hero is blocked, crawling hero passes
    await pg.evaluate('MICTLAN.teleport(1900,0)'); await pg.keyboard.down('ArrowRight'); await pg.wait_for_timeout(1200); await pg.keyboard.up('ArrowRight')
    s=await st(pg); ok(s['x']<1990,f"standing hero blocked by the low overhang (x={s['x']:.0f})")
    await pg.keyboard.down('ArrowDown'); await pg.keyboard.down('ArrowRight'); await pg.wait_for_timeout(1300)
    await pg.screenshot(path=f'{SC}/04_crawl_under_overhang.png')
    await pg.wait_for_timeout(2600); await pg.keyboard.up('ArrowRight'); await pg.keyboard.up('ArrowDown'); await pg.wait_for_timeout(300)
    s=await st(pg); ok(s['x']>2240 and not s['crouch'],f"crawled under the overhang and stood up (x={s['x']:.0f})")
    # LOW STRIKE with keys: hold Down, press J, in front of skeleton 1
    k0=(await st(pg))['kills']
    await pg.evaluate('MICTLAN.god(); MICTLAN.hero.inv=3; MICTLAN.teleport(985,0)'); await pg.wait_for_timeout(150)
    await pg.keyboard.down('ArrowDown'); await pg.wait_for_timeout(100); await pg.keyboard.press('j'); await pg.wait_for_timeout(60)
    ok(await pg.evaluate('MICTLAN.hero.low>=0'),'keys: Down + J = low strike')
    await pg.wait_for_timeout(190); await pg.screenshot(path=f'{SC}/12_low_strike.png')
    await pg.wait_for_timeout(500); await pg.keyboard.up('ArrowDown')
    ok((await st(pg))['kills']>k0,'keys: low strike killed a skeleton (same gore burst)')
    # crawl first, then click = low strike from the crawl
    await pg.evaluate('MICTLAN.teleport(2330,0)'); await pg.keyboard.down('s'); await pg.wait_for_timeout(200); await pg.mouse.click(480,270); await pg.wait_for_timeout(60)
    ok(await pg.evaluate('MICTLAN.hero.low>=0'),'crawling + left click = low strike'); await pg.keyboard.up('s'); await pg.wait_for_timeout(600)
    # Borgia hearts HUD crop (3x)
    await pg.evaluate('MICTLAN.hero.hp=2; MICTLAN.hero.inv=0'); await pg.wait_for_timeout(100)
    await pg.screenshot(path='/tmp/_hud.png', clip={'x':0,'y':0,'width':260,'height':44})
    from PIL import Image
    im=Image.open('/tmp/_hud.png'); im.resize((im.width*3,im.height*3),Image.NEAREST).save(f'{SC}/13_borgia_hearts.png')
    await pg.close()


async def mouse_checks(b):
    pg=await b.new_page(viewport={'width':960,'height':540}); hook(pg)
    await pg.goto(URL); await pg.wait_for_timeout(800)
    await pg.mouse.click(480,270); await pg.wait_for_timeout(150)
    ok((await st(pg))['state']=='play','left click on the title starts the game')
    ok(await pg.evaluate("!document.getElementById('touch')"),'no touch buttons on a mouse device')
    await pg.wait_for_timeout(400)
    await pg.mouse.click(480,270,button='right'); await pg.wait_for_timeout(80)
    ok((await st(pg))['atk']<0,'right click does NOT strike')
    await pg.evaluate('MICTLAN.god(); MICTLAN.teleport(985,0)'); await pg.wait_for_timeout(250)
    await pg.mouse.click(480,270); await pg.wait_for_timeout(80)
    ok((await st(pg))['atk']>=0,'left click = sword strike')
    await pg.wait_for_timeout(900)
    ok((await st(pg))['kills']>=1,'mouse-click strike killed a skeleton')
    await pg.close()

async def touch_checks(b):
    ctx=await b.new_context(viewport={'width':844,'height':390},device_scale_factor=2,is_mobile=True,has_touch=True)
    pg=await ctx.new_page(); hook(pg)
    await pg.goto(URL); await pg.wait_for_timeout(900)
    ok(await pg.evaluate("!!document.getElementById('touch') && document.querySelectorAll('#touch .tb').length===5"),'touch device shows 5 on-screen buttons')
    cdp=await ctx.new_cdp_session(pg)
    async def centre(k):
        r=await pg.evaluate(f"(()=>{{const r=document.querySelector('#touch .tb[data-k={k}]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]}})()")
        return r
    async def touch(kind,pts): await cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'x':x,'y':y,'id':i} for i,(x,y) in pts]})
    ok(await pg.evaluate('MICTLAN.fsRequests')==0,'no fullscreen request before the first tap')
    await pg.touchscreen.tap(422,120); await pg.wait_for_timeout(300)
    ok((await st(pg))['state']=='play','tap on the title starts the game')
    fs=await pg.evaluate('[MICTLAN.fsRequests, !!(document.fullscreenElement||document.webkitFullscreenElement)]')
    ok(fs[0]>=1,f'first tap requests fullscreen (requests={fs[0]}, fullscreen={fs[1]})')
    dims=await pg.evaluate("[MICTLAN.W,MICTLAN.H,MICTLAN.viewScale,MICTLAN.heroCssHeight('idle',2),Math.min(...[1,2,3,4,5,6].map(f=>MICTLAN.heroCssHeight('idle',f))),Math.max(...[1,2,3,4,5,6].map(f=>MICTLAN.heroCssHeight('idle',f)))]")
    print(f'      idle stomp on phone: squat frame {dims[3]:.0f} CSS px, loop range {dims[4]:.0f}-{dims[5]:.0f} CSS px (knee lift + crest)')
    ok(dims[0]==844 and dims[1]==390 and dims[2]==1,f'phone shows less world at 1 game px = 1 CSS px (view {dims[0]}x{dims[1]}, scale {dims[2]})')
    ok(110<=dims[3]<=140,f'hero (128px squat pose) renders {dims[3]:.0f} CSS px tall on the phone (target ~128)')
    await pg.wait_for_timeout(400); await pg.screenshot(path=f'{SC}/11_mobile_scale.png')
    R=await centre('right'); A_=await centre('attack'); J=await centre('jump'); D=await centre('down')
    await touch('touchStart',[(1,R)]); await pg.wait_for_timeout(1000)
    s=await st(pg); ok(60<s['vx']<=125,f"touch: single press of RIGHT held 1s = walk (vx={s['vx']:.0f})")
    await touch('touchEnd',[]); await pg.evaluate('MICTLAN.teleport(160,0)'); await pg.wait_for_timeout(400)
    await touch('touchStart',[(11,R)]); await pg.wait_for_timeout(60); await touch('touchEnd',[]); await pg.wait_for_timeout(90)
    await touch('touchStart',[(12,R)]); await pg.wait_for_timeout(400)
    s=await st(pg); ok(s['vx']>250,f"touch: double-tap RIGHT (held) = run (vx={s['vx']:.0f})")
    await touch('touchEnd',[]); await pg.wait_for_timeout(400)
    await touch('touchStart',[(3,J)]); await pg.wait_for_timeout(200); s=await st(pg); await touch('touchEnd',[])
    ok(s['y']<-80,f"JUMP button jumps (y={s['y']:.0f})"); await pg.wait_for_timeout(900)
    await touch('touchStart',[(4,D)]); await pg.wait_for_timeout(150); s=await st(pg); await touch('touchEnd',[])
    ok(s['crouch'],'CROUCH button = crawl'); await pg.wait_for_timeout(200)
    # multi-touch: hold RIGHT and press ATK with a second finger (safe spot, for the screenshot)
    await pg.evaluate('MICTLAN.teleport(250,0)'); await pg.wait_for_timeout(300)
    await touch('touchStart',[(5,R)]); await pg.wait_for_timeout(250)
    await touch('touchStart',[(5,R),(6,A_)]); await pg.wait_for_timeout(420)
    s=await st(pg); ok(s['atk']>=0,'ATK button strikes while another finger holds RIGHT (multi-touch)')
    await pg.screenshot(path=f'{SC}/10_mobile_controls.png')
    await touch('touchEnd',[]); await pg.wait_for_timeout(1200)
    # touch kill: stand in front of skeleton 1 and tap ATK
    await pg.evaluate('MICTLAN.god(); MICTLAN.hero.inv=3; MICTLAN.teleport(985,0)'); await pg.wait_for_timeout(200)
    await touch('touchStart',[(7,A_)]); await pg.wait_for_timeout(100); await touch('touchEnd',[])
    await pg.wait_for_timeout(900)
    ok((await st(pg))['kills']>=1,'touch ATK killed a skeleton')
    k0=(await st(pg))['kills']
    await pg.evaluate('MICTLAN.hero.inv=3; MICTLAN.teleport(2370,0)'); await pg.wait_for_timeout(150)
    await touch('touchStart',[(8,D)]); await pg.wait_for_timeout(120); await touch('touchStart',[(8,D),(9,A_)]); await pg.wait_for_timeout(80)
    ok(await pg.evaluate('MICTLAN.hero.low>=0'),'touch: ▼ + ATK = low strike'); await touch('touchEnd',[]); await pg.wait_for_timeout(700)
    ok((await st(pg))['kills']>k0,'touch: low strike killed a skeleton')
    sc=await pg.evaluate('[scrollX,scrollY,visualViewport.scale]'); ok(sc==[0,0,1],f'no page scroll/zoom {sc}')
    await pg.close(); await ctx.close()

async def portrait_check(b):
    ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,is_mobile=True,has_touch=True)
    pg=await ctx.new_page(); hook(pg)
    await pg.goto(URL+('&' if '?' in URL else '?')+'autostart=1'); await pg.wait_for_timeout(700)
    x0=await pg.evaluate('MICTLAN.songT'); await pg.wait_for_timeout(300); x1=await pg.evaluate('MICTLAN.songT')
    ok(x0==x1,'portrait phone: game paused behind the ROTATE TO LANDSCAPE prompt')
    ok(await pg.evaluate("getComputedStyle(document.getElementById('touch')||document.body).display")=='none' or not await pg.evaluate("!!document.getElementById('touch')"),'portrait: touch buttons hidden')
    await pg.screenshot(path=f'{SC}/14_rotate_prompt.png')
    await pg.close(); await ctx.close()

async def playthrough(b, video_dir=None):
    ctx=await b.new_context(viewport={'width':960,'height':540}, record_video_dir=video_dir, record_video_size={'width':960,'height':540}) if video_dir else await b.new_context(viewport={'width':960,'height':540})
    pg=await ctx.new_page(); hook(pg)
    await pg.goto(URL); await pg.wait_for_timeout(1800 if video_dir else 500)
    await pg.keyboard.press('Enter'); await pg.evaluate('MICTLAN.autopilot(true)')
    t0=time.time(); shots=set(); last_k=0; maxx=0
    while time.time()-t0<75:
        s=await st(pg); maxx=max(maxx,s['x'])
        if not video_dir:
            if s['kills']>last_k:
                last_k=s['kills']
                if last_k in (1,3) and f'gore{last_k}' not in shots:
                    shots.add(f'gore{last_k}'); await pg.wait_for_timeout(170); await pg.screenshot(path=f'{SC}/03_combat_gore_kill{last_k}.png')
            if s['x']>3720 and s['y']<-250 and 'pyr' not in shots:
                shots.add('pyr'); await pg.screenshot(path=f'{SC}/05_pyramid_climb.png')
            if s['y']<=-575 and 'top' not in shots:
                shots.add('top'); await pg.screenshot(path=f'{SC}/06_pyramid_top_jaws.png')
            if s['state']=='enter' and 'enter' not in shots:
                shots.add('enter'); await pg.wait_for_timeout(330); await pg.screenshot(path=f'{SC}/07_walking_into_jaws.png')
            if s['state']=='enter' and 'chomp' not in shots and await pg.evaluate('MICTLAN.hero.hidden'):
                shots.add('chomp'); await pg.wait_for_function('MICTLAN.chomp>0.17',timeout=3000); await pg.screenshot(path=f'{SC}/08_jaws_chomp.png')
        if s['state']=='clear': break
        await pg.wait_for_timeout(60)
    s=await st(pg)
    ok(s['state']=='clear',f"autopilot reaches LEVEL CLEAR in {time.time()-t0:.1f}s (kills={s['kills']}/6, hp={s['hp']})")
    ok(s['kills']>=2,'at least two skeletons killed')
    await pg.wait_for_timeout(2600)
    if not video_dir: await pg.screenshot(path=f'{SC}/09_level_clear.png')
    await pg.close(); await ctx.close()

async def main():
    video='--video' in sys.argv
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME,args=['--no-sandbox'])
        if not video:
            await keyboard_checks(b)
            await mouse_checks(b)
            await touch_checks(b)
            await portrait_check(b)
            await playthrough(b)
        else:
            vd='/tmp/mictlan_v2_video'; shutil.rmtree(vd,ignore_errors=True)
            await playthrough(b, vd)
        await b.close()
    if video:
        src=sorted(glob.glob('/tmp/mictlan_v2_video/*.webm'))[-1]
        out=os.path.join(ROOT,'gameplay.mp4')
        subprocess.run(['ffmpeg','-y','-loglevel','error','-i',src,'-vf','fps=30,scale=1920:1080:flags=neighbor','-c:v','libx264','-preset','slow','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',out],check=True)
        print('video ->',out)
    print('ERRORS:',len(errs)); [print('  ',e) for e in errs]
    sys.exit(1 if errs else 0)
asyncio.run(main())
