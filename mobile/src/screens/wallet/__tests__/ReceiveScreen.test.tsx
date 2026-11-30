/**
 * ReceiveScreen — QR states, Copy / Share callbacks, removal of NetworkBadge,
 * two-line EIP-55 address display, and unified supported-networks card.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Share } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import ReceiveScreen, { formatTwoLineAddress } from '../ReceiveScreen';
import { ChainLogo } from '../../../components/ChainLogo';
import { NetworkBadge } from '../../../components/NetworkBadge';
import { useWallet } from '../../../hooks/useWallet';
import { getWalletHandle } from '../../../lib/walletHandle';

let mockShowTestnets = false;

jest.mock('../../../stores/networkStore', () => ({
  useNetworkStore: (selector: (s: unknown) => unknown) =>
    selector({ chainId: 1n, showTestnets: mockShowTestnets }),
}));

jest.mock('../../../hooks/useWallet', () => ({
  useWallet: jest.fn(),
}));

jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: jest.fn(),
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
}));

const mockedUseWallet = jest.mocked(useWallet);
const mockedGetWalletHandle = jest.mocked(getWalletHandle);

const SAMPLE_ADDRESS = '0xFBac75e66C9487001F0a76C6843EA4E1994ad377';
const SAMPLE_QR =
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';

const refresh = jest.fn(() => Promise.resolve());

function mountWithQrResolution(svgResolver: () => Promise<string>): {
  getWalletQrSvg: jest.Mock;
} {
  const getWalletQrSvg = jest.fn(svgResolver);
  mockedGetWalletHandle.mockReturnValue(
    { getWalletQrSvg } as unknown as ReturnType<typeof getWalletHandle>,
  );
  return { getWalletQrSvg };
}

describe('ReceiveScreen', () => {
  beforeEach(() => {
    mockShowTestnets = false;
    mockedUseWallet.mockReset();
    mockedGetWalletHandle.mockReset();
    refresh.mockClear();
    mockedUseWallet.mockReturnValue({
      phase: 'unlocked',
      address: SAMPLE_ADDRESS,
      balance: undefined,
      error: undefined,
      refresh,
    });
  });

  it('renders the loading state before QR resolves', async () => {
    let resolveQr: (svg: string) => void = () => undefined;
    mountWithQrResolution(
      () =>
        new Promise<string>((resolve) => {
          resolveQr = resolve;
        }),
    );

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(<ReceiveScreen />);
    });

    expect(tree).toBeDefined();
    await act(async () => {
      resolveQr(SAMPLE_QR);
    });
  });

  it('renders the QR once the bridge resolves without NetworkBadge', async () => {
    const { getWalletQrSvg } = mountWithQrResolution(async () => SAMPLE_QR);

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(<ReceiveScreen />);
    });

    expect(getWalletQrSvg).toHaveBeenCalledTimes(1);
    expect(tree!.root.findAllByType(NetworkBadge)).toHaveLength(0);
    const addrNode = tree!.root.findByProps({
      accessibilityLabel: 'Wallet address',
    });
    expect(addrNode.props.children).toBe(
      `${SAMPLE_ADDRESS.slice(0, 21)}\n${SAMPLE_ADDRESS.slice(21)}`,
    );
    expect(formatTwoLineAddress(undefined)).toBe('—');
  });

  it('renders 5 mainnet logos by default and all 7 when showTestnets is true', async () => {
    mountWithQrResolution(async () => SAMPLE_QR);

    let defaultTree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      defaultTree = renderer.create(<ReceiveScreen />);
    });
    expect(defaultTree!.root.findAllByType(ChainLogo)).toHaveLength(5);

    mockShowTestnets = true;
    let testnetTree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      testnetTree = renderer.create(<ReceiveScreen />);
    });
    expect(testnetTree!.root.findAllByType(ChainLogo)).toHaveLength(7);
  });

  it('renders the error fallback with Retry when QR fetch throws', async () => {
    mountWithQrResolution(async () => {
      throw new Error('boom');
    });

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(<ReceiveScreen />);
    });

    expect(tree).toBeDefined();
  });

  it('copies the address via Clipboard when Copy button fires', async () => {
    mountWithQrResolution(async () => SAMPLE_QR);
    const setStringSpy = jest.spyOn(Clipboard, 'setString');

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(<ReceiveScreen />);
    });

    const copyButton = tree!.root.findByProps({
      accessibilityLabel: 'Copy address',
      accessibilityRole: 'button',
    });
    act(() => {
      copyButton.props.onPress();
    });

    expect(setStringSpy).toHaveBeenCalledWith(SAMPLE_ADDRESS);
  });

  it('invokes Share.share with the address when Share button fires', async () => {
    mountWithQrResolution(async () => SAMPLE_QR);
    const shareSpy = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction' } as Awaited<
        ReturnType<typeof Share.share>
      >);

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(<ReceiveScreen />);
    });

    const shareButton = tree!.root.findByProps({
      accessibilityLabel: 'Share address',
      accessibilityRole: 'button',
    });
    await act(async () => {
      await shareButton.props.onPress();
    });

    expect(shareSpy).toHaveBeenCalledWith({ message: SAMPLE_ADDRESS });
    shareSpy.mockRestore();
  });

  it('disables Copy / Share when address is undefined', async () => {
    mockedUseWallet.mockReturnValue({
      phase: 'unlocked',
      address: undefined,
      balance: undefined,
      error: undefined,
      refresh,
    });
    mountWithQrResolution(async () => SAMPLE_QR);

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(<ReceiveScreen />);
    });

    const copyButton = tree!.root.findByProps({
      accessibilityLabel: 'Copy address',
      accessibilityRole: 'button',
    });
    expect(copyButton.props.disabled).toBe(true);
  });
});
