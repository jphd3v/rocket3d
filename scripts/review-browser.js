import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Starts the game in a browser without a window. `open` loads a level in the
// review mode of src/review.js, `openFilm` the film of src/film/, `openMatch` a
// match, `openEmpty` a page with nothing on it. `prepare` runs in the page before the game does.
export async function startReviewBrowser() {
  const server = await createServer({ server: { port: 0 } });
  await server.listen();
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-gpu', '--ignore-gpu-blocklist'],
  });

  // Opens the game and waits for it to put `ready` on the window.
  async function openGame(query, ready, viewport, prepare) {
    const page = await browser.newPage({ viewport: viewport });
    if (prepare) await page.addInitScript(prepare);
    page.on('pageerror', function (error) {
      console.error(error);
    });
    await page.goto(server.resolvedUrls.local[0] + 'game.html?' + query);
    await page.waitForFunction('window.' + ready, null, { timeout: 90000 });
    return page;
  }

  return {
    open: function (levelId, viewport) {
      const query = new URLSearchParams({
        review: 1,
        level: levelId,
      });
      return openGame(query, '__review', viewport);
    },
    openMatch: function (levelId, rivals, ready, viewport, prepare) {
      const query = new URLSearchParams({
        level: levelId,
        rivals: rivals,
        // The same weapons each time.
        luck: 1,
      });
      return openGame(query, ready, viewport, prepare);
    },
    openEmpty: function (viewport) {
      return browser.newPage({ viewport: viewport });
    },
    openFilm: function (viewport) {
      return openGame('film=1', '__film', viewport);
    },
    close: async function () {
      await browser.close();
      await server.close();
    },
  };
}

// Takes a picture of one of a level's `views`.
export async function captureView(page, view, options) {
  await page.evaluate(function ({ from, to, fov, time }) {
    window.__review.look(from, to, fov, time);
  }, view);
  await page.screenshot(options);
  console.log(options.path);
}
