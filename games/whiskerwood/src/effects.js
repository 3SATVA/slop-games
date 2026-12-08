import {
  BoxGeometry,
  CanvasTexture,
  DodecahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';

const box = new BoxGeometry(0.18, 0.18, 0.18);
const puffGeo = new DodecahedronGeometry(0.35, 0);

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
  }

  burst(x, y, z, color, scale = 1) {
    const mesh = new Mesh(puffGeo, new MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(0.3 * scale);
    this.scene.add(mesh);
    this.items.push({ kind: 'burst', mesh, life: 0.28, max: 0.28, scale });
  }

  debris(x, y, z, color) {
    for (let i = 0; i < 6; i++) {
      const mesh = new Mesh(box, new MeshLambertMaterial({ color }));
      mesh.position.set(x, y + 0.4, z);
      mesh.castShadow = false;
      this.scene.add(mesh);
      this.items.push({
        kind: 'debris',
        mesh,
        life: 0.7 + Math.random() * 0.25,
        vel: new Vector3((Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4),
        spin: new Vector3(Math.random(), Math.random(), Math.random()),
      });
    }
  }

  floater(x, y, z, text, color = '#f2d48a') {
    if (this.items.filter((i) => i.kind === 'float').length > 10) return;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.font = '700 36px Georgia';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, 64, 32);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.position.set(x, y, z);
    sprite.scale.set(1.1, 0.55, 1);
    this.scene.add(sprite);
    this.items.push({ kind: 'float', mesh: sprite, life: 0.8, max: 0.8, tex });
  }

  update(dt) {
    for (const item of this.items) {
      item.life -= dt;
      if (item.kind === 'burst') {
        const t = 1 - item.life / item.max;
        item.mesh.scale.setScalar((0.3 + t * 1.4) * item.scale);
        item.mesh.material.opacity = 1 - t;
      } else if (item.kind === 'debris') {
        item.vel.y -= 14 * dt;
        item.mesh.position.addScaledVector(item.vel, dt);
        item.mesh.rotation.x += item.spin.x * dt * 4;
        item.mesh.rotation.y += item.spin.y * dt * 4;
        if (item.mesh.position.y < 0.08) {
          item.mesh.position.y = 0.08;
          item.vel.y *= -0.3;
          item.vel.x *= 0.7;
          item.vel.z *= 0.7;
        }
      } else if (item.kind === 'float') {
        item.mesh.position.y += dt * 1.1;
        item.mesh.material.opacity = Math.max(0, item.life / item.max);
      }
      if (item.life <= 0) {
        this.scene.remove(item.mesh);
        item.mesh.material?.dispose?.();
        item.tex?.dispose?.();
        item.mesh.material?.map?.dispose?.();
        item.dead = true;
      }
    }
    this.items = this.items.filter((i) => !i.dead);
  }
}
