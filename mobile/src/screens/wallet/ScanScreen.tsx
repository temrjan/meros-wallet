/**
 * ScanScreen — reads a recipient address from a QR code or a pasted link.
 *
 * Every string, from the camera or from the clipboard, goes through
 * `parseScannedQrPayload`; only an address (and the chain id the code names)
 * leaves this screen. A `wc:` link and anything else unreadable show a plain
 * message and the screen stays open.
 *
 * Where a read address goes depends on where the screen was opened
 * (`route.params.from`):
 * - from the wallet home, `Scan` is replaced by a new `Send` with the
 *   recipient, so the stack holds exactly one `Send` and Back from it returns
 *   home, not to the scanner;
 * - from the recipient field of `Send`, the screen pops back to that same
 *   `Send` and merges the recipient into its params; no second `Send`.
 * After the first address leaves, later camera reads are ignored: two codes in
 * one frame, or a frame that arrives while the transition runs, do not move
 * the stack twice.
 *
 * Camera: shown only when the native `QrScannerView` is registered in this
 * build (`isQrScannerViewAvailable()`); without it the screen says so and
 * `Paste link` still works. The `CAMERA` permission is requested here and
 * only here, on entering the screen, and only when the view exists. When it
 * is refused, the screen explains that and `Paste link` still works.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Clipboard from '@react-native-clipboard/clipboard';
import { PageHeader } from '../../components/PageHeader';
import { QrScannerView, isQrScannerViewAvailable } from '../../components/QrScannerView';
import { ScanIcon } from '../../components/ScanIcon';
import { parseScannedQrPayload } from '../../lib/scannedQrPayload';
import { palette } from '../../theme/tokens';
import type { ScannedRecipient, UnlockedParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<UnlockedParamList, 'Scan'>;
type ScanRoute = RouteProp<UnlockedParamList, 'Scan'>;

type CameraState = 'unavailable' | 'requesting' | 'ready' | 'denied';

const WALLETCONNECT_REFUSAL = 'WalletConnect links are not supported yet';
const INVALID_PAYLOAD = 'No valid Ethereum address found';
const CLIPBOARD_FAILED = 'Could not read the clipboard';

const CAMERA_TEXT: Record<CameraState, string> = {
  unavailable: 'Camera scanning is not available on this device. Use Paste link to read an address.',
  requesting: 'Waiting for camera permission…',
  ready: 'Point the camera at a QR code',
  denied: 'Camera access is off. Allow it in system settings, or use Paste link.',
};

// The camera area is dark in both themes, like the camera picture itself:
// colours of the dark palette, whatever the app theme is.
const CAMERA_BG = palette.dark.paper;
const CAMERA_INK = palette.dark.ink.primary;
const VIEWFINDER_SIZE = 230;

function ScanScreen() {
  const navigation = useNavigation<Nav>();
  const route = useRoute<ScanRoute>();
  const from = route.params.from;
  const [camera, setCamera] = useState<CameraState>(() =>
    isQrScannerViewAvailable() ? 'requesting' : 'unavailable',
  );
  const [torchOn, setTorchOn] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** Set by the first address that leaves; every later read is ignored. */
  const addressSent = useRef(false);

  useEffect(() => {
    if (camera !== 'requesting') return;
    let cancelled = false;
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)
      .then((result) => {
        if (!cancelled) {
          setCamera(result === PermissionsAndroid.RESULTS.GRANTED ? 'ready' : 'denied');
        }
      })
      .catch(() => {
        if (!cancelled) setCamera('denied');
      });
    return () => {
      cancelled = true;
    };
    // Once per entry: the effect runs while the state is `requesting`, which
    // only the initial state is.
  }, [camera]);

  const handlePayload = useCallback(
    (raw: string) => {
      if (addressSent.current) return;
      const result = parseScannedQrPayload(raw);
      if (result.kind === 'unsupported_wc') {
        setMessage(WALLETCONNECT_REFUSAL);
        return;
      }
      if (result.kind === 'invalid') {
        setMessage(INVALID_PAYLOAD);
        return;
      }
      addressSent.current = true;
      const scanned: ScannedRecipient =
        result.qrChainId === undefined
          ? { address: result.address }
          : { address: result.address, qrChainId: result.qrChainId.toString() };
      if (from === 'send') {
        navigation.popTo('Send', { scanned }, { merge: true });
      } else {
        navigation.replace('Send', { scanned });
      }
    },
    [from, navigation],
  );

  const handlePaste = useCallback(async () => {
    let text: string;
    try {
      text = await Clipboard.getString();
    } catch {
      setMessage(CLIPBOARD_FAILED);
      return;
    }
    handlePayload(text);
  }, [handlePayload]);

  return (
    <View className="flex-1 bg-canvas">
      <PageHeader title="Scan" onBack={() => navigation.goBack()} />
      <View className="mx-6 mt-6 items-center rounded-2xl py-8" style={{ backgroundColor: CAMERA_BG }}>
        <View
          className="items-center justify-center overflow-hidden rounded-xl"
          style={{ width: VIEWFINDER_SIZE, height: VIEWFINDER_SIZE }}
        >
          {camera === 'ready' && (
            <QrScannerView
              style={StyleSheet.absoluteFill}
              torchEnabled={torchOn}
              onCodeScanned={handlePayload}
            />
          )}
          <ScanIcon color={CAMERA_INK} size={VIEWFINDER_SIZE} strokeWidth={0.3} />
        </View>
        <Text
          className="mx-6 mt-5 text-center text-sm"
          style={{ color: CAMERA_INK }}
          accessibilityLiveRegion="polite"
        >
          {CAMERA_TEXT[camera]}
        </Text>
      </View>

      {message !== null && (
        <Text
          className="mx-6 mt-4 text-center text-sm text-semantic-danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {message}
        </Text>
      )}

      <View className="mx-6 mt-6 flex-row justify-center">
        {camera === 'ready' && (
          <Pressable
            onPress={() => setTorchOn((on) => !on)}
            accessibilityRole="button"
            accessibilityLabel={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
            accessibilityState={{ checked: torchOn }}
            className="mr-3 rounded-rw-md border-[1.5px] border-ink px-4 py-2.5"
          >
            <Text className="text-sm font-semibold text-ink">{torchOn ? 'Light off' : 'Light'}</Text>
          </Pressable>
        )}
        <Pressable
          onPress={() => {
            handlePaste().catch(() => {});
          }}
          accessibilityRole="button"
          accessibilityLabel="Paste link"
          className="rounded-rw-md border-[1.5px] border-ink px-4 py-2.5"
        >
          <Text className="text-sm font-semibold text-ink">Paste link</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default ScanScreen;
