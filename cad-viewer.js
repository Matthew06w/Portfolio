/* =========================================================
   CAD VIEWER: the hero "feed" panel.
   Each model is scanned in: the scanline sweeps down, solid
   geometry above it, cyan CAD edges below. Once the scan
   finishes, the detection box locks onto the model's outline.
   Drag to orbit; the tabs switch models; it cycles on its own
   until the visitor picks one.
   Models live in models/ (compressed with gltf-transform + meshopt).
   ========================================================= */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/* ---- TWEAK THESE ---- */
// rot: [x, y, z] in radians, applied before the model is stood on the grid
// project: id in projects.js; adds a "Case study" button that opens that popup
const MODELS = [
  { file: 'models/edubin.glb',    name: 'EDUBin',            tag: 'edubin',     project: 'edubin', rot: [-Math.PI / 2, 0, 0] },
  { file: 'models/verdian01.glb', name: 'VERDIAN-01',        tag: 'verdian-01', rot: [-Math.PI / 2, 0, 0] },
  { file: 'models/daycharge.glb', name: 'DayCharge',         tag: 'daycharge',  project: 'daycharge', rot: [-Math.PI / 2, 0, 0] },
  { file: 'models/algal.glb',     name: 'Algal Carbon Capture', tag: 'algal-cc', project: 'algal-carbon-capture', rot: [-Math.PI / 2, 0, 0] },
  { file: 'models/1dcar.glb',     name: '1D Car',            tag: '1d-car',     rot: [-Math.PI / 2, 0, 0] },
  { file: 'models/knob.glb',      name: 'Knob',              tag: 'knob',       rot: [-Math.PI / 2, 0, 0] },
  { file: 'models/ewaste.glb',    name: 'E-waste Hackathon', tag: 'e-waste',    rot: [-Math.PI / 2, 0, 0] },
];
const REVEAL_MS = 2200;   // how long one scan takes
const HOLD_MS = 7000;     // how long each model stays before the next one
const EDGE_REST = 0.1;    // edge-line opacity on a finished model
const BG = 0x05070a;
const ACCENT = 0x3fd0ff;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = window.matchMedia('(pointer: coarse)').matches;

const feed = document.getElementById('feed');
const screen = document.getElementById('feedScreen');
const canvas = document.getElementById('cadCanvas');
const scanline = document.getElementById('scanline');
const bbox = document.getElementById('bbox');
const bboxLabel = document.getElementById('bboxLabel');
const nameEl = document.getElementById('cadName');
const dimsEl = document.getElementById('cadDims');
const openEl = document.getElementById('cadOpen');
const statusEl = document.getElementById('cadStatus');
const tabsEl = document.getElementById('cadTabs');
const hintEl = document.getElementById('cadHint');

let renderer = null;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' }); }
catch (e) { renderer = null; }   // no WebGL: the fallback photo stays up
if (renderer) init();

function init(){
  feed.classList.add('cad-ready');
  if (hintEl) hintEl.textContent = coarse ? 'onshape · tap a model' : 'onshape · drag to orbit';

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(BG, 1);
  renderer.toneMapping = THREE.NeutralToneMapping;   // keeps the CAD colours' hue
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BG, 6, 14);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environmentIntensity = 0.55;

  const key = new THREE.DirectionalLight(0xffffff, 1.1);
  key.position.set(3, 5, 2);
  const rim = new THREE.DirectionalLight(ACCENT, 0.9);   // cool rim from behind, in the site's accent
  rim.position.set(-4, 2.5, -3);
  scene.add(key, rim);

  // floor grid, faded out by the fog, drawn in both scan passes
  const grid = new THREE.GridHelper(12, 48, 0x1d5266, 0x161e2a);
  grid.material.transparent = true;
  grid.material.opacity = 0.7;
  grid.layers.enableAll();
  scene.add(grid);

  // soft contact shadow so the model sits on the grid
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false, fog: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  scene.add(shadow);

  const edgeMat = new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: EDGE_REST, depthWrite: false });

  const camera = new THREE.PerspectiveCamera(30, 4 / 3, 0.01, 100);
  const DEFAULT_DIR = new THREE.Vector3(1, 0.62, 1.15).normalize();

  const controls = new OrbitControls(camera, canvas);
  controls.enableZoom = false;   // keep the page wheel-scrollable
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.7;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;   // never dip under the floor
  controls.autoRotate = !reduceMotion;
  controls.autoRotateSpeed = 1.1;
  if (coarse){ controls.enabled = false; canvas.style.touchAction = 'pan-y'; }   // let phones scroll past

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  /* ---- loading ---- */
  const cache = [];
  function load(i, onProgress){
    if (!cache[i]){
      cache[i] = new Promise(function(resolve, reject){
        loader.load(MODELS[i].file, function(gltf){ resolve(build(gltf, MODELS[i])); }, onProgress, reject);
      });
      cache[i].catch(function(){ cache[i] = null; });   // so a retry can try again
    }
    return cache[i];
  }

  function build(gltf, m){
    const model = gltf.scene;
    model.rotation.set(m.rot[0], m.rot[1], m.rot[2]);
    const wrap = new THREE.Group();
    wrap.add(model);
    wrap.updateMatrixWorld(true);

    // real-world size, before scaling (Onshape exports metres)
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const mm = [size.x, size.y, size.z].map(function(v){ return Math.round(v * 1000); });

    // scale so the longest side is 2 units, centred, standing on the grid
    const s = 2 / Math.max(size.x, size.y, size.z);
    model.scale.multiplyScalar(s);
    model.position.set(-center.x * s, -box.min.y * s, -center.z * s);
    wrap.updateMatrixWorld(true);

    const mats = new Map();
    const samples = [];
    const tmp = new THREE.Vector3();
    let verts = 0;
    model.traverse(function(o){ if (o.isMesh) verts += o.geometry.attributes.position.count; });
    const stride = Math.max(1, Math.floor(verts / 1500));

    model.traverse(function(o){
      if (!o.isMesh) return;
      const src = o.material;
      if (!mats.has(src)){
        mats.set(src, new THREE.MeshStandardMaterial({
          // Onshape writes its appearance colours as sRGB, so read them that way
          color: src.color ? new THREE.Color().setRGB(src.color.r, src.color.g, src.color.b, THREE.SRGBColorSpace) : new THREE.Color(0xcccccc),
          roughness: 0.45, metalness: 0.1,
          side: src.side,
          transparent: src.transparent, opacity: src.opacity,
          polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1   // let edge lines sit on top
        }));
      }
      o.material = mats.get(src);

      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 30), edgeMat);
      edges.layers.set(1);
      edges.raycast = function(){};
      o.add(edges);

      // a spread of surface points, projected each frame for a tight detection box
      const pos = o.geometry.attributes.position;
      for (let k = 0; k < pos.count; k += stride){
        samples.push(tmp.fromBufferAttribute(pos, k).applyMatrix4(o.matrixWorld).clone());
      }
    });

    const nsize = size.clone().multiplyScalar(s);
    return { m: m, group: wrap, nsize: nsize, mm: mm, samples: samples };
  }

  /* ---- showing a model ---- */
  let current = -1;     // index on screen
  let wanted = -1;      // index most recently asked for
  let entry = null;
  let revealing = false, revealT0 = 0;
  let autoplay = !reduceMotion;
  let held = 0;
  let hover = false, dragging = false, dragTimer = 0;

  const tabs = MODELS.map(function(m, i){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'model-tab';
    b.textContent = m.name;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function(){
      autoplay = false;           // the visitor picked one: stop cycling
      setProgress(0);
      select(i);
    });
    tabsEl.appendChild(b);
    return b;
  });

  function setProgress(p){
    tabs.forEach(function(t, i){ t.style.setProperty('--p', i === wanted && autoplay ? p.toFixed(3) : 0); });
  }

  function select(i){
    if (i === wanted && entry && current === i) return;
    wanted = i;
    held = 0;
    tabs.forEach(function(t, j){ t.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
    const m = MODELS[i];
    let loaded = false;
    setTimeout(function(){ if (!loaded && wanted === i) status('loading ' + fileName(m)); }, 120);
    load(i, function(e){
      if (wanted === i && e.lengthComputable) status('loading ' + fileName(m) + ' · ' + Math.round(e.loaded / e.total * 100) + '%');
    }).then(function(en){
      loaded = true;
      if (wanted !== i) return;
      status('');
      show(i, en);
    }, function(){
      loaded = true;
      if (wanted !== i) return;
      status('Couldn’t load ' + fileName(m) + '.', true);
    });
  }

  function show(i, en){
    const first = !entry;
    if (entry) scene.remove(entry.group);
    entry = en;
    current = i;
    scene.add(en.group);
    shadow.scale.set(Math.max(en.nsize.x, 0.4) * 1.6, Math.max(en.nsize.z, 0.4) * 1.6, 1);
    fit(!first);   // keep the visitor's viewing angle between models

    const m = en.m;
    nameEl.textContent = m.name;
    dimsEl.textContent = en.mm.join(' × ') + ' mm';
    if (m.project){ openEl.hidden = false; openEl.setAttribute('data-open', m.project); openEl.setAttribute('aria-label', 'Open the ' + m.name + ' case study'); }
    else { openEl.hidden = true; openEl.removeAttribute('data-open'); }
    canvas.setAttribute('aria-label', '3D model of ' + m.name + ', ' + en.mm.join(' by ') + ' millimetres');
    bboxLabel.textContent = m.tag + ' · 0.' + conf();

    bbox.classList.remove('on');
    boxCur = null;
    if (reduceMotion){ revealing = false; bbox.classList.add('on'); }
    else { revealing = true; revealT0 = performance.now(); scanline.classList.add('driven'); }
    // fetch the rest quietly once the first one is up
    MODELS.forEach(function(_, j){ if (j !== i) setTimeout(function(){ load(j).catch(function(){}); }, 600 + j * 400); });
  }

  function fit(keepDir){
    if (!entry) return;
    const size = entry.nsize;
    const target = new THREE.Vector3(0, size.y * 0.42, 0);   // sit a little high, clear of the name readout
    const R = size.length() / 2;
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const dist = R / Math.sin(Math.min(vfov, hfov) / 2) * 1.08;
    const dir = keepDir ? camera.position.clone().sub(controls.target).normalize() : DEFAULT_DIR.clone();
    if (!isFinite(dir.x) || dir.lengthSq() < 0.5) dir.copy(DEFAULT_DIR);
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.near = dist / 50;
    camera.far = dist * 10;
    camera.updateProjectionMatrix();
    scene.fog.near = dist + R * 0.4;
    scene.fog.far = dist + R * 3.2;
    controls.update();
  }

  function status(text, isError){
    statusEl.hidden = !text;
    statusEl.classList.toggle('error', !!isError);
    statusEl.textContent = text;
    if (isError){
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'cad-retry';
      retry.textContent = 'Try again';
      retry.addEventListener('click', function(){ const i = wanted; wanted = -1; select(i); });
      statusEl.appendChild(document.createTextNode(' '));
      statusEl.appendChild(retry);
    }
  }

  function fileName(m){ return m.file.split('/').pop(); }
  function conf(){ return 93 + Math.floor(Math.random() * 7); }

  /* ---- detection box: tight 2D bounds of the projected sample points ---- */
  let boxCur = null;
  const pv = new THREE.Vector3();
  function trackBox(w, h){
    if (!entry || !bbox.classList.contains('on')) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const pts = entry.samples;
    for (let k = 0; k < pts.length; k++){
      pv.copy(pts[k]).project(camera);
      const x = (pv.x + 1) / 2 * w, y = (1 - pv.y) / 2 * h;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const pad = 8;
    const t = {
      x: Math.max(4, x0 - pad), y: Math.max(30, y0 - pad),   // leave room for the label
      r: Math.min(w - 4, x1 + pad), b: Math.min(h - 4, y1 + pad)
    };
    if (!boxCur) boxCur = t;
    else for (const k in t) boxCur[k] += (t[k] - boxCur[k]) * 0.25;
    bbox.style.transform = 'translate(' + boxCur.x.toFixed(1) + 'px,' + boxCur.y.toFixed(1) + 'px)';
    bbox.style.width = Math.max(0, boxCur.r - boxCur.x).toFixed(1) + 'px';
    bbox.style.height = Math.max(0, boxCur.b - boxCur.y).toFixed(1) + 'px';
  }
  setInterval(function(){
    if (entry && running && bbox.classList.contains('on')) bboxLabel.textContent = entry.m.tag + ' · 0.' + conf();
  }, 1100);

  /* ---- render: two scissored passes while scanning ---- */
  function render(now){
    const w = screen.clientWidth, h = screen.clientHeight;
    let p = 1;
    if (revealing){
      p = Math.min(1, (now - revealT0) / REVEAL_MS);
      p = 0.5 - Math.cos(p * Math.PI) / 2;   // even sweep: slow in, slow out
    }
    if (revealing && p < 1){
      const line = p * h;
      scanline.style.transform = 'translateY(' + line.toFixed(1) + 'px)';
      renderer.setScissorTest(true);
      // above the line: the finished, shaded model
      if (line >= 1){
        renderer.setScissor(0, h - line, w, line);
        camera.layers.set(0); camera.layers.enable(1);
        edgeMat.opacity = EDGE_REST;
        renderer.render(scene, camera);
      }
      // below the line: edges only, the part still to be scanned
      renderer.setScissor(0, 0, w, Math.max(0, h - line));
      camera.layers.set(1);
      edgeMat.opacity = 0.75;
      renderer.render(scene, camera);
      renderer.setScissorTest(false);
    } else {
      if (revealing){
        revealing = false;
        scanline.classList.remove('driven');
        scanline.style.transform = '';
        bbox.classList.add('on');
      }
      camera.layers.set(0); camera.layers.enable(1);
      edgeMat.opacity = EDGE_REST;
      renderer.render(scene, camera);
    }
    trackBox(w, h);
  }

  /* ---- loop: only while the panel is on screen and the tab is visible ---- */
  let running = false, raf = 0, last = 0, onScreen = true;
  function loop(now){
    raf = requestAnimationFrame(loop);
    const dt = last ? Math.min(100, now - last) : 16;
    last = now;
    controls.update(dt / 1000);
    render(now);
    if (autoplay && entry && current === wanted && !revealing && !hover && !dragging){
      held += dt;
      setProgress(Math.min(1, held / HOLD_MS));
      if (held >= HOLD_MS) select((current + 1) % MODELS.length);
    }
  }
  function sync(){
    const should = onScreen && !document.hidden;
    if (should && !running){ running = true; last = 0; raf = requestAnimationFrame(loop); }
    else if (!should && running){ running = false; cancelAnimationFrame(raf); }
  }
  if ('IntersectionObserver' in window){
    new IntersectionObserver(function(en){ onScreen = en[0].isIntersecting; sync(); }).observe(screen);
  }
  document.addEventListener('visibilitychange', sync);

  /* ---- interaction ---- */
  screen.addEventListener('pointerenter', function(e){ if (e.pointerType === 'mouse') hover = true; });
  screen.addEventListener('pointerleave', function(){ hover = false; });
  controls.addEventListener('start', function(){
    dragging = true;
    controls.autoRotate = false;
    clearTimeout(dragTimer);
    canvas.classList.add('grabbing');
  });
  controls.addEventListener('end', function(){
    dragging = false;
    canvas.classList.remove('grabbing');
    dragTimer = setTimeout(function(){ controls.autoRotate = !reduceMotion; }, 1800);
  });

  function resize(){
    const w = screen.clientWidth, h = screen.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fit(true);
  }
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(screen);
  else window.addEventListener('resize', resize);
  resize();

  select(0);
  sync();
}

// radial falloff used for the contact shadow
function radialTexture(){
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.35)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
