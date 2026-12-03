/**
 * Scanning a recipient — on the real navigators.
 *
 * Runs the real NavigationContainer, UnlockedNavigator, TabsNavigator,
 * WalletScreen, SendScreen and ScanScreen with the real wallet and network
 * stores. Faked: the Settings tab (stub), the bridge (a mock `WalletHandle`),
 * the native camera view (`QrScannerView`: a stub that keeps the callback the
 * screen hands it, and an availability switch), the camera permission and the
 * clipboard.
 *
 * Outcomes are read from the navigator state (route names, the `Send` route
 * key), from the form fields and text on screen, and from the network store.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PermissionsAndroid } from 'react-native';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';

jest.mock('../SettingsStackNavigator', () => ({
  __esModule: true,
  default: function SettingsStub() {
    return null;
  },
}));
jest.mock('../../components/Toast', () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

/** The native camera view stand-in: is it registered, and what does it hold. */
const mockCamera: {
  available: boolean;
  onCodeScanned: ((value: string) => void) | null;
} = { available: true, onCodeScanned: null };
jest.mock('../../components/QrScannerView', () => ({
  isQrScannerViewAvailable: () => mockCamera.available,
  QrScannerView: (props: { onCodeScanned: (value: string) => void }) => {
    mockCamera.onCodeScanned = props.onCodeScanned;
    return null;
  },
}));

const mockHandle = {
  hasWallet: jest.fn(async () => true),
  isWalletUnlocked: jest.fn(async () => true),
  getCurrentAddress: jest.fn(async () => '0x97beed7ff45dfe2d5802686821a0196070cf1951'),
  getWalletBalance: jest.fn(async () => BALANCE),
  getTransactionHistory: jest.fn(async () => ({ transactions: [], errors: [] })),
  setChainId: jest.fn(async () => undefined),
};
jest.mock('../../lib/walletHandle', () => ({
  getWalletHandle: () => mockHandle,
}));

import Clipboard from '@react-native-clipboard/clipboard';
import UnlockedNavigator from '../UnlockedNavigator';
import { useWalletStore } from '../../stores/walletStore';
import { useNetworkStore } from '../../stores/networkStore';
import type { UnlockedParamList } from '../types';

/** EIP-55 specification test case (checksummed mixed case). */
const ADDR_1 = '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';
const ADDR_2 = '0x2222222222222222222222222222222222222222';
/** ADDR_1 with its first letter's case swapped: the checksum no longer matches. */
const ADDR_1_BROKEN = '0xFB6916095ca1df60bB79Ce92cE3Ea74c37c5d359';
const ONE_ETH = '1000000000000000000';

/** Ethereum funded, so the send form keeps `1n` on its own. */
const BALANCE = {
  totalWei: ONE_ETH,
  approximateTotalFormatted: '~1 ETH',
  chains: [
    { chainId: 1n, chainName: 'Ethereum', balanceWei: ONE_ETH, balanceFormatted: '1', testnet: false },
    { chainId: 8453n, chainName: 'Base', balanceWei: '0', balanceFormatted: '0', testnet: false },
  ],
  errors: [],
  failedChainIds: [],
};

const WC_TEXT = 'WalletConnect links are not supported yet';
const INVALID_TEXT = 'No valid Ethereum address found';
const BASE_NOTICE = 'QR specifies Base; verify selected network before sending';

type Tree = renderer.ReactTestRenderer;
type Ref = ReturnType<typeof createNavigationContainerRef<UnlockedParamList>>;

async function flushAll(): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await Promise.resolve();
  }
}

function routeNames(ref: Ref): string[] {
  return ref.getRootState().routes.map((r) => r.name);
}

function sendKeys(ref: Ref): string[] {
  return ref.getRootState().routes.filter((r) => r.name === 'Send').map((r) => r.key);
}

/** Text of every host text node, in order. */
function screenText(tree: Tree): string[] {
  const out: string[] = [];
  for (const node of tree.root.findAll((n) => typeof n.type === 'string')) {
    for (const child of ([] as unknown[]).concat(node.props.children)) {
      if (typeof child === 'string') out.push(child);
    }
  }
  return out;
}

function fieldValue(tree: Tree, label: string): unknown {
  const fields = tree.root.findAll(
    (n) => typeof n.type === 'string' && n.props.accessibilityLabel === label,
  );
  expect(fields).toHaveLength(1);
  return fields[0]!.props.value;
}

async function press(tree: Tree, label: string): Promise<void> {
  const target = tree.root.findAll(
    (n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function',
  )[0];
  if (target === undefined) throw new Error(`nothing to press: ${label}`);
  await act(async () => {
    target.props.onPress();
    await flushAll();
  });
}

async function typeInto(tree: Tree, label: string, text: string): Promise<void> {
  const field = tree.root.findAll(
    (n) => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function',
  )[0];
  if (field === undefined) throw new Error(`no field: ${label}`);
  await act(async () => {
    field.props.onChangeText(text);
    await flushAll();
  });
}

/** What the camera reads, in one batch — e.g. two codes in one frame. */
async function cameraReads(...values: string[]): Promise<void> {
  const onCodeScanned = mockCamera.onCodeScanned;
  if (onCodeScanned === null) throw new Error('camera view not on screen');
  await act(async () => {
    for (const value of values) onCodeScanned(value);
    await flushAll();
  });
}

let requestSpy: jest.SpyInstance;
let onStateChange: jest.Mock;
let onUnhandledAction: jest.Mock;

async function mountApp(): Promise<{ tree: Tree; ref: Ref }> {
  const ref = createNavigationContainerRef<UnlockedParamList>();
  let tree!: Tree;
  await act(async () => {
    tree = renderer.create(
      <NavigationContainer
        ref={ref}
        onStateChange={onStateChange}
        onUnhandledAction={onUnhandledAction}
      >
        <UnlockedNavigator />
      </NavigationContainer>,
    );
    await flushAll();
  });
  return { tree, ref };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCamera.available = true;
  mockCamera.onCodeScanned = null;
  requestSpy = jest
    .spyOn(PermissionsAndroid, 'request')
    .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  onStateChange = jest.fn();
  onUnhandledAction = jest.fn();
  useWalletStore.setState({
    phase: 'unlocked',
    address: '0x97beed7ff45dfe2d5802686821a0196070cf1951',
    balance: BALANCE,
    error: undefined,
  });
  useNetworkStore.setState({ executionChainId: 1n, showTestnets: false, portfolioFilter: 'all' });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('scan from the wallet home', () => {
  it('opens one Send with the recipient; the chain stays, the amount stays empty, the notice shows', async () => {
    const { tree, ref } = await mountApp();
    expect(requestSpy).not.toHaveBeenCalled();

    await press(tree, 'Scan QR code');
    expect(routeNames(ref)).toEqual(['Tabs', 'Scan']);
    // The permission is asked on entering the scanner, once.
    expect(requestSpy).toHaveBeenCalledTimes(1);
    expect(requestSpy.mock.calls[0]?.[0]).toBe(PermissionsAndroid.PERMISSIONS.CAMERA);

    await cameraReads(`ethereum:${ADDR_1}@8453?value=1e18`);

    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
    expect(fieldValue(tree, 'Amount in ETH')).toBe('');
    expect(useNetworkStore.getState().executionChainId).toBe(1n);
    expect(screenText(tree)).toContain(BASE_NOTICE);
    // Back from Send returns home, not to the scanner.
    await act(async () => {
      ref.goBack();
      await flushAll();
    });
    expect(routeNames(ref)).toEqual(['Tabs']);
  });

  it('two codes read in one go move the stack once, with the first address', async () => {
    const { tree, ref } = await mountApp();
    await press(tree, 'Scan QR code');
    onStateChange.mockClear();

    await cameraReads(ADDR_1, ADDR_2);

    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
    expect(onStateChange).toHaveBeenCalledTimes(1);
    expect(onUnhandledAction).not.toHaveBeenCalled();
  });
});

describe('scan from the recipient field of Send', () => {
  async function openSendThenScan(tree: Tree, ref: Ref): Promise<string> {
    await act(async () => {
      ref.navigate('Send');
      await flushAll();
    });
    const key = sendKeys(ref)[0];
    if (key === undefined) throw new Error('no Send route');
    await typeInto(tree, 'Amount in ETH', '0.25');
    await press(tree, 'Scan recipient QR code');
    expect(routeNames(ref)).toEqual(['Tabs', 'Send', 'Scan']);
    return key;
  }

  it('returns to the same Send with the new recipient; no second Send, Scan closed, amount kept', async () => {
    const { tree, ref } = await mountApp();
    const key = await openSendThenScan(tree, ref);

    await cameraReads(`ethereum:${ADDR_2}`);

    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(sendKeys(ref)).toEqual([key]);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_2);
    expect(fieldValue(tree, 'Amount in ETH')).toBe('0.25');
    expect(useNetworkStore.getState().executionChainId).toBe(1n);
    expect(screenText(tree).some((t) => t.startsWith('QR specifies'))).toBe(false);
  });

  it('a code naming another chain fills the recipient, keeps the chain and shows the notice', async () => {
    const { tree, ref } = await mountApp();
    const key = await openSendThenScan(tree, ref);

    await cameraReads(`ethereum:${ADDR_1}@8453?value=100`);

    expect(sendKeys(ref)).toEqual([key]);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
    expect(fieldValue(tree, 'Amount in ETH')).toBe('0.25');
    expect(useNetworkStore.getState().executionChainId).toBe(1n);
    expect(screenText(tree)).toContain(BASE_NOTICE);

    // Editing the recipient by hand drops the notice.
    await typeInto(tree, 'Recipient address', ADDR_2);
    expect(screenText(tree)).not.toContain(BASE_NOTICE);
  });

  it('a chain id the app does not know gets its own notice', async () => {
    const { tree, ref } = await mountApp();
    await openSendThenScan(tree, ref);

    await cameraReads(`ethereum:${ADDR_1}@424242`);

    expect(useNetworkStore.getState().executionChainId).toBe(1n);
    expect(screenText(tree)).toContain(
      'QR specifies a network Meros Wallet does not support (chain ID 424242); verify selected network before sending',
    );
  });

  it('scan A, edit the recipient to B, scan A again: the recipient is A again', async () => {
    const { tree, ref } = await mountApp();
    await openSendThenScan(tree, ref);
    await cameraReads(`ethereum:${ADDR_1}`);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);

    await typeInto(tree, 'Recipient address', ADDR_2);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_2);

    await press(tree, 'Scan recipient QR code');
    await cameraReads(`ethereum:${ADDR_1}`);

    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
  });

  it('a code naming the selected chain shows no notice', async () => {
    const { tree, ref } = await mountApp();
    await openSendThenScan(tree, ref);

    await cameraReads(`ethereum:${ADDR_1}@1`);

    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
    expect(useNetworkStore.getState().executionChainId).toBe(1n);
    expect(screenText(tree).some((t) => t.startsWith('QR specifies'))).toBe(false);
  });

  it('the network notice follows the selected chain, not Ethereum', async () => {
    // Base selected and funded, so the send form's first pick keeps it.
    useWalletStore.setState({
      balance: {
        ...BALANCE,
        chains: BALANCE.chains.map((c) =>
          c.chainId === 8453n ? { ...c, balanceWei: ONE_ETH, balanceFormatted: '1' } : c,
        ),
      },
    });
    useNetworkStore.setState({ executionChainId: 8453n, showTestnets: false, portfolioFilter: 'all' });
    const { tree, ref } = await mountApp();
    await openSendThenScan(tree, ref);
    expect(useNetworkStore.getState().executionChainId).toBe(8453n);

    // The code names the selected chain (Base): nothing to say.
    await cameraReads(`ethereum:${ADDR_1}@8453`);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
    expect(screenText(tree).some((t) => t.startsWith('QR specifies'))).toBe(false);

    // The code names Ethereum while Base is selected: the notice says so.
    await press(tree, 'Scan recipient QR code');
    await cameraReads(`ethereum:${ADDR_2}@1`);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_2);
    expect(screenText(tree)).toContain('QR specifies Ethereum; verify selected network before sending');
    expect(useNetworkStore.getState().executionChainId).toBe(8453n);
  });

  it('an unknown chain id longer than 16 digits is cut with "…" in the notice', async () => {
    const { tree, ref } = await mountApp();
    await openSendThenScan(tree, ref);
    // 460 digits: the longest id a code of the maximum accepted length carries.
    const longId = '9'.repeat(460);

    await cameraReads(`ethereum:${ADDR_1}@${longId}`);

    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
    expect(screenText(tree)).toContain(
      `QR specifies a network Meros Wallet does not support (chain ID ${'9'.repeat(16)}…); verify selected network before sending`,
    );
    expect(screenText(tree).some((t) => t.includes('9'.repeat(17)))).toBe(false);
  });

  it('an unknown chain id of exactly 16 digits is shown whole', async () => {
    const { tree, ref } = await mountApp();
    await openSendThenScan(tree, ref);

    await cameraReads(`ethereum:${ADDR_1}@4503599627370476`);

    expect(screenText(tree)).toContain(
      'QR specifies a network Meros Wallet does not support (chain ID 4503599627370476); verify selected network before sending',
    );
  });

  it('two codes read in one go: one return, the first address, no second Send', async () => {
    const { tree, ref } = await mountApp();
    const key = await openSendThenScan(tree, ref);
    onStateChange.mockClear();

    await cameraReads(ADDR_1, ADDR_2);

    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(sendKeys(ref)).toEqual([key]);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
    expect(onStateChange).toHaveBeenCalledTimes(1);
    expect(onUnhandledAction).not.toHaveBeenCalled();
  });

  // The scanner passes a mixed-case address through as written; the recipient
  // field checks its EIP-55 checksum like typed text.
  it('a scanned address with a broken checksum fills the field, shows the hint, and keeps Review disabled', async () => {
    const { tree, ref } = await mountApp();
    await openSendThenScan(tree, ref);

    await cameraReads(`ethereum:${ADDR_1_BROKEN}`);

    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1_BROKEN);
    expect(screenText(tree)).toContain('Address checksum does not match — check it for a typo');
    const primaryButton = tree.root.findAll(
      n => n.props.accessibilityLabel === 'Review transaction' && typeof n.props.onPress === 'function',
    )[0];
    expect(primaryButton?.props.disabled).toBe(true);
  });
});

describe('refusals and the camera states', () => {
  it('wc: and unreadable text show plain messages and keep the scanner open', async () => {
    const { tree, ref } = await mountApp();
    await press(tree, 'Scan QR code');

    await cameraReads('wc:abc@2?relay-protocol=irn&symKey=00');
    expect(routeNames(ref)).toEqual(['Tabs', 'Scan']);
    expect(screenText(tree)).toContain(WC_TEXT);
    expect(screenText(tree).join('\n')).not.toMatch(/coming soon/i);

    await cameraReads(`ethereum:${ADDR_1}/transfer?address=${ADDR_2}&uint256=1`);
    expect(routeNames(ref)).toEqual(['Tabs', 'Scan']);
    expect(screenText(tree)).toContain(INVALID_TEXT);
    expect(screenText(tree)).not.toContain(WC_TEXT);

    // A refusal does not stop the scanner from taking the next good code.
    await cameraReads(ADDR_2);
    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_2);
  });

  it('camera permission refused: the screen says so, no camera view, Paste link works', async () => {
    requestSpy.mockResolvedValue(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
    const { tree, ref } = await mountApp();
    await press(tree, 'Scan QR code');

    expect(screenText(tree)).toContain(
      'Camera access is off. Allow it in system settings, or use Paste link.',
    );
    expect(mockCamera.onCodeScanned).toBeNull();
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Turn on flashlight')).toHaveLength(0);

    jest.mocked(Clipboard.getString).mockResolvedValueOnce(`ethereum:${ADDR_1}`);
    await press(tree, 'Paste link');
    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_1);
  });

  it('no native camera view in this build: no permission request, the screen says so, Paste link works', async () => {
    mockCamera.available = false;
    const { tree, ref } = await mountApp();
    await press(tree, 'Scan QR code');

    expect(requestSpy).not.toHaveBeenCalled();
    expect(mockCamera.onCodeScanned).toBeNull();
    expect(screenText(tree)).toContain(
      'Camera scanning is not available on this device. Use Paste link to read an address.',
    );

    jest.mocked(Clipboard.getString).mockResolvedValueOnce('not an address');
    await press(tree, 'Paste link');
    expect(routeNames(ref)).toEqual(['Tabs', 'Scan']);
    expect(screenText(tree)).toContain(INVALID_TEXT);

    jest.mocked(Clipboard.getString).mockResolvedValueOnce(ADDR_2);
    await press(tree, 'Paste link');
    expect(routeNames(ref)).toEqual(['Tabs', 'Send']);
    expect(fieldValue(tree, 'Recipient address')).toBe(ADDR_2);
  });

  it('the flashlight button turns the light on and off', async () => {
    const { tree } = await mountApp();
    await press(tree, 'Scan QR code');
    await press(tree, 'Turn on flashlight');
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Turn off flashlight').length).toBeGreaterThan(0);
    await press(tree, 'Turn off flashlight');
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Turn on flashlight').length).toBeGreaterThan(0);
  });
});
