import * as THREE from 'three';

// Merges boxes [x, y, z, width, height, depth, color] into one geometry. The
// color is optional; when given it ends up in the vertex colors.
export function createBoxGeometry(boxes) {
  const positions = [];
  const normals = [];
  const colors = [];
  const color = new THREE.Color();
  for (let i = 0; i < boxes.length; i++) {
    const [x, y, z, width, height, depth, tint] = boxes[i];
    const box = new THREE.BoxGeometry(width, height, depth).toNonIndexed();
    box.translate(x, y, z);
    positions.push.apply(positions, box.attributes.position.array);
    normals.push.apply(normals, box.attributes.normal.array);
    color.set(tint == null ? 0xffffff : tint);
    for (let k = 0; k < box.attributes.position.count; k++) {
      colors.push(color.r, color.g, color.b);
    }
    box.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}
