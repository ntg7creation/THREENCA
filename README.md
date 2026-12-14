# DyNCA × Three.js

One pretrained Flames simulation drives the unlit preview and a rotating `MeshStandardMaterial` sphere. The included [fire.json](public/models/fire.json) is the authors' [small Flames video-motion model](https://dynca.github.io/data/video_models/small/flames.json). No training is needed. Use Node.js 22.12+ and a hardware-accelerated WebGL2 browser with `EXT_color_buffer_float`.

```sh
npm install
npm run dev
```

Open [127.0.0.1:43127](http://127.0.0.1:43127/). The server only listens on loopback and stops with **Ctrl+C**. If the port is busy, use `npm run dev -- --port 43128`. On Windows with PowerShell scripts blocked, substitute `npm.cmd` for `npm`.

**Click, tap or drag on the left texture** to erase a patch. Try **Pause** first to inspect the gray hole, then **Resume** to watch the flames grow back. A GPU pass zeros all 12 state channels under the brush. The pretrained weights and surrounding cells stay intact. Normal model updates fill the gap with a new pattern.

**Reset** returns the entire simulation to the gray zero seed. Drag the sphere to orbit and scroll to zoom. Its UVs mirror the texture on the back because the model's edges do not tile.

## Use the class

With an existing Three.js `renderer`, `scene` and `camera`, serve the JSON from `public/models/` and keep both files in `lib/` together.

```js
import * as THREE from 'three';
import { DyNCA } from './lib/DyNCA.js';

const simulation = await DyNCA.create({
  renderer, model: './models/fire.json', width: 128, height: 128
});
const material = new THREE.MeshStandardMaterial({ map: simulation.texture });
scene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 64, 64), material));
// Add lights to the scene for MeshStandardMaterial.
renderer.setAnimationLoop(() => {
  simulation.update();
  renderer.render(scene, camera);
});
```

Call `simulation.erase(64, 64, 16)` to clear a circle in the middle of a 128 × 128 grid. Coordinates and radius are in cells, measured from the top left. An optional fourth argument `{ x, y }` joins the previous point to the new one for continuous strokes. The shared texture refreshes immediately, even while paused.

Skip `update()` to pause. Call `simulation.reset()` to start over. Stop the loop and call `simulation.dispose()` when finished. The caller owns the renderer, geometry and materials. Use even dimensions and the bundled two-scale, 12-state, 96-hidden-channel model format.

## How the texture is shared

The [authors' browser code](https://dynca.github.io/dynca.js) runs GLSL with TWGL. This adaptation uses [GPUComputationRenderer](https://threejs.org/docs/pages/GPUComputationRenderer.html) on the supplied renderer. At full and half resolution, cells sample their neighbors using identity, Sobel and Laplacian filters. Two learned layers use the averaged features and cell coordinates to update a randomly selected half of the grid.

Two RGBA32F targets alternate as the current and next state. A final GPU pass maps the first three channels to display RGB in a stable sRGB render target. Both materials hold the same `simulation.texture` across updates and resets. JavaScript parses the weights and builds the cell selection tables once. After the initial uploads it submits draw calls and uniforms, including a random offset per step. No simulation pixels return to JavaScript.

See the [DyNCA paper](https://arxiv.org/abs/2211.11417), [original repository](https://github.com/IVRL/DyNCA), [interactive demo](https://dynca.github.io/) and [credits, licenses and weight provenance](public/licenses/NOTICE.md).
