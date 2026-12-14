# DyNCA × Three.js

- Saved the unmodified [IVRL/DyNCA](https://github.com/IVRL/DyNCA) checkout in `DyNCA/` at `32d7cde0e6466a785ada33cb666a834c7073d26c`.
- Inspected the WebGL export notebook and saved the original [browser demo](https://dynca.github.io/) scripts in `references/browser/`. They run GLSL passes over packed RGBA float textures using TWGL.
- Confirmed the local Flames JSON and both browser scripts match the authors' downloads byte for byte. Only the small video-motion model is used. See [credits](public/licenses/NOTICE.md).
- Implemented `lib/DyNCA.js` and `lib/shaders.js`. One GPU simulation feeds the plane and rotating sphere. The sphere mirrors its rear UVs to avoid joining dissimilar edges.
- Added `simulation.erase(x, y, radius, from)` and a click, drag and touch brush on the preview. A paused Firefox test verified that only the selected cells lost all 12 channels. All channels became active again after resuming. See [erased](demo-erased.png) and [regenerated](demo-regenerated.png) from the running build.
- Verified with headless Firefox on NVIDIA/Direct3D 11. One model request, identical render-target texture on both materials, changing preview, functional pause, orbit, reset and resume. No application `readPixels` calls or WebGL errors. Confirmed the output WebGL texture was deleted on disposal.
- Installed dependencies and built with Vite. Use [README.md](README.md) for instructions. Keep tests off Chrome and port 5173. Close the local server on 127.0.0.1:43127 after each session.
