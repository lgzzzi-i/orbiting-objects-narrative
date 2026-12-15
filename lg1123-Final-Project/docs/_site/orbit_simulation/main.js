import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// ---------- Settings ----------
const EARTH_RADIUS_KM = 6371;      // 1 unit in the scene = 1 Earth radius
const NEW_COUNT = 1_000_000;       // new satellites added on top of today's
const DOT_PIXELS = 1.5;            // how big each dot is drawn on screen
const STARMIND_LENGTH_KM = 0.075;  // Starmind is about 75 m long (and 30 m tall)

const REAL_COLOR = new THREE.Color("#6FB7D6");    // sky: today's real satellites
const NEW_COLOR = new THREE.Color("#E0B26F");     // sand: simulated new satellites
const DEBRIS_COLOR = new THREE.Color("#DC8A9A");  // rose: inactive and debris

// Starmind shells from the filing
const STARMIND_SHELLS = [
  { minAltKm: 550, maxAltKm: 568,  minInclDeg: 26,   maxInclDeg: 32,   count: 1 },
  { minAltKm: 565, maxAltKm: 585,  minInclDeg: 97.7, maxInclDeg: 97.7, count: 1 },
  { minAltKm: 686, maxAltKm: 718,  minInclDeg: 30,   maxInclDeg: 30,   count: 1 },
  { minAltKm: 707, maxAltKm: 744,  minInclDeg: 97.2, maxInclDeg: 97.2, count: 1 },
  { minAltKm: 946, maxAltKm: 978,  minInclDeg: 30,   maxInclDeg: 30,   count: 1 },
  { minAltKm: 967, maxAltKm: 1002, minInclDeg: 99.4, maxInclDeg: 99.4, count: 1 }
];

// Data files are found relative to THIS file (main.js), not relative to the page.
// That is what lets the visualization work from any page in your Quarto site.
const dataUrl = (name) => new URL(name, import.meta.url);

const root = document.getElementById("orbit-sim");
let onScreen = true;   // updated by the observer at the bottom of this file

async function start() {
  const stage = document.getElementById("os-stage");
  const loading = document.getElementById("os-loading");
  const width = () => stage.clientWidth;
  const height = () => stage.clientHeight;

  // ---------- Scene, camera, renderer ----------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#08090B");

  const camera = new THREE.PerspectiveCamera(45, width() / height(), 0.1, 100);
  camera.position.set(0, 1.2, 4.4);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(width(), height());
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  stage.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
    controls.enableZoom = true;
  controls.zoomSpeed = 0.8;
  controls.minDistance = 1.4;       // closest the reader can get to the globe

  // The scroll wheel zooms only while Ctrl or ⌘ is held, so an ordinary scroll still moves the page
  stage.addEventListener(
    "wheel",
    (e) => { if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); },
    { capture: true }
  );
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.4;
  controls.target.set(0, 0.18, 0);  // nudges the globe slightly down, away from the title and legend

  // Choose the camera distance so the whole globe fits its box, wide or narrow
  let fitDist = 0;
  function fitCamera() {
    const aspect = width() / height();
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const R = 1.17;   // outer edge of the satellite shell, in Earth radii
    const dist = Math.max(R / (0.56 * tan), R / (0.9 * aspect * tan));
    const zoom = fitDist ? camera.position.length() / fitDist : 1;   // keeps the reader's zoom level
    fitDist = dist;
    camera.position.setLength(dist * zoom);
    controls.maxDistance = dist * 1.3;   // farthest the reader can zoom out
  }
  fitCamera();

  // ---------- Earth ----------
  scene.add(new THREE.Mesh(
    new THREE.SphereGeometry(1, 64, 64),
    new THREE.MeshBasicMaterial({ color: "#14161B" })
  ));
  scene.add(new THREE.Mesh(
    new THREE.SphereGeometry(1.002, 36, 18),
    new THREE.MeshBasicMaterial({ color: "#23262D", wireframe: true })
  ));

  // ---------- Helper: put one object on an orbit ----------
  function place(altKm, inclDeg, out, i) {
    const r = 1 + altKm / EARTH_RADIUS_KM;
    const incl = THREE.MathUtils.degToRad(inclDeg);
    const angle = Math.random() * Math.PI * 2;   // position along the ring
    const node = Math.random() * Math.PI * 2;    // spins the ring around the pole

    const x0 = r * Math.cos(angle);
    const z0 = r * Math.sin(angle);
    const y1 = z0 * Math.sin(incl);
    const z1 = z0 * Math.cos(incl);
    out[i * 3]     = x0 * Math.cos(node) + z1 * Math.sin(node);
    out[i * 3 + 1] = y1;
    out[i * 3 + 2] = -x0 * Math.sin(node) + z1 * Math.cos(node);
  }

  function makePoints(positions, color, opacity) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color,
      size: DOT_PIXELS,
      sizeAttenuation: false,
      transparent: true,
      opacity,
      depthWrite: false
    });
    const points = new THREE.Points(geometry, material);
    scene.add(points);
    return points;
  }

  // ---------- Load the data ----------
  const [real, debris] = await Promise.all([
    fetch(dataUrl("leo_active.json")).then((r) => r.json()),
    fetch(dataUrl("leo_inactive_debris.json")).then((r) => r.json())
  ]);

  const REAL_COUNT = real.length;
  const DEBRIS_COUNT = debris.length;

  // ---------- Weighted picking of Starlink shells ----------
    // ---------- Weighted picking of Starmind shells ----------
  const cumulative = [];
  let totalCount = 0;
  for (const s of STARMIND_SHELLS) {
    totalCount += s.count;
    cumulative.push(totalCount);
  }
  function pickShell() {
    const target = Math.random() * totalCount;
    let lo = 0;
    let hi = cumulative.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return STARMIND_SHELLS[lo];
  }

  // ---------- Build the three groups ----------
  const realPositions = new Float32Array(REAL_COUNT * 3);
  for (let i = 0; i < REAL_COUNT; i++) {
    place(real[i].altKm, real[i].inclinationDeg, realPositions, i);
  }

  const debrisPositions = new Float32Array(DEBRIS_COUNT * 3);
  for (let i = 0; i < DEBRIS_COUNT; i++) {
    place(debris[i].altKm, debris[i].inclinationDeg, debrisPositions, i);
  }

  const addedPositions = new Float32Array(NEW_COUNT * 3);
  for (let i = 0; i < NEW_COUNT; i++) {
    const shell = pickShell();
    const altKm = shell.minAltKm + Math.random() * (shell.maxAltKm - shell.minAltKm);
    const inclDeg = shell.minInclDeg + Math.random() * (shell.maxInclDeg - shell.minInclDeg);
    place(altKm, inclDeg, addedPositions, i);
  }

  const groups = {
    real: makePoints(realPositions, REAL_COLOR, 0.5),
    debris: makePoints(debrisPositions, DEBRIS_COLOR, 0.6),
    added: makePoints(addedPositions, NEW_COLOR, 0.5)
  };

  // ---------- Slider and legend ----------
  const slider = document.getElementById("os-slider");
  const countLabel = document.getElementById("os-count");
  const nReal = document.getElementById("os-n-real");
  const nDebris = document.getElementById("os-n-debris");
  const nAdded = document.getElementById("os-n-added");
  const buttons = [...root.querySelectorAll(".os-legend button")];

  slider.min = REAL_COUNT;
  slider.max = REAL_COUNT + NEW_COUNT;
  slider.value = REAL_COUNT;

  const fmt = (n) => n.toLocaleString("en-US");

  function updateCount() {
    const addedCount = Number(slider.value) - REAL_COUNT;
    groups.added.geometry.setDrawRange(0, addedCount);

    const shown =
      (groups.real.visible ? REAL_COUNT : 0) +
      (groups.added.visible ? addedCount : 0);
    countLabel.textContent = fmt(shown);

    nReal.textContent = fmt(REAL_COUNT);
    nDebris.textContent = fmt(DEBRIS_COUNT);
    nAdded.textContent = fmt(addedCount);

    slider.style.opacity = groups.added.visible ? 1 : 0.35;
  }
  slider.addEventListener("input", updateCount);

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const isOn = btn.getAttribute("aria-pressed") === "true";
      const onCount = buttons.filter((b) => b.getAttribute("aria-pressed") === "true").length;
      if (isOn && onCount === 1) return;     // always keep at least one group visible

      btn.setAttribute("aria-pressed", String(!isOn));
      groups[btn.dataset.group].visible = !isOn;
      updateCount();
    });
  });
  updateCount();

  // ---------- Scale readout: how exaggerated are the dots? ----------
  const scaleLabel = document.getElementById("os-scale");

  function updateScale() {
    const distToSurface = camera.position.length() - 1;
    const viewHeight = 2 * distToSurface * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const kmPerPixel = (viewHeight / height()) * EARTH_RADIUS_KM;
    const dotKm = DOT_PIXELS * kmPerPixel;
    const times = Number((dotKm / STARMIND_LENGTH_KM).toPrecision(2));

    const text =
    `Each dot is about ${Math.round(dotKm)} km wide on screen. ` +
    `A Starmind satellite is about 75 m long, so dots are roughly ${fmt(times)}× too big.`;
    if (scaleLabel.textContent !== text) scaleLabel.textContent = text;
  }
  controls.addEventListener("change", updateScale);
  updateScale();

  // ---------- Keep the canvas the size of its box ----------
  new ResizeObserver(() => {
    camera.aspect = width() / height();
    fitCamera();
    camera.updateProjectionMatrix();
    renderer.setSize(width(), height());
    updateScale();
  }).observe(stage);

  // ---------- Zoom buttons ----------
  function zoomBy(factor) {
    const offset = camera.position.clone().sub(controls.target);
    const length = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setLength(length));
    controls.update();
  }
  document.getElementById("os-zoom-in").addEventListener("click", () => zoomBy(0.8));
  document.getElementById("os-zoom-out").addEventListener("click", () => zoomBy(1.25));

  // ---------- Animation loop (pauses while the box is off screen) ----------
  function animate() {
    requestAnimationFrame(animate);
    if (!onScreen) return;
    controls.update();
    renderer.render(scene, camera);
  }
  loading.remove();
  animate();
}

function showError(err) {
  console.error(err);
  const loading = document.getElementById("os-loading");
  if (loading) {
    loading.textContent =
      "Sorry, the 3D view could not start. Your browser may have WebGL turned off.";
  }
}

// ---------- Start only when the reader scrolls near the visualization ----------
// Building a million points takes a moment; this keeps it from slowing down the rest of the page.
if (root) {
  let started = false;
  new IntersectionObserver(
    (entries) => {
      onScreen = entries[0].isIntersecting;
      if (onScreen && !started) {
        started = true;
        start().catch(showError);
      }
    },
    { rootMargin: "300px" }
  ).observe(root);
}