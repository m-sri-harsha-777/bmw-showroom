import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import './style.css';

// =====================================================================
//  0. YOUR CARS: everything about the lineup starts from this list
//  turn: if a car faces the wrong way, try Math.PI (180°), Math.PI / 2 or -Math.PI / 2
// =====================================================================
// bytes = the size of the model file. It moves the loading bar when the server doesn't report a size.
// fit = saved [scale, x, y, z]. If you swap in a different model file, delete its fit and bytes.
// Prices are INDICATIVE placeholders. Check bmw.in before publishing!
const WHITE = ['Alpine White', '#f2f2f2'];
const CARS = [
  { file: '/models/m4.glb', bytes: 2124652, fit: [100.13665, 0, 0.00994, -0.00154], name: 'BMW M4 Competition', type: 'COUPÉ', year: 2025, price: '₹ 1.53 Crore',  m: true,
    turn: 0, paintMatch: /car_body1|car_hood1|car_bodykit1/i,
    colours: [WHITE, ['Isle of Man Green', '#0f5a3c'], ['São Paulo Yellow', '#f2c200'], ['Portimao Blue', '#1f5fbf'], ['Black Sapphire', '#121418']] },
  { file: '/models/m8.glb', bytes: 2460308, fit: [98.62632, 0, 0.00754, 0.00117], name: 'BMW M8 Competition', type: 'COUPÉ', year: 2020, price: '₹ 2.44 Crore',  m: true,
    turn: 0,
    colours: [WHITE, ['Marina Bay Blue', '#1e3f8a'], ['Motegi Red', '#8a1020'], ['Brands Hatch Grey', '#3a3f46'], ['Black Sapphire', '#121418']] },
  { file: '/models/i8.glb', bytes: 371832, fit: [0.95993, 0.00008, 0.70189, -0.0389], name: 'BMW i8', type: 'PLUG-IN HYBRID', year: 2020, price: '₹ 2.62 Crore',
    turn: 0,
    colours: [WHITE, ['E-Copper', '#8a4b2a'], ['Sophisto Grey', '#4a4e55'], ['Portimao Blue', '#1f5fbf'], ['Black Sapphire', '#121418']] },
  { file: '/models/x5m.glb', bytes: 577640, fit: [90.28654, 0, 0.26369, 0.07759], name: 'BMW X5 M', type: 'SPORTS ACTIVITY VEHICLE', year: 2024, price: '₹ 2.10 Crore',  m: true,
    turn: 0,
    colours: [WHITE, ['Marina Bay Blue', '#1d4fa8'], ['Toronto Red', '#9c1520'], ['Manhattan Green', '#4c5a3e'], ['Black Sapphire', '#121418']] },
  { file: '/models/xm.glb', bytes: 3635060, fit: [0.23976, 0.01467, -0.23975, -0.09672], name: 'BMW XM', type: 'PLUG-IN HYBRID SAV', year: 2024, price: '₹ 2.60 Crore',  m: true,
    turn: Math.PI / 2,
    colours: [WHITE, ['Cape York Green', '#2f4a3a'], ['Toronto Red', '#9c1520'], ['Frozen Grey', '#7d8288'], ['Black Sapphire', '#121418']] },
];
// When each car drives in: [start second, parked second]. The hero (index 0) is already there.
const ARRIVE = [null, [6.6, 9.0], [6.6, 9.0], [8.6, 11.0], [8.6, 11.0]];

// ---------- helpers ----------
const seg = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const lerp = (a, b, x) => a + (b - a) * x;
const now = () => performance.now() / 1000;
const isNarrow = () => window.innerWidth < 800; // phone-sized screen?

const titleEl = document.getElementById('title');
const headerEl = document.getElementById('header');

// ---------- 1. RENDERER ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.8;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

// ---------- 2. SCENE ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color('black');
scene.fog = new THREE.Fog('black', 25, 60); // pushed further back so the whole lineup is visible

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0;

// ---------- 3. CAMERA ----------
const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 150);

// ---------- 4. GLOSSY FLOOR ----------
const mirror = new Reflector(new THREE.PlaneGeometry(150, 150), {
  textureWidth: 512, textureHeight: 288, color: 0x505050,
});
mirror.rotation.x = -Math.PI / 2;
scene.add(mirror);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(150, 150),
  new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.4, metalness: 0.3, transparent: true, opacity: 0.9 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = 0.003;
scene.add(floor);

// ---------- 5. THE CURVE: 5 parking spots, each with a white base + a spotlight ----------
// The spots sit on part of a big circle whose centre is in front of the cars (near you),
// so the row bends around the viewer.
const CURVE_CENTRE = new THREE.Vector3(0, 0, 16);
const CURVE_RADIUS = 16;
const SLOT_ANGLES = [0, -22, 22, -44, 44].map((deg) => THREE.MathUtils.degToRad(deg));
const BASE_HEIGHT = 0.08;
const baseMaterial = new THREE.MeshStandardMaterial({ color: '#d6d6d6', roughness: 0.6, metalness: 0 });

const slots = SLOT_ANGLES.map((angle) => {
  // sin → how far left/right, cos → how far forward/back
  const pos = new THREE.Vector3(
    CURVE_CENTRE.x + CURVE_RADIUS * Math.sin(angle),
    0,
    CURVE_CENTRE.z - CURVE_RADIUS * Math.cos(angle)
  );
  // Which way the car should face: towards the centre of the curve (towards you)
  const heading = Math.atan2(CURVE_CENTRE.x - pos.x, CURVE_CENTRE.z - pos.z);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.9, BASE_HEIGHT, 96), baseMaterial);
  base.position.set(pos.x, BASE_HEIGHT / 2, pos.z);
  base.receiveShadow = true;
  scene.add(base);

  const spot = new THREE.SpotLight('white', 0, 16, 0.55, 0.6, 1.2);
  spot.position.set(pos.x, 7, pos.z + 0.5);
  spot.target.position.copy(pos);
  scene.add(spot, spot.target);

  return { pos, heading, spot, base };
});

// One big light from above makes the shadows for ALL cars (cheaper than 5 shadow lights)
const sun = new THREE.DirectionalLight('white', 0);
sun.position.set(2, 12, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 40 });
sun.shadow.bias = -0.0005;
scene.add(sun);


// ---------- 6. LOAD ALL THE CARS ----------
const HEADLIGHT_WORDS = /(^|_)hl(_|$)|headl|lamp|drl|angel|emissive/i;
const headlights = []; // the hero's headlight materials
const cars = [];       // filled in as models finish loading
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder); // the car files are compressed, this unpacks them

// Make any model the same size, centred, standing on its tyres, facing +z
function prepareModel(model, info) {
  model.rotation.y = info.turn;
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  model.scale.multiplyScalar(4.8 / Math.max(size.x, size.z));
  box.setFromObject(model);
  const centre = box.getCenter(new THREE.Vector3());
  model.position.x -= centre.x;
  model.position.z -= centre.z;

  const paintMatch = info.paintMatch || /paint/i;
  const paints = [];
  const tyreBox = new THREE.Box3();
  model.traverse((part) => {
    if (!part.isMesh) return;
    part.castShadow = true;
    if (/tyre|tire/i.test(part.material.name)) tyreBox.expandByObject(part);
    if (paintMatch.test(part.material.name)) {
      part.material = part.material.clone();
      part.material.color.set(info.colours[0][1]); // starting colour
      paints.push(part.material);
    }
  });
  model.position.y -= tyreBox.isEmpty() ? box.min.y : tyreBox.min.y;

  // A saved size and position wins over the automatic one above
  if (info.fit) {
    const [scale, x, y, z] = info.fit;
    model.scale.setScalar(scale);
    model.position.set(x, y, z);
  }

  const car = new THREE.Group();
  car.add(model);
  car.userData.paints = paints; // the colour buttons will change these
  console.log(info.name, '→ paint parts found:', paints.length);
  return car;
}

function findHeadlights(car) {
  car.traverse((part) => {
    if (!part.isMesh) return;
    if (HEADLIGHT_WORDS.test(part.name) || HEADLIGHT_WORDS.test(part.material.name)) {
      part.material = part.material.clone();
      part.material.emissive = new THREE.Color('#d8ecff');
      part.material.emissiveIntensity = 0;
      headlights.push(part.material);
    }
  });
  console.log('Hero headlight parts found:', headlights.length);
}

// Loading screen: each car reports its own progress (0 → 1), we show the average
const loaderEl = document.getElementById('loader');
const progress = CARS.map(() => 0);
function setProgress(i, p) {
  progress[i] = p;
  const avg = progress.reduce((a, b) => a + b, 0) / progress.length;
  document.getElementById('loaderBar').style.width = `${avg * 100}%`;
  document.getElementById('loaderPct').textContent = `${Math.round(avg * 100)}%`;
}

// Load all 5 at the same time. Promise.all waits until every one has finished (or failed).
Promise.all(
  CARS.map((info, i) =>
    loader.loadAsync(info.file, (e) => setProgress(i, Math.min(1, e.loaded / (e.total || info.bytes))))
      .then((gltf) => {
        setProgress(i, 1);
        const car = prepareModel(gltf.scene, info);
        if (i === 0) findHeadlights(car);
        scene.add(car);
        car.visible = !ARRIVE[i]; // only the hero (no arrival time) is visible at the star
        // A name label (HTML) for this car
        const label = document.createElement('div');
        label.className = 'lbl';
        label.textContent = info.name.toUpperCase();
        document.getElementById('labels').appendChild(label);

        // Tag every part of the model with this car's number, so a click on ANY part tells us which car it was
        car.traverse((part) => (part.userData.carIndex = i));

        cars[i] = { car, slot: slots[i], arrive: ARRIVE[i], label };
        console.log('Loaded', info.name);
      })
    .catch((err) => { setProgress(i, 1); console.warn(`Could not load ${info.file}, skipping it.`, err); })
  )
).then(async () => {
  // WARM-UP: prepare every car on the graphics card NOW, while the loading screen still hides everything,
  // so nothing has to be prepared in the middle of the animation.
  cars.forEach((c) => c && (c.car.visible = true));       // 1) show all cars (hidden ones get skipped)

  // 2) compile all the shader programs. The cars are drawn into the composer's buffer, not straight to the
  //    screen, so compile for that buffer. Otherwise every program gets built twice.
  renderer.setRenderTarget(composer.readBuffer);
  const compiling = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  await compiling;

  scene.traverse((obj) => {                               // 3) upload every texture to graphics memory
    if (!obj.isMesh) return;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    materials.forEach((m) => {
      Object.values(m).forEach((value) => { if (value && value.isTexture) renderer.initTexture(value); });
    });
  });

  composer.render();                                      // 4) draw one frame (nobody sees it)
  cars.forEach((c, i) => c && (c.car.visible = !ARRIVE[i])); // 5) hide the arriving cars again

  loaderEl.classList.add('done');                         // now fade out the loading screen…
  setTimeout(() => (introStart = now()), 800);            // …and start the intro
});

// Put every car where it should be at time t
function placeCars(t) {
  cars.forEach((c) => {
    if (!c) return; // this car failed to load
    const { car, slot, arrive } = c;

    if (!arrive) { // the hero is already parked
      car.position.set(slot.pos.x, BASE_HEIGHT, slot.pos.z);
      car.rotation.y = slot.heading;
      return;
    }

    const [a, b] = arrive;
    const x = seg(t, a, b);   // 0 = not started, 1 = parked
    car.visible = t > a;

    // Drive from far behind (in the dark) to the parking spot
    const start = new THREE.Vector3(slot.pos.x * 0.35, 0, -24);
    car.position.lerpVectors(start, slot.pos, easeOut(x));
    car.position.y = BASE_HEIGHT * seg(x, 0.85, 1); // roll up onto the base at the very end

    // Face the direction of travel, then turn to face you while parking
    const travelHeading = Math.atan2(slot.pos.x - start.x, slot.pos.z - start.z);
    car.rotation.y = lerp(travelHeading, slot.heading, easeInOut(seg(x, 0.55, 1)));
  });
}

// ---------- 7. BLOOM ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
//composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.25, 0.3, 1.2));
// Bloom with a very HIGH threshold: only things brighter than 2.5 glow, which means just the headlights
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0, 0.4, 2.5);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------- 8. MOUSE CONTROLS (after the intro) ----------
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = 1.45;
controls.minDistance = 3;
controls.maxDistance = 45;
controls.enabled = false;

// ---------- 9. THE INTRO TIMELINE ----------
let introStart = null;
const INTRO_END = 11.2;

const closeUp = { pos: new THREE.Vector3(0, 0.7, 4.3), look: new THREE.Vector3(0, 0.6, 2.4) };
const closeUp2 = { pos: new THREE.Vector3(0, 0.72, 3.9), look: new THREE.Vector3(0, 0.6, 2.4) };
const reveal = { pos: new THREE.Vector3(0, 1.45, 9.2), look: new THREE.Vector3(0, 0.9, 0) };
function wideShot() {
  // How wide the camera can see, compared with a normal 16:9 laptop screen
  const needed = Math.tan(THREE.MathUtils.degToRad(19)) * 1.78;
  const have = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
  const extra = Math.max(1, needed / have); // narrower view → step further back
  return { pos: new THREE.Vector3(0, 6 + 3 * (extra - 1), 3 + 27 * extra), look: new THREE.Vector3(0, 1, 3) };
}
const lookPoint = new THREE.Vector3();
let titleScale = 1;

function intro(t) {
  // a) Hero headlights
  let flicker = 1;
  if (t < 0.4) flicker = 0;
  else if (t < 0.55) flicker = 1;
  else if (t < 0.7) flicker = 0.15;
  const glow = flicker * lerp(0.2, 1, easeInOut(seg(t, 0.7, 1.8)));
    // Headlights: full brightness in the dark opening, then fade OFF while the camera reveals the car (4.5–6.5 s)
  const headOn = lerp(6, 0, easeInOut(seg(t, 4.5, 6.5)));
  headlights.forEach((m) => (m.emissiveIntensity = glow * headOn));
  bloom.strength = glow * 0.9 * (1 - seg(t, 5, 7));              // glow, fading away once the showroom lights are up
  bloom.enabled = bloom.strength > 0.01;                         // switched off completely after that (saves work)

  // b) Lights: showroom fades in; each spotlight switches on as its car arrives
  const lightsUp = easeInOut(seg(t, 3, 6));
  scene.environmentIntensity = lightsUp * 0.35;
  sun.intensity = lightsUp * 1.2;
  slots.forEach((slot, i) => {
    const on = ARRIVE[i] ? easeOut(seg(t, ARRIVE[i][0] + 1.4, ARRIVE[i][1] + 0.4)) : lightsUp;
    slot.spot.intensity = on * 18;
  });

  // c) Cars
  placeCars(t);

  // d) Camera: close-up → reveal the M4 → wide shot of the whole curve
  const wide = wideShot();
  if (t < 3) {
    camera.position.lerpVectors(closeUp.pos, closeUp2.pos, easeInOut(seg(t, 0, 3)));
    lookPoint.copy(closeUp.look);
  } else if (t < 6.5) {
    const x = easeInOut(seg(t, 3, 6.5));
    camera.position.lerpVectors(closeUp2.pos, reveal.pos, x);
    lookPoint.lerpVectors(closeUp2.look, reveal.look, x);
  } else {
    const x = easeInOut(seg(t, 6.5, INTRO_END));
    camera.position.lerpVectors(reveal.pos, wide.pos, x);
    lookPoint.lerpVectors(reveal.look, wide.look, x);
  }
  camera.lookAt(lookPoint);

  // e) Title + header
  const titleIn = easeOut(seg(t, 4.2, 5.8));
  titleEl.style.opacity = titleIn;
  titleEl.style.filter = `blur(${(1 - titleIn) * 10}px)`;
  titleScale = lerp(1, 0.75, easeInOut(seg(t, 6.5, INTRO_END))); // shrink a little for the wide shot
  headerEl.style.opacity = seg(t, 5, 6.5);
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    controls.enabled = false;
    lineupReady = false;
    introFinished = false;
    selected = -1;
    hintEl.style.opacity = 0;
    backBtn.classList.remove('show');
    panelEl.classList.remove('show');
    viewShift = 0;
    cars.forEach((c) => c && (c.away = 0));
    introStart = now();
  }
});

// ---------- 10. TITLE FOLLOWS THE 3D SCENE ----------
const titleAnchor = new THREE.Vector3(0, 2.4, 0);
titleEl.style.transformOrigin = '50% 100%'; // shrink towards its bottom centre
function placeTitle() {
  const p = titleAnchor.clone().project(camera);
  const x = ((p.x + 1) / 2) * window.innerWidth;
  const y = ((1 - p.y) / 2) * window.innerHeight;
  titleEl.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%) scale(${titleScale})`;
}

// ---------- 12. HOVER & CLICK ----------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2(-10, -10); // off-screen until the mouse moves
let hovered = -1;          // number of the car under the mouse (-1 = none)
let selected = -1;         // number of the clicked car (-1 = none)
let lineupReady = false;   // true once the intro has finished
const hintEl = document.getElementById('hint');

// Blue ring on the floor around the hovered/selected car
const ring = new THREE.Mesh(
  new THREE.RingGeometry(3.0, 3.1, 96),
  new THREE.MeshBasicMaterial({ color: '#4f8dff', transparent: true, opacity: 0 })
);
ring.rotation.x = -Math.PI / 2;
ring.position.y = 0.01;
scene.add(ring);

// Mouse position in "-1 to 1" units, which the raycaster needs
window.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
});

// Click vs drag: remember where the mouse went DOWN, compare with where it was released
let downX = 0, downY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY; });
renderer.domElement.addEventListener('click', (e) => {
  const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
  if (moved > 5) return; // the mouse moved more than 5px → it was a drag (rotating the view)
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  if (lineupReady) updateHover();
  if (lineupReady && hovered >= 0) selectCar(hovered);
});

function selectCar(i) {
  console.log('Selected:', CARS[i].name);
  focusCar(i);
}

// Shoot an invisible ray from the camera through the mouse, and see which car it hits first
function updateHover() {
  raycaster.setFromCamera(pointer, camera);
  const carObjects = cars.filter(Boolean).map((c) => c.car);
  const hit = raycaster.intersectObjects(carObjects, true)[0];
  hovered = hit ? hit.object.userData.carIndex : -1;
  document.body.style.cursor = hovered >= 0 ? 'pointer' : 'default';
}

// Spotlights + ring react to hover/selection (smoothly, a little each frame)
function updateHighlights() {
  slots.forEach((slot, i) => {
    let target = 18;                                     // normal
    if (selected >= 0) target = i === selected ? 26 : 4; // spotlight on the chosen car, others dark
    else if (i === hovered || i === menuHover) target = 24;              // hover
    slot.spot.intensity += (target - slot.spot.intensity) * 0.1;
  });
  const ringCar = selected >= 0 ? selected : (hovered >= 0 ? hovered : menuHover);
  if (ringCar >= 0) ring.position.set(slots[ringCar].pos.x, 0.01, slots[ringCar].pos.z);
  const ringTarget = ringCar >= 0 ? 0.9 : 0;
  ring.material.opacity += (ringTarget - ring.material.opacity) * 0.15;
}

// Put each name just in front of its base
function updateLabels() {
  cars.forEach((c, i) => {
    if (!c) return;
    const front = new THREE.Vector3(Math.sin(c.slot.heading), 0, Math.cos(c.slot.heading)); // direction the car faces
    const p = c.slot.pos.clone().addScaledVector(front, 3.1).project(camera);
    const x = ((p.x + 1) / 2) * window.innerWidth;
    const y = ((1 - p.y) / 2) * window.innerHeight;
    c.label.style.transform = `translate(${x}px, ${y}px) translate(-50%, 8px)`;
    c.label.style.opacity = lineupReady ? (i === hovered || i === selected ? 1 : 0.6) : 0;
    c.label.style.opacity = lineupReady ? ((i === hovered || i === menuHover) || i === selected ? 1 : 0.6) : 0;
    c.label.classList.toggle('hot', i === hovered || i === menuHover);
  });
}

// ---------- 13. TWEENS: "animate this over N seconds" ----------
const tweens = [];
function tween(duration, onUpdate) {
  // A Promise lets us "await" the animation, i.e. wait until it finishes before the next step
  return new Promise((resolve) => tweens.push({ start: now(), duration, onUpdate, resolve }));
}
function updateTweens() {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    const x = Math.min(1, (now() - tw.start) / tw.duration); // 0 → 1
    tw.onUpdate(easeInOut(x));
    if (x >= 1) { tweens.splice(i, 1); tw.resolve(); }      // finished → remove it, tell "await"
  }
}

// ---------- 14. FOCUS ON ONE CAR ----------
const backBtn = document.getElementById('back');
const PHI_START = Math.PI * 0.3;  // start at the car's front-right
const SPIN = Math.PI * 2;       // 270 degrees
let introFinished = false;

// A camera position on a circle around car i. phi = angle around the car.
function orbitPose(i, phi) {
  const { pos, heading } = cars[i].slot;
  const r =isNarrow() ?9: 6.5; // distance from the car
  return {
    pos: new THREE.Vector3(pos.x + r * Math.sin(heading + phi), 1.6, pos.z + r * Math.cos(heading + phi)),
    look: new THREE.Vector3(pos.x, 0.7, pos.z),
  };
}

async function focusCar(i) {
  lineupReady = false;            // stop hover/click while we move
  selected = i;
  hovered = -1;
  hintEl.style.opacity = 0;
  document.body.style.cursor = 'default';
  controls.enabled = false;

  const fromPos = camera.position.clone();
  const fromLook = controls.target.clone();
  const start = orbitPose(i, PHI_START);
  fillPanel(i);

  // These two run at the same time as the camera move (no "await")
  tween(1.8, (x) => cars.forEach((c, k) => { if (c && k !== i) c.away = x; })); // others slide away
  tween(0.6, (x) => (titleEl.style.opacity = 1 - x));                            // title fades out

  // 1) Fly to the car (wait until it's done)
  await tween(2.0, (x) => {
    camera.position.lerpVectors(fromPos, start.pos, x);
    camera.position.y += Math.sin(x * Math.PI) * 1.2; // a little arc upwards while flying
    lookPoint.lerpVectors(fromLook, start.look, x);
    camera.lookAt(lookPoint);
    viewShift = Math.max(0, x * 2 - 1);               // 2nd half of the flight: slide the car left
  });
  panelEl.classList.add('show');                      // the spec panel slides in

  // 2) Circle a full 360° around the car, right to left
  await tween(9.0, (x) => {
    const p = orbitPose(i, PHI_START - x * SPIN);
    camera.position.copy(p.pos);
    camera.lookAt(p.look);
  });

  // 3) Hand control back to the mouse, show the back button
  controls.target.copy(start.look);
  controls.enabled = true;
  backBtn.classList.add('show');
}
 
async function goBack() {
  if (selected < 0 || !backBtn.classList.contains('show')) return; // only from the focused view
  backBtn.classList.remove('show');
  panelEl.classList.remove('show');
  controls.enabled = false;
  const i = selected;
  const fromPos = camera.position.clone();
  const fromLook = controls.target.clone();
  const wide = wideShot();

  tween(1.8, (x) => cars.forEach((c, k) => { if (c && k !== i) c.away = 1 - x; })); // others come back
  await tween(2.0, (x) => {
    camera.position.lerpVectors(fromPos, wide.pos, x);
    lookPoint.lerpVectors(fromLook, wide.look, x);
    camera.lookAt(lookPoint);
    titleEl.style.opacity = x;
    viewShift = 1 - x;
  });

  selected = -1;
  controls.target.copy(wide.look);
  controls.enabled = true;
  lineupReady = true;
  hintEl.style.opacity = 0.8;
}
backBtn.addEventListener('click', goBack);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') goBack(); });

// Push the non-selected cars back into the dark (away goes 0 → 1)
function applyAway() {
  cars.forEach((c) => {
    if (!c) return;
    const outwards = c.slot.pos.clone().sub(CURVE_CENTRE).setY(0).normalize(); // away from the viewer
    c.car.position.copy(c.slot.pos).addScaledVector(outwards, 12 * (c.away || 0));
    c.car.position.y = BASE_HEIGHT;            // lift the car onto its base
    c.slot.base.position.x = c.car.position.x; // the base travels with its car
    c.slot.base.position.z = c.car.position.z;
  });
}

// ---------- 15. SPEC PANEL ----------
const panelEl = document.getElementById('panel');
let viewShift = 0; // 0 = car in the centre, 1 = car moved left to make room for the panel

function fillPanel(i) {
  const info = CARS[i];
  document.getElementById('pType').textContent = info.type;
  document.getElementById('pName').textContent = info.name;
  document.getElementById('pYear').textContent = `MODEL YEAR ${info.year}`;
  document.getElementById('pPrice').textContent = info.price;

  // Build one round button per colour, straight from the data
  const box = document.getElementById('swatches');
  box.innerHTML = '';
  info.colours.forEach(([colourName, hex], k) => {
    const b = document.createElement('button');
    b.style.background = hex;
    b.title = colourName;                       // shows the name when you hover
    b.addEventListener('click', () => chooseColour(i, k));
    box.appendChild(b);
  });
  markColour(i);
}

// Put the white ring around the chosen swatch and show its name
function markColour(i) {
  const k = cars[i].colourIndex || 0;
  [...document.getElementById('swatches').children].forEach((b, n) => b.classList.toggle('on', n === k));
  document.getElementById('cName').textContent = CARS[i].colours[k][0];
}

// Smoothly repaint car i with colour number k
function chooseColour(i, k) {
  const c = cars[i];
  const paints = c.car.userData.paints;
  if (!paints.length) { console.warn(CARS[i].name, 'has no paint parts. Send me its material names.'); return; }
  const from = paints.map((m) => m.color.clone());
  const to = new THREE.Color(CARS[i].colours[k][1]);
  c.colourIndex = k;
  markColour(i);
  tween(0.6, (x) => paints.forEach((m, n) => m.color.copy(from[n]).lerp(to, x)));
}

// ---------- 16. CART ----------
const cartCountEl = document.getElementById('cartCount');
const cartEl = document.getElementById('cart');
const cartItemsEl = document.getElementById('cartItems');
const cartEmptyEl = document.getElementById('cartEmpty');
const toastEl = document.getElementById('toast');

// Load the saved cart. localStorage can only store TEXT, so we saved it as JSON text.
let cart = [];
try { cart = JSON.parse(localStorage.getItem('bmwCart')) || []; } catch { cart = []; }

function saveCart() {
  try { localStorage.setItem('bmwCart', JSON.stringify(cart)); } catch { /* storage blocked, so just don't save */ }
}

// Redraw the cart drawer and the header count from the cart list
function renderCart() {
  cartCountEl.textContent = cart.length;
  cartItemsEl.innerHTML = '';
  cart.forEach((item, n) => {
    const row = document.createElement('div');
    row.className = 'cart-item';
    row.innerHTML = `
      <i style="background:${item.hex}"></i>
      <div><b>${item.name}</b><small>${item.colour} · ${item.price}</small></div>
      <button title="Remove">✕</button>`;
    row.querySelector('button').addEventListener('click', () => {
      cart.splice(n, 1);   // remove 1 item at position n
      saveCart();
      renderCart();
    });
    cartItemsEl.appendChild(row);
  });
  cartEmptyEl.style.display = cart.length ? 'none' : 'block';
  document.getElementById('cartClear').style.display = cart.length ? 'block' : 'none'; // hide when empty
}
renderCart(); // show the saved cart straight away

// Pop-up message that hides itself after 2.6 seconds
let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);                         // restart the timer if a new message comes in
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

// Make the header number "bump"
function bumpCount() {
  cartCountEl.classList.remove('bump');
  void cartCountEl.offsetWidth;                     // trick: forces the browser to restart the animation
  cartCountEl.classList.add('bump');
}

document.getElementById('addCart').addEventListener('click', () => {
  if (selected < 0) return;
  const info = CARS[selected];
  const k = cars[selected].colourIndex || 0;
  cart.push({ name: info.name, colour: info.colours[k][0], hex: info.colours[k][1], price: info.price });
  saveCart();
  renderCart();
  bumpCount();
  toast(`${info.name} · ${info.colours[k][0]} added to your cart`);
});

document.getElementById('testDrive').addEventListener('click', () => {
  if (selected < 0) return;
  toast(`Test drive requested for the ${CARS[selected].name}. We'll call you!`);
});

// Open / close the drawer
document.getElementById('cartLink').addEventListener('click', () => cartEl.classList.add('open'));
document.getElementById('cartClose').addEventListener('click', () => cartEl.classList.remove('open'));
document.getElementById('cartClear').addEventListener('click', () => {
  if (!cart.length) return;
  if (!confirm('Remove all cars from your cart?')) return; // ask first, because this can't be undone
  cart = [];
  saveCart();
  renderCart();
  toast('Your cart is now empty');
});

// ---------- 17. HEADER MENUS ----------
let menuHover = -1; // car highlighted by hovering over its name in a menu

// Open any car, even when another one is already selected
async function openCar(i) {
  if (!introFinished || !cars[i]) return;                // intro still playing, or this car failed to load
  if (selected === i) return;                            // already looking at it
  if (selected >= 0) {
    if (!backBtn.classList.contains('show')) return;     // still flying/spinning, so ignore the click
    await goBack();                                      // back to the lineup first…
  }
  focusCar(i);                                           // …then fly to the new car
}

// Build one menu from the CARS list. "filter" decides which cars go in it.
function buildMenu(elementId, filter) {
  const box = document.getElementById(elementId);
  const inner = document.createElement('div');
  inner.className = 'dropdown-inner';
  CARS.forEach((info, i) => {
    if (!filter(info)) return;
    const item = document.createElement('button');
    item.className = 'dd-item';
    item.innerHTML = `
      ${info.m ? '<em>M</em>' : ''}
      <div class="dd-text"><b>${info.name.toUpperCase()}</b><small>${info.type} · ${info.price}</small></div>`;
    item.addEventListener('mouseenter', () => (menuHover = i));   // light the car up in 3D
    item.addEventListener('mouseleave', () => (menuHover = -1));
    item.addEventListener('click', () => {
      menuHover = -1;
      const menu = item.closest('.menu');
      menu.classList.add('closed');                                // close the menu…
      menu.addEventListener('mouseleave', () => menu.classList.remove('closed'), { once: true }); // …until the mouse leaves
      openCar(i);
    });
    inner.appendChild(item);
  });
  box.appendChild(inner);
}
buildMenu('modelsMenu', () => true);          // every car
buildMenu('mMenu', (info) => info.m === true); // only M cars

// ---------- 11. LOOP ----------
camera.position.copy(closeUp.pos);
camera.lookAt(closeUp.look);

function loop() {
  requestAnimationFrame(loop);
  const running = introStart !== null;
  const t = running ? now() - introStart : 0;

  if (running && t < INTRO_END) {
    intro(t);
  } else if (running && !introFinished) {
    // runs ONCE when the intro ends
    introFinished = true;
    intro(INTRO_END);
    controls.target.copy(wideShot().look);
    controls.enabled = true;
    lineupReady = true;
    hintEl.style.opacity = 0.8;
  }

  updateTweens();
  if (introFinished) { applyAway(); updateHighlights(); }
  if (lineupReady) updateHover();
  if (controls.enabled) controls.update();
    // Shift the picture sideways (more on wide screens) so the car sits left of the panel
    // Phones: wider lens, fog pushed back so the far cars aren't hidden
  camera.fov = isNarrow() ? 60 : 38;
  const fogScale = Math.max(1, wideShot().pos.z / 30);
  scene.fog.near = 25 * fogScale;
  scene.fog.far = 60 * fogScale;

  // Laptop: slide the car LEFT for the panel. Phone: slide it UP for the bottom card.
  const narrow = isNarrow();
  const shiftX = narrow ? 0 : window.innerWidth * 0.18 * viewShift;
  const shiftY = narrow ? window.innerHeight * 0.2 * viewShift : 0;
  camera.setViewOffset(window.innerWidth, window.innerHeight, shiftX, shiftY, window.innerWidth, window.innerHeight);
  // While loading, draw nothing: drawing now would freeze the page until every shader is ready
  if (running) composer.render();
  placeTitle();
  updateLabels();
}
loop();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});