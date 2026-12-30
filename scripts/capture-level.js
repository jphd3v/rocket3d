// Saves one screenshot for each entry in a level's `views`.
//   npm run review:capture -- <level-id>
import fs from 'node:fs';
import path from 'node:path';
import { getLevelById, hasLevelId } from '../src/levels/index.js';
import { captureView, startReviewBrowser } from './review-browser.js';

const levelId = process.argv[2] || 'level9';

if (!hasLevelId(levelId)) {
  console.error('Unknown level: ' + levelId);
  process.exit(1);
}

const { views } = getLevelById(levelId);
const outDir = path.join('output', 'level-review', levelId);
const browser = await startReviewBrowser();

try {
  const page = await browser.open(levelId, { width: 1280, height: 720 });
  fs.mkdirSync(outDir, { recursive: true });
  for (let i = 0; i < views.length; i++) {
    await captureView(page, views[i], { path: path.join(outDir, i + '.png') });
  }
} finally {
  await browser.close();
}
