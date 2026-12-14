import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DyNCA } from './lib/DyNCA.js';

const canvas = document.querySelector('canvas');
const status = document.querySelector('#status');
const toggle = document.querySelector('#toggle');
const reset = document.querySelector('#reset');
const preview = document.querySelector('#preview');
const orbit = document.querySelector('#orbit');

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const simulation = await DyNCA.create({
    renderer,
    model: './models/fire.json',
    width: 128,
    height: 128,
  });

  const flatCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  flatCamera.position.z = 1;
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({ map: simulation.texture, toneMapped: false }),
  );

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 30);
  camera.position.z = 3.45;
  // Flames has different left and right edges. Mirror the same map on the
  // back hemisphere so the edges meet without a hard seam as it rotates.
  const geometry = new THREE.SphereGeometry(1, 64, 64);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setX(i, 1 - Math.abs(2 * uv.getX(i) - 1));
  }
  const sphere = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ map: simulation.texture }),
  );
  const key = new THREE.DirectionalLight(0xffffff, 2.5);
  key.position.set(-2, 3, 3);
  scene.add(sphere, key, new THREE.AmbientLight(0xffffff, 1.35));

  const controls = new OrbitControls(camera, orbit);
  controls.enablePan = false;
  controls.minDistance = 1.6;
  controls.maxDistance = 7;

  // The output shader flips rows for display, so the state already uses
  // the same top-left origin as the pointer.
  let lastPoint;
  function eraseAt(event) {
    const rect = preview.getBoundingClientRect();
    const { width, height } = simulation.texture.image;
    const x = (event.clientX - rect.left) * width / rect.width;
    const y = (event.clientY - rect.top) * height / rect.height;
    simulation.erase(x, y, width / 8, lastPoint);
    lastPoint = { x, y };
  }
  preview.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    preview.setPointerCapture(event.pointerId);
    lastPoint = undefined;
    eraseAt(event);
  };
  preview.onpointermove = event => {
    if (event.isPrimary && preview.hasPointerCapture(event.pointerId)) eraseAt(event);
  };

  // One canvas, one context. Scissoring keeps each view's clear inside its square.
  let views;
  function resize() {
    const bounds = canvas.getBoundingClientRect();
    renderer.setSize(bounds.width, bounds.height, false);
    views = [preview, orbit].map(element => {
      const rect = element.getBoundingClientRect();
      return new THREE.Vector4(rect.left - bounds.left, bounds.bottom - rect.bottom, rect.width, rect.height);
    });
  }
  resize();
  window.addEventListener('resize', resize);

  function draw(view, object, camera) {
    renderer.setViewport(view);
    renderer.setScissor(view);
    renderer.render(object, camera);
  }

  let paused = false;
  toggle.onclick = () => {
    paused = !paused;
    toggle.classList.toggle('paused', paused);
    toggle.querySelector('span').textContent = paused ? 'Resume' : 'Pause';
  };
  reset.onclick = () => simulation.reset();
  toggle.disabled = reset.disabled = false;
  status.hidden = true;

  let previous = performance.now();
  renderer.setScissorTest(true);
  renderer.setAnimationLoop(time => {
    const seconds = Math.min((time - previous) / 1000, 0.1);
    previous = time;
    if (!paused) {
      simulation.update();
      sphere.rotation.y += seconds * 0.32;
    }
    controls.update();
    draw(views[0], plane, flatCamera);
    draw(views[1], scene, camera);
  });

  if (import.meta.hot) import.meta.hot.dispose(() => {
    renderer.setAnimationLoop(null);
    window.removeEventListener('resize', resize);
    preview.onpointerdown = preview.onpointermove = null;
    controls.dispose();
    for (const mesh of [plane, sphere]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    simulation.dispose();
    renderer.dispose();
  });
}

start().catch(error => {
  status.textContent = error.message;
  console.error(error);
});
