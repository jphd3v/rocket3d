import * as THREE from 'three';

const VERTICES_PER_BOX = 36;

const vertexHead = /* glsl */ `
in vec3 boxCenter;
in vec4 openSides;
in vec4 openCorners;
out vec3 vInBox;
flat out vec3 vEyeFromBox;
flat out vec4 vOpenSides;
flat out vec4 vOpenCorners;
void main() {
  vInBox = position - boxCenter;
  vEyeFromBox = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz - boxCenter;
  vOpenSides = openSides;
  vOpenCorners = openCorners;
`;

const fragmentHead = /* glsl */ `
uniform mat3 normalMatrix;
in vec3 vInBox;
flat in vec3 vEyeFromBox;
flat in vec4 vOpenSides;
flat in vec4 vOpenCorners;

// An edge belongs to the outline if the side behind it is open and turned away
// from the eye. Of each pair of sides only the nearer one can be behind it.
vec3 rimLight(vec3 paint) {
  vec3 side = sign(vInBox);
  vec3 gap = 0.5 - abs(vInBox);
  vec3 isOpen = vec3(side.x > 0.0 ? vOpenSides.x : vOpenSides.y, 1.0,
    side.z > 0.0 ? vOpenSides.z : vOpenSides.w);
  // A wall goes on where the next box stands corner to corner with this one.
  if (gap.y > 0.001) {
    vec2 corner = side.x > 0.0 ? vOpenCorners.xy : vOpenCorners.zw;
    isOpen.xz *= side.z > 0.0 ? corner.x : corner.y;
  }
  vec3 isBehind = isOpen * step(vEyeFromBox * side, vec3(0.5));
  // Never thinner than the brush strokes leave visible.
  vec3 pixel = fwidth(vInBox);
  vec3 width = clamp(pixel * 2.2, 0.13, 0.3);
  vec3 band = isBehind * (1.0 - smoothstep(width - pixel * 0.5, width + pixel * 0.5, gap));
  vec3 toSun = directionalLights[0].direction * normalMatrix;
  vec3 facing = step(0.25, side * toSun) * band;
  float shine = max(facing.x, max(facing.y, facing.z));
  float rim = max(band.x, max(band.y, band.z));
  return mix(paint, vec3(1.0), 0.45) * rim * 0.75
    + directionalLights[0].color * shine * 0.5;
}
void main() {
`;

// 0 where a box stands, else 1.
function openAt(boxes, x, z) {
  const isTaken = boxes.some(function (box) {
    return box.x === x && box.z === z;
  });
  return isTaken ? 0 : 1;
}

// A bright line on the inside of a ship's outline, brighter where the sun is
// behind it. `geometry` consists of `boxes` with edges of 1 in one flat layer.
export function addRimLight(geometry, material, boxes) {
  const centers = [];
  const sides = [];
  const corners = [];
  for (const { x, y, z } of boxes) {
    for (let i = 0; i < VERTICES_PER_BOX; i++) {
      centers.push(x, y, z);
      sides.push(
        openAt(boxes, x + 1, z),
        openAt(boxes, x - 1, z),
        openAt(boxes, x, z + 1),
        openAt(boxes, x, z - 1)
      );
      corners.push(
        openAt(boxes, x + 1, z + 1),
        openAt(boxes, x + 1, z - 1),
        openAt(boxes, x - 1, z + 1),
        openAt(boxes, x - 1, z - 1)
      );
    }
  }
  for (const [name, values, size] of [
    ['boxCenter', centers, 3],
    ['openSides', sides, 4],
    ['openCorners', corners, 4],
  ]) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  }
  material.onBeforeCompile = function (shader) {
    shader.vertexShader = shader.vertexShader.replace(
      'void main() {',
      vertexHead
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', fragmentHead)
      .replace(
        '#include <opaque_fragment>',
        'outgoingLight += rimLight(diffuseColor.rgb);\n#include <opaque_fragment>'
      );
  };
}
