import {
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DodecahedronGeometry,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
} from 'three';
import { balance } from './config.js';
import { dist2, mulberry32 } from './geom.js';
import { createGroundTexture, createRock, createSign, createTree } from './models.js';

export class World {
  constructor(scene) {
    this.scene = scene;
    this.blockers = [];
    this.sway = [];
    const rng = mulberry32(11);

    scene.background = scene.fog?.color || null;
    scene.fog = new Fog(0xd5e3c8, 26, 78);
    scene.background = scene.fog.color;

    const hemi = new HemisphereLight(0xfff3d4, 0x355338, 0.72);
    scene.add(hemi);
    const sun = new DirectionalLight(0xffe2b0, 1.35);
    sun.position.set(26, 34, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const extent = 38;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 80;
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.04;
    scene.add(sun);
    this.sun = sun;

    const ground = new Mesh(
      new PlaneGeometry(170, 170),
      new MeshLambertMaterial({ map: createGroundTexture() }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    this.ground = ground;

    const trunkMats = [0x6d4a2c, 0x5b3d26, 0x7a5534].map((c) => new MeshLambertMaterial({ color: c, flatShading: true }));
    const leafMats = [0x2f6b3c, 0x3d7d48, 0x275c38, 0x4a8a4e].map((c) => new MeshLambertMaterial({ color: c, flatShading: true }));
    const rockMats = [0x8a8884, 0x6f736c, 0x9a9288].map((c) => new MeshLambertMaterial({ color: c, flatShading: true }));

    const clearing = balance.world.clearingRadius;
    for (let i = 0; i < 46; i++) {
      const ring = i < 10 ? 12 + rng() * 10 : 20 + rng() * 18;
      const a = rng() * Math.PI * 2;
      const x = Math.cos(a) * ring;
      const z = Math.sin(a) * ring;
      if (x * x + z * z < clearing * clearing) continue;
      if (this.blockers.some((b) => dist2(b.x, b.z, x, z) < 3.2 * 3.2)) continue;
      const tree = createTree(rng, leafMats[i % leafMats.length], trunkMats[i % trunkMats.length]);
      tree.position.set(x, 0, z);
      tree.rotation.y = rng() * 6;
      scene.add(tree);
      this.blockers.push({ x, z, radius: tree.userData.radius + 0.15 });
      this.sway.push(tree);
    }

    for (let i = 0; i < 16; i++) {
      const ring = 10 + rng() * 16;
      const a = rng() * Math.PI * 2;
      const x = Math.cos(a) * ring;
      const z = Math.sin(a) * ring;
      if (x * x + z * z < clearing * clearing) continue;
      const rock = createRock(rng, rockMats[i % rockMats.length]);
      rock.position.set(x, 0.2, z);
      scene.add(rock);
      this.blockers.push({ x, z, radius: Math.max(0.5, rock.geometry.parameters.radius || 0.6) });
    }

    const posts = new Group();
    const postMat = new MeshLambertMaterial({ color: 0x6e5134, flatShading: true });
    const postGeo = new CylinderGeometry(0.08, 0.1, 0.7, 5);
    const arena = balance.world.arenaRadius;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const post = new Mesh(postGeo, postMat);
      post.position.set(Math.cos(a) * (arena - 0.4), 0.35, Math.sin(a) * (arena - 0.4));
      post.castShadow = true;
      posts.add(post);
    }
    scene.add(posts);

    const grassGeo = new ConeGeometry(0.09, 0.42, 4);
    const grassMat = new MeshLambertMaterial({ color: 0x3f8a46, flatShading: true });
    const grass = new InstancedMesh(grassGeo, grassMat, 380);
    const dummy = new Object3D();
    let n = 0;
    for (let i = 0; i < 380; i++) {
      const ring = Math.sqrt(rng()) * 30;
      const a = rng() * Math.PI * 2;
      const x = Math.cos(a) * ring;
      const z = Math.sin(a) * ring;
      if (x * x + z * z < 3.2 * 3.2) continue;
      const s = 0.7 + rng() * 1.1;
      dummy.position.set(x, 0.21 * s, z);
      dummy.scale.set(s, 0.6 + rng() * 1.1, s);
      dummy.rotation.y = rng() * 6;
      dummy.updateMatrix();
      grass.setMatrixAt(n, dummy.matrix);
      n += 1;
    }
    grass.count = n;
    grass.instanceMatrix.needsUpdate = true;
    grass.receiveShadow = true;
    scene.add(grass);

    const flowerGeo = new ConeGeometry(0.06, 0.16, 4);
    const flowerMat = new MeshLambertMaterial({ color: 0xe7d36a, flatShading: true });
    const flowers = new InstancedMesh(flowerGeo, flowerMat, 50);
    let f = 0;
    for (let i = 0; i < 50; i++) {
      const ring = 6 + rng() * 8;
      const a = rng() * Math.PI * 2;
      dummy.position.set(Math.cos(a) * ring, 0.28, Math.sin(a) * ring);
      dummy.scale.setScalar(0.8 + rng());
      dummy.rotation.y = rng() * 6;
      dummy.updateMatrix();
      flowers.setMatrixAt(f, dummy.matrix);
      f += 1;
    }
    flowers.count = f;
    flowers.instanceMatrix.needsUpdate = true;
    scene.add(flowers);

    const sign = createSign();
    sign.position.set(6.4, 0, -5.4);
    sign.lookAt(0, 0.8, 0);
    scene.add(sign);
    this.blockers.push({ x: 6.4, z: -5.4, radius: 0.45 });

    const fire = new Group();
    const stone = new MeshLambertMaterial({ color: 0x726860, flatShading: true });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const s = new Mesh(new DodecahedronGeometry(0.18, 0), stone);
      s.position.set(Math.cos(a) * 0.38, 0.1, Math.sin(a) * 0.38);
      fire.add(s);
    }
    const flame = new Mesh(
      new ConeGeometry(0.16, 0.45, 5),
      new MeshLambertMaterial({ color: 0xff7a32, emissive: 0xff5a18, emissiveIntensity: 0.8, flatShading: true }),
    );
    flame.position.y = 0.32;
    fire.add(flame);
    fire.position.set(4.4, 0, 4.2);
    scene.add(fire);
    this.flame = flame;
    const lamp = new PointLight(0xff8a3a, 0.9, 9, 2);
    lamp.position.set(4.4, 0.8, 4.2);
    scene.add(lamp);
    this.lamp = lamp;
  }

  blocked(x, z, radius) {
    const arena = balance.world.arenaRadius - radius;
    if (x * x + z * z > arena * arena) return true;
    for (const b of this.blockers) {
      if (dist2(x, z, b.x, b.z) < (b.radius + radius) * (b.radius + radius)) return true;
    }
    return false;
  }

  update(time) {
    for (const tree of this.sway) {
      const wobble = Math.sin(time * 0.7 + tree.userData.sway) * 0.03;
      for (const leaf of tree.userData.leaves) leaf.rotation.z = wobble;
    }
    if (this.flame) {
      const s = 0.85 + Math.sin(time * 9) * 0.12;
      this.flame.scale.set(s, 1 + Math.sin(time * 7) * 0.15, s);
      this.lamp.intensity = 0.75 + Math.sin(time * 8) * 0.15;
    }
  }
}
