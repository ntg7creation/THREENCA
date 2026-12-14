/*!
 * DyNCA browser inference adapted from https://dynca.github.io/dynca.js
 * (Apache-2.0, see public/licenses/Apache-2.0.txt).
 * Changes: Three.js render targets, single-model loader and lifecycle API.
 */
import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import * as shader from './shaders.js';

function checkLayer(layer, inputs, outputs, position) {
  const { shape, layout, data_shape, data_flatten, pos_emb, bias, scale, center } = layer ?? {};
  return shape?.[0] === inputs && shape[1] === outputs &&
    layout?.[0] === 1 && layout[1] === 1 &&
    data_shape?.[0] === inputs && data_shape[1] === outputs / 4 && data_shape[2] === 4 &&
    pos_emb === position && bias === true && Number.isFinite(scale) && Number.isFinite(center) &&
    Array.isArray(data_flatten) && data_flatten.length === inputs * outputs &&
    data_flatten.every(Number.isFinite);
}

// The authors' sparse update picks half the grid once. A random translation of
// this selection each step keeps the same mask across all channels of a cell.
function makeShuffle(width, height) {
  const count = width * height;
  const selected = new Float32Array(count / 2 * 4);
  const inverse = new Float32Array(count * 4);
  let k = 0;
  for (let i = 0; i < count; i++) {
    if (Math.random() < (count / 2 - k) / (count - i)) {
      selected[k * 4] = i % width;
      selected[k * 4 + 1] = Math.floor(i / width);
      inverse[i * 4] = k % width;
      inverse[i * 4 + 1] = Math.floor(k / width);
      inverse[i * 4 + 2] = 1;
      k++;
    }
  }
  return { selected, inverse };
}

export class DyNCA {
  static async create({ renderer, model, width = 128, height = 128 }) {
    if (!renderer?.isWebGLRenderer || !renderer.capabilities.isWebGL2 ||
        !renderer.extensions.has('EXT_color_buffer_float')) {
      throw new Error('DyNCA requires a Three.js WebGL2 renderer with EXT_color_buffer_float.');
    }
    if (![width, height].every(n => Number.isInteger(n) && n >= 2 && n % 2 === 0)) {
      throw new Error('DyNCA width and height must be positive even integers.');
    }
    if (Math.max(3 * width, 4 * height) > renderer.capabilities.maxTextureSize) {
      throw new Error('The packed DyNCA state exceeds the GPU texture size limit.');
    }

    const response = await fetch(model);
    if (!response.ok) throw new Error(`Could not load DyNCA model (${response.status}): ${model}`);
    const data = await response.json();
    if (data?.n_perception_scales !== 2 || data.layers?.length !== 2 ||
        !checkLayer(data.layers[0], 51, 96, true) || !checkLayer(data.layers[1], 97, 12, false)) {
      throw new Error('Expected one two-scale DyNCA WebGL model with 12 state and 96 hidden channels.');
    }
    return new DyNCA(renderer, data.layers, width, height);
  }

  #resources = [];
  #gpu;
  #state;
  #next;
  #current = { value: null };
  #offset = new THREE.Vector2();
  #passes;
  #update;
  #erase;
  #zero;
  #color;
  #output;

  constructor(renderer, layers, width, height) {
    const own = resource => {
      this.#resources.push(resource);
      return resource;
    };
    const gpu = this.#gpu = own(new GPUComputationRenderer(width, height, renderer));
    const upload = (data, w, h) => {
      const tex = own(new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType));
      tex.needsUpdate = true;
      return { value: tex };
    };
    const { selected, inverse } = makeShuffle(width, height);
    const shuffle = upload(selected, width, height / 2);
    const pass = (fragment, uniforms = {}) => own(gpu.createShaderMaterial(shader.common + fragment, {
      u_shuffleTex: shuffle,
      u_shuffleOfs: { value: this.#offset },
      ...uniforms,
    }));
    const dense = (layer, input) => pass(shader.dense, {
      u_input: { value: input.texture },
      u_weightTex: upload(new Float32Array(layer.data_flatten), layer.data_shape[1], layer.data_shape[0]),
      u_weightCoefs: { value: [layer.scale, layer.center] },
      firstLayer: { value: layer.pos_emb },
    });

    // Each row of three RGBA tiles stores 12 channels. The sparse passes
    // need only height/2 rows of cells, even at full spatial resolution.
    const tensor = (w, h, channels) => own(gpu.createRenderTarget(w * 3, h * channels / 12));
    this.#state = tensor(width, height, 12);
    this.#next = tensor(width, height, 12);
    const small = tensor(width / 2, height / 2, 12);
    const fine = tensor(width, height / 2, 48);
    const coarse = tensor(width / 2, height / 2, 48);
    const features = tensor(width, height / 2, 48);
    const hidden = tensor(width, height / 2, 96);
    const delta = tensor(width, height / 2, 12);

    this.#passes = [
      [pass(shader.perception, { u_input: this.#current, scaleZero: { value: true } }), fine],
      [pass(shader.downsample, { u_input: this.#current }), small],
      [pass(shader.perception, { u_input: { value: small.texture }, scaleZero: { value: false } }), coarse],
      [pass(shader.upsampleAdd, {
        u_input: { value: coarse.texture },
        u_perception0: { value: fine.texture },
      }), features],
      [dense(layers[0], features), hidden],
      [dense(layers[1], hidden), delta],
    ];
    this.#update = pass(shader.update, {
      u_input: this.#current,
      u_update: { value: delta.texture },
      u_unshuffleTex: upload(inverse, width, height),
    });
    this.#erase = pass(shader.erase, {
      u_input: this.#current,
      u_from: { value: new THREE.Vector2() },
      u_to: { value: new THREE.Vector2() },
      u_radius: { value: 0 },
    });
    this.#zero = pass('void main() { gl_FragColor = vec4(0.0); }');
    this.#color = pass(shader.color, { u_input: this.#current });
    this.#output = own(new THREE.WebGLRenderTarget(width, height, {
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: false,
    }));
    this.reset();
  }

  get texture() {
    return this.#output.texture;
  }

  update() {
    const { width, height } = this.#output;
    this.#offset.set(Math.floor(Math.random() * width), Math.floor(Math.random() * height));
    for (const [material, target] of this.#passes) {
      this.#gpu.doRenderTarget(material, target);
    }
    this.#writeState(this.#update);
  }

  /** Clear a disk in grid cells from the top left, optionally joining a previous point. */
  erase(x, y, radius = this.#output.width / 8, from = { x, y }) {
    if (![x, y, radius, from.x, from.y].every(Number.isFinite) || radius <= 0) {
      throw new RangeError('Expected finite cell coordinates and a positive erase radius.');
    }
    const { u_from, u_to, u_radius } = this.#erase.uniforms;
    u_from.value.set(from.x, from.y);
    u_to.value.set(x, y);
    u_radius.value = radius;
    this.#writeState(this.#erase);
  }

  reset() {
    this.#writeState(this.#zero);
  }

  #writeState(material) {
    this.#gpu.doRenderTarget(material, this.#next);
    [this.#state, this.#next] = [this.#next, this.#state];
    this.#current.value = this.#state.texture;
    this.#gpu.doRenderTarget(this.#color, this.#output);
  }

  dispose() {
    for (const resource of this.#resources) resource.dispose();
    this.#resources.length = 0;
  }
}
