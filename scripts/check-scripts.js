#!/usr/bin/env node
/**
 * Verifies that every command the monorepo documents resolves to a real script.
 *
 * Resolve pnpm workspace filters, root scripts and README examples.
 * Exits 1 and lists the broken references when anything does not resolve.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const workspaces = new Map();
for (const dir of fs.readdirSync(path.join(root, 'packages'))) {
  const file = path.join(root, 'packages', dir, 'package.json');
  if (fs.existsSync(file)) {
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    workspaces.set(pkg.name, pkg.scripts || {});
  }
}

const problems = [];

function resolveSegment(segment, origin) {
  const words = segment.trim().replace(/^(\S+=\S+\s+)+/, '').split(/\s+/);
  if (words.shift() !== 'pnpm') return null;
  let scope = 'root';
  let scripts = rootPkg.scripts;
  if (words[0] === '--dir') {
    words.shift();
    scope = words.shift();
    const file = path.resolve(root, scope, 'package.json');
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return `${origin}: unknown package directory "${scope}"`;
    scripts = JSON.parse(fs.readFileSync(file, 'utf8')).scripts || {};
  } else if (words[0] === '--filter') {
    words.shift();
    scope = words.shift();
    scripts = workspaces.get(scope);
    if (!scripts) return `${origin}: unknown workspace "${scope}"`;
  } else if (words[0] === '-r') {
    words.shift();
    if (words[0] === '--parallel') words.shift();
    scope = 'recursive';
    scripts = Object.assign({}, ...workspaces.values());
  }
  if (['install', 'add', 'why', 'exec'].includes(words[0])) return null;
  if (words[0] === 'run') words.shift();
  if (!Object.hasOwn(scripts, words[0])) return `${origin}: ${scope} has no script "${words[0]}"`;
  return null;
}

function check(command, origin) {
  // split on && ; || and the quoted parts of `concurrently "a" "b"`
  const quoted = [...command.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const segments = command.replace(/"[^"]*"/g, '').split(/&&|\|\||;/).concat(quoted);
  for (const seg of segments) {
    const err = resolveSegment(seg, origin);
    if (err) problems.push(err);
  }
}

for (const [name, cmd] of Object.entries(rootPkg.scripts)) check(cmd, `package.json#${name}`);

const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
let documented = 0;
for (const block of readme.matchAll(/```(?:bash|sh)\n([\s\S]*?)```/g)) {
  for (const line of block[1].split('\n')) {
    const cmd = line.replace(/#.*$/, '').trim();
    if (/^(CI=\S+\s+|CYPRESS_INSTALL_BINARY=\S+\s+)*pnpm\b/.test(cmd)) {
      documented += 1;
      check(cmd.replace(/^(\S+=\S+\s+)+/, ''), `README: ${cmd}`);
    }
  }
}

if (problems.length) {
  console.error(`check-scripts: ${problems.length} broken reference(s)`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `check-scripts: ${Object.keys(rootPkg.scripts).length} root scripts and ${documented} README commands resolve`
);
