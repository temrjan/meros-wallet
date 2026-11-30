/**
 * activityStore — unit tests for the Activity tab data layer.
 *
 * Mocks: react-native-mmkv (pendingTxCache lookups and the real
 * networkStore), `lib/walletHandle` (bridge). Covers: every chain's
 * history kept in the store with `errors[]`, pending merge with chain +
 * txHash dedup, supersede identity guard in catch path, AbortError →
 * "Network too slow", top-level bridge throw → error with message, and
 * the read-time filter by `portfolioFilter` / `showTestnets` that never
 * queries Rust again.
 *
 * `export {}` keeps the file module-scoped so top-level helpers do
 * not collide with other store test files at TS-project level.
 */

export {};

const mockStorage: Map<string, string> = new Map();

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (key: string): string | undefined => mockStorage.get(key),
    getBoolean: (key: string): boolean | undefined => {
      const v = mockStorage.get(key);
      return v === undefined ? undefined : v === 'true';
    },
    set: (key: string, value: boolean | string | number): void => {
      mockStorage.set(key, String(value));
    },
    remove: (key: string): boolean => mockStorage.delete(key),
    clearAll: (): void => {
      mockStorage.clear();
    },
  }),
}));

const mockHandle = {
  getTransactionHistory: jest.fn(),
};

jest.mock('../../lib/walletHandle', () => ({
  getWalletHandle: () => mockHandle,
}));

describe('activityStore', () => {
  beforeEach(() => {
    mockStorage.clear();
    mockHandle.getTransactionHistory.mockReset();
    jest.resetModules();
    // Pin Date.now so pendingTxCache.clearStale() (called by fetch()) does
    // not delete fixture entries with low broadcastAt values.
    // 1_500_000 ms = 1500 unix sec; cutoff = 1500 - 1800 = -300; every
    // fixture with broadcastAt >= 0 survives.
    jest.spyOn(Date, 'now').mockReturnValue(1_500_000);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function loadStore() {
    return (
      require('../activityStore') as typeof import('../activityStore')
    ).useActivityStore;
  }

  /** The networkStore instance the store under test reads (same registry). */
  function loadNetworkStore() {
    return (
      require('../networkStore') as typeof import('../networkStore')
    ).useNetworkStore;
  }

  function bridgeEntry(overrides: {
    txHash?: string;
    chainId?: bigint;
    direction?: string;
  } = {}): {
    txHash: string;
    chainId: bigint;
    chainName: string;
    from: string;
    to: string;
    valueFormatted: string;
    timestamp: bigint;
    timeAgo: string;
    status: string;
    direction: string;
  } {
    return {
      txHash: '0xa',
      chainId: 11155111n,
      chainName: 'Sepolia',
      from: '0xfrom',
      to: '0xto',
      valueFormatted: '1.0 ETH',
      timestamp: 100n,
      timeAgo: '1m ago',
      status: 'confirmed',
      direction: 'sent',
      ...overrides,
    };
  }

  it('initial phase is "idle" with empty entries', () => {
    const store = loadStore();
    expect(store.getState().phase).toBe('idle');
    expect(store.getState().entries).toEqual([]);
  });

  it('fetch() with an empty history resolves to loaded with no entries and no errors', async () => {
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [],
      errors: [],
    });
    const store = loadStore();
    await store.getState().fetch();
    expect(store.getState().phase).toBe('loaded');
    expect(store.getState().entries).toEqual([]);
    expect(store.getState().errors).toEqual([]);
    expect(mockHandle.getTransactionHistory).toHaveBeenCalledTimes(1);
  });

  it('fetch() keeps the entries of every chain, whatever the send chain is', async () => {
    // The send chain is a separate choice: it never narrows the history.
    loadNetworkStore().setState({ executionChainId: 11155111n });
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [
        bridgeEntry({ txHash: '0xa', chainId: 11155111n }),
        bridgeEntry({ txHash: '0xb', chainId: 1n }),
      ],
      errors: [],
    });
    const store = loadStore();
    await store.getState().fetch();
    expect(store.getState().entries.map((e) => e.txHash)).toEqual(['0xa', '0xb']);
  });

  it('fetch() merges pending entries on top, dedups by txHash with API result', async () => {
    const persistedPending = [
      {
        txHash: '0xpending',
        chainId: '11155111',
        from: '0xf',
        to: '0xt',
        valueWei: '1000000000000000000',
        broadcastAt: 999,
      },
      {
        txHash: '0xa',
        chainId: '11155111',
        from: '0xf',
        to: '0xt',
        valueWei: '2000000000000000000',
        broadcastAt: 998,
      },
    ];
    mockStorage.set('pendingTx', JSON.stringify(persistedPending));
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [bridgeEntry({ txHash: '0xa', chainId: 11155111n })],
      errors: [],
    });
    const store = loadStore();
    await store.getState().fetch();
    const hashes = store.getState().entries.map((e) => e.txHash);
    // 0xpending (cache survives — no API match) before 0xa (API only — cache dedup).
    expect(hashes).toEqual(['0xpending', '0xa']);
    expect(store.getState().entries[0]?.timeAgo).toBe('Pending');
  });

  it('fetch() keeps pending entries of every chain', async () => {
    // A pending send on any chain stays in the store; the read-time filter
    // decides what a view shows.
    loadNetworkStore().setState({ executionChainId: 1n });
    const persistedPending = [
      {
        txHash: '0xpendingsepolia',
        chainId: '11155111',
        from: '0xf',
        to: '0xt',
        valueWei: '1000000000000000',
        broadcastAt: 999,
      },
      {
        txHash: '0xpendingbase',
        chainId: '8453',
        from: '0xf',
        to: '0xt',
        valueWei: '1000000000000000',
        broadcastAt: 998,
      },
    ];
    mockStorage.set('pendingTx', JSON.stringify(persistedPending));
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [],
      errors: [],
    });
    const store = loadStore();
    await store.getState().fetch();
    expect(store.getState().entries.map((e) => e.txHash)).toEqual([
      '0xpendingsepolia',
      '0xpendingbase',
    ]);
  });

  it('fetch() bridge throw → error phase with message', async () => {
    mockHandle.getTransactionHistory.mockRejectedValue(new Error('rpc down'));
    const store = loadStore();
    await store.getState().fetch();
    expect(store.getState().phase).toBe('error');
    expect(store.getState().error).toBe('rpc down');
  });

  it('fetch() AbortError → "Network too slow"', async () => {
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    mockHandle.getTransactionHistory.mockRejectedValue(abortErr);
    const store = loadStore();
    await store.getState().fetch();
    expect(store.getState().phase).toBe('error');
    expect(store.getState().error).toBe('Network too slow');
  });

  it('fetch() concurrent calls: only the latest result lands (identity guard)', async () => {
    mockHandle.getTransactionHistory
      .mockImplementationOnce(
        (opts: { signal: AbortSignal }) =>
          new Promise((_, reject) => {
            opts.signal.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      )
      .mockResolvedValueOnce({
        transactions: [bridgeEntry({ txHash: '0xnew', chainId: 11155111n })],
        errors: [],
      });

    const store = loadStore();
    const first = store.getState().fetch();
    // Second fetch aborts the first, then resolves.
    await store.getState().fetch();
    await first;

    // First was aborted; identity guard prevented its catch from
    // overwriting the success state set by the second fetch.
    expect(store.getState().phase).toBe('loaded');
    expect(store.getState().entries.map((e) => e.txHash)).toEqual(['0xnew']);
  });

  it('fetch() corrupt pending cache → silent, still returns API entries', async () => {
    mockStorage.set('pendingTx', '{not valid');
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [bridgeEntry({ txHash: '0xa', chainId: 11155111n })],
      errors: [],
    });
    const store = loadStore();
    await store.getState().fetch();
    expect(store.getState().phase).toBe('loaded');
    expect(store.getState().entries.map((e) => e.txHash)).toEqual(['0xa']);
  });

  it('fetch() concurrent calls: success-path identity guard drops stale success', async () => {
    // Companion to the catch-path test above. Here the FIRST fetch
    // resolves successfully AFTER the second has already landed. The
    // success-path identity guard must reject the stale result rather
    // than stomp the second fetch's entries.
    type HistoryResult = {
      transactions: ReturnType<typeof bridgeEntry>[];
      errors: never[];
    };
    let resolveFirst!: (v: HistoryResult) => void;
    mockHandle.getTransactionHistory
      .mockImplementationOnce(
        () =>
          new Promise<HistoryResult>((res) => {
            resolveFirst = res;
          }),
      )
      .mockResolvedValueOnce({
        transactions: [bridgeEntry({ txHash: '0xsecond', chainId: 11155111n })],
        errors: [],
      });

    const store = loadStore();
    const first = store.getState().fetch();
    await store.getState().fetch();
    expect(store.getState().entries.map((e) => e.txHash)).toEqual(['0xsecond']);

    resolveFirst({
      transactions: [bridgeEntry({ txHash: '0xfirst', chainId: 11155111n })],
      errors: [],
    });
    await first;

    expect(store.getState().phase).toBe('loaded');
    expect(store.getState().entries.map((e) => e.txHash)).toEqual(['0xsecond']);
  });

  it('fetch() RPC_TIMEOUT_MS (12s) → error "Network too slow"', async () => {
    jest.useFakeTimers({
      doNotFake: ['Date', 'setImmediate', 'queueMicrotask', 'nextTick'],
    });
    try {
      mockHandle.getTransactionHistory.mockImplementation(
        (opts: { signal: AbortSignal }) =>
          new Promise((_, reject) => {
            opts.signal.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      );
      const store = loadStore();
      const pending = store.getState().fetch();
      jest.advanceTimersByTime(12_000);
      await pending;
      expect(store.getState().phase).toBe('error');
      expect(store.getState().error).toBe('Network too slow');
    } finally {
      jest.useRealTimers();
    }
  });

  it('fetch() keeps TransactionHistory.errors[] without failing the load', async () => {
    // Per-chain partial failures stay in the store for the views to show;
    // a non-empty errors[] must not affect phase or the surfaced error
    // string, and healthy chains still land.
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [bridgeEntry({ txHash: '0xa', chainId: 11155111n })],
      errors: ['rpc failed for mainnet'],
    });
    const store = loadStore();
    await store.getState().fetch();
    expect(store.getState().phase).toBe('loaded');
    expect(store.getState().error).toBeUndefined();
    expect(store.getState().errors).toEqual(['rpc failed for mainnet']);
    expect(store.getState().entries.map((e) => e.txHash)).toEqual(['0xa']);
  });

  it('fetch() pending entry valueFormatted comes from formatWeiToEth', async () => {
    const persistedPending = [
      {
        txHash: '0xpending',
        chainId: '11155111',
        from: '0xf',
        to: '0xt',
        valueWei: '1000000000000000', // 0.001 ETH in wei
        broadcastAt: 999,
      },
    ];
    mockStorage.set('pendingTx', JSON.stringify(persistedPending));
    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: [],
      errors: [],
    });
    const store = loadStore();
    await store.getState().fetch();
    const row = store.getState().entries[0];
    expect(row?.valueFormatted).toContain('ETH');
    expect(row?.chainName).toBe('Sepolia');
    expect(row?.timeAgo).toBe('Pending');
    // PR-3: pending cache entries carry the record-level fields the
    // Activity row now keys on (no more `timeAgo === 'Pending'` heuristic).
    expect(row?.status).toBe('pending');
    expect(row?.direction).toBe('sent');
  });

  // Read-time filter. Fixture: one entry per chain, the three directions
  // spread over Ethereum, Base and Sepolia, plus Arbitrum Sepolia.
  const MIXED = [
    { txHash: '0xeth', chainId: 1n, direction: 'sent' },
    { txHash: '0xbase', chainId: 8453n, direction: 'received' },
    { txHash: '0xsep', chainId: 11155111n, direction: 'self' },
    { txHash: '0xarbsep', chainId: 421614n, direction: 'sent' },
  ];

  it.each([
    ['all', false, ['0xeth', '0xbase']],
    ['all', true, ['0xeth', '0xbase', '0xsep', '0xarbsep']],
    ['eip155:8453', false, ['0xbase']],
    ['eip155:8453', true, ['0xbase']],
    ['eip155:11155111', true, ['0xsep']],
    ['eip155:11155111', false, []],
    ['eip155:99999', false, ['0xeth', '0xbase']],
  ] as const)(
    'selectVisibleEntries(%s, showTestnets=%s) keeps %j',
    (filter, showTestnets, expected) => {
      const { selectVisibleEntries } =
        require('../activityStore') as typeof import('../activityStore');
      const entries = MIXED.map((e) => bridgeEntry(e));
      const visible = selectVisibleEntries(entries, filter, showTestnets);
      expect(visible.map((e) => e.txHash)).toEqual(expected);
    },
  );

  it('selectVisibleEntries keeps sent, received and self entries as they are', () => {
    const { selectVisibleEntries } =
      require('../activityStore') as typeof import('../activityStore');
    const entries = MIXED.map((e) => bridgeEntry(e));
    const visible = selectVisibleEntries(entries, 'all', true);
    expect(visible.map((e) => e.direction)).toEqual([
      'sent',
      'received',
      'self',
      'sent',
    ]);
    expect(visible[0]).toBe(entries[0]);
  });

  it('useVisibleActivity re-filters on portfolioFilter / showTestnets changes without asking Rust again', async () => {
    // Same module registry as the stores, so the hook and the renderer
    // share one React copy.
    const React = require('react') as typeof import('react');
    const TestRenderer =
      require('react-test-renderer') as typeof import('react-test-renderer');
    const { useActivityStore, useVisibleActivity } =
      require('../activityStore') as typeof import('../activityStore');
    const network = loadNetworkStore();

    mockHandle.getTransactionHistory.mockResolvedValue({
      transactions: MIXED.map((e) => bridgeEntry(e)),
      errors: [],
    });
    await useActivityStore.getState().fetch();
    expect(mockHandle.getTransactionHistory).toHaveBeenCalledTimes(1);

    const seen: string[][] = [];
    function Probe(): null {
      seen.push(useVisibleActivity().map((e) => e.txHash));
      return null;
    }
    const shown = () => seen[seen.length - 1];

    expect(network.getState().portfolioFilter).toBe('all');
    expect(network.getState().showTestnets).toBe(false);
    let tree!: import('react-test-renderer').ReactTestRenderer;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(React.createElement(Probe));
    });
    try {
      expect(shown()).toEqual(['0xeth', '0xbase']);

      await TestRenderer.act(async () => {
        network.getState().setShowTestnets(true);
      });
      expect(shown()).toEqual(['0xeth', '0xbase', '0xsep', '0xarbsep']);

      await TestRenderer.act(async () => {
        network.getState().setPortfolioFilter('eip155:11155111');
      });
      expect(shown()).toEqual(['0xsep']);

      await TestRenderer.act(async () => {
        network.getState().setPortfolioFilter('all');
        network.getState().setShowTestnets(false);
      });
      expect(shown()).toEqual(['0xeth', '0xbase']);

      expect(mockHandle.getTransactionHistory).toHaveBeenCalledTimes(1);
      expect(useActivityStore.getState().entries).toHaveLength(4);
    } finally {
      await TestRenderer.act(async () => {
        tree.unmount();
      });
    }
  });

  it('forgetWalletActivity() drops the list, the pending cache and a fetch still in flight', async () => {
    mockStorage.set(
      'pendingTx',
      JSON.stringify([
        {
          txHash: '0xpending',
          chainId: '11155111',
          from: '0xf',
          to: '0xt',
          valueWei: '1',
          broadcastAt: 999,
        },
      ]),
    );
    mockHandle.getTransactionHistory.mockResolvedValueOnce({
      transactions: [bridgeEntry({ txHash: '0xa' })],
      errors: ['chain 1'],
    });
    const { useActivityStore, forgetWalletActivity } =
      require('../activityStore') as typeof import('../activityStore');
    await useActivityStore.getState().fetch();
    expect(useActivityStore.getState().entries).toHaveLength(2);

    // A fetch of the old wallet still running when it is forgotten.
    let resolveLate!: (v: unknown) => void;
    mockHandle.getTransactionHistory.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveLate = res;
        }),
    );
    const late = useActivityStore.getState().fetch();

    forgetWalletActivity();

    expect(useActivityStore.getState()).toMatchObject({
      phase: 'idle',
      entries: [],
      errors: [],
      error: undefined,
      inFlight: undefined,
    });
    expect(mockStorage.has('pendingTx')).toBe(false);

    resolveLate({ transactions: [bridgeEntry({ txHash: '0xlate' })], errors: [] });
    await late;
    expect(useActivityStore.getState().entries).toEqual([]);
  });
});
