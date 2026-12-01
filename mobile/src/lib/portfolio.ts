/**
 * Portfolio view model for the wallet home screen: the `Assets` list
 * sections, the mainnet distribution bar, and the one-tap filter toggle of
 * its legend buttons.
 *
 * Pure functions over a `UnifiedBalance` and the `supportedChains()` table
 * (read through `lib/chains.ts`); they never touch a store. Rows follow the
 * `supportedChains()` order unless a rule below sorts them.
 *
 * `portfolioFilter` narrows the `Assets` list to one chain, the same way
 * `selectVisibleEntries` narrows the activity list: a single-chain filter
 * keeps only that chain's row, a key that names no supported chain reads as
 * `'all'`, and a chain hidden by `showTestnets` stays hidden. The
 * distribution bar always shows every funded mainnet; the filter only dims
 * the other segments.
 */

import type { ChainBalance, UnifiedBalance } from 'react-native-rustok-bridge';
import type { PortfolioFilter } from '../stores/networkStore';
import {
  getChainByKey,
  visibleChains,
  type ChainKey,
  type SupportedChain,
} from './chains';

/** A chain whose balance is known. */
export interface BalanceRow {
  readonly kind: 'balance';
  readonly chain: SupportedChain;
  readonly balanceWei: bigint;
  readonly balanceFormatted: string;
}

/** A chain whose RPC query failed: shown as "Couldn't refresh", never as zero. */
export interface FailedRow {
  readonly kind: 'failed';
  readonly chain: SupportedChain;
}

export type AssetRow = BalanceRow | FailedRow;

export interface AssetSections {
  /** Visible mainnets with a balance above `0n`, largest first. */
  readonly funded: readonly BalanceRow[];
  /** Visible mainnets in `failedChainIds`. */
  readonly failed: readonly FailedRow[];
  /** Visible mainnets holding exactly `0n`. */
  readonly zero: readonly BalanceRow[];
  /**
   * `true`: `zero` goes under the "Zero balances (N)" accordion.
   * `false`: `zero` is listed flat. Collapsing needs `visibleBalanceWei > 0n`.
   */
  readonly collapseZero: boolean;
  /**
   * Visible testnets (healthy and failed), listed under
   * "Testnets · not counted in total". Empty unless `showTestnets`.
   */
  readonly testnets: readonly AssetRow[];
  /** Sum of the balances in `funded`: what the visible mainnets hold. */
  readonly visibleBalanceWei: bigint;
}

/** One segment of the distribution bar and its legend button. */
export interface DistributionSegment {
  readonly chain: SupportedChain;
  readonly balanceWei: bigint;
  /** Share of the mainnet total in `[0, 1]`: the segment's flex weight. */
  readonly share: number;
  /** The share as a whole percent, for the legend button. */
  readonly percent: number;
  /** `true` when a single-chain filter selects a different chain. */
  readonly dimmed: boolean;
}

/** Decimal wei string → `bigint`; a malformed value reads as `0n`. */
function parseWei(raw: string): bigint {
  try {
    return BigInt(raw);
  } catch {
    return 0n;
  }
}

function byBalanceDescending(a: BalanceRow, b: BalanceRow): number {
  if (a.balanceWei === b.balanceWei) return 0;
  return a.balanceWei > b.balanceWei ? -1 : 1;
}

/** The chain a single-chain filter selects; `undefined` for `'all'` or an unknown key. */
function filteredChainId(portfolioFilter: PortfolioFilter): bigint | undefined {
  if (portfolioFilter === 'all') return undefined;
  return getChainByKey(portfolioFilter)?.chainId;
}

function balanceRow(chain: SupportedChain, entry: ChainBalance): BalanceRow {
  return {
    kind: 'balance',
    chain,
    balanceWei: parseWei(entry.balanceWei),
    balanceFormatted: entry.balanceFormatted,
  };
}

/**
 * Partition the visible chains into the `Assets` list sections.
 *
 * A chain in `failedChainIds` is always a failed row, even when
 * `balance.chains` also carries an entry for it. A visible chain with
 * neither a balance entry nor a failure has no row: nothing is known
 * about it, and it is not shown as zero.
 */
export function assetSections(
  balance: UnifiedBalance,
  showTestnets: boolean,
  portfolioFilter: PortfolioFilter,
): AssetSections {
  const only = filteredChainId(portfolioFilter);
  const failedIds = new Set(balance.failedChainIds);
  const entries = new Map(balance.chains.map((c) => [c.chainId, c]));

  const funded: BalanceRow[] = [];
  const failed: FailedRow[] = [];
  const zero: BalanceRow[] = [];
  const testnets: AssetRow[] = [];

  for (const chain of visibleChains(showTestnets)) {
    if (only !== undefined && chain.chainId !== only) continue;
    let row: AssetRow;
    if (failedIds.has(chain.chainId)) {
      row = { kind: 'failed', chain };
    } else {
      const entry = entries.get(chain.chainId);
      if (entry === undefined) continue;
      row = balanceRow(chain, entry);
    }

    if (chain.testnet) {
      testnets.push(row);
    } else if (row.kind === 'failed') {
      failed.push(row);
    } else if (row.balanceWei > 0n) {
      funded.push(row);
    } else {
      zero.push(row);
    }
  }

  funded.sort(byBalanceDescending);
  const visibleBalanceWei = funded.reduce((sum, r) => sum + r.balanceWei, 0n);

  return {
    funded,
    failed,
    zero,
    collapseZero: visibleBalanceWei > 0n,
    testnets,
    visibleBalanceWei,
  };
}

/**
 * Segments of the mainnet distribution bar: every healthy mainnet with a
 * balance above `0n`, largest first, as shares of `balance.totalWei`
 * (which counts mainnets only). Empty when the mainnet total is `0`, so
 * the bar and its legend are omitted and nothing divides by zero.
 */
export function distribution(
  balance: UnifiedBalance,
  portfolioFilter: PortfolioFilter,
): readonly DistributionSegment[] {
  const total = parseWei(balance.totalWei);
  if (total <= 0n) return [];

  const only = filteredChainId(portfolioFilter);
  const { funded } = assetSections(balance, false, 'all');
  return funded.map((row) => ({
    chain: row.chain,
    balanceWei: row.balanceWei,
    // Basis points keep the bigint division exact before the float step.
    share: Number((row.balanceWei * 10_000n) / total) / 10_000,
    percent: Number((row.balanceWei * 100n + total / 2n) / total),
    dimmed: only !== undefined && row.chain.chainId !== only,
  }));
}

/**
 * The filter after a tap on a distribution legend button: the tapped chain,
 * or `'all'` when that chain is already the filter.
 */
export function toggledPortfolioFilter(
  current: PortfolioFilter,
  tapped: ChainKey,
): PortfolioFilter {
  return current === tapped ? 'all' : tapped;
}
