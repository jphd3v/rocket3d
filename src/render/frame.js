import * as THREE from 'three';

// The frame being drawn, for materials that look at what is behind them.
// Such a mesh sets onBeforeRender to `before(layer)`, which copies everything
// drawn so far from the multisampled buffer into the textures, once per layer
// and frame. Layers draw in this order.
export const LAYER = { CRYSTAL: 1, LIQUID: 2, AIR: 3 };

export function createFrame() {
  const frame = {
    uniforms: {
      uSceneColor: { value: null },
      uSceneDepth: { value: null },
      uViewProjection: { value: new THREE.Matrix4() },
      uInverse: { value: new THREE.Matrix4() },
    },
    target: null,
    layer: 0,
  };
  function resolve(renderer) {
    const gl = renderer.getContext();
    const state = renderer.state;
    const buffers = renderer.properties.get(frame.target);
    const { width, height } = frame.target;
    state.bindFramebuffer(
      gl.READ_FRAMEBUFFER,
      buffers.__webglMultisampledFramebuffer
    );
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, buffers.__webglFramebuffer);
    gl.blitFramebuffer(
      0,
      0,
      width,
      height,
      0,
      0,
      width,
      height,
      gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT,
      gl.NEAREST
    );
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    state.bindFramebuffer(
      gl.DRAW_FRAMEBUFFER,
      buffers.__webglMultisampledFramebuffer
    );
  }
  frame.before = function (layer) {
    return function (renderer) {
      if (frame.layer >= layer) return;
      frame.layer = layer;
      resolve(renderer);
    };
  };
  return frame;
}

// Lets a shader read what lies behind it.
export const BEHIND_GLSL = /* glsl */ `
uniform sampler2D uSceneColor;
uniform sampler2D uSceneDepth;
uniform mat4 uViewProjection;
uniform mat4 uInverse;
vec3 project(vec3 p) {
  vec4 clip = uViewProjection * vec4(p, 1.0);
  return clip.xyz / clip.w * 0.5 + 0.5;
}
vec3 sceneAt(vec2 uv) {
  float depth = textureLod(uSceneDepth, uv, 0.0).r;
  vec4 p = uInverse * vec4(vec3(uv, min(depth, 0.99999)) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
`;

// Needs LIGHTING_GLSL and BEHIND_GLSL.
export const MIRROR_GLSL = /* glsl */ `
// What a smooth surface shows: the picture behind it where the reflected ray
// meets it, or else the sky.
vec3 mirrored(vec3 from, vec3 normal, vec3 bounce) {
  // Rays that leave the picture fall back to the baked light further along.
  vec4 around = sampleLight(from + bounce * 45.0);
  vec3 reflected = mix(around.rgb * vec3(0.3, 0.36, 0.26),
    skyAt(bounce), around.a * smoothstep(0.0, 0.45, bounce.y));
  float near = 0.0;
  float t = 1.0 + interleavedNoise(gl_FragCoord.xy) * 0.3;
  for (int i = 0; i < 30; i++) {
    vec3 p = from + bounce * t;
    vec3 s = project(p);
    if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) break;
    float gap = distance(p, cameraPosition) - distance(sceneAt(s.xy), cameraPosition);
    if (gap > 0.0 && gap < 3.0 + t * 0.35) {
      float to = t;
      for (int k = 0; k < 5; k++) {
        float middle = (near + to) * 0.5;
        p = from + bounce * middle;
        s = project(p);
        if (distance(p, cameraPosition) > distance(sceneAt(s.xy), cameraPosition)) to = middle;
        else near = middle;
      }
      if (dot(sceneAt(s.xy) - from, normal) < -0.5) break;
      vec2 border = smoothstep(vec2(0.0), vec2(0.12), s.xy)
        * smoothstep(vec2(0.0), vec2(0.12), 1.0 - s.xy);
      reflected = mix(reflected, textureLod(uSceneColor, s.xy, 0.0).rgb,
        border.x * border.y);
      break;
    }
    near = t;
    t *= 1.2;
  }
  return reflected;
}
`;
