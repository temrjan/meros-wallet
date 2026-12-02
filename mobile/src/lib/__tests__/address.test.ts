/**
 * address — shortening a wallet address for display.
 */

import { truncateAddress } from '../address';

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
