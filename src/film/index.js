import { createStage } from '../render/stage.js';
import { createCamera, createRenderer, followWindow } from '../renderer.js';
import { updateVoxelWorld } from '../world/voxel-world.js';
import { filmCave } from './cave.js';
import { createFilm } from './film.js';

const POLL_MS = 4;

// Loads the film of the start menu and leaves it to scripts/capture-film.js,
// which records it through window.__film.
export async function startFilm() {
  document.body.classList.add('level-review-mode');
  const renderer = createRenderer();
  const camera = createCamera();
  followWindow(renderer, [camera]);
  const stage = await createStage(
    renderer,
    filmCave,
    filmCave.start,
    function () {}
  );
  const advance = createFilm(stage, camera);
  const { world } = stage;

  // Waits until the terrain shows all that has changed.
  async function settle() {
    while (world.dirtySections.size + world.busySections.size > 0) {
      updateVoxelWorld(world, [camera.position], world.now);
      await new Promise(function (resolve) {
        setTimeout(resolve, POLL_MS);
      });
    }
  }
  await settle();
  window.__film = { stage: stage, advance: advance, settle: settle };
}
