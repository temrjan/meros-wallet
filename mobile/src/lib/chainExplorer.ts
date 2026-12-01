/**
 * Block-explorer URL & display-name lookup backed by `supportedChains()` (`lib/chains.ts`).
 */

import type { PortfolioFilter } from '../stores/networkStore';
import { getChainById, getChainByKey, getSupportedChains } from './chains';

export const CHAIN_NAMES: ReadonlyMap<bigint, string> = new Map(
  getSupportedChains().map((c) => [c.chainId, c.name]),
);

/**
 * Build a transaction URL for `txHash` on `chainId`, or `null` if unknown.
 */
export function txUrl(chainId: bigint, txHash: string): string | null {
  const chain = getChainById(chainId);
  if (chain === undefined) return null;
  return `${chain.explorerUrl}/tx/${txHash}`;
}

/**
 * Display name for `chainId`, or `null` if unknown.
 */
export function chainName(chainId: bigint): string | null {
  return getChainById(chainId)?.name ?? null;
}

/**
 * Where "Older transactions — view in explorer" leads: the address page in
 * the filtered chain's explorer, or a chain chooser for `'all'`.
 */
export type OlderTransactionsTarget =
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'choose_chain' };

/**
 * Resolve the older-transactions link for `portfolioFilter`. A key that
 * names no supported chain reads as `'all'`, as everywhere else the filter
 * is read.
 */
export function olderTransactionsTarget(
  portfolioFilter: PortfolioFilter,
  address: string,
): OlderTransactionsTarget {
  const chain =
    portfolioFilter === 'all' ? undefined : getChainByKey(portfolioFilter);
  if (chain === undefined) return { kind: 'choose_chain' };
  return { kind: 'url', url: `${chain.explorerUrl}/address/${address}` };
}
