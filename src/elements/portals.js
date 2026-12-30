import * as THREE from 'three';
import { nearestDistance, smoothstep } from '../math.js';
import { LIGHTING_GLSL } from '../render/shared-uniforms.js';

const UP = new THREE.Vector3(0, 1, 0);
const BLOCKS = 26;
const VIEW_PIXELS = 384;
// Ships leave at least this fast, so nobody gets stuck in the ring.
const MIN_EXIT_SPEED = 1.6;
// Ships change over when their nose touches the disc, before a camera on the
// nose looks behind it. They come out as far behind the other disc, on their
// way through it: a ship that stops or turns around in between stays where it
// is.
const NOSE = 3;
// How far past the disc the camera has to be before it closes, and how far away
// it no longer matters.
const CLEARANCE = 3;
const FAR_AWAY = 60;
const CLOSE_SECONDS = 0.45;

const discVertex = /* glsl */ `
out vec3 vWorld;
out vec2 vDisc;
void main() {
  vDisc = position.xy;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// Shows the place on the other side through a skin of swirling light.
const discFragment = /* glsl */ `
${LIGHTING_GLSL}
uniform samplerCube uView;
uniform mat3 uTurn;
uniform vec3 uTint;
uniform float uIris;
in vec3 vWorld;
in vec2 vDisc;
out vec4 outColor;
void main() {
  float r = length(vDisc);
  if (r < uIris) discard;
  float angle = atan(vDisc.y, vDisc.x);
  float turn = angle + r * 3.5 - uTime * 1.4;
  float swirl = valueNoise(vec3(cos(turn) * 2.2, sin(turn) * 2.2, r * 4.0 + uTime * 0.7));
  float rim = smoothstep(0.55, 1.0, r + (swirl - 0.5) * 0.45);
  vec3 view = normalize(vWorld - cameraPosition);
  vec2 pull = -normalize(vDisc + 1e-4) * r * r * 0.35;
  vec3 through = uTurn * normalize(view + vec3(pull * (0.4 + swirl), 0.0) * 0.4);
  vec3 color = texture(uView, through).rgb * mix(vec3(1.0), uTint, 0.25) * 1.1;
  float band = smoothstep(0.5, 0.53, rim) + smoothstep(0.8, 0.83, rim);
  color = mix(color, uTint * (1.0 + band), min(1.0, band * 0.55));
  float thread = smoothstep(0.05, 0.02, abs(swirl - 0.5)) * smoothstep(0.25, 0.8, r);
  color += uTint * thread * 0.8;
  outColor = vec4(color, 1.0);
}
`;

// Two rings that lead into each other. Speed, heading and position in the ring
// carry over.
//
// portal: { ends: [{ position, yaw }, { position, yaw }], radius, tint }.
// A ship that enters one end against its yaw leaves the other along its yaw.
export function createPortal(stage, portal) {
  const { radius } = portal;
  const tint = new THREE.Vector3().fromArray(portal.tint || [0.4, 1.4, 2.4]);
  const group = new THREE.Group();
  const block = new THREE.BoxGeometry(1, 1, 1);
  const blockMaterial = new THREE.MeshBasicMaterial();
  blockMaterial.color.setRGB(tint.x, tint.y, tint.z);
  const pose = new THREE.Object3D();
  const glows = [];

  const ends = portal.ends.map(function (end, i) {
    const other = portal.ends[1 - i];
    const turn = new THREE.Quaternion().setFromAxisAngle(
      UP,
      other.yaw - end.yaw + Math.PI
    );
    const uniforms = {
      uView: { value: null },
      uTurn: {
        value: new THREE.Matrix3().setFromMatrix4(
          new THREE.Matrix4().makeRotationFromQuaternion(turn)
        ),
      },
      uTint: { value: tint },
      uIris: { value: 0 },
    };
    const ring = new THREE.Group();
    ring.position.fromArray(end.position);
    ring.rotation.y = end.yaw;
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1, 48),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: Object.assign({}, stage.uniforms, uniforms),
        vertexShader: discVertex,
        fragmentShader: discFragment,
        side: THREE.DoubleSide,
      })
    );
    disc.scale.setScalar(radius);
    const blocks = new THREE.InstancedMesh(block, blockMaterial, BLOCKS);
    blocks.frustumCulled = false;
    ring.add(disc, blocks);
    group.add(ring);

    const glow = stage.lights.addSteady(
      new THREE.Color().setRGB(tint.x, tint.y, tint.z),
      radius * 5
    );
    glow.position.copy(ring.position);
    glows.push(glow);
    return {
      from: ring.position,
      to: new THREE.Vector3().fromArray(other.position),
      normal: new THREE.Vector3(Math.sin(end.yaw), 0, Math.cos(end.yaw)),
      turn: turn,
      blocks: blocks,
      uniforms: uniforms,
    };
  });
  stage.scene.add(group);

  const offset = new THREE.Vector3();
  // The disc that a ship is coming out of is open like an iris for the camera
  // that follows, because that is still on the other side: by camera, { end,
  // side (where the ship leaves, 1 along the normal or -1), closeTime }.
  const openings = new Map();

  // Takes the pictures that the two discs show.
  function open() {
    group.visible = false;
    for (const end of ends) {
      end.uniforms.uView.value = stage.capture(end.to, VIEW_PIXELS);
    }
    group.visible = true;
  }

  function spin(blocks, time, direction) {
    for (let i = 0; i < BLOCKS; i++) {
      const angle = (i / BLOCKS) * Math.PI * 2 + time * 0.5 * direction;
      const beat = Math.sin(time * 2.4 + i * 1.7);
      const size = radius * (0.13 + 0.05 * (i % 3) + 0.02 * beat);
      const r = radius * (1.06 + 0.03 * beat);
      pose.position.set(Math.cos(angle) * r, Math.sin(angle) * r, 0);
      pose.rotation.set(0, 0, angle);
      pose.scale.setScalar(size);
      pose.updateMatrix();
      blocks.setMatrixAt(i, pose.matrix);
    }
    blocks.instanceMatrix.needsUpdate = true;
  }

  function holdOpen(opening, eye, time) {
    const { end, side } = opening;
    offset.subVectors(eye, end.from);
    const isThrough = offset.dot(end.normal) * side > CLEARANCE;
    if (!isThrough && offset.lengthSq() < FAR_AWAY * FAR_AWAY) {
      opening.closeTime = time;
    }
  }

  // Before each picture.
  function show(camera) {
    const time = stage.uniforms.uTime.value;
    const opening = openings.get(camera);
    for (const end of ends) end.uniforms.uIris.value = 0;
    if (!opening) return;
    holdOpen(opening, camera.position, time);
    opening.end.uniforms.uIris.value =
      1 - smoothstep(0, CLOSE_SECONDS, time - opening.closeTime);
  }

  // Once per frame.
  function update(viewers) {
    const time = stage.uniforms.uTime.value;
    for (let i = 0; i < ends.length; i++) {
      const isNear = nearestDistance(viewers, ends[i].from) < 300;
      glows[i].strength = isNear ? 1.4 : 0;
      if (isNear) spin(ends[i].blocks, time, i === 0 ? 1 : -1);
    }
  }

  // Carries a ship over when the step that it made from `before` took its nose
  // into one of the discs. Returns the passage it took, or null: `from`, `to`
  // and the `turn` between them.
  function carry(ship, before) {
    const { position, quaternion } = ship.rocket;
    const { velocity } = ship.physics.state;
    for (const end of ends) {
      const previous = offset.subVectors(before, end.from).dot(end.normal);
      const ahead = offset.subVectors(position, end.from).dot(end.normal);
      if (Math.abs(previous) <= NOSE || Math.abs(ahead) > NOSE) continue;
      if (offset.lengthSq() - ahead * ahead > radius * radius) continue;
      position.copy(end.to).add(offset.applyQuaternion(end.turn));
      quaternion.premultiply(end.turn);
      velocity.applyQuaternion(end.turn);
      const speed = velocity.length();
      if (speed < MIN_EXIT_SPEED) {
        velocity.multiplyScalar(MIN_EXIT_SPEED / speed);
      }
      return end;
    }
    return null;
  }

  // Lets a camera follow a ship through `passage`, if it is one of this portal.
  function follow(passage, ship, camera) {
    if (!ends.includes(passage)) return;
    const end = ends[1 - ends.indexOf(passage)];
    openings.set(camera, {
      end: end,
      side: Math.sign(ship.physics.state.velocity.dot(end.normal)),
      closeTime: stage.uniforms.uTime.value,
    });
  }

  return {
    open: open,
    update: update,
    show: show,
    carry: carry,
    follow: follow,
  };
}
