import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import { parse } from '@mocode/parser';
import { crc32, jointOrder, sampleMotion, slugOf, toJSON, unityBundle, zipStore } from '@mocode/export';

const dir = new URL('../../../spec/examples/', import.meta.url);
const LIBRARY = readdirSync(dir).filter((f) => f.endsWith('.mocode')).map((f) => f.replace(/\.mocode$/, ''));
const example = (name: string) => parse(readFileSync(new URL(`${name}.mocode`, dir), 'utf8'));

/** An independent, bitwise CRC-32, to check the table-driven one. */
function crcSlow(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Read a zip back: walk the central directory, and check every entry against its own CRC. */
function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  expect(end).toBeGreaterThanOrEqual(0);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    expect(view.getUint32(offset, true)).toBe(0x04034b50);
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    const data = bytes.slice(start, start + size);
    expect(crcSlow(data), name).toBe(crc);
    out.set(name, data);
    at += 46 + nameLength;
  }
  return out;
}

describe('zip writer', () => {
  it('computes CRC-32 the same as an independent bitwise implementation', () => {
    const sample = new TextEncoder().encode('The quick brown fox jumps over the lazy dog');
    expect(crc32(sample)).toBe(0x414fa339); // the standard check value
    expect(crc32(sample)).toBe(crcSlow(sample));
    expect(crc32(new Uint8Array(0))).toBe(0);
    const noise = Uint8Array.from({ length: 5000 }, (_, i) => (i * 131 + 7) & 255);
    expect(crc32(noise)).toBe(crcSlow(noise));
  });

  it('round-trips entries, byte for byte', () => {
    const files = [
      { name: 'a.txt', data: new TextEncoder().encode('hello') },
      { name: 'dir/b.bin', data: Uint8Array.from([0, 1, 2, 255]) },
      { name: 'empty', data: new Uint8Array(0) },
      { name: 'ünï.txt', data: new TextEncoder().encode('unicode name') }
    ];
    const back = readZip(zipStore(files));
    expect([...back.keys()]).toEqual(files.map((f) => f.name));
    for (const f of files) expect([...back.get(f.name)!]).toEqual([...f.data]);
  });

  it('is deterministic', () => {
    const files = [{ name: 'a', data: Uint8Array.from([1, 2, 3]) }];
    expect(Buffer.from(zipStore(files)).equals(Buffer.from(zipStore(files)))).toBe(true);
  });
});

describe('unity bundle', () => {
  const { name, bytes } = unityBundle(example('squat'));
  const files = readZip(bytes);

  it('is named from the title', () => {
    expect(name).toBe('body-weight-squat');
    expect(slugOf('')).toBe('motion');
    expect(slugOf('  Jab, cross!  ')).toBe('jab-cross');
  });

  it('holds the glb, json, bvh and a readme', () => {
    expect([...files.keys()]).toEqual(['body-weight-squat.glb', 'body-weight-squat.json', 'body-weight-squat.bvh', 'README.txt']);
  });

  it('its glb is a real glb, and its json and bvh agree with it', () => {
    const glb = files.get('body-weight-squat.glb')!;
    expect(new DataView(glb.buffer, glb.byteOffset).getUint32(0, true)).toBe(0x46546c67);
    expect(JSON.parse(new TextDecoder().decode(files.get('body-weight-squat.json')!)).title).toBe('Body-weight squat');
    expect(new TextDecoder().decode(files.get('body-weight-squat.bvh')!).startsWith('HIERARCHY')).toBe(true);
  });

  it('says plainly that it has not been verified in Unity', () => {
    expect(new TextDecoder().decode(files.get('README.txt')!)).toContain('not been verified in Unity');
  });
});

describe('the JSON schema', () => {
  const schema = JSON.parse(readFileSync(new URL('../../../spec/motion.schema.json', import.meta.url), 'utf8'));
  const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);

  it('accepts the exported motion of every example', () => {
    for (const name of LIBRARY) {
      const data = JSON.parse(toJSON(sampleMotion(example(name), 30)));
      expect(validate(data), `${name}: ${JSON.stringify(validate.errors)}`).toBe(true);
    }
  });

  it('the data is consistent in ways a schema cannot say', () => {
    for (const name of ['squat', 'walk-cycle', 'single-arm-raise']) {
      const doc = example(name);
      const data = JSON.parse(toJSON(sampleMotion({ ...doc, repeat: 1 }, 30)));
      expect(data.joints).toEqual(jointOrder());
      for (const frame of data.frames) expect(frame.rotations).toHaveLength(data.joints.length);
      for (let i = 1; i < data.frames.length; i++) expect(data.frames[i].t).toBeGreaterThan(data.frames[i - 1].t);
      expect(data.frames[data.frames.length - 1].t).toBeCloseTo(data.duration, 6);
      expect(data.frames[0].t).toBe(0);
    }
  });

  it('rejects the ways a file can be wrong', () => {
    const good = JSON.parse(toJSON(sampleMotion(example('squat'), 30)));
    const bad: Record<string, (d: any) => void> = {
      'a missing field': (d) => delete d.fps,
      'the wrong format name': (d) => (d.format = 'bvh'),
      'a stray field': (d) => (d.extra = 1),
      'a zero frame rate': (d) => (d.fps = 0),
      'degrees as radians': (d) => (d.units.angle = 'rad'),
      'a short rotation': (d) => d.frames[0].rotations[0].pop(),
      'a string where a number belongs': (d) => (d.frames[1].root[1] = '0'),
      'no frames': (d) => (d.frames = []),
      'duplicate joints': (d) => (d.joints[1] = d.joints[0])
    };
    for (const [what, mutate] of Object.entries(bad)) {
      const copy = structuredClone(good);
      mutate(copy);
      expect(validate(copy), what).toBe(false);
    }
  });
});
