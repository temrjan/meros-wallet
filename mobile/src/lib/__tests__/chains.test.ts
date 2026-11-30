import {
  getChainById,
  getChainByKey,
  getSupportedChains,
  parseChainKey,
  toChainKey,
  visibleChains,
} from '../chains';

describe('chains — CAIP-2 ChainKey <-> bigint conversion', () => {
  it('round-trips all 7 supported mainnet and testnet chains losslessly', () => {
    const all = getSupportedChains();
    expect(all.map((c) => c.chainId)).toEqual([
      1n,
      42161n,
      8453n,
      10n,
      324n,
      11155111n,
      421614n,
    ]);

    for (const chain of all) {
      const key = toChainKey(chain.chainId);
      expect(key).toBe(`eip155:${chain.chainId.toString()}`);
      expect(parseChainKey(key!)).toBe(chain.chainId);
      expect(getChainById(chain.chainId)?.slug).toBe(chain.slug);
      expect(getChainByKey(key!)?.name).toBe(chain.name);
    }
  });

  it('rejects malformed, non-EVM, zero, negative, and unknown keys with undefined', () => {
    const invalidKeys = [
      '',
      '1',
      'eip155:',
      'eip155:abc',
      'eip155:0',
      'eip155:01',
      'eip155:-1',
      'eip155:1.5',
      'eip155: 1',
      'EIP155:1',
      'solana:1',
      'eip155:999999',
    ];

    for (const bad of invalidKeys) {
      expect(parseChainKey(bad)).toBeUndefined();
      expect(getChainByKey(bad)).toBeUndefined();
    }

    expect(toChainKey(0n)).toBeUndefined();
    expect(toChainKey(-1n)).toBeUndefined();
    expect(toChainKey(999999n)).toBeUndefined();
  });

  it('filters testnets out when showTestnets is false and includes them when true', () => {
    const mainnets = visibleChains(false);
    expect(mainnets).toHaveLength(5);
    expect(mainnets.every((c) => !c.testnet)).toBe(true);

    const withTestnets = visibleChains(true);
    expect(withTestnets).toHaveLength(7);
    expect(withTestnets.filter((c) => c.testnet).map((c) => c.chainId)).toEqual(
      [11155111n, 421614n],
    );
  });
});
