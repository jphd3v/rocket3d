const FILES = 'assets/film/';
const FPS = 60;
// H.264, high profile, level 4.2.
const FORMAT = { codec: 'avc1.64002a', codedWidth: 1280, codedHeight: 1120 };
// How many pictures are decoded ahead.
const AHEAD = 12;
// After a longer break, such as in a hidden tab or behind the picture of a level,
// the film goes on where it was.
const MAX_STEP_MS = 100;

// Cuts a file into its pictures. Each starts with an access unit delimiter: the
// bytes 0, 0, 0, 1, 9.
function cutPictures(bytes) {
  const starts = [];
  for (let i = bytes.indexOf(9); i !== -1; i = bytes.indexOf(9, i + 1)) {
    if (
      bytes[i - 1] === 1 &&
      bytes[i - 2] === 0 &&
      bytes[i - 3] === 0 &&
      bytes[i - 4] === 0
    ) {
      starts.push(i - 4);
    }
  }
  return starts.map(function (start, i) {
    return bytes.subarray(start, starts[i + 1]);
  });
}

async function loadPictures(name) {
  const response = await fetch(FILES + name);
  if (!response.ok) throw new Error(name + ': ' + response.status);
  return cutPictures(new Uint8Array(await response.arrayBuffer()));
}

// Draws the intro and then the loop, over and over, on a canvas.
function play(canvas, intro, loop) {
  const pictures = intro.concat(loop);
  const context = canvas.getContext('2d', { alpha: false });
  // Decoded pictures that wait for their turn.
  const waiting = [];
  let sent = 0;
  let shown = 0;
  let elapsed = 0;
  let last = performance.now();
  const decoder = new VideoDecoder({
    output: function (frame) {
      waiting.push(frame);
    },
    error: console.error,
  });
  decoder.configure(FORMAT);

  function decodeNext() {
    const index =
      sent < pictures.length
        ? sent
        : intro.length + ((sent - intro.length) % loop.length);
    decoder.decode(
      new EncodedVideoChunk({
        type: index === 0 || index === intro.length ? 'key' : 'delta',
        timestamp: (sent * 1e6) / FPS,
        data: pictures[index],
      })
    );
    sent++;
  }

  function draw(now) {
    if (decoder.state === 'closed') return;
    requestAnimationFrame(draw);
    if (canvas.matches('.is-previewing *')) return;
    while (sent < shown + AHEAD) decodeNext();
    // The clock waits for the decoder.
    if (waiting.length > 0) elapsed += Math.min(now - last, MAX_STEP_MS);
    last = now;
    const due = Math.floor((elapsed * FPS) / 1000);
    let frame = null;
    while (waiting.length > 0 && shown <= due) {
      if (frame) frame.close();
      frame = waiting.shift();
      shown++;
    }
    if (!frame) return;
    context.drawImage(frame, 0, 0);
    frame.close();
  }
  requestAnimationFrame(draw);
}

// Plays the film of the start menu, which scripts/capture-film.js records: an
// intro, and a loop that follows it for ever. Until it is loaded its first
// picture stands there, and for good if the player wants no motion or the
// browser can't decode it. A <video> would need the player's permission to start
// by itself in some browsers.
export async function playMenuFilm() {
  const film = document.getElementById('menu-film');
  film.style.backgroundImage = `url(${FILES}poster.jpg)`;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!window.VideoDecoder) return;
  const { supported } = await VideoDecoder.isConfigSupported(FORMAT);
  if (!supported) return;
  const [intro, loop] = await Promise.all(
    ['intro.h264', 'loop.h264'].map(loadPictures)
  );
  const canvas = document.createElement('canvas');
  canvas.width = FORMAT.codedWidth;
  canvas.height = FORMAT.codedHeight;
  film.append(canvas);
  play(canvas, intro, loop);
}
