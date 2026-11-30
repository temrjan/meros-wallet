/**
 * ReceiveScreen — unified multichain receive screen (`v1.1.0`).
 *
 * Removes `NetworkBadge` (an EOA shares one EIP-55 address across all EVM
 * networks) and renders:
 *   1. Crisp white-framed QR (`getWalletQrSvg()`), loading spinner, or retry fallback
 *   2. Full two-line EIP-55 address (`21` + `21` chars, selectable)
 *   3. Side-by-side `Copy` (primary ink) and `Share` (outline) buttons
 *   4. `"One address · every supported network"` dashed card with `ChainLogo`
 *      emblems and names of all mainnet chains (plus testnets when `showTestnets` is `true`)
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Share, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Clipboard from '@react-native-clipboard/clipboard';
import { Button } from '../../components/Button';
import { ChainLogo } from '../../components/ChainLogo';
import { PageHeader } from '../../components/PageHeader';
import { Spinner } from '../../components/Spinner';
import { toast } from '../../components/Toast';
import { useWallet } from '../../hooks/useWallet';
import { visibleChains } from '../../lib/chains';
import { getWalletHandle } from '../../lib/walletHandle';
import type { UnlockedParamList } from '../../navigation/types';
import { useNetworkStore } from '../../stores/networkStore';

type Nav = NativeStackNavigationProp<UnlockedParamList, 'Receive'>;

type QrState =
  | { status: 'loading' }
  | { status: 'ready'; svg: string }
  | { status: 'error'; message: string };

const QR_PIXEL_SIZE = 200;

export function formatTwoLineAddress(address: string | undefined): string {
  if (address === undefined || address.length === 0) {
    return '—';
  }
  if (address.length <= 21) {
    return address;
  }
  const mid = Math.ceil(address.length / 2);
  return `${address.slice(0, mid)}\n${address.slice(mid)}`;
}

function selectShowTestnets(state: unknown): boolean {
  if (
    typeof state === 'object' &&
    state !== null &&
    'showTestnets' in state &&
    typeof (state as { showTestnets?: unknown }).showTestnets === 'boolean'
  ) {
    return (state as { showTestnets: boolean }).showTestnets;
  }
  return false;
}

function ReceiveScreen() {
  const navigation = useNavigation<Nav>();
  const { address } = useWallet();
  const showTestnets = useNetworkStore(selectShowTestnets);
  const [qr, setQr] = useState<QrState>({ status: 'loading' });

  const chains = useMemo(() => visibleChains(showTestnets), [showTestnets]);
  const mainnetNames = useMemo(
    () =>
      chains
        .filter((c) => !c.testnet)
        .map((c) => c.name)
        .join(', '),
    [chains],
  );

  const fetchQr = useCallback(async () => {
    setQr({ status: 'loading' });
    try {
      const svg = await getWalletHandle().getWalletQrSvg();
      setQr({ status: 'ready', svg });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Could not load QR';
      setQr({ status: 'error', message });
    }
  }, []);

  useEffect(() => {
    fetchQr().then(
      () => undefined,
      () => undefined,
    );
  }, [fetchQr]);

  const handleCopy = useCallback(() => {
    if (address === undefined) return;
    Clipboard.setString(address);
    toast.success('Address copied');
  }, [address]);

  const handleShare = useCallback(async () => {
    if (address === undefined) return;
    try {
      await Share.share({ message: address });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : 'Share failed';
      toast.error(message);
    }
  }, [address]);

  return (
    <View className="flex-1 bg-paper">
      <PageHeader title="Receive" onBack={() => navigation.goBack()} />
      <ScrollView
        // eslint-disable-next-line react-native/no-inline-styles -- bottom scroll breathing room.
        contentContainerStyle={{ paddingBottom: 32 }}
        className="flex-1"
      >
        <View
          accessibilityLabel="Receive QR code"
          className="self-center mt-3 rounded-[22px] border border-line p-4 items-center justify-center"
          // eslint-disable-next-line react-native/no-inline-styles -- QR background must stay pure white (`#FFFFFF`) in both light and dark modes for optical camera contrast.
          style={{
            width: QR_PIXEL_SIZE + 32,
            height: QR_PIXEL_SIZE + 32,
            backgroundColor: '#FFFFFF',
          }}
        >
          {qr.status === 'loading' && <Spinner size="md" />}
          {qr.status === 'ready' && (
            <SvgXml
              xml={qr.svg}
              width={QR_PIXEL_SIZE}
              height={QR_PIXEL_SIZE}
            />
          )}
          {qr.status === 'error' && (
            <View accessibilityLabel="QR error" className="items-center px-2">
              <Text className="text-ink-2 text-xs text-center mb-3">
                {qr.message}
              </Text>
              <Button
                onPress={() => {
                  fetchQr().then(
                    () => undefined,
                    () => undefined,
                  );
                }}
                variant="secondary"
                size="sm"
              >
                Retry
              </Button>
            </View>
          )}
        </View>

        <Text
          selectable
          accessibilityLabel="Wallet address"
          className="mx-7 mt-4 text-center text-ink-primary text-sm font-mono font-semibold leading-5"
        >
          {formatTwoLineAddress(address)}
        </Text>

        <View className="flex-row mx-5 mt-4 gap-2.5">
          <View className="flex-1">
            <Button
              onPress={handleCopy}
              variant="primary"
              size="sm"
              accessibilityLabel="Copy address"
              disabled={address === undefined}
            >
              Copy
            </Button>
          </View>
          <View className="flex-1">
            <Button
              onPress={() => {
                handleShare().then(
                  () => undefined,
                  () => undefined,
                );
              }}
              variant="secondary"
              size="sm"
              accessibilityLabel="Share address"
              disabled={address === undefined}
            >
              Share
            </Button>
          </View>
        </View>

        <View
          accessibilityLabel="Supported networks summary"
          className="mx-4 mt-5 rounded-rw-lg border border-dashed border-ink-3 px-4 py-3.5"
        >
          <Text className="text-[10.5px] font-mono font-semibold uppercase tracking-widest text-ink-3">
            One address · every supported network
          </Text>
          <View className="flex-row flex-wrap gap-2.5 my-2.5">
            {chains.map((c) => (
              <ChainLogo
                key={c.key}
                chainId={c.chainId}
                testnet={c.testnet}
                name={c.name}
                size={32}
              />
            ))}
          </View>
          <Text className="text-ink-2 text-xs leading-relaxed">
            Same EVM address across {mainnetNames}
            {showTestnets ? ' and the testnets' : ''}. Assets sent from other
            networks will not arrive.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

export default ReceiveScreen;
