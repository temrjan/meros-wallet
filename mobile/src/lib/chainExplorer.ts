/**
 * Block-explorer URL & display-name lookup backed by `supportedChains()` (`lib/chains.ts`).
 */

import { getChainById, getSupportedChains } from './chains';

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
