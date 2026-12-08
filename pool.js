// Pool look: scanned tiles, ceiling panels, ankle-deep water, bloom and a camcorder finish.
// Loaded only when POOL LOOK is on in the Esc menu; the classic look never touches this file.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const POOL_FOG = { near: 1.5, far: 11, roomNear: 4, roomFar: 18 };

export function setupPool({ scene, renderer, camera, MAP, W, H, CELL, WALL_H, walls, floor, ceil, isWall }) {
  const TINT = 0xcfc99a, LIGHT = 0xf1edc4, FOG = 0x0b0c07;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  RectAreaLightUniformsLib.init();
  scene.background = new THREE.Color(FOG);
  scene.fog.color.set(FOG);

  // ---- scanned tiles (ambientCG Tiles039, CC0): one copy of the texture = 1 m ----
  const loader = new THREE.TextureLoader();
  const tex = (name, srgb, rx, ry) => {
    const t = loader.load(`tex/${name}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(rx, ry);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const tileMat = (rx, ry, tint, rough = 1) => new THREE.MeshStandardMaterial({
    map: tex('tiles039_Color.jpg', true, rx, ry), normalMap: tex('tiles039_NormalGL.jpg', false, rx, ry),
    roughnessMap: tex('tiles039_Roughness.jpg', false, rx, ry), aoMap: tex('tiles039_AO.jpg', false, rx, ry),
    color: tint, roughness: rough, normalScale: new THREE.Vector2(1.2, 1.2) });
  walls.material = tileMat(CELL, WALL_H, TINT);
  floor.material = tileMat(W * CELL, H * CELL, 0x9a9672, 0.7);
  ceil.material = tileMat(W * CELL, H * CELL, 0x5a5844);

  // ---- ceiling panels over the corridors, spaced out; some are dead ----
  const hash = (x, z) => ((Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) >>> 0) % 1000;
  const lit = [], dead = [], taken = [];
  const nearCubby = (x, z) => { for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (MAP[z + dz]?.[x + dx] === 'c') return true; return false; };
  for (let z = 1; z < H - 1; z++) for (let x = 1; x < W - 1; x++) {
    if (MAP[z][x] !== '.' || hash(x, z) % 100 >= 30) continue;
    if (nearCubby(x, z)) continue;                                  // keep the dark around cubbies so they stand out
    if (taken.some(([tx, tz]) => Math.abs(tx - x) + Math.abs(tz - z) <= 2)) continue;   // spread them out
    taken.push([x, z]);
    const alongX = !isWall(x - 1, z) || !isWall(x + 1, z);
    (hash(x, z) % 7 === 0 ? dead : lit).push({ x: (x + 0.5) * CELL, z: (z + 0.5) * CELL, alongX });
  }
  const panelGeo = new THREE.BoxGeometry(0.5, 0.03, 1.2);
  const panels = (list, mat) => {
    const m = new THREE.InstancedMesh(panelGeo, mat, Math.max(1, list.length)), o = new THREE.Object3D();
    list.forEach((p, i) => { o.position.set(p.x, WALL_H - 0.015, p.z); o.rotation.set(0, p.alongX ? Math.PI / 2 : 0, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
    m.count = list.length; scene.add(m);
  };
  panels(lit, new THREE.MeshBasicMaterial({ color: new THREE.Color(LIGHT).multiplyScalar(2.2) }));
  panels(dead, new THREE.MeshStandardMaterial({ color: 0x3a3a30, roughness: 0.5 }));

  // real light only under the panels nearest you (lots of lights would slow the game down)
  const POOLN = 6;
  const rects = [], fills = [];
  for (let i = 0; i < POOLN; i++) {
    const r = new THREE.RectAreaLight(LIGHT, 0, 0.5, 1.2); scene.add(r); rects.push(r);
    const f = new THREE.PointLight(LIGHT, 0, 7, 1.6); scene.add(f); fills.push(f);
  }
  let pickT = 0;
  const flick = lit.map((_, i) => hash(i, 7) % 5 === 0);   // a few buzz and stutter

  // ---- ankle-deep water over the whole floor (three.js Water; its normal map is MIT) ----
  const wn = loader.load('tex/waternormals.jpg', t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
  const water = new Water(new THREE.PlaneGeometry(W * CELL, H * CELL), {
    textureWidth: 512, textureHeight: 512, waterNormals: wn, sunDirection: new THREE.Vector3(0, 1, 0),
    sunColor: 0x000000, waterColor: 0x1d2414, distortionScale: 0.12, fog: true, alpha: 0.85 });
  water.material.uniforms.size.value = 1.6;
  water.material.fragmentShader = water.material.fragmentShader         // no flat grey haze, more mirror
    .replace('vec3( 0.1 ) + reflectionSample * 0.9', 'reflectionSample * 1.15')
    .replace('float rf0 = 0.3;', 'float rf0 = 0.5;');
  water.material.transparent = true;
  water.rotation.x = -Math.PI / 2;
  water.position.set(W * CELL / 2, 0.06, H * CELL / 2);
  scene.add(water);

  // ---- camcorder finish: bloom on the panels, grain, slight colour fringe, vignette ----
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.6, 0.82));
  const cam8 = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, t: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float t; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + t) * 43758.5453); }
      void main(){
        vec2 d = (vUv - .5) * .004;
        vec3 c = vec3(texture2D(tDiffuse, vUv + d).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - d).b);
        c += (h(vUv * 800.) - .5) * .045;
        float v = smoothstep(.95, .35, length(vUv - .5)); c *= mix(.35, 1., v);
        gl_FragColor = vec4(c, 1.); }` });
  composer.addPass(cam8);
  composer.addPass(new OutputPass());
  const size = () => composer.setSize(window.innerWidth, window.innerHeight);
  window.addEventListener('resize', size); size();

  return {
    update(dt, time, pos) {
      water.material.uniforms.time.value = time / 4;
      cam8.uniforms.t.value = time % 1000;
      pickT -= dt;
      if (pickT <= 0) {
        pickT = 0.25;
        const near = lit.map((p, i) => [i, (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, POOLN);
        near.forEach(([i], k) => {
          const p = lit[i];
          rects[k].position.set(p.x, WALL_H - 0.04, p.z); rects[k].lookAt(p.x, 0, p.z);
          rects[k].width = p.alongX ? 1.2 : 0.5; rects[k].height = p.alongX ? 0.5 : 1.2;
          fills[k].position.set(p.x, WALL_H - 0.4, p.z);
          rects[k].userData.i = i;
        });
      }
      rects.forEach((r, k) => {
        const i = r.userData.i, buzz = i !== undefined && flick[i] && Math.sin(time * 31 + i) > 0.6 && Math.random() < 0.5 ? 0.15 : 1;
        r.intensity = 11 * buzz; fills[k].intensity = 1.5 * buzz;
      });
    },
    render() { composer.render(); },
    lit, dead, rects,
  };
}
