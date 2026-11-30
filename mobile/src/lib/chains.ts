/**
 * Canonical `CAIP-2` (`eip155:<chainId>`) ↔ `bigint` chain registry (`v1.1.0`).
 *
 * Sole module converting `ChainKey` strings to/from `bigint` chain IDs over
 * the Rust-exported `supportedChains()` table (`crates/rustok-mobile-bindings`).
 */

import {
  supportedChains,
  type ChainInfoDto,
} from 'react-native-rustok-bridge';

export type ChainKey = `eip155:${string}`;

export interface SupportedChain extends ChainInfoDto {
  readonly key: ChainKey;
}

const CAIP2_EVM_RE = /^eip155:([1-9]\d*)$/;

// The Rust table is static for the process lifetime: read it over the
// bridge once, on first use.
let cachedChains: ReadonlyArray<SupportedChain> | undefined;

/**
 * Return all supported chains from the Rust FFI metadata table in canonical
 * order (`Ethereum` `1n` first), enriched with `CAIP-2` `key`.
 */
export function getSupportedChains(): ReadonlyArray<SupportedChain> {
  if (cachedChains === undefined) {
    cachedChains = supportedChains().map((c) => ({
      ...c,
      key: `eip155:${c.chainId.toString()}` as ChainKey,
    }));
  }
  return cachedChains;
}

/**
 * Look up a configured chain by `bigint` chain ID.
 */
export function getChainById(chainId: bigint): SupportedChain | undefined {
  return getSupportedChains().find((c) => c.chainId === chainId);
}

/**
 * Convert a supported `bigint` chain ID into its `CAIP-2` `ChainKey`
 * (`"eip155:<chainId>"`), or `undefined` if `chainId` is not in
 * `supportedChains()`.
 */
export function toChainKey(chainId: bigint): ChainKey | undefined {
  if (chainId <= 0n) {
    return undefined;
  }
  const match = getChainById(chainId);
  return match?.key;
}

/**
 * Parse and validate a `CAIP-2` `ChainKey` (`"eip155:<chainId>"`) into its
 * `bigint` chain ID. Rejects non-EVM namespaces, leading zeros, non-digits,
 * negative values, and unknown chain IDs by returning `undefined`.
 */
export function parseChainKey(raw: string): bigint | undefined {
  const m = CAIP2_EVM_RE.exec(raw);
  if (m === null || m[1] === undefined) {
    return undefined;
  }
  let parsed: bigint;
  try {
    parsed = BigInt(m[1]);
  } catch {
    return undefined;
  }
  return getChainById(parsed)?.chainId;
}

/**
 * Look up a configured chain by `CAIP-2` `ChainKey`.
 */
export function getChainByKey(raw: string): SupportedChain | undefined {
  const id = parseChainKey(raw);
  if (id === undefined) {
    return undefined;
  }
  return getChainById(id);
}

/**
 * Filter `getSupportedChains()` to mainnets (`!testnet`), plus testnets when
 * `showTestnets` is `true`.
 */
export function visibleChains(
  showTestnets: boolean,
): ReadonlyArray<SupportedChain> {
  return getSupportedChains().filter((c) => !c.testnet || showTestnets);
}
