import * as THREE from 'three';

const RESOLUTION = 320;
const SPAN = 200;
const TEXEL = SPAN / RESOLUTION;
const MAX_SPLATS = 24;
const STEP_SECONDS = 1 / 60;

const vertex = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// r = height, g = previous height, b = churned-up foam
const fragment = /* glsl */ `
uniform sampler2D uState;
uniform vec2 uShift;
uniform vec4 uSplats[${MAX_SPLATS}];
uniform int uSplatCount;
in vec2 vUv;
out vec4 outColor;
const float TEXEL = ${(1 / RESOLUTION).toFixed(8)};
void main() {
  vec2 uv = vUv + uShift;
  vec4 here = textureLod(uState, uv, 0.0);
  float left = textureLod(uState, uv - vec2(TEXEL, 0.0), 0.0).r;
  float right = textureLod(uState, uv + vec2(TEXEL, 0.0), 0.0).r;
  float down = textureLod(uState, uv - vec2(0.0, TEXEL), 0.0).r;
  float up = textureLod(uState, uv + vec2(0.0, TEXEL), 0.0).r;
  float average = (left + right + down + up) * 0.25;
  float height = here.r * 2.0 - here.g + (average - here.r) * 1.1;
  height = mix(height, average, 0.02) * 0.991;
  float foam = here.b * 0.98 + max(0.0, abs(height - average) - 0.05) * 0.5;
  for (int i = 0; i < uSplatCount; i++) {
    vec4 s = uSplats[i];
    float d = distance(vUv, s.xy) / s.z;
    float push = exp(-d * d * 2.5) * s.w;
    height -= push;
    foam += abs(push) * 0.3;
  }
  vec2 border = min(vUv, 1.0 - vUv);
  float inside = smoothstep(0.0, 0.06, min(border.x, border.y));
  outColor = vec4(clamp(height, -4.0, 4.0) * inside, here.r * inside,
    min(foam, 1.0) * inside, 1.0);
}
`;

// A small wave-equation simulation on a square that travels with a ship.
// Anything touching a liquid calls splat(); after show() the liquid shaders
// read the result through uRipples and uRippleFrame (origin x, origin z, span).
export function createRipples(renderer, uniforms) {
  const options = {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  };
  const targets = [
    new THREE.WebGLRenderTarget(RESOLUTION, RESOLUTION, options),
    new THREE.WebGLRenderTarget(RESOLUTION, RESOLUTION, options),
  ];
  const splats = [];
  for (let i = 0; i < MAX_SPLATS; i++) splats.push(new THREE.Vector4());
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uState: { value: null },
      uShift: { value: new THREE.Vector2() },
      uSplats: { value: splats },
      uSplatCount: { value: 0 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    depthTest: false,
    depthWrite: false,
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.Camera();
  const origin = new THREE.Vector2();
  const pending = [];
  for (let i = 0; i < MAX_SPLATS; i++) pending.push(new THREE.Vector4());
  let count = 0;
  let current = 0;
  let owed = 0;

  // strength > 0 pushes the surface down
  function splat(x, z, radius, strength) {
    if (count < MAX_SPLATS) pending[count++].set(x, z, radius, strength);
  }

  function update(focus, deltaSeconds) {
    owed = Math.min(owed + deltaSeconds, STEP_SECONDS * 3);
    while (owed >= STEP_SECONDS) {
      owed -= STEP_SECONDS;
      const x = Math.floor((focus.x - SPAN / 2) / TEXEL) * TEXEL;
      const z = Math.floor((focus.z - SPAN / 2) / TEXEL) * TEXEL;
      material.uniforms.uShift.value.set(
        (x - origin.x) / SPAN,
        (z - origin.y) / SPAN
      );
      origin.set(x, z);
      for (let i = 0; i < count; i++) {
        const p = pending[i];
        splats[i].set((p.x - x) / SPAN, (p.y - z) / SPAN, p.z / SPAN, p.w);
      }
      material.uniforms.uSplatCount.value = count;
      count = 0;
      material.uniforms.uState.value = targets[current].texture;
      current = 1 - current;
      renderer.setRenderTarget(targets[current]);
      renderer.render(scene, camera);
    }
    renderer.setRenderTarget(null);
  }

  function show() {
    uniforms.uRipples.value = targets[current].texture;
    uniforms.uRippleFrame.value.set(origin.x, origin.y, SPAN);
  }

  return { splat: splat, update: update, show: show };
}
