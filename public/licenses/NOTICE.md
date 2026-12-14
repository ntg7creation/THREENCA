# Credits and source files

Ehsan Pajouheshgar, Yitao Xu, Tong Zhang and Sabine Süsstrunk.
[DyNCA: Real-Time Dynamic Texture Synthesis Using Neural Cellular Automata](https://arxiv.org/abs/2211.11417), CVPR 2023.
[Code DOI](https://doi.org/10.5281/zenodo.11067861) · [Interactive demo](https://dynca.github.io/).

- The separate [IVRL/DyNCA checkout](https://github.com/IVRL/DyNCA/tree/32d7cde0e6466a785ada33cb666a834c7073d26c) is unmodified. Its README specifies [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- The authors' [dynca.js](https://dynca.github.io/dynca.js) carries the [Apache 2.0 license](Apache-2.0.txt). The adaptation in `lib/DyNCA.js` and `lib/shaders.js` uses Three.js render targets, integer texel addressing, a single model and an sRGB output texture. The original browser scripts are saved separately in `references/browser/`. The authors credit [Self-Organising Textures](https://distill.pub/selforg/2021/textures/) by Eyvind Niklasson, Alexander Mordvintsev, Ettore Randazzo and Michael Levin.
- The [project website](https://dynca.github.io/) lists [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The demo's [demo.js](https://dynca.github.io/demo.js) and [small Flames video weights](https://dynca.github.io/data/video_models/small/flames.json) are preserved unchanged. The weights are saved as `models/fire.json` (SHA-256 `98f6a06fabe4039354a92d4dbe2f8ce6f3b790b7eabddd57f31ed696a776e23d`). The JSON has no separate license statement. This copy is for the academic prototype. Confirm terms with the authors before broader reuse.
- [Three.js](https://threejs.org/) and its addons are distributed under the [MIT license](three.txt).
