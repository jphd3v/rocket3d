import * as THREE from 'three';

const MAX_BOLTS = 512;

// How a bolt is drawn: TRACER a streak with a fine tail, COMET a boiling ball
// that drags a tail, BEAM an even ray with a restless edge.
export const BOLT = { TRACER: 0, COMET: 1, BEAM: 2 };

const vertex = /* glsl */ `
const float WIDEST = 0.16;
uniform float uLead;
in vec4 aHead;
in vec4 aTail;
in vec4 aColor;
in vec4 aVelocity;
out vec2 vPoint;
flat out float vLength;
flat out vec3 vColor;
flat out float vLook;
flat out float vSeed;
void main() {
  vec3 shift = aVelocity.xyz * uLead;
  vec3 head = (viewMatrix * vec4(aHead.xyz + shift, 1.0)).xyz;
  vec3 tail = (viewMatrix * vec4(aTail.xyz + shift, 1.0)).xyz;
  // Without this, a bolt that passes the camera would turn inside out.
  head.z = min(head.z, -0.2);
  tail.z = min(tail.z, -0.2);
  // One that passes close by would fill the screen.
  vec3 way = head - tail;
  float nearest = clamp(-dot(tail, way) / max(dot(way, way), 0.001), 0.0, 1.0);
  float radius = min(aHead.w, WIDEST * length(tail + way * nearest));
  vec3 end = position.y > 0.0 ? head : tail;
  vec3 look = normalize(head + tail);
  vec3 span = head - tail;
  span -= look * dot(span, look);
  float seen = length(span);
  vec3 along = seen > 0.001 ? span / seen : vec3(0.0, 1.0, 0.0);
  along = normalize(along - look * dot(along, look));
  vec3 side = cross(along, look);
  end += (side * position.x + along * position.y) * radius;
  // In units of the radius: across, and along with the head at zero.
  vLength = seen / radius;
  vPoint = vec2(position.x, position.y > 0.0 ? 1.0 : -1.0 - vLength);
  vColor = aColor.rgb;
  vSeed = aColor.a;
  vLook = aVelocity.w;
  gl_Position = projectionMatrix * vec4(end, 1.0);
}
`;

const fragment = /* glsl */ `
uniform float uTime;
in vec2 vPoint;
flat in float vLength;
flat in vec3 vColor;
flat in float vLook;
flat in float vSeed;
out vec4 outColor;

float hash(float n) {
  return fract(sin(n * 12.9898 + 4.1) * 43758.5453);
}
float wave(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f));
}

void main() {
  float back = clamp(-vPoint.y / max(vLength, 0.001), 0.0, 1.0);
  float girth = 1.0;
  float flicker = uTime * 34.0 + vSeed * 91.0;
  if (vLook < 0.5) {
    girth = mix(0.9, 0.12, back);
  } else if (vLook < 1.5) {
    girth = 0.7 * pow(1.0 - back, 1.6)
      * (0.75 + 0.5 * wave(vPoint.y * 1.3 + flicker + sign(vPoint.x) * 7.0));
  } else {
    girth = 0.66 + 0.34 * wave(vPoint.y * 0.9 + flicker + sign(vPoint.x) * 13.0);
  }
  // Distance from the middle line, 1 at the edge.
  float cap = vPoint.y > 0.0 ? vPoint.y : min(vPoint.y + vLength, 0.0);
  float d = length(vec2(vPoint.x, cap)) / max(girth, 0.02);
  if (vLook > 0.5 && vLook < 1.5) {
    float bulge = 0.84 + 0.16 * wave((atan(vPoint.x, vPoint.y) + 3.2) * 2.4 + flicker);
    d = min(d, length(vPoint) / bulge);
  }
  float soft = fwidth(d);
  if (d > 1.0) discard;
  float alpha = smoothstep(1.0, 1.0 - soft, d);
  float peak = max(vColor.r, max(vColor.g, vColor.b));
  vec3 hot = peak * mix(vec3(1.0), vColor / peak, 0.3);
  vec3 rim = vColor * vColor / peak * 0.45;
  vec3 color = d < 0.46 ? hot : d < 0.78 ? vColor : rim;
  outColor = vec4(color * alpha, alpha);
}
`;

// Glowing streaks between two points: bullets and beams, all in one draw call.
// The list starts empty at every physics step, and whoever owns a bolt adds it
// again.
export function createBolts(uniforms) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
      3
    )
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);

  const attributes = ['aHead', 'aTail', 'aColor', 'aVelocity'].map(
    function (name) {
      const attribute = new THREE.InstancedBufferAttribute(
        new Float32Array(MAX_BOLTS * 4),
        4
      );
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    }
  );
  const [heads, tails, colors, velocities] = attributes;

  const lead = { value: 0 };
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uTime: uniforms.uTime, uLead: lead },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Like the particles: covers what is behind, and the ink lines there.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  let count = 0;

  return {
    mesh: mesh,
    // Once per physics step, before anything is added.
    clear: function () {
      count = 0;
    },
    // Draws from `tail` to `head`. `velocity` is how far the bolt moves per
    // step, `seed` 0..1 sets its flicker apart from others.
    add: function (look, head, tail, velocity, radius, color, seed) {
      if (count >= MAX_BOLTS) return;
      heads.setXYZW(count, head.x, head.y, head.z, radius);
      tails.setXYZ(count, tail.x, tail.y, tail.z);
      colors.setXYZW(count, color[0], color[1], color[2], seed);
      velocities.setXYZW(count, velocity.x, velocity.y, velocity.z, look);
      count++;
    },
    // Once per frame. `progress` 0..1 is how far the picture is on its way
    // from the previous physics step to the last one.
    upload: function (progress) {
      lead.value = progress - 1;
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      for (const attribute of attributes) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * 4);
        attribute.needsUpdate = true;
      }
    },
  };
}
