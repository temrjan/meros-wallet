/**
 * walletStore — unit tests.
 *
 * Bridge surface mocked via `lib/walletHandle` — single mock surface
 * keeps tests independent of `react-native-fs` / `react-native-rustok-bridge`
 * native modules. Each test sets per-method `mockResolvedValue` /
 * `mockRejectedValue` to drive a specific hydrate code path.
 *
 * Jest factory restriction: only refs prefixed with `mock` may be
 * captured from outer scope.
 *
 * `export {}` keeps this file module-scoped (mirrors networkStore /
 * uiStore / themeStore test pattern).
 */

export {};

const mockHandle = {
  hasWallet: jest.fn(),
  isWalletUnlocked: jest.fn(),
  getCurrentAddress: jest.fn(),
  getWalletBalance: jest.fn(),
  getChainId: jest.fn(),
};

jest.mock('../../lib/walletHandle', () => ({
  getWalletHandle: () => mockHandle,
}));

const FAKE_BALANCE = {
  totalWei: '0',
  approximateTotalFormatted: '~0 ETH',
  chains: [],
  errors: [],
  failedChainIds: [],
};

describe('walletStore', () => {
  beforeEach(() => {
    jest.resetModules();
    mockHandle.hasWallet.mockReset();
    mockHandle.isWalletUnlocked.mockReset();
    mockHandle.getCurrentAddress.mockReset();
    mockHandle.getWalletBalance.mockReset();
    mockHandle.getChainId.mockReset();
  });

  it('defaults to phase: loading with all bridge fields undefined', () => {
    const { useWalletStore } =
      require('../walletStore') as typeof import('../walletStore');
    const s = useWalletStore.getState();
    expect(s.phase).toBe('loading');
    expect(s.address).toBeUndefined();
    expect(s.balance).toBeUndefined();
    expect(s.error).toBeUndefined();
  });

  it('_qaForcePhase("no_wallet") sets phase and clears bridge fields', () => {
    const { useWalletStore } =
      require('../walletStore') as typeof import('../walletStore');
    useWalletStore.setState({ address: '0xabc', error: 'stale' });
    useWalletStore.getState()._qaForcePhase('no_wallet');
    const s = useWalletStore.getState();
    expect(s.phase).toBe('no_wallet');
    expect(s.address).toBeUndefined();
    expect(s.error).toBeUndefined();
  });

  it('_qaForcePhase covers all 4 phase values', () => {
    const { useWalletStore } =
      require('../walletStore') as typeof import('../walletStore');
    const phases = ['loading', 'no_wallet', 'locked', 'unlocked'] as const;
    for (const p of phases) {
      useWalletStore.getState()._qaForcePhase(p);
      expect(useWalletStore.getState().phase).toBe(p);
    }
  });

  it('does not persist — fresh module recovers default state', () => {
    const first = (require('../walletStore') as typeof import('../walletStore'))
      .useWalletStore;
    first.getState()._qaForcePhase('no_wallet');
    expect(first.getState().phase).toBe('no_wallet');

    jest.resetModules();
    const second = (require('../walletStore') as typeof import('../walletStore'))
      .useWalletStore;
    expect(second.getState().phase).toBe('loading');
  });

  describe('hydrate', () => {
    it('hasWallet=false → phase: no_wallet, fields cleared', async () => {
      mockHandle.hasWallet.mockResolvedValue(false);
      mockHandle.isWalletUnlocked.mockResolvedValue(false);
      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      await useWalletStore.getState().hydrate();
      const s = useWalletStore.getState();
      expect(s.phase).toBe('no_wallet');
      expect(s.address).toBeUndefined();
      expect(s.balance).toBeUndefined();
      expect(s.error).toBeUndefined();
    });

    it('hasWallet=true, isUnlocked=false → phase: locked', async () => {
      mockHandle.hasWallet.mockResolvedValue(true);
      mockHandle.isWalletUnlocked.mockResolvedValue(false);
      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      await useWalletStore.getState().hydrate();
      const s = useWalletStore.getState();
      expect(s.phase).toBe('locked');
      expect(s.address).toBeUndefined();
      expect(s.balance).toBeUndefined();
      expect(s.error).toBeUndefined();
    });

    it('unlocked → phase: unlocked + address + balance populated', async () => {
      mockHandle.hasWallet.mockResolvedValue(true);
      mockHandle.isWalletUnlocked.mockResolvedValue(true);
      mockHandle.getCurrentAddress.mockResolvedValue('0xdead');
      mockHandle.getWalletBalance.mockResolvedValue(FAKE_BALANCE);
      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      await useWalletStore.getState().hydrate();
      const s = useWalletStore.getState();
      expect(s.phase).toBe('unlocked');
      expect(s.address).toBe('0xdead');
      expect(s.balance).toEqual(FAKE_BALANCE);
      expect(s.error).toBeUndefined();
    });

    it('phase determination throw → phase stays loading + error set', async () => {
      mockHandle.hasWallet.mockRejectedValue(new Error('bridge boot failed'));
      mockHandle.isWalletUnlocked.mockResolvedValue(false);
      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      await useWalletStore.getState().hydrate();
      const s = useWalletStore.getState();
      expect(s.phase).toBe('loading');
      expect(s.error).toBe('bridge boot failed');
    });

    it('balance fetch throw inside unlocked → phase stays unlocked + error', async () => {
      mockHandle.hasWallet.mockResolvedValue(true);
      mockHandle.isWalletUnlocked.mockResolvedValue(true);
      mockHandle.getCurrentAddress.mockResolvedValue('0xdead');
      mockHandle.getWalletBalance.mockRejectedValue(new Error('rpc 503'));
      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      await useWalletStore.getState().hydrate();
      const s = useWalletStore.getState();
      // Must NOT bounce back to 'loading' — wallet is valid, just RPC failed.
      expect(s.phase).toBe('unlocked');
      expect(s.error).toBe('rpc 503');
    });

    it('refresh outside the unlocked phase takes the cold hydrate path', async () => {
      mockHandle.hasWallet.mockResolvedValue(false);
      mockHandle.isWalletUnlocked.mockResolvedValue(false);
      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      await useWalletStore.getState().refresh();
      expect(useWalletStore.getState().phase).toBe('no_wallet');
    });

    it('passes AbortSignal to RPC calls so they can be cancelled', async () => {
      mockHandle.hasWallet.mockResolvedValue(true);
      mockHandle.isWalletUnlocked.mockResolvedValue(true);
      mockHandle.getCurrentAddress.mockResolvedValue('0xdead');
      mockHandle.getWalletBalance.mockResolvedValue(FAKE_BALANCE);
      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');

      await useWalletStore.getState().hydrate();

      // Both RPC-bound bridge calls must receive the timeout signal.
      // Without it the `AbortSignal.timeout(12s)` budget cannot fire
      // through the uniffi → tokio cancellation path.
      const expectedShape = { signal: expect.any(AbortSignal) };
      expect(mockHandle.getCurrentAddress).toHaveBeenCalledWith(expectedShape);
      expect(mockHandle.getWalletBalance).toHaveBeenCalledWith(expectedShape);
    });

    it('AbortError rejection → phase: unlocked + friendly timeout message', async () => {
      // The timer mechanism is DOM standard; this test exercises the
      // error-handling branch by injecting an AbortError-shaped rejection
      // directly. The real `AbortSignal.timeout(12s)` plumbing surfaces
      // exactly this shape on Hermes / uniffi.
      const abortError = new Error('The operation was aborted.');
      abortError.name = 'AbortError';

      mockHandle.hasWallet.mockResolvedValue(true);
      mockHandle.isWalletUnlocked.mockResolvedValue(true);
      mockHandle.getCurrentAddress.mockRejectedValue(abortError);
      mockHandle.getWalletBalance.mockRejectedValue(abortError);

      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      await useWalletStore.getState().hydrate();

      const s = useWalletStore.getState();
      // Phase flips to 'unlocked' *before* the RPC fetch starts (so the
      // user exits the Splash even on a stalled provider); only the
      // address/balance leg fails.
      expect(s.phase).toBe('unlocked');
      expect(s.address).toBeUndefined();
      expect(s.balance).toBeUndefined();
      expect(s.error).toBe('Network too slow — pull to retry');
    });

    it('Node-style ABORT_ERR code → also surfaces friendly timeout message', async () => {
      // Cross-runtime safety net: Node (Jest env) sometimes attaches
      // `code: 'ABORT_ERR'` without setting `name === 'AbortError'`.
      // `isAbortError` checks both; this case proves the `code` branch.
      const nodeStyleAbort = Object.assign(new Error('Aborted'), {
        code: 'ABORT_ERR',
      });

      mockHandle.hasWallet.mockResolvedValue(true);
      mockHandle.isWalletUnlocked.mockResolvedValue(true);
      mockHandle.getCurrentAddress.mockRejectedValue(nodeStyleAbort);
      mockHandle.getWalletBalance.mockRejectedValue(nodeStyleAbort);

      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      await useWalletStore.getState().hydrate();

      expect(useWalletStore.getState().error).toBe(
        'Network too slow — pull to retry',
      );
    });
  });

  // Refreshing an unlocked wallet must not blank the wallet screen: the
  // phase never leaves 'unlocked' and the previous address / balance stay
  // in the store until fresh data replaces them; a failure sets only
  // `error`.
  describe('refresh while unlocked (non-blinking)', () => {
    const PRIOR_BALANCE = {
      totalWei: '2000000000000000000',
      approximateTotalFormatted: '~2 ETH',
      chains: [],
      errors: [],
      failedChainIds: [],
    };
    const FRESH_BALANCE = {
      totalWei: '3000000000000000000',
      approximateTotalFormatted: '~3 ETH',
      chains: [],
      errors: [],
      failedChainIds: [],
    };

    function unlockedStore() {
      const { useWalletStore } =
        require('../walletStore') as typeof import('../walletStore');
      useWalletStore.setState({
        phase: 'unlocked',
        address: '0xdead',
        balance: PRIOR_BALANCE,
        error: 'stale error',
      });
      mockHandle.hasWallet.mockResolvedValue(true);
      mockHandle.isWalletUnlocked.mockResolvedValue(true);
      return useWalletStore;
    }

    it('keeps phase, address and balance while the fetch is in flight, then replaces them', async () => {
      const useWalletStore = unlockedStore();
      let resolveBalance: (b: typeof FRESH_BALANCE) => void = () => undefined;
      mockHandle.getCurrentAddress.mockResolvedValue('0xdead');
      mockHandle.getWalletBalance.mockReturnValue(
        new Promise((resolve) => {
          resolveBalance = resolve;
        }),
      );

      const pending = useWalletStore.getState().refresh();
      // Let the phase checks resolve so the store reaches the RPC wait.
      for (
        let i = 0;
        i < 20 && mockHandle.getWalletBalance.mock.calls.length === 0;
        i += 1
      ) {
        await Promise.resolve();
      }
      expect(mockHandle.getWalletBalance).toHaveBeenCalledTimes(1);
      const during = useWalletStore.getState();
      expect(during.phase).toBe('unlocked');
      expect(during.address).toBe('0xdead');
      expect(during.balance).toBe(PRIOR_BALANCE);

      resolveBalance(FRESH_BALANCE);
      await pending;
      const after = useWalletStore.getState();
      expect(after.phase).toBe('unlocked');
      expect(after.balance).toEqual(FRESH_BALANCE);
      expect(after.error).toBeUndefined();
    });

    it('balance fetch failure keeps phase unlocked and the prior balance', async () => {
      const useWalletStore = unlockedStore();
      mockHandle.getCurrentAddress.mockResolvedValue('0xdead');
      mockHandle.getWalletBalance.mockRejectedValue(new Error('rpc 503'));

      await useWalletStore.getState().refresh();

      const s = useWalletStore.getState();
      expect(s.phase).toBe('unlocked');
      expect(s.address).toBe('0xdead');
      expect(s.balance).toBe(PRIOR_BALANCE);
      expect(s.error).toBe('rpc 503');
    });

    it('phase check failure keeps phase unlocked and the prior balance', async () => {
      const useWalletStore = unlockedStore();
      mockHandle.hasWallet.mockRejectedValue(new Error('bridge busy'));

      await useWalletStore.getState().refresh();

      const s = useWalletStore.getState();
      expect(s.phase).toBe('unlocked');
      expect(s.balance).toBe(PRIOR_BALANCE);
      expect(s.error).toBe('bridge busy');
    });

    it('a wallet locked in the meantime still routes to locked and clears the fields', async () => {
      const useWalletStore = unlockedStore();
      mockHandle.isWalletUnlocked.mockResolvedValue(false);

      await useWalletStore.getState().refresh();

      const s = useWalletStore.getState();
      expect(s.phase).toBe('locked');
      expect(s.address).toBeUndefined();
      expect(s.balance).toBeUndefined();
      expect(s.error).toBeUndefined();
    });
  });
});
