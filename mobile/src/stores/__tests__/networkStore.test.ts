/**
 * networkStore — unit tests with a shared in-memory MMKV mock.
 *
 * Covers the split of portfolio filter, testnet visibility and execution
 * chain: the `1n` default, the boot-time derivation of `showTestnets` from a
 * persisted testnet chain, the reset when testnets are hidden, and the
 * independence of the filter from the execution chain. Observations are the
 * MMKV keys, the store state, and `WalletHandle.setChainId` calls.
 *
 * Each test loads a fresh module (`jest.resetModules()`), because the boot
 * rules run when the store module is first imported. The chain table comes
 * from `__mocks__/react-native-rustok-bridge.ts` (Sepolia `11155111` and
 * Arbitrum Sepolia `421614` are the testnets).
 *
 * `export {}` keeps this file module-scoped so the top-level
 * `mockStorage` does not collide with the equivalent in other store
 * test files at TypeScript-project level (Jest runs each file in
 * isolation, but `tsc` sees them all together).
 */

export {};

type Stored = string | number | boolean;

const mockStorage: Map<string, Stored> = new Map();
const mockSet = jest.fn((key: string, value: Stored): void => {
  mockStorage.set(key, value);
});

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (key: string): string | undefined => {
      const v = mockStorage.get(key);
      return typeof v === 'string' ? v : undefined;
    },
    getBoolean: (key: string): boolean | undefined => {
      const v = mockStorage.get(key);
      return typeof v === 'boolean' ? v : undefined;
    },
    set: (key: string, value: Stored): void => mockSet(key, value),
    remove: (key: string): boolean => mockStorage.delete(key),
    clearAll: (): void => {
      mockStorage.clear();
    },
  }),
}));

const mockHandle = {
  setChainId: jest.fn().mockResolvedValue(undefined),
};

jest.mock('../../lib/walletHandle', () => ({
  getWalletHandle: () => mockHandle,
}));

function loadStore() {
  return (require('../networkStore') as typeof import('../networkStore'))
    .useNetworkStore;
}

function writesOf(key: string): number {
  return mockSet.mock.calls.filter(([k]) => k === key).length;
}

describe('networkStore', () => {
  beforeEach(() => {
    mockStorage.clear();
    mockSet.mockClear();
    mockHandle.setChainId.mockReset();
    mockHandle.setChainId.mockResolvedValue(undefined);
    jest.resetModules();
  });

  describe('execution chain default', () => {
    it.each([
      ['absent', undefined],
      ['empty', ''],
      ['corrupt', 'not-a-number'],
    ])(
      '%s networkChainId → executionChainId 1n and hydrate pushes 1n to Rust',
      async (_label, raw) => {
        if (raw !== undefined) mockStorage.set('networkChainId', raw);
        const store = loadStore();
        expect(store.getState().executionChainId).toBe(1n);

        await store.getState().hydrate();
        expect(mockHandle.setChainId).toHaveBeenCalledTimes(1);
        expect(mockHandle.setChainId).toHaveBeenCalledWith(1n);
      },
    );

    it('hydrate restores a persisted chain to Rust and keeps it in state', async () => {
      mockStorage.set('networkChainId', '42161');
      const store = loadStore();
      await store.getState().hydrate();
      expect(store.getState().executionChainId).toBe(42161n);
      expect(mockHandle.setChainId).toHaveBeenCalledWith(42161n);
      expect(mockStorage.get('networkChainId')).toBe('42161');
    });

    it('hydrate is silent on bridge rejection and keeps the persisted chain', async () => {
      mockStorage.set('networkChainId', '8453');
      mockHandle.setChainId.mockRejectedValue(new Error('rpc down'));
      const store = loadStore();
      await expect(store.getState().hydrate()).resolves.toBeUndefined();
      expect(store.getState().executionChainId).toBe(8453n);
      expect(mockStorage.get('networkChainId')).toBe('8453');
    });

    it('setExecutionChainId writes a decimal string to MMKV and syncs Rust', () => {
      const store = loadStore();
      store.getState().setExecutionChainId(42161n);
      expect(mockStorage.get('networkChainId')).toBe('42161');
      expect(store.getState().executionChainId).toBe(42161n);
      expect(mockHandle.setChainId).toHaveBeenCalledWith(42161n);
    });

    it('round-trip: a persisted decimal string parses back to bigint', () => {
      loadStore().getState().setExecutionChainId(8453n);
      jest.resetModules();
      expect(loadStore().getState().executionChainId).toBe(8453n);
    });
  });

  describe('showTestnets derivation on boot', () => {
    it('upgrade on Sepolia with no showTestnets key → true, chain kept, written once', async () => {
      mockStorage.set('networkChainId', '11155111');
      const store = loadStore();
      expect(store.getState().showTestnets).toBe(true);
      expect(store.getState().executionChainId).toBe(11155111n);
      expect(mockStorage.get('showTestnets')).toBe(true);

      await store.getState().hydrate();
      expect(mockHandle.setChainId).toHaveBeenCalledWith(11155111n);

      // A later boot reads the stored key instead of deriving it again.
      jest.resetModules();
      expect(loadStore().getState().showTestnets).toBe(true);
      expect(writesOf('showTestnets')).toBe(1);
    });

    it.each([
      ['fresh install', undefined],
      ['mainnet Base', '8453'],
    ])('%s with no showTestnets key → false, persisted', (_label, raw) => {
      if (raw !== undefined) mockStorage.set('networkChainId', raw);
      const store = loadStore();
      expect(store.getState().showTestnets).toBe(false);
      expect(mockStorage.get('showTestnets')).toBe(false);
      expect(writesOf('showTestnets')).toBe(1);
    });

    it('a stored showTestnets value is kept even when the chain is a testnet', () => {
      mockStorage.set('networkChainId', '11155111');
      mockStorage.set('showTestnets', false);
      const store = loadStore();
      expect(store.getState().showTestnets).toBe(false);
      expect(writesOf('showTestnets')).toBe(0);
    });
  });

  describe('hiding testnets', () => {
    it('setShowTestnets(false) on Sepolia resets filter and execution chain to defaults', () => {
      mockStorage.set('networkChainId', '11155111');
      mockStorage.set('showTestnets', true);
      mockStorage.set('portfolioFilter', 'eip155:11155111');
      const store = loadStore();
      expect(store.getState().portfolioFilter).toBe('eip155:11155111');

      store.getState().setShowTestnets(false);

      expect(store.getState().showTestnets).toBe(false);
      expect(store.getState().portfolioFilter).toBe('all');
      expect(store.getState().executionChainId).toBe(1n);
      expect(mockStorage.get('showTestnets')).toBe(false);
      expect(mockStorage.get('portfolioFilter')).toBe('all');
      expect(mockStorage.get('networkChainId')).toBe('1');
      expect(mockHandle.setChainId).toHaveBeenCalledWith(1n);
    });

    it('setShowTestnets(false) leaves a mainnet filter and chain untouched', () => {
      mockStorage.set('networkChainId', '8453');
      mockStorage.set('showTestnets', true);
      mockStorage.set('portfolioFilter', 'eip155:8453');
      const store = loadStore();

      store.getState().setShowTestnets(false);

      expect(store.getState().portfolioFilter).toBe('eip155:8453');
      expect(store.getState().executionChainId).toBe(8453n);
      expect(mockStorage.get('networkChainId')).toBe('8453');
      expect(mockHandle.setChainId).not.toHaveBeenCalled();
    });

    it('setShowTestnets(true) persists and changes nothing else', () => {
      mockStorage.set('networkChainId', '8453');
      const store = loadStore();
      store.getState().setShowTestnets(true);
      expect(store.getState().showTestnets).toBe(true);
      expect(mockStorage.get('showTestnets')).toBe(true);
      expect(store.getState().executionChainId).toBe(8453n);
      expect(mockHandle.setChainId).not.toHaveBeenCalled();
    });
  });

  describe('portfolio filter', () => {
    it('defaults to all and ignores a stored value that is not a supported chain key', () => {
      expect(loadStore().getState().portfolioFilter).toBe('all');

      jest.resetModules();
      mockStorage.set('portfolioFilter', 'eip155:99999');
      expect(loadStore().getState().portfolioFilter).toBe('all');
    });

    it('changing the filter never mutates the execution chain', () => {
      mockStorage.set('networkChainId', '42161');
      const store = loadStore();

      store.getState().setPortfolioFilter('eip155:8453');
      expect(store.getState().portfolioFilter).toBe('eip155:8453');
      expect(mockStorage.get('portfolioFilter')).toBe('eip155:8453');

      store.getState().setPortfolioFilter('all');
      expect(store.getState().portfolioFilter).toBe('all');

      expect(store.getState().executionChainId).toBe(42161n);
      expect(mockStorage.get('networkChainId')).toBe('42161');
      expect(mockHandle.setChainId).not.toHaveBeenCalled();
    });
  });
});
