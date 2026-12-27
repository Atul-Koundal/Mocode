#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from '@mocode/parser';
import { sampleMotion, toBVH, toGLB, toJSON, unityBundle } from './index.js';

const USAGE =
  'usage: mocode-export <file.mocode> [--format json|bvh|glb|bundle] [--fps 30] [-o out]\n' +
  '       bundle: a zip with the .glb, .json, .bvh and a README\n' +
  '       glb: Mr MO + one cycle of the clip (add --expand-repeat to export every repeat; --no-mesh for skeleton + clip only)';

function main(argv: string[]): number {
  let file: string | undefined;
  let format = 'json';
  let fps = 30;
  let out: string | undefined;
  let expandRepeat = false;
  let mesh = true;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--format') format = argv[++i] ?? '';
    else if (arg === '--fps') fps = Number(argv[++i]);
    else if (arg === '-o') out = argv[++i];
    else if (arg === '--expand-repeat') expandRepeat = true;
    else if (arg === '--no-mesh') mesh = false;
    else if (arg === '-h' || arg === '--help') {
      console.log(USAGE);
      return 0;
    } else file = arg;
  }
  if (file === undefined || (format !== 'json' && format !== 'bvh' && format !== 'glb' && format !== 'bundle') || !(fps > 0)) {
    console.error(USAGE);
    return 2;
  }

  const doc = parse(readFileSync(file, 'utf8'));
  let errors = 0;
  for (const d of doc.diagnostics) {
    console.error(`${file}:${d.line}:${d.column} ${d.severity} [${d.code}] ${d.message}`);
    if (d.severity === 'error') errors++;
  }
  if (errors > 0) return 1;

  if (format === 'bundle') {
    if (out === undefined) {
      console.error('bundle is a zip: pass -o <file.zip>');
      return 2;
    }
    writeFileSync(out, unityBundle(doc, { fps, mesh, expandRepeat }).bytes);
    return 0;
  }

  if (format === 'glb') {
    if (out === undefined) {
      console.error('glb is binary: pass -o <file.glb>');
      return 2;
    }
    writeFileSync(out, toGLB(doc, { fps, mesh, expandRepeat }));
    return 0;
  }

  const motion = sampleMotion(doc, fps);
  const text = format === 'bvh' ? toBVH(motion) : toJSON(motion);
  if (out === undefined) process.stdout.write(text);
  else writeFileSync(out, text);
  return 0;
}

process.exit(main(process.argv.slice(2)));
