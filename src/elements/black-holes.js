import * as THREE from 'three';
import { nearestDistance, smoothstep } from '../math.js';
import { BEHIND_GLSL, LAYER } from '../render/frame.js';
import { LOOK } from '../render/particles.js';
import { LIGHTING_GLSL } from '../render/shared-uniforms.js';

// Size of the picture around the hole, in radii.
const EXTENT = 7.5;
// How much faster loose things get per step at the rim, in units per step, and
// the share of it that turns them around the hole.
const LOOSE_PULL = 0.34;
const SWIRL = 0.45;

// Sparks per frame.
const DUST_COUNT = 4;

const DUST = {
  look: LOOK.SPARK,
  color: [2.2, 1.3, 2.6],
  alpha: 1,
  size: 0.22,
  growth: 0,
  gravity: 0,
  drag: 0,
  life: 1.5,
};

const holeVertex = /* glsl */ `
uniform float uRadius;
out vec3 vWorld;
out vec2 vCorner;
void main() {
  vec3 center = modelMatrix[3].xyz;
  // Faces the eye itself and not the picture plane, so the hole stays round
  // at the edge of the view.
  vec3 to = normalize(center - cameraPosition);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 right = normalize(cross(to, up));
  up = cross(right, to);
  vCorner = position.xy;
  vWorld = center + (right * position.x + up * position.y) * uRadius * ${EXTENT.toFixed(1)};
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

// Follows light around the hole in small steps. Whatever does not fall in ends
// up somewhere else in the picture behind; the disc glows on every crossing,
// which also shows its far side bent up over the top.
const holeFragment = /* glsl */ `
${LIGHTING_GLSL}
${BEHIND_GLSL}
uniform vec3 uCenter;
uniform vec3 uAxis;
uniform float uRadius;
uniform vec3 uHot;
uniform vec3 uCool;
in vec3 vWorld;
in vec2 vCorner;
out vec4 outColor;

vec4 disc(vec3 p) {
  float r = length(p);
  float band = smoothstep(1.7, 2.0, r) * smoothstep(5.2, 3.4, r);
  if (band <= 0.0) return vec4(0.0);
  vec3 side = normalize(cross(uAxis, vec3(0.31, 0.2, 0.93)));
  float angle = atan(dot(p, cross(uAxis, side)), dot(p, side));
  float turn = angle + uTime * 5.5 / pow(r, 1.5) + r * 0.9;
  float swirl = valueNoise(vec3(cos(turn) * 2.4, sin(turn) * 2.4, r * 3.4));
  swirl = swirl * 0.7 + 0.3 * valueNoise(vec3(cos(turn) * 6.0, sin(turn) * 6.0, r * 8.0));
  float heat = swirl + 0.32 * smoothstep(4.2, 1.8, r) - 0.1;
  float cover = smoothstep(0.34, 0.38, heat * band);
  vec3 color = heat > 0.74 ? mix(uHot, vec3(1.0), 0.6) * 3.2
    : heat > 0.55 ? uHot * 2.0 : uCool * 1.1;
  return vec4(color, cover);
}

void main() {
  float edge = length(vCorner);
  if (edge > 1.0) discard;
  vec3 view = normalize(vWorld - cameraPosition);
  vec2 screen = gl_FragCoord.xy / vec2(textureSize(uSceneDepth, 0));

  // In radii from here on, starting where the ray enters the picture.
  vec3 eye = (cameraPosition - uCenter) / uRadius;
  float nearest = -dot(eye, view);
  float reach = min(nearest, ${EXTENT.toFixed(1)});
  vec3 p = eye + view * (nearest - reach);
  vec3 v = view;
  vec3 h = cross(p, v);
  float h2 = dot(h, h);
  vec3 glow = vec3(0.0);
  float open = 1.0;
  bool isLost = false;
  float side = dot(p, uAxis);
  for (int i = 0; i < 70; i++) {
    float r = length(p);
    if (r < 1.0) { isLost = true; break; }
    if (r > ${(EXTENT + 0.6).toFixed(1)} && dot(p, v) > 0.0) break;
    float stride = clamp((r - 0.8) * 0.16, 0.05, 0.55);
    v -= 1.5 * h2 * p / pow(r, 5.0) * stride;
    vec3 next = p + v * stride;
    float across = dot(next, uAxis);
    if (across * side < 0.0) {
      vec4 light = disc(mix(p, next, side / (side - across)));
      glow += light.rgb * light.a * open;
      open *= 1.0 - 0.9 * light.a;
    }
    side = across;
    p = next;
  }
  vec3 color = vec3(0.0);
  if (!isLost) {
    vec3 aim = uCenter + (p + normalize(v) * 14.0) * uRadius;
    vec4 clip = uViewProjection * vec4(aim, 1.0);
    vec2 uv = clip.w > 0.0 ? clip.xy / clip.w * 0.5 + 0.5 : screen;
    uv = mix(uv, screen, smoothstep(0.55, 0.98, edge));
    // Mirrors the picture at its borders instead of smearing the last pixel.
    uv = 1.0 - abs(1.0 - mod(uv, 2.0));
    if (distance(sceneAt(uv), cameraPosition) < distance(uCenter, cameraPosition) - uRadius * 3.0) {
      uv = screen;
    }
    color = textureLod(uSceneColor, uv, 0.0).rgb;
  }
  bool isSolid = isLost || open < 0.5;
  gl_FragDepth = isSolid ? gl_FragCoord.z
    : textureLod(uSceneDepth, screen, 0.0).r;
  // No ink from what is drawn somewhere else here.
  float inked = isSolid ? 0.0 : smoothstep(0.55, 0.98, edge);
  outColor = vec4(color * open + glow, inked);
}
`;

// A hole that pulls ships in from afar, bends the light around it, and crushes
// whatever touches it.
//
// hole: { position, radius, reach, pull, hot, cool, crush(ship) }
// `pull` is that at the rim, and `crush` is called for a ship that touches it.
export function createBlackHole(stage, hole) {
  const { uniforms, frame, particles } = stage;
  const { reach, pull, crush } = hole;
  let { radius } = hole;
  const center = new THREE.Vector3().fromArray(hole.position);
  const axis = new THREE.Vector3(0.25, 1, 0.15).normalize();

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: Object.assign({}, uniforms, frame.uniforms, {
        uCenter: { value: center },
        uAxis: { value: axis },
        uRadius: { value: radius },
        uHot: { value: new THREE.Vector3().fromArray(hole.hot) },
        uCool: { value: new THREE.Vector3().fromArray(hole.cool) },
      }),
      vertexShader: holeVertex,
      fragmentShader: holeFragment,
      transparent: true,
      blending: THREE.NoBlending,
      side: THREE.DoubleSide,
    })
  );
  mesh.position.copy(center);
  mesh.visible = radius > 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.onBeforeRender = frame.before(LAYER.AIR);
  stage.scene.add(mesh);

  const toCenter = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const swirl = new THREE.Vector3();

  // Leaves the way to the center in `toCenter`, one unit long. Returns how
  // firmly the hole holds what is at `position`, from 0 to 1 at the rim.
  function gripAt(position) {
    if (radius === 0) return 0;
    toCenter.subVectors(center, position);
    const distance = toCenter.length();
    if (distance > reach) return 0;
    toCenter.divideScalar(Math.max(distance, 0.01));
    if (distance < radius * 1.15) return 1;
    const fade = smoothstep(reach, reach * 0.6, distance);
    return Math.pow(radius / distance, 1.2) * fade;
  }

  // Pulls a ship. Returns how deep it is in the hole's grip, 0 to 1.
  function act(ship) {
    const grip = gripAt(ship.rocket.position);
    if (grip === 1) crush(ship);
    ship.physics.applyImpulse(toCenter.multiplyScalar(pull * grip));
    return grip;
  }

  // Adds to `motion`, in units per step, what the hole does to loose things.
  // Returns false when it has swallowed what is at `position`.
  function attract(position, motion) {
    const grip = gripAt(position);
    if (grip === 1) return false;
    if (grip === 0) return true;
    motion.addScaledVector(toCenter, LOOSE_PULL * grip);
    swirl.crossVectors(axis, toCenter);
    motion.addScaledVector(swirl, LOOSE_PULL * SWIRL * grip);
    return true;
  }

  function setRadius(value) {
    radius = value;
    mesh.material.uniforms.uRadius.value = radius;
    mesh.position.copy(center);
    mesh.visible = radius > 0;
  }

  // Once per frame: sparks spiral in. `ticks` see elements/index.js.
  function update(viewers, ticks) {
    if (radius === 0 || nearestDistance(viewers, center) > reach * 3) return;
    for (let i = 0; i < DUST_COUNT * ticks; i++) {
      spot.randomDirection();
      swirl.crossVectors(axis, spot).normalize();
      const r = radius * (5 + Math.random() * 5);
      const speed = r / DUST.life;
      particles.emit(
        center.x + spot.x * r,
        center.y + spot.y * r,
        center.z + spot.z * r,
        (swirl.x * 0.5 - spot.x * 0.85) * speed,
        (swirl.y * 0.5 - spot.y * 0.85) * speed,
        (swirl.z * 0.5 - spot.z * 0.85) * speed,
        DUST,
        1
      );
    }
  }

  return {
    center: center,
    act: act,
    attract: attract,
    setRadius: setRadius,
    isOpen: function () {
      return radius > 0;
    },
    update: update,
  };
}
