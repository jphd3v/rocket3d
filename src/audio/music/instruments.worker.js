import { createInstruments } from './instruments.js';

const instruments = createInstruments();
postMessage(
  instruments,
  instruments.flatMap(function ({ waves }) {
    return waves.map(function (wave) {
      return wave.buffer;
    });
  })
);
