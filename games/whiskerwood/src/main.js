import './style.css';
import {
  ACESFilmicToneMapping,
  PCFSoftShadowMap,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { Game } from './game.js';
import { readLaunch } from './launch.js';
import { runSelfTest } from './selftest.js';

const canvas = document.querySelector('#c');
const renderer = new WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;

const launch = readLaunch(window.location.search);
const game = new Game(renderer, launch);

function resize() {
  game.resize();
}
window.addEventListener('resize', resize);
resize();

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(game.clock.getDelta(), 0.05);
  game.update(dt);
  renderer.render(game.scene, game.camera);
}

if (launch.selftest) {
  game.audio.muted = true;
  const result = runSelfTest(game);
  document.title = result.ok ? 'Whiskerwood self-test passed' : 'Whiskerwood self-test failed';
  game.clock.getDelta();
}

frame();
