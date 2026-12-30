import * as THREE from 'three';
import { isBurning } from '../game/burning.js';
import { clamp01 } from '../math.js';
import {
  MAX_ECHOES,
  MAX_TRAIL_POINTS,
  TRAIL_SHIPS,
} from '../render/shared-uniforms.js';

// How fast a wave of light runs through the rock, in voxels per second.
const WAVE_SPEED = 130;
const BLAST_REACH = 90;
const BLAST_LIGHT = 1.4;
const BEAT_LIGHT = 1.6;
const STEPS_BETWEEN_POINTS = 20;
const TRAIL_SECONDS = 4;
// Pure colors would leave two of the three channels black.
const PALE = 0.12;

// Veins of light that sleep in the rock (MAT.VEIN). They wake around every
// ship and glow on in its color for a while, so that ships can be tracked.
// Waves of light run through the whole level: a large one from each beat of its
// heart, and a small one from every blast. shared-uniforms.js and
// terrain-material.js draw all of it.
//
// config: { heart: [x, y, z], period (seconds), reach, tint, tracks }
// With `tracks` = { seconds, glide } ships leave longer tracks, but only while
// their engines burn: one that glides wakes the veins no more than `glide`, 0..1.
export function createVeins(stage, config) {
  const { uniforms } = stage;
  const { seconds: trailSeconds, glide } = config.tracks || {
    seconds: TRAIL_SECONDS,
    glide: 1,
  };
  // The points of a ship outlast its track.
  const pointsPerShip = Math.min(
    MAX_TRAIL_POINTS,
    Math.ceil((trailSeconds * 60) / STEPS_BETWEEN_POINTS) + 1
  );
  uniforms.uTrailPoints.value = pointsPerShip;
  const heart = new THREE.Vector3().fromArray(config.heart);
  const echoes = uniforms.uEchoes.value;
  const echoColors = uniforms.uEchoColors.value;
  const trailPoints = uniforms.uTrails.value;
  const trailColors = uniforms.uTrailColors.value;
  const waves = [];
  for (let i = 0; i < MAX_ECHOES; i++) {
    waves.push({
      center: new THREE.Vector3(),
      radius: 0,
      reach: 0,
      light: 0,
    });
  }
  const trails = [];
  const color = new THREE.Color();
  let beats = -1;
  let lastTime = uniforms.uTime.value;

  // A wave takes the place of the one that has the least way left to go.
  function send(center, reach, light) {
    let wave = waves[0];
    for (const other of waves) {
      if (other.reach - other.radius < wave.reach - wave.radius) wave = other;
    }
    wave.center.copy(center);
    wave.radius = 0;
    wave.reach = reach;
    wave.light = light;
  }

  function addTrail(ship) {
    const index = trails.length;
    color.set(ship.rocket.userData.livery.hull).addScalar(PALE);
    trailColors[index].setFromColor(color);
    const trail = { ship: ship, first: index * pointsPerShip, at: 0, steps: 0 };
    trails.push(trail);
    uniforms.uTrailCount.value = trails.length * pointsPerShip;
    return trail;
  }

  function trailOf(ship) {
    for (const trail of trails) if (trail.ship === ship) return trail;
    return trails.length < TRAIL_SHIPS ? addTrail(ship) : null;
  }

  return {
    // Once per physics step and ship.
    follow: function (ship) {
      const trail = trailOf(ship);
      if (!trail || !ship.physics.state.active) return;
      trail.steps++;
      if (trail.steps >= STEPS_BETWEEN_POINTS) {
        trail.steps = 0;
        trail.at = (trail.at + 1) % pointsPerShip;
        trailPoints[trail.first + trail.at].w = 0;
      }
      const { x, y, z } = ship.rocket.position;
      const point = trailPoints[trail.first + trail.at];
      const light = isBurning(ship) ? 1 : Math.max(glide, point.w);
      point.set(x, y, z, light);
    },
    blast: function (position, strength) {
      send(position, BLAST_REACH * strength, BLAST_LIGHT * strength);
    },
    // Once per frame. Calls onBeat when the heart beats.
    update: function (onBeat) {
      const time = uniforms.uTime.value;
      const seconds = time - lastTime;
      lastTime = time;
      const beat = Math.floor(time / config.period);
      if (beat !== beats) {
        beats = beat;
        send(heart, config.reach, BEAT_LIGHT);
        if (onBeat) onBeat(heart);
      }

      let count = 0;
      for (const wave of waves) {
        if (wave.radius >= wave.reach) continue;
        wave.radius += WAVE_SPEED * seconds;
        const left = clamp01(1 - wave.radius / wave.reach);
        const light = wave.light * Math.sqrt(left);
        const { x, y, z } = wave.center;
        echoes[count].set(x, y, z, wave.radius);
        echoColors[count].fromArray(config.tint).multiplyScalar(light);
        count++;
      }
      uniforms.uEchoCount.value = count;
      for (const point of trailPoints) {
        point.w = Math.max(0, point.w - seconds / trailSeconds);
      }
    },
  };
}
