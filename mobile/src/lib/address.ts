/**
 * Helpers for wallet addresses: display and the recipient check.
 */

import { keccak256 } from './keccak256';

/** `0x1234…5678` for a long address; a string of 12 characters or less is kept. */
export function truncateAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/**
 * Result of checking a typed, pasted or scanned recipient:
 * - `valid` — usable as an address;
 * - `malformed` — not `0x` followed by 40 hex digits;
 * - `bad_checksum` — the right shape, but the digits are in mixed case and
 *   do not match the EIP-55 checksum, which is what a mistyped letter case
 *   or a changed character usually looks like.
 */
export type AddressCheck = 'valid' | 'malformed' | 'bad_checksum';

const ADDRESS_SHAPE = /^0x[0-9a-fA-F]{40}$/;

/**
 * Checks `text` as an Ethereum address under EIP-55
 * (https://eips.ethereum.org/EIPS/eip-55): digits all in lower case or all
 * in upper case are accepted as written; digits in mixed case must match the
 * checksum exactly. The prefix must be a lower-case `0x`. The caller trims
 * the text; blanks count as malformed here.
 *
 * Rust's `parse_address` applies the same case rule, so a recipient this
 * accepts also passes the bridge.
 */
export function checkAddress(text: string): AddressCheck {
  if (!ADDRESS_SHAPE.test(text)) return 'malformed';
  const digits = text.slice(2);
  const lower = digits.toLowerCase();
  if (digits === lower || digits === digits.toUpperCase()) return 'valid';
  return digits === eip55Digits(lower) ? 'valid' : 'bad_checksum';
}

/**
 * The 40 checksummed digits for 40 lower-case hex `digits`: a letter at
 * position `i` is upper case when nibble `i` of Keccak-256 of the lower-case
 * digits (as ASCII) is 8 or more.
 */
function eip55Digits(lower: string): string {
  const ascii = new Uint8Array(lower.length);
  for (let i = 0; i < lower.length; i += 1) ascii[i] = lower.charCodeAt(i);
  const hash = keccak256(ascii);
  let out = '';
  for (let i = 0; i < lower.length; i += 1) {
    const byte = hash[Math.floor(i / 2)];
    const nibble = i % 2 === 0 ? Math.floor(byte / 16) : byte % 16;
    const ch = lower[i];
    out += nibble >= 8 ? ch.toUpperCase() : ch;
  }
  return out;
}
