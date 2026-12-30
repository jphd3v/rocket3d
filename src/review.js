import * as THREE from 'three';
import { createStage } from './render/stage.js';

// Static inspection mode: /?level=<id>&review=1 loads the level without any
// gameplay and hands camera control to scripts through window.__review.
export function isReviewRequested() {
  return new URLSearchParams(window.location.search).get('review') === '1';
}

export async function startReview(renderer, camera, level, onProgress) {
  const stage = await createStage(renderer, level, level.start, onProgress);
  stage.addView({ camera: camera, index: 0, ship: null });
  const target = new THREE.Vector3();
  let elapsed = 10;
  let now = 0;

  // `time` is in seconds, for what comes and goes.
  function look(position, at, fov, time) {
    if (time) elapsed = time;
    camera.position.fromArray(position);
    camera.fov = fov || 70;
    camera.updateProjectionMatrix();
    camera.lookAt(target.fromArray(at));
    camera.updateMatrixWorld();
    // Several frames let exposure, LODs and reflections settle.
    for (let i = 0; i < 40; i++) {
      elapsed += 0.1;
      now += 200;
      stage.update(elapsed, 0.1, now);
    }
    stage.render();
    stage.render();
  }

  window.__review = {
    stage: stage,
    look: look,
    again: stage.render,
  };
}
