/**
 * address — shortening a wallet address for display, and the recipient
 * check under EIP-55.
 *
 * The checksummed addresses are the eight test cases of the EIP-55
 * specification plus two well-known mainnet addresses; they are valid by
 * their source, not by this module's hash.
 */

import { checkAddress, truncateAddress } from '../address';

describe('truncateAddress', () => {
  it('preserves short strings unchanged', () => {
    expect(truncateAddress('0xabcd')).toBe('0xabcd');
  });

  it('truncates a 42-char Ethereum address to first6…last4', () => {
    expect(truncateAddress('0x1234567890abcdef1234567890abcdef12345678')).toBe(
      '0x1234…5678',
    );
  });
});

/** EIP-55 "Test Cases": all caps, all lower, and mixed case. */
const EIP55_SPEC_VECTORS = [
  '0x52908400098527886E0F7030069857D2E4169EE7',
  '0x8617E340B3D01FA5F11F306F4090FD50E238070D',
  '0xde709f2102306220921060314715629080e2fb77',
  '0x27b1fdb04752bbc536007a920d24acb045561c26',
  '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
  '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
  '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
  '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb',
];

const KNOWN_CHECKSUMMED = [
  '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  '0xa46cc63eBF4Bd77888AA327837d20b23A63a56B5',
];

const ALL_CHECKSUMMED = [...EIP55_SPEC_VECTORS, ...KNOWN_CHECKSUMMED];

/** `addr` with the case of its first or last hex letter swapped. */
function flipLetter(addr: string, which: 'first' | 'last'): string {
  const digits = addr.slice(2).split('');
  const letters = digits.flatMap((ch, i) => (/[a-f]/i.test(ch) ? [i] : []));
  const i = which === 'first' ? letters[0] : letters[letters.length - 1];
  if (i === undefined) throw new Error(`no hex letter in ${addr}`);
  const ch = digits[i];
  digits[i] = ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase();
  return `0x${digits.join('')}`;
}

describe('checkAddress', () => {
  it.each(ALL_CHECKSUMMED)('accepts the checksummed address %s', addr => {
    expect(checkAddress(addr)).toBe('valid');
  });

  it.each(ALL_CHECKSUMMED)('accepts %s in all lower and all upper case digits', addr => {
    expect(checkAddress(`0x${addr.slice(2).toLowerCase()}`)).toBe('valid');
    expect(checkAddress(`0x${addr.slice(2).toUpperCase()}`)).toBe('valid');
  });

  // One swapped letter breaks a checksummed address; in an all-caps or
  // all-lower vector it makes the digits mixed case that no checksum fits.
  it.each(ALL_CHECKSUMMED)('refuses %s with its first or last letter case swapped', addr => {
    expect(checkAddress(flipLetter(addr, 'first'))).toBe('bad_checksum');
    expect(checkAddress(flipLetter(addr, 'last'))).toBe('bad_checksum');
  });

  it('refuses anything that is not 0x and 40 hex digits as malformed', () => {
    const valid = KNOWN_CHECKSUMMED[0];
    for (const text of [
      '',
      '0x',
      valid.slice(0, -1),
      `${valid}0`,
      `0X${valid.slice(2)}`,
      valid.slice(2),
      `${valid.slice(0, -1)}g`,
      ` ${valid}`,
    ]) {
      expect(checkAddress(text)).toBe('malformed');
    }
  });
});
