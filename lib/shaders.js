/*!
 * Adapted from https://dynca.github.io/dynca.js by the DyNCA authors,
 * based on Self-Organising Textures. Licensed under the Apache License 2.0.
 * See public/licenses/Apache-2.0.txt. Changes: WebGL2 integer addressing,
 * single-model passes, and a Three.js color output instead of a canvas.
 */

// Each tile packs four channels. Three tiles across hold the 12 state channels.
// The full-scale network evaluates just the half of cells chosen for this step.
export const common = /* glsl */ `
  const ivec2 grid = ivec2(resolution);
  const ivec2 sparseSize = ivec2(grid.x, grid.y / 2);
  const ivec2 halfSize = grid / 2;

  uniform sampler2D u_input;
  uniform sampler2D u_shuffleTex;
  uniform ivec2 u_shuffleOfs;

  ivec2 getOutputXY(ivec2 size) {
    return ivec2(gl_FragCoord.xy) % size;
  }

  int getOutputChannel(ivec2 size) {
    ivec2 tile = ivec2(gl_FragCoord.xy) / size;
    return tile.y * 3 + tile.x;
  }

  vec4 readTensor(sampler2D tex, ivec2 size, ivec2 pos, int ch) {
    ivec2 tile = ivec2(ch % 3, ch / 3);
    // Replicate boundary cells without sampling the adjacent channel tile.
    ivec2 xy = clamp(pos, ivec2(0), size - 1);
    return texelFetch(tex, tile * size + xy, 0);
  }

  ivec2 unshuffle(ivec2 xy) {
    return (ivec2(texelFetch(u_shuffleTex, xy, 0).xy) + u_shuffleOfs) % grid;
  }
`;

export const downsample = /* glsl */ `
  void main() {
    ivec2 xy = getOutputXY(halfSize) * 2;
    int ch = getOutputChannel(halfSize);
    gl_FragColor = 0.25 * (
      readTensor(u_input, grid, xy, ch) +
      readTensor(u_input, grid, xy + ivec2(1, 0), ch) +
      readTensor(u_input, grid, xy + ivec2(0, 1), ch) +
      readTensor(u_input, grid, xy + ivec2(1, 1), ch)
    );
  }
`;

export const perception = /* glsl */ `
  uniform bool scaleZero;
  const mat3 sobelX = mat3(-1., 0., 1., -2., 0., 2., -1., 0., 1.);
  const mat3 sobelY = mat3(-1., -2., -1., 0., 0., 0., 1., 2., 1.);
  const mat3 laplacian = mat3(1., 2., 1., 2., -12., 2., 1., 2., 1.);

  vec4 conv3x3(ivec2 size, ivec2 xy, int inputCh, mat3 kernel) {
    vec4 a = vec4(0.0);
    for (int y = 0; y < 3; ++y)
    for (int x = 0; x < 3; ++x) {
      ivec2 p = xy + ivec2(x - 1, y - 1);
      a += kernel[y][x] * readTensor(u_input, size, p, inputCh);
    }
    return a;
  }

  void main() {
    ivec2 outSize = scaleZero ? sparseSize : halfSize;
    ivec2 inSize = scaleZero ? grid : halfSize;
    ivec2 xy = getOutputXY(outSize);
    if (scaleZero) xy = unshuffle(xy);
    int ch = getOutputChannel(outSize);
    int band = ch / 3;
    int inputCh = ch % 3;
    if (band == 0) {
      gl_FragColor = readTensor(u_input, inSize, xy, inputCh);
    } else {
      mat3 kernel = band == 1 ? sobelX : (band == 2 ? sobelY : laplacian);
      gl_FragColor = conv3x3(inSize, xy, inputCh, kernel);
    }
  }
`;

export const upsampleAdd = /* glsl */ `
  uniform sampler2D u_perception0;

  void main() {
    ivec2 xy = getOutputXY(sparseSize);
    int ch = getOutputChannel(sparseSize);
    // Bilinear sampling at pixel centers, matching align_corners=false.
    vec2 src = (vec2(unshuffle(xy)) + 0.5) * 0.5 - 0.5;
    ivec2 p = ivec2(floor(src));
    vec2 f = fract(src);
    vec4 a = readTensor(u_input, halfSize, p, ch);
    vec4 b = readTensor(u_input, halfSize, p + ivec2(1, 0), ch);
    vec4 c = readTensor(u_input, halfSize, p + ivec2(0, 1), ch);
    vec4 d = readTensor(u_input, halfSize, p + ivec2(1, 1), ch);
    vec4 coarse = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    gl_FragColor = 0.5 * (coarse + readTensor(u_perception0, sparseSize, xy, ch));
  }
`;

export const dense = /* glsl */ `
  uniform sampler2D u_weightTex;
  uniform vec2 u_weightCoefs;
  uniform bool firstLayer;

  vec4 readWeightUnscaled(int ch, int row) {
    return texelFetch(u_weightTex, ivec2(ch, row), 0) - u_weightCoefs.y;
  }

  void main() {
    ivec2 xy = getOutputXY(sparseSize);
    int ch = getOutputChannel(sparseSize);
    int inputGroups = firstLayer ? 12 : 24;
    vec4 result = vec4(0.0);
    int row = 0;
    for (int i = 0; i < inputGroups; ++i) {
      vec4 v = readTensor(u_input, sparseSize, xy, i);
      result += v.x * readWeightUnscaled(ch, row++);
      result += v.y * readWeightUnscaled(ch, row++);
      result += v.z * readWeightUnscaled(ch, row++);
      result += v.w * readWeightUnscaled(ch, row++);
    }
    if (firstLayer) {
      vec2 pos = 2.0 * (vec2(unshuffle(xy)) + 0.5) / vec2(grid) - 1.0;
      result += pos.y * readWeightUnscaled(ch, row++);
      result += pos.x * readWeightUnscaled(ch, row++);
    }
    result += readWeightUnscaled(ch, row); // bias
    result *= u_weightCoefs.x;
    gl_FragColor = firstLayer ? max(result, 0.0) : result;
  }
`;

export const update = /* glsl */ `
  uniform sampler2D u_update;
  uniform sampler2D u_unshuffleTex;

  void main() {
    ivec2 xy = getOutputXY(grid);
    int ch = getOutputChannel(grid);
    vec4 state = readTensor(u_input, grid, xy, ch);
    ivec2 lookup = (xy + grid - u_shuffleOfs) % grid;
    vec3 info = texelFetch(u_unshuffleTex, lookup, 0).xyz;
    if (info.z > 0.5) {
      state += readTensor(u_update, sparseSize, ivec2(info.xy), ch);
    }
    gl_FragColor = state;
  }
`;

// Clear every RGBA tile at the same cell, including the hidden state.
// A click has identical endpoints. A drag clears the whole segment between events.
export const erase = /* glsl */ `
  uniform vec2 u_from, u_to;
  uniform float u_radius;

  void main() {
    vec2 cell = vec2(getOutputXY(grid)) + 0.5;
    vec2 stroke = u_to - u_from;
    float t = dot(cell - u_from, stroke) / max(dot(stroke, stroke), 1e-8);
    vec2 closest = u_from + clamp(t, 0.0, 1.0) * stroke;
    gl_FragColor = distance(cell, closest) < u_radius
      ? vec4(0.0)
      : texelFetch(u_input, ivec2(gl_FragCoord.xy), 0);
  }
`;

export const color = /* glsl */ `
  void main() {
    ivec2 xy = getOutputXY(grid);
    xy.y = grid.y - 1 - xy.y;
    vec3 rgb = clamp(readTensor(u_input, grid, xy, 0).rgb + 0.5, 0.0, 1.0);
    // The original demo writes display RGB. Three.js materials expect linear light.
    gl_FragColor = sRGBTransferEOTF(vec4(rgb, 1.0));
  }
`;
