/**
 * networkStore — three independent network choices.
 *
 * - `portfolioFilter` (MMKV `'portfolioFilter'`, default `'all'`): which
 *   chain the portfolio views show — every chain or one `CAIP-2` key.
 * - `showTestnets` (MMKV `'showTestnets'`): whether testnets are visible.
 * - `executionChainId` (MMKV `'networkChainId'`, default `1n`): the chain a
 *   send is built and signed on, pushed into `WalletHandle.setChainId`.
 *
 * Changing the portfolio filter never touches the execution chain, and the
 * other way round.
 *
 * Boot rules, applied once when this module is first imported:
 * - an absent or unparseable `'networkChainId'` yields `1n` (Ethereum);
 * - an absent `'showTestnets'` is derived from the persisted
 *   `'networkChainId'` (`true` iff it is a testnet in `supportedChains()`)
 *   and written to MMKV, so the derivation runs only on the first boot
 *   after the key appears. It runs at import rather than in `hydrate()`
 *   because it needs only the static Rust chain table (no `WalletHandle`),
 *   because `hydrate()` re-runs on every unlock, and because screens read
 *   `showTestnets` before `hydrate()` resolves.
 *
 * `executionChainId` is stored as a decimal string in MMKV (the `set()` API
 * does not accept bigint): `bigint → toString → BigInt(...)` is loss-free.
 *
 * Rust keeps the selected chain in memory only, so `hydrate()` pushes
 * `executionChainId` into `WalletHandle.setChainId` on every call (mount and
 * each unlock). It is silent on bridge failure: the persisted value stays the
 * source for the UI, and bridge errors that affect routing surface through
 * `walletStore`.
 */

import { createMMKV } from 'react-native-mmkv';
import { create } from 'zustand';
import { getChainById, getChainByKey, type ChainKey } from '../lib/chains';
import { getWalletHandle } from '../lib/walletHandle';

const KEY_EXECUTION_CHAIN_ID = 'networkChainId';
const KEY_SHOW_TESTNETS = 'showTestnets';
const KEY_PORTFOLIO_FILTER = 'portfolioFilter';

/** Ethereum mainnet: the execution chain when none was chosen. */
const DEFAULT_EXECUTION_CHAIN_ID = 1n;

export type PortfolioFilter = 'all' | ChainKey;

const mmkv = createMMKV();

function readPersistedChainId(): bigint | undefined {
  const raw = mmkv.getString(KEY_EXECUTION_CHAIN_ID);
  if (raw === undefined || raw === '') return undefined;
  try {
    return BigInt(raw);
  } catch {
    return undefined;
  }
}

function isTestnet(chainId: bigint): boolean {
  return getChainById(chainId)?.testnet === true;
}

function initialShowTestnets(persistedChainId: bigint | undefined): boolean {
  const persisted = mmkv.getBoolean(KEY_SHOW_TESTNETS);
  if (persisted !== undefined) return persisted;
  const derived = persistedChainId !== undefined && isTestnet(persistedChainId);
  mmkv.set(KEY_SHOW_TESTNETS, derived);
  return derived;
}

function initialPortfolioFilter(): PortfolioFilter {
  const raw = mmkv.getString(KEY_PORTFOLIO_FILTER);
  if (raw === undefined || raw === 'all') return 'all';
  return getChainByKey(raw)?.key ?? 'all';
}

function pushChainToRust(chainId: bigint): void {
  try {
    getWalletHandle().setChainId(chainId).catch(() => undefined);
  } catch {
    // WalletHandle may not be ready during early bootstrap.
  }
}

function persistExecutionChainId(chainId: bigint): void {
  mmkv.set(KEY_EXECUTION_CHAIN_ID, chainId.toString());
  pushChainToRust(chainId);
}

interface NetworkState {
  portfolioFilter: PortfolioFilter;
  showTestnets: boolean;
  executionChainId: bigint;
  setPortfolioFilter: (filter: PortfolioFilter) => void;
  setShowTestnets: (show: boolean) => void;
  setExecutionChainId: (chainId: bigint) => void;
  hydrate: () => Promise<void>;
}

const bootChainId = readPersistedChainId();

export const useNetworkStore = create<NetworkState>((set, get) => ({
  portfolioFilter: initialPortfolioFilter(),
  showTestnets: initialShowTestnets(bootChainId),
  executionChainId: bootChainId ?? DEFAULT_EXECUTION_CHAIN_ID,
  setPortfolioFilter: (filter) => {
    mmkv.set(KEY_PORTFOLIO_FILTER, filter);
    set({ portfolioFilter: filter });
  },
  setShowTestnets: (show) => {
    mmkv.set(KEY_SHOW_TESTNETS, show);
    if (show) {
      set({ showTestnets: true });
      return;
    }
    const { portfolioFilter, executionChainId } = get();
    const next: Partial<NetworkState> = { showTestnets: false };
    if (getChainByKey(portfolioFilter)?.testnet === true) {
      mmkv.set(KEY_PORTFOLIO_FILTER, 'all');
      next.portfolioFilter = 'all';
    }
    if (isTestnet(executionChainId)) {
      persistExecutionChainId(DEFAULT_EXECUTION_CHAIN_ID);
      next.executionChainId = DEFAULT_EXECUTION_CHAIN_ID;
    }
    set(next);
  },
  setExecutionChainId: (chainId) => {
    persistExecutionChainId(chainId);
    set({ executionChainId: chainId });
  },
  hydrate: async () => {
    try {
      await getWalletHandle().setChainId(get().executionChainId);
    } catch {
      // Silent: the persisted executionChainId remains the UI source.
    }
  },
}));
