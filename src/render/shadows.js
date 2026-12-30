import * as THREE from 'three';
import { MAX_SHIPS } from '../game/liveries.js';
import { isSolidAt } from '../world/voxel-world.js';

const MAP_SIZE = 4096;
const SHIP_MAP_SIZE = 512;
const SHIP_RANGE = 12;
const SHIP_DEPTH = 240;
// How far the sun's view of a ship begins before it.
const SHIP_LEAD = 12;
const REFRESH_INTERVAL_MS = 90;
// In a long fight there is always a section without its new mesh.
const LONGEST_WAIT_MS = 600;

function createDepthTarget(width, height, colorFormat) {
  const target = new THREE.WebGLRenderTarget(width, height, {
    format: colorFormat,
    type: THREE.UnsignedByteType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  const depth = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
  depth.format = THREE.DepthFormat;
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = THREE.LinearFilter;
  depth.magFilter = THREE.LinearFilter;
  target.depthTexture = depth;
  return target;
}

const bias = new THREE.Matrix4().set(
  0.5,
  0,
  0,
  0.5,
  0,
  0.5,
  0,
  0.5,
  0,
  0,
  0.5,
  0.5,
  0,
  0,
  0,
  1
);

// Rock has no faces where the level ends. Without this curtain the sun would
// shine in there as far as the walls of the caves, and through their edges.
function createCurtain(world, toSun) {
  const { size } = world;
  const at = new THREE.Vector3();
  const points = [];
  for (const [across, along] of [
    ['x', 'z'],
    ['z', 'x'],
  ]) {
    const plane = toSun[across] > 0 ? size[across] : 0;
    for (let u = 0; u < size[along]; u++) {
      let start = -1;
      for (let y = 0; y <= size.y; y++) {
        at[across] = Math.max(0, plane - 1);
        at[along] = u;
        const isRock = y < size.y && isSolidAt(world, at.x, y, at.z);
        if (isRock && start < 0) start = y;
        if (isRock || start < 0) continue;
        at[across] = plane;
        for (const [side, height] of [
          [0, start],
          [1, start],
          [1, y],
          [0, start],
          [1, y],
          [0, y],
        ]) {
          at[along] = u + side;
          at.y = height;
          points.push(at.clone());
        }
        start = -1;
      }
    }
  }
  return new THREE.Mesh(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  );
}

// One map covers the whole level. It is rendered once, and afterwards only the
// rectangle around voxels that were shot away is redrawn. The ships have a
// small second map.
export function createShadows(renderer, world, uniforms) {
  const target = createDepthTarget(MAP_SIZE, MAP_SIZE, THREE.RedFormat);
  const camera = new THREE.OrthographicCamera();
  const toSun = uniforms.uSunDirection.value;
  const size = world.size;
  const corner = new THREE.Vector3();
  const box = new THREE.Box3();
  const rect = new THREE.Box3();
  let lastRefresh = 0;
  // Since when a change waits to be drawn, or 0.
  let requestTime = 0;

  camera.position
    .set(size.x / 2, size.y / 2, size.z / 2)
    .addScaledVector(toSun, 1500);
  camera.up.set(0, 0, 1);
  camera.lookAt(size.x / 2, size.y / 2, size.z / 2);
  camera.updateMatrixWorld(true);
  projectBox(
    new THREE.Box3(
      new THREE.Vector3(),
      new THREE.Vector3(size.x, size.y, size.z)
    ),
    box
  );
  camera.left = box.min.x;
  camera.right = box.max.x;
  camera.bottom = box.min.y;
  camera.top = box.max.y;
  camera.near = -box.max.z - 4;
  camera.far = -box.min.z + 4;
  camera.updateProjectionMatrix();
  uniforms.uShadowMatrix.value
    .copy(bias)
    .multiply(camera.projectionMatrix)
    .multiply(camera.matrixWorldInverse);
  uniforms.uShadowMap.value = target.depthTexture;
  uniforms.uShadowTexel.value = 1 / MAP_SIZE;
  world.shadowScene.add(createCurtain(world, toSun));

  // The shadows of the ships lie side by side in one map. The sun shines on all
  // of them from the same side, so its view is turned once, and each ship is
  // moved to its place.
  const shipTarget = createDepthTarget(
    SHIP_MAP_SIZE * MAX_SHIPS,
    SHIP_MAP_SIZE,
    THREE.RedFormat
  );
  const shipWidth = SHIP_RANGE * 2;
  const shipCamera = new THREE.OrthographicCamera(
    0,
    shipWidth * MAX_SHIPS,
    SHIP_RANGE,
    -SHIP_RANGE,
    0,
    SHIP_DEPTH
  );
  shipCamera.position.z = SHIP_LEAD;
  const shipScene = new THREE.Scene();
  const shipMaterial = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
  });
  const ships = [];
  const fromSun = camera.matrixWorldInverse.clone().setPosition(0, 0, 0);
  const place = new THREE.Vector3();
  // Where the middle of a ship is in its part of the map.
  const middle = new THREE.Vector3(0.5, 0.5, SHIP_LEAD / SHIP_DEPTH);
  uniforms.uShipShadowMap.value = shipTarget.depthTexture;
  uniforms.uShipShadowTurn.value.setFromMatrix4(
    new THREE.Matrix4()
      .makeScale(1 / shipWidth, 1 / shipWidth, -1 / SHIP_DEPTH)
      .multiply(fromSun)
  );
  // Allocates the depth texture; sampling it before that is a GL error.
  render(shipCamera, shipScene, shipTarget);

  function projectBox(source, out) {
    out.makeEmpty();
    for (let i = 0; i < 8; i++) {
      corner.set(
        i & 1 ? source.max.x : source.min.x,
        i & 2 ? source.max.y : source.min.y,
        i & 4 ? source.max.z : source.min.z
      );
      out.expandByPoint(corner.applyMatrix4(camera.matrixWorldInverse));
    }
    return out;
  }

  function render(viewCamera, scene, renderTarget) {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(renderTarget);
    renderer.clear();
    renderer.render(scene, viewCamera);
    renderer.setRenderTarget(previous);
  }

  function renderAll() {
    render(camera, world.shadowScene, target);
  }

  function refreshChanged(now) {
    if (world.changedBounds.isEmpty()) return;
    if (requestTime === 0) requestTime = now;
    if (now - lastRefresh < REFRESH_INTERVAL_MS) return;
    // Wait until the edited sections have their new meshes.
    const isUnfinished = world.busySections.size + world.dirtySections.size > 0;
    if (isUnfinished && now - requestTime < LONGEST_WAIT_MS) return;
    lastRefresh = now;
    requestTime = isUnfinished ? now : 0;
    projectBox(world.changedBounds, rect);
    if (!isUnfinished) world.changedBounds.makeEmpty();
    const width = camera.right - camera.left;
    const height = camera.top - camera.bottom;
    const x0 = Math.max(
      0,
      Math.floor(((rect.min.x - camera.left) / width) * MAP_SIZE) - 4
    );
    const x1 = Math.min(
      MAP_SIZE,
      Math.ceil(((rect.max.x - camera.left) / width) * MAP_SIZE) + 4
    );
    const y0 = Math.max(
      0,
      Math.floor(((rect.min.y - camera.bottom) / height) * MAP_SIZE) - 4
    );
    const y1 = Math.min(
      MAP_SIZE,
      Math.ceil(((rect.max.y - camera.bottom) / height) * MAP_SIZE) + 4
    );
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) return;
    camera.setViewOffset(MAP_SIZE, MAP_SIZE, x0, MAP_SIZE - y1, w, h);
    target.viewport.set(x0, y0, w, h);
    target.scissor.set(x0, y0, w, h);
    target.scissorTest = true;
    renderAll();
    camera.clearViewOffset();
    target.viewport.set(0, 0, MAP_SIZE, MAP_SIZE);
    target.scissor.set(0, 0, MAP_SIZE, MAP_SIZE);
    target.scissorTest = false;
  }

  function addShip(rocket) {
    const proxy = new THREE.Mesh(
      rocket.userData.visualMesh.geometry,
      shipMaterial
    );
    proxy.matrixAutoUpdate = false;
    proxy.matrixWorldAutoUpdate = false;
    proxy.frustumCulled = false;
    shipScene.add(proxy);
    ships.push({ rocket: rocket, proxy: proxy });
  }

  // Once per frame, for all pictures.
  function drawShips() {
    let count = 0;
    for (const { rocket, proxy } of ships) {
      proxy.visible = rocket.visible;
      if (!rocket.visible) continue;
      const mesh = rocket.userData.visualMesh;
      mesh.updateWorldMatrix(true, false);
      place.setFromMatrixPosition(mesh.matrixWorld);
      uniforms.uShipShadows.value[count]
        .copy(place)
        .applyMatrix3(uniforms.uShipShadowTurn.value)
        .negate()
        .add(middle);
      place.applyMatrix4(fromSun).negate();
      place.x += shipWidth * (count + 0.5);
      proxy.matrixWorld.copy(fromSun).setPosition(place);
      proxy.matrixWorld.multiply(mesh.matrixWorld);
      count++;
    }
    uniforms.uShipShadowCount.value = count;
    render(shipCamera, shipScene, shipTarget);
  }

  return {
    renderAll: renderAll,
    refreshChanged: refreshChanged,
    addShip: addShip,
    drawShips: drawShips,
  };
}
