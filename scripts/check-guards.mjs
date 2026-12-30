// Fails when a change lowers the bar of the checks instead of meeting it.
//
// Compares the working tree with GUARD_BASE, or with the merge base of HEAD and
// origin/master. `--staged` checks only the staged diff.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const SUPPRESSIONS = 'oxlint-suppressions.json';
const OXLINT_CONFIG = '.oxlintrc.json';
const ESLINT_CONFIG = 'eslint.config.js';
// What both linters take when the rule names no maximum.
const DEFAULT_COMPLEXITY = 20;
const LINT_CONFIG = /^(eslint\.config\.js|\.oxlintrc\.json)$/;
const SCOPE = [
  '--',
  '.',
  ':!scripts/check-guards.mjs',
  ':!package-lock.json',
  ':!*.md',
];
const BANNED = [
  [/eslint-disable|oxlint-disable|@ts-ignore/, 'a suppressed check'],
  [/\b(TODO|FIXME|XXX|HACK)\b/, 'a mark of unfinished work'],
];

const isStaged = process.argv.includes('--staged');
const base = isStaged ? 'HEAD' : process.env.GUARD_BASE || findBase();
const problems = [];

if (!base) {
  console.log('Guard skipped: there is no origin/master to compare with.');
  process.exit();
}

checkAddedLines();
checkSuppressions();
// A staged change has no commit message yet that could give the reason.
if (!isStaged) {
  checkDependencies();
  checkLimits(
    OXLINT_CONFIG,
    listOxlintBlocks(show(base, OXLINT_CONFIG)),
    listOxlintBlocks(readFileSync(OXLINT_CONFIG, 'utf8'))
  );
  checkLimits(
    ESLINT_CONFIG,
    await importEslintBlocks(base),
    await importEslintBlocks()
  );
}

if (problems.length) {
  console.error(`Guard failed, compared with ${base.slice(0, 12)}:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('Guard passed.');

function checkAddedLines() {
  const range = isStaged ? '--cached' : base;
  const diff = git(
    'diff',
    '--unified=0',
    '--no-color',
    '--no-ext-diff',
    '--dst-prefix=b/',
    range,
    ...SCOPE
  );
  let file = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.slice('+++ b/'.length);
    } else if (line.startsWith('+')) {
      checkLine(file, line.slice(1).trim());
    }
  }
}

function checkLine(file, text) {
  for (const [pattern, name] of BANNED) {
    if (pattern.test(text)) problems.push(`${file} adds ${name}: ${text}`);
  }
  if (LINT_CONFIG.test(file) && /['"](off|warn)['"]/.test(text)) {
    problems.push(`${file} weakens a rule: ${text}`);
  }
}

// Totals for each rule, so that a file with findings can be renamed.
function checkSuppressions() {
  const before = show(base, SUPPRESSIONS);
  if (!before || (!isStaged && !existsSync(SUPPRESSIONS))) return;
  const after = isStaged
    ? show('', SUPPRESSIONS)
    : readFileSync(SUPPRESSIONS, 'utf8');
  const allowed = countByRule(before);
  for (const [rule, count] of Object.entries(countByRule(after))) {
    const limit = allowed[rule] || 0;
    if (count > limit) {
      problems.push(`${SUPPRESSIONS} raises ${rule} from ${limit} to ${count}`);
    }
  }
}

function countByRule(json) {
  const totals = {};
  for (const rules of Object.values(JSON.parse(json || '{}'))) {
    for (const [rule, { count }] of Object.entries(rules)) {
      totals[rule] = (totals[rule] || 0) + count;
    }
  }
  return totals;
}

function checkDependencies() {
  const known = listPackages(show(base, 'package.json'));
  for (const name of listPackages(show('HEAD', 'package.json'))) {
    const start = `Dependency: ${name}: `;
    if (!known.includes(name) && !isExplained(start)) {
      problems.push(
        `package.json adds ${name}, and no commit message has a line "${start}<reason>"`
      );
    }
  }
}

function listPackages(json) {
  const manifest = JSON.parse(json || '{}');
  return Object.keys({
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.optionalDependencies,
    ...manifest.peerDependencies,
  });
}

// Whether a commit message has a line with this start and a reason after it.
function isExplained(start) {
  return git('log', '--format=%B', `${base}..HEAD`)
    .split('\n')
    .some(line => line.startsWith(start) && line.slice(start.length).trim());
}

// Compares two versions of a linter's configuration, each a list of blocks
// { files, ignores, rules }.
function checkLimits(file, before, after) {
  const relaxed = [];
  const oldLimits = readComplexity(before);
  const newLimits = readComplexity(after);
  // A place without a limit of its own has that of all files.
  for (const place of new Set([...oldLimits.keys(), ...newLimits.keys()])) {
    const limit = newLimits.get(place) ?? newLimits.get('');
    if (limit > (oldLimits.get(place) ?? oldLimits.get(''))) {
      relaxed.push(`complexity ${limit}${place}`);
    }
  }
  const oldIgnores = listIgnores(before);
  for (const entry of listIgnores(after)) {
    const index = oldIgnores.indexOf(entry);
    if (index < 0) relaxed.push(entry);
    else oldIgnores.splice(index, 1);
  }
  for (const what of relaxed) {
    const start = `Relaxed: ${file} ${what}: `;
    if (isExplained(start)) continue;
    problems.push(
      `${file} relaxes a limit: ${what}. This needs the owner's agreement and a line "${start}<reason>" in a commit message`
    );
  }
}

// The complexity maximum by place, see namePlace. Infinity where there is none.
function readComplexity(blocks) {
  const limits = new Map([['', Infinity]]);
  for (const { files, rules } of blocks) {
    if (!rules || !('complexity' in rules)) continue;
    const [level, option] = [rules.complexity].flat();
    const isOff = [0, 'off', 'allow'].includes(level);
    const maximum = option?.max ?? option?.maximum ?? option;
    limits.set(
      namePlace(files),
      isOff ? Infinity : Number.isFinite(maximum) ? maximum : DEFAULT_COMPLEXITY
    );
  }
  return limits;
}

// A block with nothing but `ignores` takes the files out of all checks, any other
// only out of its own.
function listIgnores(blocks) {
  return blocks.flatMap(({ ignores = [], ...others }) => {
    const isForAll = Object.keys(others).every(key => key === 'name');
    const kind = isForAll ? 'ignores' : 'exempts';
    return ignores.map(entry => `${kind} ${entry}${namePlace(others.files)}`);
  });
}

// '' for all files.
function namePlace(files) {
  return files ? ` in ${files.flat().join(', ')}` : '';
}

function listOxlintBlocks(json) {
  const { ignorePatterns, rules, overrides = [] } = JSON.parse(json || '{}');
  return [{ ignores: ignorePatterns }, { rules }, ...overrides];
}

// The configuration in the working tree or in a commit. The latter runs as if it
// were in its file, so that it finds its packages.
async function importEslintBlocks(revision = '') {
  const address = new URL(`../${ESLINT_CONFIG}?${revision}`, import.meta.url);
  const hooks = registerHooks({
    load: (url, context, next) =>
      revision && url === address.href
        ? {
            format: 'module',
            source: show(revision, ESLINT_CONFIG),
            shortCircuit: true,
          }
        : next(url, context),
  });
  const { default: blocks = [] } = await import(address);
  hooks.deregister();
  return [blocks].flat(Infinity);
}

// Returns '' in a copy of the repository without that branch.
function findBase() {
  const isThere = git('for-each-ref', 'refs/remotes/origin/master');
  return isThere ? git('merge-base', 'HEAD', 'origin/master') : '';
}

// The content of a file in a commit, or in the index for an empty `revision`.
function show(revision, path) {
  const isThere = revision
    ? git('ls-tree', '--name-only', revision, '--', path)
    : git('ls-files', '--', path);
  return isThere ? git('show', `${revision}:${path}`) : '';
}

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  }).trim();
}
