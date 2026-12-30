import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import packageJson from './package.json' with { type: 'json' };

function runGit(args, fallback) {
  try {
    return execSync('git ' + args, {
      cwd: import.meta.dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return fallback;
  }
}

function getBuildInfo() {
  const commit = runGit('rev-parse --short=12 HEAD', 'unknown');
  const branch = runGit('rev-parse --abbrev-ref HEAD', 'unknown');
  const isChanged = runGit('status --short', '') !== '';

  return {
    version: packageJson.version,
    commit: commit + (isChanged ? ' + changes, ' : ', ') + branch,
    builtAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
  };
}

// Makes the result of getValue() importable under a virtual module id. A
// leading \0 keeps other plugins away from the module.
function virtualModule(id, exportName, getValue) {
  return {
    name: id,
    resolveId(source) {
      return source === id ? '\0' + id : null;
    },
    load(resolvedId) {
      if (resolvedId !== '\0' + id) return null;
      return `export const ${exportName} = ${JSON.stringify(getValue())};`;
    },
  };
}

// Leaves out of the pages what stands between <!-- demo --> and <!-- /demo -->,
// or in the demo what stands between <!-- online --> and <!-- /online -->.
function leaveOut(name) {
  const block = new RegExp(`<!-- ${name} -->.*?<!-- /${name} -->`, 'gs');
  return {
    name: 'leave-out',
    transformIndexHtml: {
      order: 'pre',
      handler: function (html) {
        return html.replace(block, '');
      },
    },
  };
}

// With `--mode demo` the game has no rooms and needs nothing but a web server
// for files.
export default defineConfig(({ mode }) => ({
  plugins: [
    virtualModule('virtual:build-info', 'buildInfo', getBuildInfo),
    leaveOut(mode === 'demo' ? 'online' : 'demo'),
  ],
  // The game runs in any folder of a server.
  base: './',
  build: {
    // Apart from the files of public/, whose names stay the same when they change:
    // see public/_headers.
    assetsDir: 'build',
    // Minifying drops the notices that the licenses of packages ask to keep.
    license: { fileName: 'licenses.txt' },
    rolldownOptions: { input: ['index.html', 'game.html'] },
  },
  server: {
    host: 'localhost',
    port: 3000,
    // The rooms run in a server of their own, see `npm run rooms`.
    proxy: { '/rooms': { target: 'ws://localhost:8787', ws: true } },
  },
}));
