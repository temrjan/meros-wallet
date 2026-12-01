/**
 * portfolio — pure view-model tests for the wallet home screen: `Assets`
 * sections, the mainnet distribution bar, and the legend filter toggle.
 *
 * Chain metadata comes from the bridge mock's `supportedChains()` table
 * (5 mainnets, then Sepolia and Arbitrum Sepolia).
 */

import type { ChainBalance, UnifiedBalance } from 'react-native-rustok-bridge';
import {
  assetSections,
  distribution,
  toggledPortfolioFilter,
  type AssetRow,
} from '../portfolio';

const ETH = 1_000_000_000_000_000_000n;

function chainBalance(
  chainId: bigint,
  chainName: string,
  wei: bigint,
  testnet = false,
): ChainBalance {
  return {
    chainId,
    chainName,
    balanceWei: wei.toString(),
    balanceFormatted: `${wei.toString()} wei`,
    testnet,
  };
}

/**
 * Ethereum 1 ETH, Base 3 ETH, Arbitrum One and zkSync Era empty, Optimism
 * failed (its stale `0` entry must not make it a zero row), Sepolia 5 ETH,
 * Arbitrum Sepolia failed. The mainnet total is 4 ETH.
 */
const MIXED: UnifiedBalance = {
  totalWei: (4n * ETH).toString(),
  approximateTotalFormatted: '~4 ETH',
  chains: [
    chainBalance(1n, 'Ethereum', 1n * ETH),
    chainBalance(42161n, 'Arbitrum One', 0n),
    chainBalance(8453n, 'Base', 3n * ETH),
    chainBalance(10n, 'Optimism', 0n),
    chainBalance(324n, 'zkSync Era', 0n),
    chainBalance(11155111n, 'Sepolia', 5n * ETH, true),
  ],
  errors: ['Optimism: timeout', 'Arbitrum Sepolia: timeout'],
  failedChainIds: [10n, 421614n],
};

/** Every mainnet empty; only Sepolia holds funds. The mainnet total is 0. */
const EMPTY_MAINNETS: UnifiedBalance = {
  totalWei: '0',
  approximateTotalFormatted: '~0 ETH',
  chains: [
    chainBalance(1n, 'Ethereum', 0n),
    chainBalance(42161n, 'Arbitrum One', 0n),
    chainBalance(8453n, 'Base', 0n),
    chainBalance(10n, 'Optimism', 0n),
    chainBalance(324n, 'zkSync Era', 0n),
    chainBalance(11155111n, 'Sepolia', 5n * ETH, true),
    chainBalance(421614n, 'Arbitrum Sepolia', 0n, true),
  ],
  errors: [],
  failedChainIds: [],
};

function ids(rows: readonly AssetRow[]): bigint[] {
  return rows.map((r) => r.chain.chainId);
}

describe('assetSections — Assets list partition', () => {
  it('partitions funded, failed, zero and testnet chains into exact sections', () => {
    const s = assetSections(MIXED, true, 'all');

    expect(ids(s.funded)).toEqual([8453n, 1n]); // largest balance first
    expect(s.funded.map((r) => r.balanceWei)).toEqual([3n * ETH, 1n * ETH]);
    expect(ids(s.failed)).toEqual([10n]);
    expect(s.failed.every((r) => r.kind === 'failed')).toBe(true);
    expect(ids(s.zero)).toEqual([42161n, 324n]);
    expect(s.collapseZero).toBe(true);
    expect(s.testnets.map((r) => [r.chain.chainId, r.kind])).toEqual([
      [11155111n, 'balance'],
      [421614n, 'failed'],
    ]);
    // Testnet funds are not counted in the visible balance.
    expect(s.visibleBalanceWei).toBe(4n * ETH);
  });

  it('a failed chain is never listed as a zero balance', () => {
    const s = assetSections(MIXED, false, 'all');
    expect(ids(s.zero)).not.toContain(10n);
    expect(ids(s.failed)).toEqual([10n]);
  });

  it('hides the testnet section while testnets are hidden', () => {
    const s = assetSections(MIXED, false, 'all');
    expect(s.testnets).toEqual([]);
    expect(ids(s.funded)).toEqual([8453n, 1n]);
  });

  it('a zero mainnet total lists the zero chains flat, not collapsed', () => {
    const s = assetSections(EMPTY_MAINNETS, true, 'all');
    expect(s.funded).toEqual([]);
    expect(s.visibleBalanceWei).toBe(0n);
    expect(s.collapseZero).toBe(false);
    expect(ids(s.zero)).toEqual([1n, 42161n, 8453n, 10n, 324n]);
    expect(ids(s.testnets)).toEqual([11155111n, 421614n]);
  });

  it('a single-chain filter keeps only that chain', () => {
    expect(assetSections(MIXED, true, 'eip155:8453')).toEqual({
      funded: [
        expect.objectContaining({ kind: 'balance', balanceWei: 3n * ETH }),
      ],
      failed: [],
      zero: [],
      collapseZero: true,
      testnets: [],
      visibleBalanceWei: 3n * ETH,
    });
  });

  it('a filter on an empty chain lists its zero row flat', () => {
    const s = assetSections(MIXED, false, 'eip155:42161');
    expect(ids(s.zero)).toEqual([42161n]);
    expect(s.collapseZero).toBe(false);
    expect(s.funded).toEqual([]);
  });

  it('a filter on a failed chain keeps its failed row', () => {
    const s = assetSections(MIXED, false, 'eip155:10');
    expect(ids(s.failed)).toEqual([10n]);
    expect(s.zero).toEqual([]);
  });

  it('a testnet filter shows nothing while testnets are hidden', () => {
    const s = assetSections(MIXED, false, 'eip155:11155111');
    expect([...s.funded, ...s.failed, ...s.zero, ...s.testnets]).toEqual([]);
  });

  it('a filter key that names no supported chain reads as all', () => {
    expect(assetSections(MIXED, true, 'eip155:999')).toEqual(
      assetSections(MIXED, true, 'all'),
    );
  });
});

describe('distribution — mainnet bar and legend', () => {
  it('a zero mainnet total yields an empty model without NaN or a throw', () => {
    const segments = distribution(EMPTY_MAINNETS, 'all');
    expect(segments).toEqual([]);
  });

  it('the bar keys on totalWei: a "0" total is empty even beside a funded chain entry', () => {
    // The total and the per-chain entries come from one Rust call and
    // normally agree; the bar must still never divide by a zero total.
    const disagreeing: UnifiedBalance = {
      ...EMPTY_MAINNETS,
      chains: [chainBalance(8453n, 'Base', 1n * ETH)],
    };
    expect(distribution(disagreeing, 'all')).toEqual([]);
  });

  it('splits the mainnet total across funded healthy mainnets only', () => {
    const segments = distribution(MIXED, 'all');
    expect(segments.map((s) => [s.chain.chainId, s.share, s.percent, s.dimmed]))
      .toEqual([
        [8453n, 0.75, 75, false],
        [1n, 0.25, 25, false],
      ]);
  });

  it('rounds each percent to the nearest whole number', () => {
    const thirds: UnifiedBalance = {
      ...MIXED,
      totalWei: (3n * ETH).toString(),
      chains: [
        chainBalance(1n, 'Ethereum', 2n * ETH),
        chainBalance(8453n, 'Base', 1n * ETH),
      ],
      failedChainIds: [],
    };
    expect(distribution(thirds, 'all').map((s) => s.percent)).toEqual([67, 33]);
  });

  it('a single-chain filter dims the other segments', () => {
    const segments = distribution(MIXED, 'eip155:8453');
    expect(segments.map((s) => [s.chain.chainId, s.dimmed])).toEqual([
      [8453n, false],
      [1n, true],
    ]);
  });
});

describe('toggledPortfolioFilter — legend button tap', () => {
  it.each([
    ['all', 'eip155:8453', 'eip155:8453'],
    ['eip155:8453', 'eip155:8453', 'all'],
    ['eip155:1', 'eip155:8453', 'eip155:8453'],
  ] as const)('from %s, tapping %s gives %s', (current, tapped, expected) => {
    expect(toggledPortfolioFilter(current, tapped)).toBe(expected);
  });
});
