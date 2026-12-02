/**
 * ConfirmSendScreen — coverage for the three preview-lifecycle states
 * (loading / ready / error), verdict branching (Allow / Warn / Block),
 * and operation execution success / failure paths. Mock pattern follows
 * ReceiveScreen.test (per-test override of `lib/walletHandle`,
 * inline jest.mock factory for navigation hooks).
 *
 * PR-3: the broadcast path is `executeOperation` + `getOperationStatus`
 * (journaled operation model) — `sendEth` and the 12 s send abort are
 * gone from this screen; the pendingTxCache write moved to the Rust
 * journal (asserted via `executeOperation` call args).
 *
 * The chain comes from the route params: the screen pins Rust to it before
 * the preview, refuses to sign a preview built for another chain, and
 * executes on it. `Block` disables the primary action and offers a way
 * back to the form. Rust refuses a blocked transfer before any preview
 * exists (`BindingsError.Blocked` with the verdict's risk score and reason);
 * the screen shows that refusal as the same block screen, without Retry.
 *
 * All state-changing interactions wrapped in `await act(async () => …)`
 * to avoid Jest's "import after teardown" microtask race (same pattern
 * as SendScreen.test).
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Linking } from 'react-native';
import {
  ActionDto,
  BindingsError,
  EncodingErrorKind,
  RpcErrorKind,
  SendErrorKind,
} from 'react-native-rustok-bridge';
import ConfirmSendScreen from '../ConfirmSendScreen';
import { mount as sharedMount } from '../../../testing/mount';
import { getWalletHandle } from '../../../lib/walletHandle';
import { toast } from '../../../components/Toast';
import { useWalletStore } from '../../../stores/walletStore';
import { palette } from '../../../theme/tokens';

jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: jest.fn(),
}));

jest.mock('../../../components/Toast', () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

const mockNavigate = jest.fn();
const mockPopTo = jest.fn();
const mockGoBack = jest.fn();
const DEFAULT_ROUTE_PARAMS = {
  to: '0x97beed7ff45dfe2d5802686821a0196070cf1951',
  amountWei: '500000000000000000',
  chainId: '11155111',
};
let mockRouteParams = { ...DEFAULT_ROUTE_PARAMS };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    popTo: mockPopTo,
    goBack: mockGoBack,
  }),
  useRoute: () => ({ params: mockRouteParams }),
}));

const mockedGetWalletHandle = jest.mocked(getWalletHandle);
const mockedToast = jest.mocked(toast);

const SAMPLE_PREVIEW = {
  verdict: {
    action: ActionDto.Allow,
    riskScore: 0,
    findings: [],
    description: 'No risks detected.',
  },
  route: {
    chainId: 11155111n,
    chainName: 'Sepolia',
    estimatedGas: 21000n,
    maxFeePerGas: '0',
    maxPriorityFeePerGas: '0',
    estimatedCostWei: '21000000000000', // 0.000021 ETH
  },
  explanation: 'Routed via Sepolia.',
};

/** What Rust's txguard summary says for a blocked transfer. */
const RUST_BLOCK_REASON =
  'BLOCKED — Address 0x97beed7ff45dfe2d5802686821a0196070cf1951 is flagged as a known scam/drainer.';

const SAMPLE_OPERATION = {
  id: '0xoperationid',
  chainId: 11155111n,
  status: 'broadcast',
  path: 'direct_eoa',
  txHash:
    '0x9d3f04254a5f3b2eef25dcb1c5fa6f3a05dfdd2f76e913cce63e0c0e2c1d4b50',
  error: undefined,
};

function mountWithBridge(opts: {
  setChainId?: jest.Mock;
  previewSend?: jest.Mock;
  executeOperation?: jest.Mock;
  getOperationStatus?: jest.Mock;
}): {
  setChainId: jest.Mock;
  previewSend: jest.Mock;
  executeOperation: jest.Mock;
  getOperationStatus: jest.Mock;
} {
  const setChainId = opts.setChainId ?? jest.fn().mockResolvedValue(undefined);
  const previewSend = opts.previewSend ?? jest.fn().mockResolvedValue(SAMPLE_PREVIEW);
  const executeOperation =
    opts.executeOperation ?? jest.fn().mockResolvedValue(SAMPLE_OPERATION);
  // First poll reports confirmed → the poll loop breaks without delays.
  const getOperationStatus =
    opts.getOperationStatus ??
    jest.fn().mockResolvedValue({ ...SAMPLE_OPERATION, status: 'confirmed' });
  // Cast through `unknown` — the test surface only needs these
  // methods; recreating the full WalletHandle shape would be noisy.
  mockedGetWalletHandle.mockReturnValue(
    { setChainId, previewSend, executeOperation, getOperationStatus } as unknown as ReturnType<
      typeof getWalletHandle
    >,
  );
  return { setChainId, previewSend, executeOperation, getOperationStatus };
}

function findByA11y(tree: renderer.ReactTestRenderer, label: string) {
  return tree.root.findByProps({ accessibilityLabel: label });
}

/** Every string rendered under `node`, joined. */
function textUnder(node: renderer.ReactTestInstance): string {
  return node
    .findAll((n) => typeof n.props.children === 'string')
    .map((n) => String(n.props.children))
    .join(' ');
}

function previewWith(
  action: ActionDto,
  riskScore: number,
  chainId: bigint = SAMPLE_PREVIEW.route.chainId,
  chainName: string = SAMPLE_PREVIEW.route.chainName,
) {
  return {
    ...SAMPLE_PREVIEW,
    verdict: { ...SAMPLE_PREVIEW.verdict, action, riskScore },
    route: { ...SAMPLE_PREVIEW.route, chainId, chainName },
  };
}

// Shared mount registers the tree for global teardown (unmountAll in
// jest.setup-after-env.js) so pending React work never outlives the test env.
const mount = () => sharedMount(<ConfirmSendScreen />);

describe('ConfirmSendScreen', () => {
  beforeEach(() => {
    mockedGetWalletHandle.mockReset();
    mockNavigate.mockReset();
    mockPopTo.mockReset();
    mockGoBack.mockReset();
    mockedToast.success.mockReset();
    mockedToast.error.mockReset();
    mockedToast.info.mockReset();
    // Route chain matches the preview route's chainId (11155111n) unless a
    // test sets another one explicitly.
    mockRouteParams = { ...DEFAULT_ROUTE_PARAMS };
    // Reset the in-memory store between tests so `refresh` calls are
    // isolated.
    useWalletStore.setState({
      phase: 'unlocked',
      address: undefined,
      balance: undefined,
      error: undefined,
    });
  });

  it('mounts in the loading state and runs previewSend on mount', async () => {
    const { previewSend } = mountWithBridge({});
    const tree = await mount();
    expect(previewSend).toHaveBeenCalledWith(
      '0x97beed7ff45dfe2d5802686821a0196070cf1951',
      '500000000000000000',
      { signal: expect.any(AbortSignal) },
    );
    // After resolve, loading view is gone — guard against false-positive
    // by asserting ready-state badge is present.
    expect(() => findByA11y(tree, 'Verdict badge')).not.toThrow();
  });

  it('pins Rust to the route chain and waits for it before building the preview', async () => {
    let resolveSetChain: () => void = () => undefined;
    const setChainId = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSetChain = resolve;
        }),
    );
    const { previewSend } = mountWithBridge({ setChainId });
    const tree = await mount();
    expect(setChainId).toHaveBeenCalledWith(11155111n, { signal: expect.any(AbortSignal) });
    expect(previewSend).not.toHaveBeenCalled();
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(true);

    await act(async () => {
      resolveSetChain();
    });
    expect(previewSend).toHaveBeenCalledTimes(1);
    expect(setChainId.mock.invocationCallOrder[0]).toBeLessThan(
      previewSend.mock.invocationCallOrder[0],
    );
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(false);
  });

  it('an unparseable route chain id never reaches the bridge', async () => {
    mockRouteParams = { ...DEFAULT_ROUTE_PARAMS, chainId: 'not-a-chain' };
    const { setChainId, previewSend, executeOperation } = mountWithBridge({});
    const tree = await mount();
    expect(setChainId).not.toHaveBeenCalled();
    expect(previewSend).not.toHaveBeenCalled();
    expect(() => findByA11y(tree, 'Preview error')).not.toThrow();
    await act(async () => {
      findByA11y(tree, 'Confirm send').props.onPress();
    });
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it('shows the error fallback when previewSend throws', async () => {
    mountWithBridge({
      previewSend: jest.fn().mockRejectedValue(new Error('rpc 503')),
    });
    const tree = await mount();
    expect(() => findByA11y(tree, 'Preview error')).not.toThrow();
    expect(() => findByA11y(tree, 'Retry preview')).not.toThrow();
  });

  // Every string rendered inside the error container, joined. The Retry
  // button label lands here too, which is fine — assertions below are
  // `toContain` / `not.toContain`, never equality.
  function errorText(tree: renderer.ReactTestRenderer): string {
    return findByA11y(tree, 'Preview error')
      .findAll((n) => typeof n.props.children === 'string')
      .map((n) => String(n.props.children))
      .join(' ');
  }

  // Regression: the uniffi runtime builds an error message as
  // `${enumName}.${variantName}` and never appends the Rust Display string
  // (uniffi-bindgen-react-native/typescript/src/errors.ts:26), so taking
  // `e.message` verbatim put the literal "BindingsError.Send" on screen —
  // observed on device 2026-08-31. The discriminating `kind` is carried in
  // `inner.kind` and was being dropped.
  it.each([
    [SendErrorKind.Routing, 'balance'],
    [SendErrorKind.Transaction, 'build'],
  ])('renders a readable message for send error kind %s', async (kind, word) => {
    mountWithBridge({
      previewSend: jest
        .fn()
        .mockRejectedValue(new BindingsError.Send({ kind })),
    });
    const tree = await mount();
    const text = errorText(tree);
    expect(text).not.toContain('BindingsError');
    expect(text.toLowerCase()).toContain(word);
  });

  // The Blocked row of the table above moved here: a txguard block is no
  // longer a `SendErrorKind` but its own bridge error with the verdict.
  it('a Rust block shows its reason, never the raw bridge error name', async () => {
    mountWithBridge({
      previewSend: jest.fn().mockRejectedValue(
        new BindingsError.Blocked({ riskScore: 97, reason: RUST_BLOCK_REASON }),
      ),
    });
    const tree = await mount();
    const badge = textUnder(findByA11y(tree, 'Verdict badge'));
    expect(badge).not.toContain('BindingsError');
    expect(badge).toContain(RUST_BLOCK_REASON);
  });

  it.each([
    [RpcErrorKind.Connection, 'reach'],
    [RpcErrorKind.GasEstimate, 'fee'],
  ])('renders a readable message for rpc error kind %s', async (kind, word) => {
    mountWithBridge({
      previewSend: jest.fn().mockRejectedValue(new BindingsError.Rpc({ kind })),
    });
    const tree = await mount();
    const text = errorText(tree);
    expect(text).not.toContain('BindingsError');
    expect(text.toLowerCase()).toContain(word);
  });

  it('names the failing kind so support can act on it', async () => {
    mountWithBridge({
      previewSend: jest
        .fn()
        .mockRejectedValue(
          new BindingsError.Send({ kind: SendErrorKind.Routing }),
        ),
    });
    const tree = await mount();
    expect(errorText(tree)).toContain('send/routing');
  });

  // Rust refuses the recipient, for example a mixed-case address whose
  // EIP-55 checksum does not match: a readable message, not the raw name.
  it('renders a readable message when Rust refuses the recipient address', async () => {
    mountWithBridge({
      previewSend: jest
        .fn()
        .mockRejectedValue(new BindingsError.Encoding({ kind: EncodingErrorKind.Address })),
    });
    const tree = await mount();
    const text = errorText(tree);
    expect(text).not.toContain('BindingsError');
    expect(text).toContain('recipient address is not valid');
    expect(text).toContain('encoding/address');
  });

  it('keeps the message of a plain non-bridge error', async () => {
    mountWithBridge({
      previewSend: jest.fn().mockRejectedValue(new Error('rpc 503')),
    });
    const tree = await mount();
    expect(errorText(tree)).toContain('rpc 503');
  });

  it('keeps Confirm disabled while preview is loading', async () => {
    // Bridge call never resolves.
    let resolvePreview: (p: typeof SAMPLE_PREVIEW) => void = () => undefined;
    mountWithBridge({
      previewSend: jest.fn(
        () =>
          new Promise<typeof SAMPLE_PREVIEW>((resolve) => {
            resolvePreview = resolve;
          }),
      ),
    });
    const tree = await mount();
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(true);
    // Cleanup so React flush settles.
    await act(async () => {
      resolvePreview(SAMPLE_PREVIEW);
    });
  });

  it('enables Confirm on Allow verdict', async () => {
    mountWithBridge({});
    const tree = await mount();
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(false);
  });

  it.each([
    ['Allow', ActionDto.Allow, 4, 'Confirm send'],
    ['Warn', ActionDto.Warn, 55, 'Send anyway'],
    ['Block', ActionDto.Block, 96, 'Sending is blocked'],
  ])('shows the TxGuard check with its risk score for verdict %s', async (_name, action, risk, cta) => {
    mountWithBridge({ previewSend: jest.fn().mockResolvedValue(previewWith(action, risk)) });
    const tree = await mount();
    const badge = textUnder(findByA11y(tree, 'Verdict badge'));
    expect(badge).toContain('TxGuard security check');
    expect(findByA11y(tree, 'Risk score').props.children).toBe(`Risk ${risk} / 100`);
    expect(textUnder(findByA11y(tree, cta))).toContain(cta);
  });

  it('enables Confirm on Warn verdict (with findings rendered)', async () => {
    const warnPreview = {
      ...SAMPLE_PREVIEW,
      verdict: {
        action: ActionDto.Warn,
        riskScore: 50,
        findings: [
          {
            rule: 'unverified-recipient',
            severity: 'Medium' as const,
            category: 'Recipient' as const,
            description: 'Recipient has no on-chain history.',
          },
        ],
        description: 'Recipient looks unfamiliar.',
      },
    };
    mountWithBridge({
      previewSend: jest.fn().mockResolvedValue(warnPreview),
    });
    const tree = await mount();
    expect(findByA11y(tree, 'Send anyway').props.disabled).toBe(false);
  });

  it('disables Confirm on Block verdict and switches to danger variant', async () => {
    const blockPreview = {
      ...SAMPLE_PREVIEW,
      verdict: {
        action: ActionDto.Block,
        riskScore: 95,
        findings: [],
        description: 'Recipient flagged as malicious.',
      },
    };
    mountWithBridge({
      previewSend: jest.fn().mockResolvedValue(blockPreview),
    });
    const tree = await mount();
    const confirm = findByA11y(tree, 'Sending is blocked');
    expect(confirm.props.disabled).toBe(true);
    expect(() => findByA11y(tree, 'Confirm send')).toThrow();
  });

  it('Block offers Change recipient, which goes back to the form without sending', async () => {
    const { executeOperation } = mountWithBridge({
      previewSend: jest.fn().mockResolvedValue(previewWith(ActionDto.Block, 96)),
    });
    const tree = await mount();
    const change = findByA11y(tree, 'Change recipient');
    expect(change.props.disabled).toBeFalsy();
    expect(textUnder(change)).toContain('Change recipient');
    await act(async () => {
      change.props.onPress();
    });
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it.each([
    ['Allow', ActionDto.Allow],
    ['Warn', ActionDto.Warn],
  ])(
    'does not offer Change recipient on verdict %s',
    async (_name, action) => {
      mountWithBridge({ previewSend: jest.fn().mockResolvedValue(previewWith(action, 10)) });
      const tree = await mount();
      expect(() => findByA11y(tree, 'Change recipient')).toThrow();
    },
  );

  it('executes the operation and lands on the wallet Activity segment on Confirm tap', async () => {
    const { executeOperation, getOperationStatus } = mountWithBridge({});
    const tree = await mount();
    await act(async () => {
      findByA11y(tree, 'Confirm send').props.onPress();
    });
    // Explicit chain id (the store's execution chain 11155111n), single
    // native-transfer call, no AbortSignal — the journaled operation
    // replaced the 12 s send abort.
    expect(executeOperation).toHaveBeenCalledWith(11155111n, [
      {
        to: '0x97beed7ff45dfe2d5802686821a0196070cf1951',
        valueWei: '500000000000000000',
        data: '0x',
      },
    ]);
    expect(getOperationStatus).toHaveBeenCalledWith('0xoperationid');
    expect(mockPopTo).toHaveBeenCalledWith('Tabs', {
      screen: 'Wallet',
      params: { segment: 'activity' },
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('a preview built for another chain than the route chain cannot be signed', async () => {
    mockRouteParams = { ...DEFAULT_ROUTE_PARAMS, chainId: '1' };
    // Rust answers with a Sepolia route although the user chose Ethereum.
    const previewSend = jest
      .fn()
      .mockResolvedValueOnce(SAMPLE_PREVIEW)
      .mockResolvedValueOnce(previewWith(ActionDto.Allow, 0, 1n, 'Ethereum'));
    const { setChainId, executeOperation } = mountWithBridge({ previewSend });
    const tree = await mount();

    expect(errorText(tree)).toContain('Sepolia');
    expect(() => findByA11y(tree, 'Verdict badge')).toThrow();
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(true);
    await act(async () => {
      findByA11y(tree, 'Confirm send').props.onPress();
    });
    expect(executeOperation).not.toHaveBeenCalled();

    // Retry pins the chain again; a matching preview unlocks Confirm.
    await act(async () => {
      findByA11y(tree, 'Retry preview').props.onPress();
    });
    expect(setChainId).toHaveBeenCalledTimes(2);
    expect(setChainId).toHaveBeenLastCalledWith(1n, { signal: expect.any(AbortSignal) });
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(false);
  });

  it.each([
    ['Allow', ActionDto.Allow, 'Confirm send'],
    ['Warn', ActionDto.Warn, 'Send anyway'],
  ])('verdict %s executes on the route chain and lands on the wallet Activity segment', async (_name, action, cta) => {
    mockRouteParams = { ...DEFAULT_ROUTE_PARAMS, chainId: '8453' };
    const { setChainId, executeOperation } = mountWithBridge({
      previewSend: jest.fn().mockResolvedValue(previewWith(action, 20, 8453n, 'Base')),
      executeOperation: jest.fn().mockResolvedValue({ ...SAMPLE_OPERATION, chainId: 8453n }),
    });
    const tree = await mount();
    expect(setChainId).toHaveBeenCalledWith(8453n, { signal: expect.any(AbortSignal) });
    await act(async () => {
      findByA11y(tree, cta).props.onPress();
    });
    expect(executeOperation).toHaveBeenCalledWith(8453n, [
      {
        to: '0x97beed7ff45dfe2d5802686821a0196070cf1951',
        valueWei: '500000000000000000',
        data: '0x',
      },
    ]);
    expect(mockPopTo).toHaveBeenCalledWith('Tabs', {
      screen: 'Wallet',
      params: { segment: 'activity' },
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('a failed status observed by polling never reaches the success path', async () => {
    // Regression for review blocker 1 (PR-3): previously the flow fell
    // through to toast.success + navigate after a real on-chain revert.
    mountWithBridge({
      getOperationStatus: jest.fn().mockResolvedValue({
        ...SAMPLE_OPERATION,
        status: 'failed',
        error: 'transaction reverted on-chain',
      }),
    });
    const tree = await mount();
    await act(async () => {
      findByA11y(tree, 'Confirm send').props.onPress();
    });
    expect(mockedToast.error).toHaveBeenCalledWith('transaction reverted on-chain');
    expect(mockedToast.success).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockPopTo).not.toHaveBeenCalled();
    // User stays on Confirm, button re-enabled for retry.
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(false);
  });

  it('an idempotent replay returning an already-failed op skips polling and the success path', async () => {
    // Same (chain, from, calls) after a failed attempt: the journal
    // returns the Failed entry as-is — no new broadcast, no polling.
    const { getOperationStatus } = mountWithBridge({
      executeOperation: jest.fn().mockResolvedValue({
        ...SAMPLE_OPERATION,
        status: 'failed',
        error: 'rpc down',
        txHash: undefined,
      }),
    });
    const tree = await mount();
    await act(async () => {
      findByA11y(tree, 'Confirm send').props.onPress();
    });
    expect(getOperationStatus).not.toHaveBeenCalled();
    expect(mockedToast.error).toHaveBeenCalledWith('rpc down');
    expect(mockedToast.success).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockPopTo).not.toHaveBeenCalled();
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(false);
  });

  it('does not auto-open the external explorer on broadcast and lands on the wallet Activity segment instead', async () => {
    mountWithBridge({});
    const openSpy = jest
      .spyOn(Linking, 'openURL')
      .mockResolvedValue(true);
    const tree = await mount();
    await act(async () => {
      findByA11y(tree, 'Confirm send').props.onPress();
    });
    expect(openSpy).not.toHaveBeenCalled();
    expect(mockPopTo).toHaveBeenCalledWith('Tabs', {
      screen: 'Wallet',
      params: { segment: 'activity' },
    });
    expect(mockNavigate).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('surfaces the bridge error and stays on screen when executeOperation fails', async () => {
    const { executeOperation } = mountWithBridge({
      executeOperation: jest.fn().mockRejectedValue(new Error('rpc 503')),
    });
    const tree = await mount();
    await act(async () => {
      findByA11y(tree, 'Confirm send').props.onPress();
    });
    // The throw must NOT navigate away — the user stays on Confirm and
    // can retry.
    expect(executeOperation).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockPopTo).not.toHaveBeenCalled();
    // Confirm button is re-enabled for retry.
    expect(findByA11y(tree, 'Confirm send').props.disabled).toBe(false);
  });

  it('Confirm tap is a no-op on Block verdict (defense in depth, button already disabled)', async () => {
    const blockPreview = {
      ...SAMPLE_PREVIEW,
      verdict: {
        action: ActionDto.Block,
        riskScore: 95,
        findings: [],
        description: 'Recipient flagged as malicious.',
      },
    };
    const { executeOperation } = mountWithBridge({
      previewSend: jest.fn().mockResolvedValue(blockPreview),
    });
    const tree = await mount();
    // Force onPress to fire even though button is disabled — defense
    // check that the handler itself refuses to broadcast.
    await act(async () => {
      findByA11y(tree, 'Sending is blocked').props.onPress();
    });
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it('a transfer Rust refuses on a Block verdict gets the full block screen with its risk and reason, and no Retry', async () => {
    const { setChainId, executeOperation } = mountWithBridge({
      previewSend: jest.fn().mockRejectedValue(
        new BindingsError.Blocked({ riskScore: 97, reason: RUST_BLOCK_REASON }),
      ),
    });
    const tree = await mount();

    expect(setChainId).toHaveBeenCalledWith(11155111n, { signal: expect.any(AbortSignal) });
    expect(findByA11y(tree, 'Risk score').props.children).toBe('Risk 97 / 100');
    const badge = textUnder(findByA11y(tree, 'Verdict badge'));
    expect(badge).toContain('TxGuard security check');
    expect(badge).toContain(RUST_BLOCK_REASON);
    expect(findByA11y(tree, 'Sending is blocked').props.disabled).toBe(true);
    expect(() => findByA11y(tree, 'Confirm send')).toThrow();
    expect(() => findByA11y(tree, 'Retry preview')).toThrow();
    expect(() => findByA11y(tree, 'Preview error')).toThrow();
    // Danger tint of the whole screen, as for a Block verdict.
    const tints = new Set(
      tree.root
        .findAll((n) => typeof n.props.style?.backgroundColor === 'string')
        .map((n) => n.props.style.backgroundColor as string),
    );
    expect(
      tints.has(palette.light.verdictTint.block) || tints.has(palette.dark.verdictTint.block),
    ).toBe(true);

    // Even a forced tap cannot send; "Change recipient" goes back.
    await act(async () => {
      findByA11y(tree, 'Sending is blocked').props.onPress();
    });
    expect(executeOperation).not.toHaveBeenCalled();
    await act(async () => {
      findByA11y(tree, 'Change recipient').props.onPress();
    });
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it('Retry on preview error re-runs previewSend', async () => {
    const previewSend = jest
      .fn()
      .mockRejectedValueOnce(new Error('rpc 503'))
      .mockResolvedValueOnce(SAMPLE_PREVIEW);
    mountWithBridge({ previewSend });
    const tree = await mount();
    await act(async () => {
      findByA11y(tree, 'Retry preview').props.onPress();
    });
    expect(previewSend).toHaveBeenCalledTimes(2);
  });
});
