import * as THREE from 'three';
import { SECTION_H } from './dimensions.js';

// Corner attributes shared by every quad geometry: position.xy is the (u, v)
// corner that the vertex shader stretches to the quad's size.
const quadCorners = new THREE.BufferAttribute(
  new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]),
  3
);
const quadIndex = new THREE.BufferAttribute(
  new Uint16Array([0, 1, 2, 2, 1, 3]),
  1
);

function releaseArray() {
  this.array = null;
}

// `words` holds two packed words per quad, see mesher.js.
function createQuadGeometry(words, data, horizontal) {
  const geometry = new THREE.InstancedBufferGeometry();
  const quads = new THREE.InstancedBufferAttribute(words, 2);
  quads.onUpload(releaseArray);
  geometry.setAttribute('position', quadCorners);
  geometry.setAttribute('quad', quads);
  geometry.setIndex(quadIndex);
  geometry.instanceCount = words.length / 2;
  setBounds(geometry, horizontal, data.minY, data.maxY);
  return geometry;
}

function setBounds(geometry, horizontal, minY, maxY) {
  geometry.boundingBox = new THREE.Box3(
    new THREE.Vector3(0, minY, 0),
    new THREE.Vector3(horizontal, maxY, horizontal)
  );
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(
    new THREE.Sphere()
  );
}

function createBladeTemplate() {
  // Three crossed blades; x = side, y = height 0..1, z = blade number.
  const positions = [];
  const index = [];
  for (let blade = 0; blade < 3; blade++) {
    const o = blade * 4;
    positions.push(-1, 0, blade, 1, 0, blade, -1, 1, blade, 1, 1, blade);
    index.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }
  return createTemplate(positions, index);
}

function createTemplate(positions, index) {
  return {
    position: new THREE.BufferAttribute(new Float32Array(positions), 3),
    index: new THREE.BufferAttribute(new Uint16Array(index), 1),
  };
}

const PLANT_STRIPS = 6;
const PLANT_ROWS = 7;

// x = side, y = row, z = strip number, see plant-material.js.
function createPlantTemplate() {
  const positions = [];
  const index = [];
  for (let strip = 0; strip < PLANT_STRIPS; strip++) {
    for (let row = 0; row < PLANT_ROWS; row++) {
      const o = positions.length / 3;
      positions.push(-1, row, strip, 1, row, strip);
      if (row === PLANT_ROWS - 1) continue;
      index.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
  }
  return createTemplate(positions, index);
}

const blades = createBladeTemplate();
const strips = createPlantTemplate();

// One copy of `template` for every word of `words`. `reach` is how far the
// shader takes it out of its section.
function createGrowthGeometry(template, name, words, data, reach) {
  const geometry = new THREE.InstancedBufferGeometry();
  const roots = new THREE.InstancedBufferAttribute(words, 1);
  roots.onUpload(releaseArray);
  geometry.setAttribute('position', template.position);
  geometry.setAttribute(name, roots);
  geometry.setIndex(template.index);
  geometry.instanceCount = words.length;
  setBounds(geometry, 32, data.minY, data.maxY);
  geometry.boundingBox.expandByScalar(reach);
  return geometry;
}

function createTuftGeometry(data) {
  return createGrowthGeometry(blades, 'tuft', data.tufts, data, 2);
}

function createPlantGeometry(data) {
  return createGrowthGeometry(strips, 'plant', data.plants, data, 64);
}

// Puts lists of words of the sections of a column together, `stride` words for
// each thing. `lift` raises the first of them by the height of a section.
function joinWords(sections, name, stride, lift) {
  let length = 0;
  for (const data of sections) if (data) length += data[name].length;
  const joined = new Uint32Array(length);
  let start = 0;
  sections.forEach(function (data, level) {
    if (!data) return;
    joined.set(data[name], start);
    const end = start + data[name].length;
    for (let i = start; i < end; i += stride) joined[i] += level * lift;
    start = end;
  });
  return joined;
}

// Makes one mesh of those of the sections above each other, from the lowest up.
// Some of them may be null. Quads have room for the height of the whole level,
// tufts and plants for the number of the section, see mesher.js.
function joinSections(sections) {
  let minY = Infinity;
  let maxY = 0;
  sections.forEach(function (data, level) {
    if (!data) return;
    minY = Math.min(minY, level * SECTION_H + data.minY);
    maxY = Math.max(maxY, level * SECTION_H + data.maxY);
  });
  return {
    quads: joinWords(sections, 'quads', 2, SECTION_H << 6),
    clear: joinWords(sections, 'clear', 2, SECTION_H << 6),
    tufts: joinWords(sections, 'tufts', 1, 1 << 20),
    plants: joinWords(sections, 'plants', 1, 1 << 20),
    minY: minY,
    maxY: maxY,
  };
}

export {
  createQuadGeometry,
  createTuftGeometry,
  createPlantGeometry,
  joinSections,
};
