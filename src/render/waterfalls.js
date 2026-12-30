import * as THREE from 'three';
import { isUnderLiquid, liquidAt, surfaceAt } from '../world/liquids.js';
import { isSolidAt } from '../world/voxel-world.js';
import { LIGHTING_GLSL } from './shared-uniforms.js';

const ACROSS = 28;
const DOWN = 56;
const LAYERS = 3;
// How far behind the lip the water starts running, and how far it leaps out.
const RUN_UP = 7;
const LEAP = 6;
const CHECK_MS = 250;

// Every fall is a stack of sheets. The pattern is laid out in seconds of
// falling instead of distance, so it stretches as the water speeds up.
const fallVertex = /* glsl */ `
${LIGHTING_GLSL}
in float drop;
uniform vec3 uLip;
uniform vec2 uAlong;
uniform float uWidth;
out vec3 vWorld;
out vec3 vLight;
out float vAcross;
out float vFallen;
out float vLeft;
flat out float vLayer;
void main() {
  float layer = float(gl_InstanceID);
  float u = position.x;
  float s = position.y * (drop + ${RUN_UP.toFixed(1)}) - ${RUN_UP.toFixed(1)};
  float fallen = max(s, 0.0);
  float loose = smoothstep(0.0, 24.0, fallen);
  float along = min(s, 0.0) + ${LEAP.toFixed(1)} * sqrt(fallen / (fallen + 14.0));
  // The sheets part on the way down and wrap around a hollow middle.
  along += loose * (layer - 1.0) * (0.8 + uWidth * 0.16 * (1.0 - 3.0 * u * u));
  float billow = valueNoise(vec3(u * 5.0, fallen * 0.05 - uTime * 1.6, layer * 9.0)) - 0.5;
  along += billow * loose * 3.4;
  float spread = uWidth * (0.94 + 0.1 * loose + 0.16 * smoothstep(12.0, 0.0, drop - fallen));
  vec2 side = vec2(-uAlong.y, uAlong.x);
  vec3 p = uLip + vec3(0.0, 0.35 + layer * 0.12 - fallen, 0.0);
  p.xz += uAlong * along + side * u * spread;
  vWorld = p;
  vAcross = u;
  vFallen = fallen;
  vLeft = drop - fallen;
  vLayer = layer;
  vec3 open = p + vec3(uAlong.x, 0.0, uAlong.y) * 3.0;
  vLight = sampleLight(open).rgb + uSunColor * sunShadowHard(open) * 0.4
    + dynamicLight(p, vec3(uAlong.x, 0.3, uAlong.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const fallFragment = /* glsl */ `
${LIGHTING_GLSL}
uniform vec3 uShipPosition;
uniform float uWidth;
uniform vec3 uBody;
uniform vec3 uFoam;
in vec3 vWorld;
in vec3 vLight;
in float vAcross;
in float vFallen;
in float vLeft;
flat in float vLayer;
out vec4 outColor;
void main() {
  float across = vAcross * uWidth;
  float seconds = sqrt(vFallen * 0.04);
  float flow = (seconds - uTime) * 4.2;
  float sway = valueNoise(vec3(across * 0.2, flow * 0.25, vLayer * 5.0)) * 2.0;
  float strand = valueNoise(vec3(across * 0.55 + sway, flow * 0.8, vLayer * 17.0));
  float thread = valueNoise(vec3(across * 1.9 + sway, flow * 1.7, vLayer * 17.0 + 7.0));
  float n = strand * 0.62 + thread * 0.38;

  // The sheet frays towards its sides and tears open on the way down.
  float frayed = smoothstep(0.28, 0.5, abs(vAcross));
  float torn = smoothstep(4.0, 70.0, vFallen);
  float hold = n - frayed * 0.42 - torn * (0.16 + 0.07 * vLayer) + 0.08;
  // It splashes white where it lands.
  float landing = smoothstep(11.0, 0.0, vLeft + thread * 6.0);
  hold += landing * 0.25;

  // A ship tears a gap that closes again further down.
  vec3 gap = vWorld - uShipPosition;
  float below = max(0.0, -gap.y);
  float width = 5.5 * (1.0 - smoothstep(6.0, 34.0, below));
  float beside = length(vec3(gap.x, max(gap.y, 0.0), gap.z));
  float cut = smoothstep(width + 1.5, width - 1.0, beside + (thread - 0.5) * 3.0);
  hold -= cut;
  float torrent = smoothstep(width + 4.5, width + 1.0, beside) * step(0.1, width);

  float soft = fwidth(n) * 1.2 + 0.012;
  float body = smoothstep(0.3 - soft, 0.3 + soft, hold);
  float pale = smoothstep(0.46 - soft, 0.46 + soft, hold);
  float white = smoothstep(0.6 - soft, 0.6 + soft, hold + torrent * 0.22 + landing * 0.12);
  if (body < 0.02) discard;
  PAINT
  outColor = vec4(color * alpha, alpha);
}
`;

const WATER_PAINT = /* glsl */ `
  vec3 light = vLight * 1.05 + 0.03;
  vec3 color = mix(uBody, mix(uBody, uFoam, 0.55), pale);
  color = mix(color, uFoam, white) * light;
  float alpha = body * mix(mix(0.26, 0.5, pale), 0.92, white);
`;

const LAVA_PAINT = /* glsl */ `
  float cooled = smoothstep(20.0, 160.0, vFallen) * 0.45 + frayed * 0.35;
  vec3 color = mix(uBody * 0.35, uBody, pale);
  color = mix(color, uFoam, white * (1.0 - cooled)) * (1.0 - 0.45 * cooled);
  float alpha = body;
`;

function createSheet() {
  const geometry = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1, ACROSS, DOWN);
  plane.translate(0, 0.5, 0);
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setIndex(plane.getIndex());
  geometry.setAttribute(
    'drop',
    new THREE.BufferAttribute(new Float32Array((ACROSS + 1) * (DOWN + 1)), 1)
  );
  geometry.instanceCount = LAYERS;
  return geometry;
}

// The waterfalls and lava falls of a level. `falls` tells where each one
// lands; `update` lets the water fall on when the rock below it is shot away.
export function createWaterfalls(world, level, stamps, palette, uniforms) {
  const group = new THREE.Group();
  const falls = [];

  // How far the water falls at a place across the sheet, 0 to 1.
  function measureDrop(fall, u) {
    const side = (u - 0.5) * fall.width;
    let fallen = 0;
    for (; fallen < fall.top; fallen++) {
      const along = LEAP * Math.sqrt(fallen / (fallen + 14));
      const x = fall.lipX + fall.dx * along - fall.dz * side;
      const z = fall.lipZ + fall.dz * along + fall.dx * side;
      const y = fall.top - fallen;
      const liquid = liquidAt(level, x, z, y);
      if (liquid && y <= surfaceAt(liquid, x, z)) {
        return fall.top - surfaceAt(liquid, x, z);
      }
      if (
        fallen > 5 &&
        isSolidAt(world, Math.floor(x), Math.floor(y), Math.floor(z))
      ) {
        break;
      }
    }
    return fallen;
  }

  function measure(fall) {
    const { array } = fall.drop;
    let hasChanged = false;
    for (let i = 0; i <= ACROSS; i++) {
      const drop = measureDrop(fall, i / ACROSS);
      if (array[i] === drop) continue;
      hasChanged = true;
      for (let row = 0; row <= DOWN; row++)
        array[row * (ACROSS + 1) + i] = drop;
    }
    if (!hasChanged) return;
    fall.drop.needsUpdate = true;
    fall.y = fall.top - array[ACROSS / 2];
    fall.wet = isUnderLiquid(level, fall.x, fall.y - 1, fall.z);
  }

  function addFall(stamp) {
    const [x, y, z] = stamp.lip;
    const geometry = createSheet();
    const fall = {
      lipX: x,
      lipZ: z,
      top: y,
      dx: stamp.dx,
      dz: stamp.dz,
      width: stamp.width,
      hot: stamp.hot,
      // Where the middle lands.
      x: x + stamp.dx * LEAP,
      y: 0,
      z: z + stamp.dz * LEAP,
      wet: false,
      drop: geometry.getAttribute('drop'),
    };
    measure(fall);
    const reach = fall.width + 12;
    geometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(x, y / 2, z),
      Math.hypot(y / 2, reach)
    );
    const tones = palette[stamp.material];
    const strength = fall.hot ? 2.4 : 1;
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: Object.assign({}, uniforms, {
          uLip: { value: new THREE.Vector3(x, y, z) },
          uAlong: { value: new THREE.Vector2(fall.dx, fall.dz) },
          uWidth: { value: fall.width },
          uFoam: {
            value: new THREE.Vector3()
              .fromArray(tones.a)
              .multiplyScalar(strength),
          },
          uBody: {
            value: new THREE.Vector3()
              .fromArray(tones.b)
              .multiplyScalar(strength),
          },
        }),
        vertexShader: fallVertex,
        fragmentShader: fallFragment.replace(
          'PAINT',
          fall.hot ? LAVA_PAINT : WATER_PAINT
        ),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        // Hides the ink of whatever is behind, like particles do.
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      })
    );
    group.add(mesh);
    falls.push(fall);
  }

  for (const stamp of stamps) {
    if (stamp.fall) addFall(stamp.fall);
  }

  let next = 0;
  let checkTime = 0;
  function update(now) {
    if (falls.length === 0 || now - checkTime < CHECK_MS) return;
    checkTime = now;
    measure(falls[next]);
    next = (next + 1) % falls.length;
  }

  return { group: group, falls: falls, update: update };
}
