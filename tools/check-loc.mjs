/** Enforce the physical-line ceiling for handwritten source files of all apps. */
import {existsSync, readFileSync} from 'node:fs';
import {extname} from 'node:path';
import {spawnSync} from 'node:child_process';

const MAX_PHYSICAL_LINES = 600;
/** Files that were over the ceiling when it was extended to all apps. They may shrink, not grow; drop a line once it fits. */
const OWN_CEILINGS = new Map(
  Object.entries({
    'apps/planner/campusweave/openapi/machine_data.py': 626,
    'apps/planner/campusweave/planning/_checks.py': 690,
    'apps/planner/campusweave/profiles/validation_policies.py': 623,
    'apps/planner/campusweave/targets/validation.py': 635,
    'apps/planner/web/styles/responsive.css': 664,
    'apps/planner/web/styles/screens.css': 616,
    'apps/workbench/src/AssuranceReview.tsx': 668,
    'apps/workbench/src/Planning.tsx': 744,
    'apps/workbench/src/expert-styles.css': 693,
    'apps/workbench/src/styles.css': 1550,
  }),
);
const HANDWRITTEN_EXTENSIONS = new Set([
  '.bash',
  '.cjs',
  '.css',
  '.cts',
  '.es',
  '.es6',
  '.fish',
  '.htm',
  '.html',
  '.js',
  '.jsx',
  '.ksh',
  '.mjs',
  '.mts',
  '.py',
  '.pyi',
  '.sh',
  '.ts',
  '.tsx',
  '.zsh',
]);
const EXCLUDED_SEGMENTS = new Set([
  '.git',
  'build',
  'coverage',
  'dist',
  'dist-demo',
  'dist-web',
  'generated',
  'node_modules',
  'out',
  'third_party',
  'vendor',
  'vendored',
]);

function repositoryFiles() {
  const result = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    throw new Error('Unable to enumerate tracked and non-ignored repository files.');
  }
  return result.stdout.split('\0').filter(Boolean);
}

function isExcluded(filePath) {
  return filePath.split('/').some(segment => EXCLUDED_SEGMENTS.has(segment));
}

function isHandwrittenSource(filePath) {
  if (HANDWRITTEN_EXTENSIONS.has(extname(filePath).toLowerCase())) return true;
  if (extname(filePath) !== '') return false;
  const firstLine = readFileSync(filePath, 'utf8').split(/\r?\n/, 1)[0] ?? '';
  return /^#!.*\b(?:(?:ba|da|k|z)?sh|fish)\b/.test(firstLine);
}

function physicalLines(contents) {
  if (contents.length === 0) return 0;
  const lines = contents.split(/\r\n|\n|\r/).length;
  return /(?:\r\n|\n|\r)$/.test(contents) ? lines - 1 : lines;
}

const checked = [];
for (const filePath of repositoryFiles()) {
  if (!existsSync(filePath) || isExcluded(filePath) || !isHandwrittenSource(filePath)) continue;
  checked.push({filePath, lines: physicalLines(readFileSync(filePath, 'utf8'))});
}

const ceiling = filePath => OWN_CEILINGS.get(filePath) ?? MAX_PHYSICAL_LINES;
const violations = checked
  .filter(({filePath, lines}) => lines > ceiling(filePath))
  .sort((left, right) => right.lines - left.lines || left.filePath.localeCompare(right.filePath));
const outdated = [...OWN_CEILINGS].filter(
  ([filePath]) => !checked.some(entry => entry.filePath === filePath && entry.lines > MAX_PHYSICAL_LINES),
);

if (violations.length > 0 || outdated.length > 0) {
  if (violations.length > 0) console.error(`LOC ceiling failed: ${violations.length} file(s) are too long.`);
  for (const {filePath, lines} of violations) {
    console.error(`${String(lines).padStart(5)}  ${filePath} (at most ${ceiling(filePath)})`);
  }
  for (const [filePath] of outdated)
    console.error(`Remove ${filePath} from OWN_CEILINGS; it is within the limit or gone.`);
  process.exitCode = 1;
} else {
  console.log(
    `LOC ceiling passed: ${checked.length} handwritten files, ${OWN_CEILINGS.size} with their own ceiling, all others at most ${MAX_PHYSICAL_LINES} lines.`,
  );
}
