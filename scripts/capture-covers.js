// Takes the pictures that stand for the levels in the menu, of all levels or of
// those that are named.
//   npm run covers -- [level-id ...]
import fs from 'node:fs';
import { getLevelById, LEVELS } from '../src/levels/index.js';
import { captureView, startReviewBrowser } from './review-browser.js';

const OUT_DIR = 'public/assets/levels';
const SIZE = { width: 1200, height: 960 };

const ids = process.argv.slice(2);
const levels = ids.length > 0 ? ids.map(getLevelById) : LEVELS;
const browser = await startReviewBrowser();

try {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const { id, views, cover = 0 } of levels) {
    const page = await browser.open(id, SIZE);
    await captureView(page, views[cover], {
      path: OUT_DIR + '/' + id + '.jpg',
      type: 'jpeg',
      quality: 72,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
