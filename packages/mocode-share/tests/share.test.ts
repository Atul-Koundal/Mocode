import { describe, expect, it } from 'vitest';
import { decodeShare, encodeShare, readShareFromHash, shareUrl } from '@mocode/share';

const SOURCE = 'mocode exercise "Squat"\nstep "Down" 1s:\n  knees: flex 90\n';

describe('share tokens', () => {
  it('round-trips a document', () => {
    expect(decodeShare(encodeShare(SOURCE))).toEqual({ ok: true, source: SOURCE });
  });

  it('round-trips non-ASCII text', () => {
    const source = 'mocode exercise "Sentadilla — 90° 🦵"\n';
    expect(decodeShare(encodeShare(source)).source).toBe(source);
  });

  it('produces URL-safe output', () => {
    expect(encodeShare(SOURCE)).toMatch(/^m1\.[a-z0-9]+\.[A-Za-z0-9_-]*$/);
  });

  it('rejects a foreign token', () => {
    expect(decodeShare('hello').ok).toBe(false);
    expect(decodeShare('hello').reason).toBe('bad-prefix');
  });

  it('detects a mangled payload', () => {
    const token = encodeShare(SOURCE);
    const broken = `${token.slice(0, -4)}AAAA`;
    expect(decodeShare(broken).ok).toBe(false);
  });

  it('never throws on hostile tokens', () => {
    for (const token of ['', '.', 'm1..', 'm1.x.$$$$', 'm1.x.' + 'A'.repeat(5000)]) {
      expect(() => decodeShare(token)).not.toThrow();
    }
  });

  it('builds and reads a hash URL', () => {
    const url = shareUrl('https://example.com/play', SOURCE);
    const hash = url.slice(url.indexOf('#'));
    expect(readShareFromHash(hash)?.source).toBe(SOURCE);
    expect(readShareFromHash('')).toBeNull();
  });
});
