import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.env.npm_execpath;
assert.ok(npm, 'Run via npm run smoke:packed after npm run build');
const workspaces = ['parser', 'render', 'share', 'edit', 'export', 'embed'];
const scratch = mkdtempSync(join(tmpdir(), 'mocode-packed-'));
const runNpm = (args, cwd) => execFileSync(process.execPath, [npm, ...args], {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
});

try {
  const tarballs = {};
  for (const name of workspaces) {
    const workspace = join(root, 'packages', 'mocode-' + name);
    const manifest = JSON.parse(readFileSync(join(workspace, 'package.json'), 'utf8'));
    const [packed] = JSON.parse(runNpm(['pack', '--json', '--ignore-scripts', '--pack-destination', scratch], workspace));
    assert.equal(packed.name, manifest.name);
    const files = new Set(packed.files.map(({ path }) => path));
    assert.ok(files.has(manifest.main.replace(/^\.\//, '')), manifest.name + ' missing entrypoint');
    assert.ok(files.has(manifest.types.replace(/^\.\//, '')), manifest.name + ' missing declarations');
    for (const bin of Object.values(manifest.bin ?? {})) {
      assert.ok(files.has(bin.replace(/^\.\//, '')), manifest.name + ' missing CLI');
    }
    tarballs[manifest.name] = 'file:./' + packed.filename;
  }

  // A temporary consumer installs all of the unpublished sibling tarballs at
  // once. Pin the external dependency to the same version used by the repo.
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  const threeVersion = lock.packages['node_modules/three'].version;
  const [three] = JSON.parse(runNpm(
    ['pack', '--json', '--ignore-scripts', '--pack-destination', scratch], join(root, 'node_modules/three')
  ));
  assert.equal(three.version, threeVersion);
  writeFileSync(join(scratch, 'package.json'), JSON.stringify({
    name: 'mocode-pack-smoke', private: true, type: 'module',
    dependencies: { ...tarballs, three: 'file:./' + three.filename }
  }));
  runNpm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], scratch);
  copyFileSync(join(root, 'spec/examples/squat.mocode'), join(scratch, 'squat.mocode'));

  // This file runs outside the checkout, without Vitest aliases or workspaces.
  writeFileSync(join(scratch, 'consumer.mjs'), `
import assert from 'node:assert/strict';
import { readFileSync, realpathSync, lstatSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, hasErrors } from '@mocode/parser';
import { createSkeleton } from '@mocode/render';
import { encodeShare, decodeShare } from '@mocode/share';
import { stepBlocks } from '@mocode/edit';
import { sampleMotion, toJSON } from '@mocode/export';

// Embed is a browser-only custom element; provide only the base class to
// check its actual packaged module loads. This is not a DOM/WebGL test.
globalThis.HTMLElement = class HTMLElement {};
const { MocodePlayer, defineMocodePlayer } = await import('@mocode/embed');
assert.ok(MocodePlayer.prototype instanceof HTMLElement);
assert.equal(typeof defineMocodePlayer, 'function');

const modules = ${JSON.stringify(workspaces.map(name => '@mocode/' + name))};
for (const name of modules) {
  const resolved = realpathSync(fileURLToPath(import.meta.resolve(name)));
  const installed = join(realpathSync('node_modules'), name);
  assert.ok(!lstatSync(installed).isSymbolicLink(), name + ' is a workspace link');
  assert.ok(resolved.startsWith(installed + sep + 'dist' + sep), name + ' did not resolve to packed dist');
  console.log('PASS packaged import ' + name);
}
const source = readFileSync('squat.mocode', 'utf8');
const doc = parse(source);
assert.ok(!hasErrors(doc));
assert.equal(doc.title, 'Body-weight squat');
assert.ok(createSkeleton().nodes.size > 0);
assert.deepEqual(decodeShare(encodeShare(source)), { ok: true, source });
assert.equal(stepBlocks(source).length, doc.steps.length);
const motion = sampleMotion(doc, 15);
assert.ok(motion.frames.length > 0);
assert.equal(JSON.parse(toJSON(motion)).title, doc.title);
console.log('PASS parser / renderer / share / edit / export behavior');
`);
  execFileSync(process.execPath, ['consumer.mjs'], { cwd: scratch, stdio: 'inherit' });

  // Exercise the CLI installed from the tarball rather than the checkout.
  const cli = resolve(scratch, 'node_modules/@mocode/export/dist/cli.js');
  if (process.platform !== 'win32') {
    assert.equal(realpathSync(join(scratch, 'node_modules/.bin/mocode-export')), realpathSync(cli));
  }
  execFileSync(process.execPath, [cli, 'squat.mocode', '--format', 'json', '--fps', '15', '-o', 'motion.json'], {
    cwd: scratch, stdio: 'inherit'
  });
  assert.equal(JSON.parse(readFileSync(join(scratch, 'motion.json'), 'utf8')).title, 'Body-weight squat');
  console.log('PASS packed export CLI');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
