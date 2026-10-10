/**
 * Share tokens: a whole .mocode document encoded into a URL-safe string.
 * No server, no storage, no dependencies — the document IS the link.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const PREFIX = 'm1';

function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    let code = char.codePointAt(0) ?? 0;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
    code = 0;
  }
  return bytes;
}

function utf8Decode(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++] ?? 0;
    let code = b0;
    if (b0 >= 0xf0) code = ((b0 & 0x07) << 18) | ((bytes[i++]! & 0x3f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f);
    else if (b0 >= 0xe0) code = ((b0 & 0x0f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f);
    else if (b0 >= 0xc0) code = ((b0 & 0x1f) << 6) | (bytes[i++]! & 0x3f);
    out += String.fromCodePoint(code);
  }
  return out;
}

function base64url(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    const triple = (b0 << 16) | ((b1 ?? 0) << 8) | (b2 ?? 0);
    out += ALPHABET[(triple >> 18) & 63]! + ALPHABET[(triple >> 12) & 63]!;
    if (b1 !== undefined) out += ALPHABET[(triple >> 6) & 63]!;
    if (b2 !== undefined) out += ALPHABET[triple & 63]!;
  }
  return out;
}

function unbase64url(token: string): number[] | null {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of token) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytes;
}

/** FNV-1a, used only to notice a truncated or mangled link. */
export function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (const byte of utf8Bytes(text)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Encode a document into a share token. */
export function encodeShare(source: string): string {
  return `${PREFIX}.${checksum(source)}.${base64url(utf8Bytes(source))}`;
}

export interface DecodeResult {
  readonly ok: boolean;
  readonly source: string;
  readonly reason?: 'bad-prefix' | 'bad-token' | 'checksum-mismatch';
}

/** Decode a share token. Like the parser, this never throws. */
export function decodeShare(token: string): DecodeResult {
  const trimmed = token.trim().replace(/^#/, '');
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) return { ok: false, source: '', reason: 'bad-prefix' };
  const bytes = unbase64url(parts[2]!);
  if (bytes === null) return { ok: false, source: '', reason: 'bad-token' };
  const source = utf8Decode(bytes);
  if (checksum(source) !== parts[1]) return { ok: false, source, reason: 'checksum-mismatch' };
  return { ok: true, source };
}

/** Build a shareable URL for a page that reads the token from its hash. */
export function shareUrl(base: string, source: string): string {
  return `${base.replace(/#.*$/, '')}#${encodeShare(source)}`;
}

/** Read a token out of a location hash, if there is one. */
export function readShareFromHash(hash: string): DecodeResult | null {
  const value = hash.replace(/^#/, '');
  if (value === '') return null;
  return decodeShare(value);
}
