// Records the film of the start menu, see src/film/. Needs ffmpeg.
//   npm run film
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { FADE, LOOP, LOOP_FROM } from '../src/film/script.js';
import { startReviewBrowser } from './review-browser.js';

const OUT_DIR = 'public/assets/film';
const SIZE = { width: 1280, height: 1120 };
const FPS = 60;
// Quality of the video: lower is better and larger.
const CRF = 28;

// Writes the film in two parts, as bare H.264 for src/menu-film.js. The first one
// leads into the second, and the end of the second fades into the pictures before
// its start, so that it can go on for ever. The very first picture is kept as
// well.
function startEncoder() {
  const cut = [
    '[0:v]scale=out_range=tv:out_color_matrix=bt709,format=yuv420p,split=3[a][b][c]',
    '[a]trim=end=' + LOOP_FROM + '[intro]',
    '[b]trim=start=' + LOOP_FROM + ',setpts=PTS-STARTPTS[body]',
    `[c]trim=${LOOP_FROM - FADE}:${LOOP_FROM},setpts=PTS-STARTPTS[lead]`,
    `[body][lead]xfade=duration=${FADE}:offset=${LOOP - FADE}[loop]`,
  ].join(';');
  // The player counts on a delimiter before each picture and on pictures that
  // are stored in the order in which they are shown. xfade raises the color
  // format to yuv444p, which Firefox can't play.
  const format =
    `-c:v libx264 -preset slow -crf ${CRF} -pix_fmt yuv420p -bf 0 ` +
    '-x264-params aud=1 ' +
    '-colorspace bt709 -color_primaries bt709 -color_trc bt709';
  const options = format.split(' ');
  return spawn(
    'ffmpeg',
    ['-v', 'error', '-y', '-f', 'mjpeg', '-framerate', String(FPS), '-i', '-']
      .concat(['-filter_complex', cut])
      .concat(['-map', '[intro]', ...options, OUT_DIR + '/intro.h264'])
      .concat(['-map', '[loop]', ...options, OUT_DIR + '/loop.h264'])
      .concat(['-map', '0:v', '-frames:v', '1', '-q:v', '5'])
      .concat(['-update', '1', OUT_DIR + '/poster.jpg']),
    { stdio: ['pipe', 'inherit', 'inherit'] }
  );
}

// Plays the next picture and returns it as a JPEG, encoded as text.
async function takeFrame(seconds) {
  const { advance, settle, stage } = window.__film;
  advance(seconds);
  await settle();
  stage.render();
  return document
    .getElementById('c')
    .toDataURL('image/jpeg', 0.96)
    .replace(/^.*,/, '');
}

const browser = await startReviewBrowser();
try {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const page = await browser.openFilm(SIZE);
  const encoder = startEncoder();
  const done = once(encoder, 'close');
  const count = Math.round((LOOP_FROM + LOOP) * FPS);
  for (let i = 0; i < count; i++) {
    const frame = await page.evaluate(takeFrame, 1 / FPS);
    const picture = Buffer.from(frame, 'base64');
    if (!encoder.stdin.write(picture)) await once(encoder.stdin, 'drain');
  }
  encoder.stdin.end();
  const [code] = await done;
  if (code !== 0) throw new Error('ffmpeg failed');
} finally {
  await browser.close();
}
