/**
 * Which chains' transaction history did not load, from
 * `TransactionHistory.errors`.
 *
 * Rust reports each failed chain as `"<chain name>: <reason>"`, the name
 * being the one `supportedChains()` carries. An error is matched to a chain
 * by that `"<name>: "` prefix. An error that matches no supported chain is
 * not dropped: it is reported as `unknown`, so the screen can still say
 * that some history is missing.
 */

import type { PortfolioFilter } from '../stores/networkStore';
import { getChainByKey, getSupportedChains, visibleChains, type SupportedChain } from './chains';

export interface HistoryFailures {
  /** Shown chains (visible, and passing the filter) whose history did not load. */
  readonly chains: readonly SupportedChain[];
  /** `true` when an error names no supported chain. */
  readonly unknown: boolean;
}

/** The supported chain an error string names, if any. */
export function chainOfHistoryError(error: string): SupportedChain | undefined {
  return getSupportedChains().find((c) => error.startsWith(`${c.name}: `));
}

/**
 * The history failures to show for the current view: failed chains hidden
 * by `showTestnets` or by a single-chain `portfolioFilter` are left out; a
 * filter key that names no supported chain reads as `'all'`.
 */
export function historyFailures(
  errors: readonly string[],
  showTestnets: boolean,
  portfolioFilter: PortfolioFilter,
): HistoryFailures {
  const only =
    portfolioFilter === 'all' ? undefined : getChainByKey(portfolioFilter)?.chainId;
  const failed = new Set<bigint>();
  let unknown = false;
  for (const error of errors) {
    const chain = chainOfHistoryError(error);
    if (chain === undefined) {
      unknown = true;
    } else {
      failed.add(chain.chainId);
    }
  }
  const chains = visibleChains(showTestnets).filter(
    (c) => failed.has(c.chainId) && (only === undefined || c.chainId === only),
  );
  return { chains, unknown };
}

/** The notice line for `failures`, or `undefined` when nothing failed. */
export function historyFailureText(failures: HistoryFailures): string | undefined {
  const names = failures.chains.map((c) => c.name);
  if (names.length === 0) {
    return failures.unknown ? "Couldn't load history for some networks" : undefined;
  }
  if (failures.unknown) names.push('other networks');
  return `Couldn't load history for: ${names.join(', ')}`;
}
