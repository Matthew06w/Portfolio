/* =========================================================
   ENGINEERING BREAKDOWN: breakdown.html?p=<id>
   Loads a project's CAD model, splits it into its parts and lets
   visitors explode it, click parts, and step through how it works.
   Content lives in assets/breakdowns.js.
   Draws only when something changes (no idle render loop).
   ========================================================= */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = (n) => String(n + 1).padStart(2, '0');

const id = new URLSearchParams(location.search).get('p') || 'edubin';
const data = (window.BREAKDOWNS || {})[id];
const statusEl = $('stageStatus');

if (!data){
  statusEl.textContent = 'No breakdown for this project yet.';
} else {
  fillText();
  initTheme();
  init3D();
}

/* ---------- text content ---------- */
function fillText(){
  document.title = data.title + ' · Engineering Breakdown — Matthew Hema';
  $('bdTitle').textContent = data.title;
  $('bdSub').textContent = data.subtitle || '';
  $('bdSummary').textContent = data.summary || '';
  $('bdCase').href = 'index.html#open-' + (data.project || id);

  $('partList').innerHTML = data.parts.map((p, i) =>
    '<li><button type="button" class="part" data-i="' + i + '" style="--pc:' + esc(p.color || 'var(--accent)') + '">' +
      '<span class="part-n">' + pad(i) + '</span>' +
      '<span><span class="part-name">' + esc(p.name) + '</span><span class="part-short">' + esc(p.short || '') + '</span></span>' +
    '</button></li>').join('');

  if (data.pipeline) $('bdPipe').innerHTML = data.pipeline.map((s) => '<li><span>' + esc(s) + '</span></li>').join('');
  else $('pipeSec').hidden = true;
  if (data.system) $('bdSystem').innerHTML = data.system.map((s) =>
    '<li><span class="sys-name">' + esc(s.name) + '</span><span class="sys-note">' + esc(s.note || '') + '</span></li>').join('');
  else $('sysSec').hidden = true;
  if (data.tools) $('bdTools').innerHTML = data.tools.map((s) => '<li class="chip">' + esc(s) + '</li>').join('');
  else $('toolSec').hidden = true;
  if (data.role) $('bdRole').textContent = data.role;
  else $('roleSec').hidden = true;

  $('stepList').innerHTML = (data.steps || []).map((s, i) =>
    '<li><button type="button" class="step" data-s="' + i + '"><span class="step-n">STEP ' + pad(i) + '</span><span class="step-t">' + esc(s.title) + '</span></button></li>').join('');
}

function initTheme(){
  $('themeToggle').addEventListener('click', () => {
    const root = document.documentElement;
    const light = root.getAttribute('data-theme') !== 'light';
    if (light) root.setAttribute('data-theme', 'light'); else root.removeAttribute('data-theme');
    try { localStorage.setItem('theme', light ? 'light' : 'dark'); } catch (e) {}
  });
}

/* ---------- 3D ---------- */
function init3D(){
  const canvas = $('bdCanvas');
  const stage = $('stage');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); }
  catch (e){ statusEl.textContent = 'This browser can\'t show 3D. The parts list on the right still works.'; return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.NeutralToneMapping;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environmentIntensity = 0.85;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // studio lighting: soft key with shadows, cool fill from the other side
  const key = new THREE.DirectionalLight(0xfff6ea, 1.6);
  key.position.set(2.2, 4, -2.6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 4;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.015;
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.8, bottom: -1.2, near: 0.5, far: 10 });
  const fill = new THREE.DirectionalLight(0xdfe9ff, 0.45);
  fill.position.set(-3, 2, 2);
  scene.add(key, fill);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = !reduceMotion;
  controls.dampingFactor = 0.09;
  controls.rotateSpeed = 0.7;
  controls.minDistance = 1.2;
  controls.maxDistance = 6;

  const grid = new THREE.GridHelper(4, 32);
  grid.material.transparent = true;
  scene.add(grid);
  // invisible floor that only shows the soft shadow
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.28 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  function applyTheme(){
    const light = document.documentElement.getAttribute('data-theme') === 'light';
    renderer.setClearColor(light ? 0xE9EEF4 : 0x05070A, 1);
    grid.material.color.set(light ? 0xC9D2DD : 0x161D28);
    grid.material.opacity = light ? 0.55 : 0.7;
    floor.material.opacity = light ? 0.18 : 0.4;
    requestRender();
  }
  new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  /* parts */
  const parts = [];        // { mesh (a CAD mesh or a built group), mats, box, base, offset, anchor, sizeMM }
  let explode = 1;         // 0 = assembled, 1 = fully exploded
  let selected = -1;       // clicked part
  let hovered = -1;
  let focus = null;        // array of part indexes lit by a step, or null
  let realScale = 1;       // model units → metres

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(data.model, (gltf) => {
    build(gltf.scene);
    statusEl.hidden = true;
  }, (e) => {
    if (e.total) statusEl.textContent = 'loading model… ' + Math.round(e.loaded / e.total * 100) + '%';
  }, () => { statusEl.textContent = 'The model didn\'t load. Try refreshing.'; });

  function build(model){
    model.rotation.set(...data.rot);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    $('stageDims').textContent = [size.x, size.z, size.y].map((v) => Math.round(v * 1000)).join(' × ') + ' mm';

    // normalise: 1 unit tall, centred, standing on the floor
    const s = 1 / size.y;
    realScale = 1 / s;
    model.position.set(-center.x * s, -box.min.y * s, -center.z * s);
    model.scale.setScalar(s);
    model.rotation.set(...data.rot);
    model.updateMatrixWorld(true);

    const meshes = [];
    model.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const root = new THREE.Group();
    scene.add(root);
    meshes.forEach((mesh, i) => {
      const info = data.parts[i] || { name: 'Part ' + (i + 1), explode: [0, 0, 0] };
      root.attach(mesh);   // keep its place, but move it in world space from now on
      const mat = makeMaterial(info.material, mesh.material.color, mesh.geometry, mesh.scale.x * realScale * 1000);   // last arg: mm per geometry unit
      mesh.material = mat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.part = i;
      const pb = new THREE.Box3().setFromObject(mesh);
      const ps = pb.getSize(new THREE.Vector3());
      parts.push({
        mesh, mats: [mat], box: pb,
        base: mesh.position.clone(),
        offset: new THREE.Vector3(...(info.explode || [0, 0, 0])),
        anchor: pb.getCenter(new THREE.Vector3()).sub(mesh.position),   // part centre, relative to its origin
        sizeMM: [ps.x, ps.z, ps.y].map((v) => Math.round(v * realScale * 1000))
      });
    });

    // parts that aren't in the CAD (electronics etc.), built to real size and mounted on a CAD part's face
    const mmToUnit = 1 / (realScale * 1000);
    for (let i = meshes.length; i < data.parts.length; i++){
      const info = data.parts[i];
      const make = BUILDERS[info.build];
      if (!make || !info.attach || !parts[info.attach.part]){ console.warn('breakdown: cannot build part', i, info.name); continue; }
      const built = make(mmToUnit);
      const g = built.group;
      mountOnFace(g, parts[info.attach.part].box, info.attach, mmToUnit);
      root.add(g);
      g.updateMatrixWorld(true);
      const mats = [];
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = true;
        o.userData.part = i;
        mats.push(o.material);
      });
      const pb = new THREE.Box3().setFromObject(g);
      parts.push({
        mesh: g, mats, box: pb,
        base: g.position.clone(),
        offset: new THREE.Vector3(...(info.explode || [0, 0, 0])),
        anchor: pb.getCenter(new THREE.Vector3()).sub(g.position),
        sizeMM: built.sizeMM
      });
    }

    // floor sits under the lowest exploded part
    const low = Math.min(0, ...parts.map((p) => p.offset.y));
    grid.position.y = low - 0.02;
    floor.position.y = low - 0.019;

    makeLabels();
    // frame the whole exploded height
    const high = 1 + Math.max(0, ...parts.map((p) => p.offset.y));
    const dir = new THREE.Vector3(...(data.view || [1, 0.6, 1.2])).normalize();
    controls.target.set(0, (low + high) / 2, 0);
    const dist = ((high - low) / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.2;
    controls.maxDistance = dist * 1.8;
    camera.position.copy(controls.target).addScaledVector(dir, dist);
    controls.update();
    applyTheme();
    setExplode(1, true);
    resize();
  }

  /* explode */
  function setExplode(v, instant){
    v = Math.max(0, Math.min(1, v));
    $('explode').value = Math.round(v * 100);
    $('explodeOut').textContent = Math.round(v * 100) + '%';
    $('btnAssembled').classList.toggle('active', v === 0);
    $('btnExploded').classList.toggle('active', v === 1);
    if (instant || reduceMotion){ explode = v; tween = null; placeParts(); return; }
    tween = { from: explode, to: v, start: performance.now() };
    requestRender();
  }
  let tween = null;
  function placeParts(){
    const e = explode * explode * (3 - 2 * explode);   // ease
    parts.forEach((p) => p.mesh.position.copy(p.base).addScaledVector(p.offset, e));
    requestRender();
  }

  $('explode').addEventListener('input', (e) => setExplode(e.target.value / 100, true));
  $('btnAssembled').addEventListener('click', () => setExplode(0));
  $('btnExploded').addEventListener('click', () => setExplode(1));

  /* highlight: selected / step parts stay solid, the rest fade */
  function lit(i){
    if (focus) return focus.indexOf(i) !== -1;
    if (selected !== -1) return i === selected;
    return true;
  }
  function paint(){
    parts.forEach((p, i) => {
      const on = lit(i);
      const glow = i === hovered || (i === selected && !focus) ? 0x1b6a86 : 0x000000;
      p.mats.forEach((m) => {
        m.opacity = on ? 1 : 0.14;
        m.depthWrite = on;
        if (m.emissive) m.emissive.set(glow);
      });
      p.mesh.traverse((o) => { if (o.isMesh) o.castShadow = on; });
    });
    document.querySelectorAll('.part').forEach((b) => b.classList.toggle('active', +b.dataset.i === selected));
    labels.forEach((l, i) => l.classList.toggle('on', i === selected || (focus && focus.indexOf(i) !== -1)));
    requestRender();
  }

  function select(i){
    selected = selected === i ? -1 : i;
    if (selected !== -1 && focus && focus.indexOf(selected) === -1) setStep(-1);
    showDetail();
    paint();
  }
  function showDetail(){
    const d = $('detail');
    if (selected === -1){ d.hidden = true; $('detailEmpty').hidden = false; return; }
    const info = data.parts[selected] || {};
    const p = parts[selected];
    $('dName').textContent = pad(selected) + ' · ' + (info.name || 'Part');
    $('dDesc').textContent = info.desc || '';
    const facts = (info.facts || []).slice();
    const MAT_NAMES = { pla: 'PLA (3D printed)', aluminium: 'Aluminium', acrylic: 'Acrylic', wood: 'Wood', plastic: 'Moulded plastic', metal: 'Metal' };
    if (info.material && MAT_NAMES[info.material] && !facts.some((f) => f[0] === 'Material')) facts.unshift(['Material', MAT_NAMES[info.material]]);
    if (p) facts.push(['Size', p.sizeMM.join(' × ') + ' mm']);
    $('dFacts').innerHTML = facts.map((f) => '<dt>' + esc(f[0]) + '</dt><dd>' + esc(f[1]) + '</dd>').join('');
    d.hidden = false;
    $('detailEmpty').hidden = true;
  }

  $('partList').addEventListener('click', (e) => {
    const b = e.target.closest('.part');
    if (b) select(+b.dataset.i);
  });

  /* how it works */
  let step = -1;
  function setStep(s){
    step = step === s ? -1 : s;
    focus = step === -1 || !data.steps[step].parts.length ? null : data.steps[step].parts;
    document.querySelectorAll('.step').forEach((b) => b.classList.toggle('active', +b.dataset.s === step));
    $('stepText').textContent = step === -1 ? 'Pick a step to see which parts do the work.' : data.steps[step].text;
    $('stepsClear').hidden = step === -1;
    if (step !== -1){ selected = -1; showDetail(); if (explode < 0.6) setExplode(1); }
    paint();
  }
  $('stepList').addEventListener('click', (e) => {
    const b = e.target.closest('.step');
    if (b) setStep(+b.dataset.s);
  });
  $('stepsClear').addEventListener('click', () => setStep(step));

  /* labels that follow the parts */
  const labels = [];
  function makeLabels(){
    const layer = $('labels');
    layer.innerHTML = '';
    parts.forEach((p, i) => {
      const info = data.parts[i] || {};
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'tag';
      el.style.setProperty('--pc', info.color || 'var(--accent)');
      el.tabIndex = -1;   // the parts list is the keyboard route
      el.innerHTML = '<span class="tag-dot"></span><span class="tag-line"></span><span class="tag-box"><span class="tag-n">' + pad(i) + '</span>' + esc(info.name || 'Part') + '</span>';
      el.addEventListener('click', () => select(i));
      layer.appendChild(el);
      labels.push(el);
    });
  }
  const v = new THREE.Vector3();
  function placeLabels(){
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const show = explode > 0.45;
    parts.forEach((p, i) => {
      const el = labels[i];
      v.copy(p.mesh.position).add(p.anchor).project(camera);
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      const left = v.x < 0;   // labels point outwards from the middle of the view
      el.classList.toggle('left', left);
      const visible = (show || i === selected || (focus && focus.indexOf(i) !== -1)) && lit(i) && v.z < 1;
      el.classList.toggle('show', visible);
      el.style.pointerEvents = visible ? 'auto' : 'none';
      const bw = el.offsetWidth;
      el.style.transform = 'translate(' + Math.round(left ? x - bw + 4.5 : x - 4.5) + 'px,' + Math.round(y - el.offsetHeight / 2) + 'px)';
    });
  }

  /* picking */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(e){
    const r = canvas.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(parts.filter((p, i) => lit(i)).map((p) => p.mesh), true)[0];
    return hit ? hit.object.userData.part : -1;
  }
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; canvas.classList.add('grabbing'); });
  window.addEventListener('pointerup', (e) => {
    canvas.classList.remove('grabbing');
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 5 || e.target !== canvas) return;
    const i = pick(e);
    if (i !== -1) select(i);
    else if (selected !== -1){ selected = -1; showDetail(); paint(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (down || e.pointerType !== 'mouse') return;
    const i = pick(e);
    if (i !== hovered){ hovered = i; canvas.classList.toggle('pointing', i !== -1); paint(); }
  });
  canvas.addEventListener('pointerleave', () => { if (hovered !== -1){ hovered = -1; canvas.classList.remove('pointing'); paint(); } });

  /* render on demand */
  let pending = false;
  function requestRender(){ if (!pending){ pending = true; requestAnimationFrame(frame); } }
  function frame(now){
    pending = false;
    let more = controls.update();
    if (tween){
      const k = Math.min(1, (now - tween.start) / 650);
      explode = tween.from + (tween.to - tween.from) * (1 - Math.pow(1 - k, 3));
      const e = explode * explode * (3 - 2 * explode);
      parts.forEach((p) => p.mesh.position.copy(p.base).addScaledVector(p.offset, e));
      if (k >= 1) tween = null; else more = true;
    }
    renderer.render(scene, camera);
    if (parts.length) placeLabels();
    if (more) requestRender();
  }
  controls.addEventListener('change', requestRender);

  function resize(){
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    requestRender();
  }
  new ResizeObserver(resize).observe(stage);
}


/* ---------- realistic materials ----------
   Colours come from the CAD file; the preset decides how the surface
   behaves in light. The CAD export has no texture coordinates, so
   textured presets get box-projected ones (generated below). */
function makeMaterial(kind, cadColor, geometry, mmPerUnit){
  const color = cadColor.clone();
  const base = { color, transparent: true, side: THREE.DoubleSide };
  switch (kind){
    case 'acrylic':
      return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.04, metalness: 0, transmission: 0.85,
        thickness: 0.006, ior: 1.49, clearcoat: 1, clearcoatRoughness: 0.03 });
    case 'wood': {
      boxUV(geometry, mmPerUnit / 160);   // one grain tile ≈ 160 mm
      return new THREE.MeshPhysicalMaterial({ ...base, color: 0xffffff, map: woodTexture(), roughness: 0.72, metalness: 0,
        bumpMap: grainTexture(), bumpScale: 0.6 });
    }
    case 'plastic':   // moulded parts like servo cases and switch housings
      return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.32, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.25 });
    case 'aluminium': {   // brushed aluminium sheet: silver, fine directional streaks
      boxUV(geometry, mmPerUnit / 60);   // one streak tile ≈ 60 mm
      return new THREE.MeshPhysicalMaterial({ ...base, color: 0xD3D7DC, metalness: 1, roughness: 0.42,
        roughnessMap: brushedTexture(), bumpMap: brushedTexture(), bumpScale: 0.15 });
    }
    case 'metal':
      return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.32, metalness: 1 });
    case 'pla':
    default: {   // 3D-printed PLA: matte, with faint print layer lines
      boxUV(geometry, mmPerUnit / 24);   // one texture tile ≈ 24 mm
      return new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.58, metalness: 0, sheen: 0.25, sheenRoughness: 0.6,
        sheenColor: color.clone().lerp(new THREE.Color(0xffffff), 0.5), bumpMap: layerTexture(), bumpScale: 0.35 });
    }
  }
}

// box projection: each face takes UVs from the two axes it runs across; k = texture tiles per geometry unit
function boxUV(geometry, k){
  if (geometry.attributes.uv) return;
  const pos = geometry.attributes.position, nor = geometry.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++){
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az){ u = y; v = z; }
    else if (ay >= az){ u = x; v = z; }
    else { u = x; v = y; }
    uv[i * 2] = u * k; uv[i * 2 + 1] = v * k;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function canvasTexture(w, h, draw, srgb){
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let _layer, _wood, _grain, _brushed;
// brushed metal: long thin streaks along one direction, used as a roughness map
function brushedTexture(){
  return _brushed || (_brushed = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = 'rgb(150,150,150)'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++){
      const v = 110 + Math.random() * 90;
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.35)';
      g.fillRect(Math.random() * w, Math.random() * h, 40 + Math.random() * 220, 1);
    }
  }));
}
// fine horizontal print lines (0.2 mm layers would alias on screen, so these read as texture, not lines)
function layerTexture(){
  return _layer || (_layer = canvasTexture(64, 256, (g, w, h) => {
    for (let y = 0; y < h; y++){
      const v = 128 + Math.sin(y / h * Math.PI * 2 * 48) * 40 + (Math.random() - 0.5) * 30;
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      g.fillRect(0, y, w, 1);
    }
  }));
}
function woodTexture(){
  return _wood || (_wood = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#C9A26B'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x++){
      const ring = Math.sin(x * 0.11 + Math.sin(x * 0.013) * 6) * 0.5 + 0.5;
      g.fillStyle = 'rgba(120,80,40,' + (0.08 + ring * 0.22).toFixed(3) + ')';
      g.fillRect(x, 0, 1, h);
    }
    for (let i = 0; i < 900; i++){
      g.fillStyle = 'rgba(90,60,30,' + (Math.random() * 0.12).toFixed(3) + ')';
      g.fillRect(Math.random() * w, Math.random() * h, 1, 4 + Math.random() * 30);
    }
  }, true));
}
function grainTexture(){
  return _grain || (_grain = canvasTexture(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++){
      const x = i % w, v = 128 + Math.sin(x * 0.22) * 30 + (Math.random() - 0.5) * 40;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }));
}


/* ---------- parts built in code (not in the CAD file) ----------
   Each builder works in millimetres (u = model units per mm), with the
   object standing on its mounting face: local +y points out of that face. */
function mountOnFace(obj, box, attach, u){
  const face = attach.face || '+x';
  const at = attach.at || [0, 0];             // mm offsets along the face: [across, up]
  const lift = (attach.lift || 0) * u;
  const c = box.getCenter(new THREE.Vector3());
  const p = c.clone();
  // inside: mount on the opposite inner wall instead, still facing `face` (wall = wall thickness in mm)
  if (attach.inside){
    const wall = (attach.wall != null ? attach.wall : 2) * u;
    const flip = { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' }[face];
    const q = new THREE.Vector3();
    mountOnFace(obj, box, { face: flip, at }, u);   // gets the position on the far wall
    q.copy(obj.position);
    const n = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] }[face];
    q.addScaledVector(new THREE.Vector3(...n), wall + lift);   // step in from the far wall
    mountOnFace(obj, box, { face, at }, u);          // gets the right orientation
    obj.position.copy(q);
    return;
  }
  switch (face){
    case '+x': p.x = box.max.x + lift; p.z += at[0] * u; p.y += at[1] * u; obj.rotation.set(0, 0, -Math.PI / 2); break;
    case '-x': p.x = box.min.x - lift; p.z += at[0] * u; p.y += at[1] * u; obj.rotation.set(0, 0, Math.PI / 2); break;
    case '+z': p.z = box.max.z + lift; p.x += at[0] * u; p.y += at[1] * u; obj.rotation.set(Math.PI / 2, 0, 0); break;
    case '-z': p.z = box.min.z - lift; p.x += at[0] * u; p.y += at[1] * u; obj.rotation.set(-Math.PI / 2, 0, 0); break;
    default:   p.y = box.max.y + lift; p.x += at[0] * u; p.z += at[1] * u;
  }
  obj.position.copy(p);
}

const phys = (o) => new THREE.MeshPhysicalMaterial({ transparent: true, ...o });
function boxMesh(w, h, d, mat, x, y, z){
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x || 0, y || 0, z || 0);
  return m;
}

const BUILDERS = {
  // half-size solderless breadboard, 82.5 × 54.5 × 8.5 mm
  breadboard(u){
    const W = 82.5, D = 54.5, H = 8.5;
    const body = phys({ color: 0xF1EFE8, roughness: 0.55, clearcoat: 0.15 });
    const top = phys({ color: 0xffffff, roughness: 0.55, map: breadboardTexture(W, D) });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(W * u, H * u, D * u), [body, body, top, body, body, body]);
    mesh.position.y = H / 2 * u;
    const g = new THREE.Group();
    g.add(mesh);
    return { group: g, sizeMM: [W, D, H] };
  },

  // ESP32 mini board (39 × 31 mm) on its pin headers, ready to sit in a breadboard
  esp32(u){
    const g = new THREE.Group();
    const pcb = phys({ color: 0x15181d, roughness: 0.45, clearcoat: 0.4 });
    const shield = phys({ color: 0xC9CDD2, metalness: 1, roughness: 0.3 });
    const black = phys({ color: 0x0c0d0f, roughness: 0.6 });
    const gold = phys({ color: 0xD9B25C, metalness: 1, roughness: 0.25 });
    const HEAD = 2.5, T = 1.6;   // header strip sits on the breadboard, the PCB on top of it
    g.add(boxMesh(39 * u, T * u, 31 * u, pcb, 0, (HEAD + T / 2) * u, 0));
    [-12.7, 12.7].forEach((z) => {
      g.add(boxMesh(20.3 * u, 2.5 * u, 2.5 * u, black, 0, (HEAD - 1.25) * u, z * u));     // header strip
      for (let k = 0; k < 8; k++)                                                          // pins down into the breadboard
        g.add(boxMesh(0.64 * u, 6 * u, 0.64 * u, gold, (-8.89 + k * 2.54) * u, -2 * u, z * u));
    });
    g.add(boxMesh(18 * u, 3.2 * u, 25.5 * u, shield, 6 * u, (HEAD + T + 1.6) * u, 0));      // ESP32 module can
    g.add(boxMesh(7.4 * u, 3.2 * u, 9 * u, shield, -16.5 * u, (HEAD + T + 1.6) * u, 0));    // USB port
    g.add(boxMesh(5 * u, 1.2 * u, 5 * u, black, -6 * u, (HEAD + T + 0.6) * u, 7 * u));      // small chips
    g.add(boxMesh(3 * u, 1 * u, 2 * u, black, -6 * u, (HEAD + T + 0.5) * u, -7 * u));
    return { group: g, sizeMM: [39, 31, HEAD + T + 3.2] };
  },

  // three panel-mount push switches, 22 mm apart
  switches(u){
    const g = new THREE.Group();
    const body = phys({ color: 0x1c1e22, roughness: 0.4, clearcoat: 0.3 });
    const nut = phys({ color: 0xBFC4C9, metalness: 1, roughness: 0.35 });
    const caps = [0xD8433A, 0xE8B52C, 0x3E9A4C].map((col) => phys({ color: col, roughness: 0.35, clearcoat: 0.6 }));
    const cyl = (r, h, mat, x, y) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r * u, r * u, h * u, 32), mat); m.position.set(x * u, y * u, 0); return m; };
    [-22, 0, 22].forEach((x, i) => {
      g.add(cyl(8, 1.2, nut, x, 0.6));
      g.add(cyl(6.5, 4, body, x, 3.2));
      g.add(cyl(5, 3.5, caps[i], x, 6.9));
    });
    return { group: g, sizeMM: [60, 16, 8.6] };
  }
};

// breadboard top: hole grid, power rails and the centre channel
let _bb;
function breadboardTexture(W, D){
  if (_bb) return _bb;
  const PX = 8, w = Math.round(W * PX), h = Math.round(D * PX);
  _bb = canvasTexture(w, h, (g) => {
    g.fillStyle = '#F4F2EA'; g.fillRect(0, 0, w, h);
    const pitch = 2.54 * PX, hole = 1.1 * PX;
    const holeAt = (x, y) => { g.fillStyle = '#3b3d40'; g.fillRect(x - hole / 2, y - hole / 2, hole, hole); };
    const cols = 30, x0 = (w - (cols - 1) * pitch) / 2;
    // terminal strips: 5 rows each side of the channel
    for (let side = 0; side < 2; side++){
      for (let r = 0; r < 5; r++){
        const y = h / 2 + (side ? 1 : -1) * (pitch * 1.5 + r * pitch);
        for (let cI = 0; cI < cols; cI++) holeAt(x0 + cI * pitch, y);
      }
    }
    g.fillStyle = '#E2DFD5'; g.fillRect(0, h / 2 - pitch * 0.6, w, pitch * 1.2);   // centre channel
    // power rails: 2 rows each edge, red / blue lines
    [[pitch * 1.1, '#C8372D', '#2D5BC8'], [h - pitch * 1.1, '#2D5BC8', '#C8372D']].forEach(([y, a, b], k) => {
      for (let r = 0; r < 2; r++) for (let cI = 0; cI < 25; cI++) holeAt(x0 + pitch + cI * pitch * 1.12, y + (k ? -1 : 1) * r * pitch);
      g.fillStyle = a; g.fillRect(x0, (k ? y + pitch * 0.9 : y - pitch * 0.9) - 1.5, w - 2 * x0, 3);
      g.fillStyle = b; g.fillRect(x0, (k ? y - pitch * 1.9 : y + pitch * 1.9) - 1.5, w - 2 * x0, 3);
    });
  }, true);
  return _bb;
}
