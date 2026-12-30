import { createAudioSystem } from './audio/index.js';
import { createTitleAudio } from './audio/title.js';
import { initControls } from './controls.js';
import { HAS_ROOMS, readGameConfig, startGame } from './game-config.js';
import { watchFullscreenKey } from './fullscreen.js';
import { createGameLoop } from './game-loop.js';
import { enterRoom } from './family-code.js';
import { createGameMenu } from './game-menu.js';
import { pickLiveries } from './game/liveries.js';
import { getSeatLiveries, getSeatTeams } from './game/teams.js';
import { remindOfGamepad, watchGamepad } from './gamepad-status.js';
import { getLevelById, hasLevelId } from './levels/index.js';
import { createLoadingScreen, showFailure } from './loading-screen.js';
import { showPadGuide } from './pad-guide.js';
import { createStage } from './render/stage.js';
import { createCamera, createRenderer, followWindow } from './renderer.js';
import { isReviewRequested, startReview } from './review.js';
import { createRocket } from './rocket.js';
import { showToast } from './ui.js';

// So that everybody can read where they are going, and why.
const MOVE_DELAY_MS = 1600;

// What has to end when the game can't go on.
let openRoom = null;
let runningGame = null;
// The first error. Those that follow from it tell the player nothing.
let failure = null;

function fail(error) {
  if (runningGame) runningGame.stop();
  if (openRoom) openRoom.leave();
  failure = failure || error;
  showFailure(
    (runningGame ? 'The game has stopped: ' : 'Could not start: ') +
      failure.message
  );
  console.error('The game has failed:', error);
}

// Nothing interrupts what main() waits for, so it has to ask afterwards.
function stopIfFailed() {
  if (failure) throw failure;
}

function failWithoutPicture() {
  fail(new Error('the graphics card has lost the picture. Reload the page.'));
}

async function main() {
  const loadingScreen = createLoadingScreen();
  const gameConfig = readGameConfig();
  if (new URLSearchParams(window.location.search).has('film')) {
    const { startFilm } = await import('./film/index.js');
    await startFilm();
    loadingScreen.hide();
    return;
  }
  const isReviewing = isReviewRequested();
  let hidePadGuide = null;
  if (!isReviewing) {
    watchFullscreenKey();
    watchGamepad();
    hidePadGuide = showPadGuide();
  }
  if (!gameConfig.isChosen && !isReviewing) {
    loadingScreen.hide();
    createGameMenu(createTitleAudio()).showStartMenu(gameConfig);
    return;
  }

  // Before the player takes a seat in a room.
  const renderer = createRenderer(failWithoutPicture);
  let room = null;
  if (HAS_ROOMS && gameConfig.room && !isReviewing) {
    room = await enterRoom(gameConfig);
    openRoom = room;
    stopIfFailed();
    // Everybody in it flies in the same level and the same kind of match.
    gameConfig.levelId = room.levelId;
    gameConfig.mode = room.mode;
    gameConfig.rivals = room.rivals;
    gameConfig.teams = getSeatTeams(room);
    if (!hasLevelId(room.levelId)) throw new Error('the room is outdated.');
    room.onMove = function ({ level, mode, rivals, seat, name }) {
      const pilot = name || getSeatLiveries(gameConfig)[seat].name;
      showToast(getLevelById(level).name, 'Next level, picked by ' + pilot);
      setTimeout(function () {
        const next = { levelId: level, mode, rivals };
        startGame(Object.assign({}, gameConfig, next));
      }, MOVE_DELAY_MS);
    };
    room.onOutdated = function () {
      startGame(gameConfig);
    };
  }
  const level = getLevelById(gameConfig.levelId);
  loadingScreen.setLevel(level);
  if (!isReviewing) loadingScreen.setMode(gameConfig.mode);
  loadingScreen.setWarning(gameConfig.warnings.join(' '));
  function showProgress(progress) {
    loadingScreen.setProgress(progress * 0.98, 'Building the level');
  }

  const cameras = [];
  const viewCount = isReviewing ? 1 : gameConfig.players;
  while (cameras.length < viewCount) cameras.push(createCamera());
  followWindow(renderer, cameras);
  if (isReviewing) {
    document.body.classList.add('level-review-mode');
    const [camera] = cameras;
    await startReview(renderer, camera, level, showProgress);
    stopIfFailed();
    loadingScreen.hide();
    return;
  }

  const audioSystem = createAudioSystem(level.ambience);

  const stage = await createStage(renderer, level, level.start, showProgress);
  if (room) await room.historyIsComplete;
  stopIfFailed();
  const { players } = gameConfig;
  const liveries = room ? getSeatLiveries(room) : pickLiveries(gameConfig);
  const rockets = liveries.map(createRocket);
  stage.scene.add(...rockets);
  rockets.forEach(stage.addShip);

  const gameLoop = createGameLoop({
    stage: stage,
    cameras: cameras,
    playerRockets: room ? [rockets[room.seat]] : rockets.slice(0, players),
    rivalRockets: room ? [] : rockets.slice(players),
    seatRockets: rockets,
    room: room,
    pollInputs: initControls(players),
    audioSystem: audioSystem,
    level: level,
    gameConfig: gameConfig,
    onFail: fail,
  });
  runningGame = gameLoop;
  if (room) {
    loadingScreen.setProgress(0.98, 'Catching up with the others...');
    await gameLoop.join();
  }
  audioSystem.playOn();
  await stage.pipeline.compile(stage.scene, cameras[0]);
  stopIfFailed();
  loadingScreen.setProgress(1, 'Launch ready');
  loadingScreen.hide();
  hidePadGuide();
  remindOfGamepad();
  gameLoop.start();
}

main().catch(fail);
