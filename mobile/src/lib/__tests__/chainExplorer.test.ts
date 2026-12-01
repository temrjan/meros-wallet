/**
 * chainExplorer — pure-function unit tests.
 */

import { txUrl, chainName, olderTransactionsTarget } from '../chainExplorer';

const SAMPLE_HASH =
  '0x9d3f04254a5f3b2eef25dcb1c5fa6f3a05dfdd2f76e913cce63e0c0e2c1d4b50';

describe('txUrl', () => {
  it('returns the Ethereum mainnet URL', () => {
    expect(txUrl(1n, SAMPLE_HASH)).toBe(
      `https://etherscan.io/tx/${SAMPLE_HASH}`,
    );
  });

  it('returns the Sepolia testnet URL', () => {
    expect(txUrl(11155111n, SAMPLE_HASH)).toBe(
      `https://sepolia.etherscan.io/tx/${SAMPLE_HASH}`,
    );
  });

  it('returns the Arbitrum URL', () => {
    expect(txUrl(42161n, SAMPLE_HASH)).toBe(
      `https://arbiscan.io/tx/${SAMPLE_HASH}`,
    );
  });

  it('returns the Base URL', () => {
    expect(txUrl(8453n, SAMPLE_HASH)).toBe(
      `https://basescan.org/tx/${SAMPLE_HASH}`,
    );
  });

  it('returns the Optimism URL', () => {
    expect(txUrl(10n, SAMPLE_HASH)).toBe(
      `https://optimistic.etherscan.io/tx/${SAMPLE_HASH}`,
    );
  });

  it('returns the zkSync Era URL', () => {
    expect(txUrl(324n, SAMPLE_HASH)).toBe(
      `https://explorer.zksync.io/tx/${SAMPLE_HASH}`,
    );
  });

  it('returns null for an unknown chain', () => {
    expect(txUrl(999999n, SAMPLE_HASH)).toBeNull();
  });
});

describe('chainName', () => {
  it('returns canonical names for all 6 supported chains', () => {
    expect(chainName(1n)).toBe('Ethereum');
    expect(chainName(42161n)).toBe('Arbitrum One');
    expect(chainName(8453n)).toBe('Base');
    expect(chainName(10n)).toBe('Optimism');
    expect(chainName(324n)).toBe('zkSync Era');
    expect(chainName(11155111n)).toBe('Sepolia');
  });

  it('returns null for unknown chain ids', () => {
    expect(chainName(999n)).toBeNull();
    expect(chainName(0n)).toBeNull();
  });

  it('does not confuse adjacent chain ids', () => {
    // 9n is one below Optimism (10n); 11n is one above. Guard the
    // table against off-by-one edits.
    expect(chainName(9n)).toBeNull();
    expect(chainName(11n)).toBeNull();
  });
});

describe('olderTransactionsTarget', () => {
  const ADDRESS = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';

  // Explorer bases as the Rust chain table defines them.
  it.each([
    ['eip155:1', 'https://etherscan.io'],
    ['eip155:42161', 'https://arbiscan.io'],
    ['eip155:8453', 'https://basescan.org'],
    ['eip155:10', 'https://optimistic.etherscan.io'],
    ['eip155:324', 'https://explorer.zksync.io'],
    ['eip155:11155111', 'https://sepolia.etherscan.io'],
    ['eip155:421614', 'https://sepolia.arbiscan.io'],
  ] as const)('a %s filter opens the address page directly', (filter, base) => {
    expect(olderTransactionsTarget(filter, ADDRESS)).toEqual({
      kind: 'url',
      url: `${base}/address/${ADDRESS}`,
    });
  });

  it("'all' opens the chain chooser", () => {
    expect(olderTransactionsTarget('all', ADDRESS)).toEqual({
      kind: 'choose_chain',
    });
  });

  it('a key that names no supported chain opens the chain chooser', () => {
    expect(olderTransactionsTarget('eip155:999', ADDRESS)).toEqual({
      kind: 'choose_chain',
    });
  });
});
