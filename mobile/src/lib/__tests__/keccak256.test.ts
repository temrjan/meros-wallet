/**
 * keccak256 — the Ethereum hash (Keccak padding 0x01), checked against
 * digests from independent implementations, not from this module.
 *
 * The expected values for "" and "abc" are the published Keccak-256
 * digests; the long inputs were hashed with the Rust `sha3` crate 0.10.8
 * (`Keccak256`). The 135/136/137-byte cases sit on the 136-byte rate: both
 * padding marks in one byte, a full block plus a padding-only block, and one
 * byte past the block.
 */

import { keccak256 } from '../keccak256';

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, ch => ch.charCodeAt(0));
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

describe('keccak256', () => {
  it.each([
    [
      'empty input',
      '',
      'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
    ],
    [
      '"abc"',
      'abc',
      '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45',
    ],
    [
      '135 bytes (padding marks share the last byte)',
      'a'.repeat(135),
      '34367dc248bbd832f4e3e69dfaac2f92638bd0bbd18f2912ba4ef454919cf446',
    ],
    [
      '136 bytes (one full block, then a padding block)',
      'a'.repeat(136),
      'a6c4d403279fe3e0af03729caada8374b5ca54d8065329a3ebcaeb4b60aa386e',
    ],
    [
      '137 bytes',
      'a'.repeat(137),
      'd869f639c7046b4929fc92a4d988a8b22c55fbadb802c0c66ebcd484f1915f39',
    ],
    [
      '200 bytes',
      'a'.repeat(200),
      '96ea54061def936c4be90b518992fdc6f12f535068a256229aca54267b4d084d',
    ],
  ])('%s', (_name, input, expected) => {
    expect(hex(keccak256(ascii(input)))).toBe(expected);
  });
});
