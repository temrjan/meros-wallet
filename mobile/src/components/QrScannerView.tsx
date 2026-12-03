/**
 * QrScannerView — the JS side of the Android camera view that reads QR codes.
 *
 * On Android the native view is `com.meroswallet.scanner.QrScannerViewManager`
 * (CameraX preview, ZXing decoding). Where it is not registered — any other
 * platform, or a build without it — the scan screen must still work, so
 * nothing here touches the native component unless
 * `isQrScannerViewAvailable()` said it is registered: rendering an unknown
 * native component is what would break the screen.
 *
 * Contract between this file and the native view:
 * - registered as `QrScannerView`;
 * - prop `torchEnabled: boolean` — flashlight on or off;
 * - direct event `onCodeScanned` with `{ value: string }` — the decoded
 *   text of a QR code, as read; the screen parses it.
 *
 * Android only: on any other platform the view is reported as unavailable.
 */

import React from 'react';
import {
  Platform,
  requireNativeComponent,
  UIManager,
  type HostComponent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export const QR_SCANNER_VIEW_NAME = 'QrScannerView';

type NativeProps = {
  style?: StyleProp<ViewStyle>;
  torchEnabled: boolean;
  onCodeScanned: (event: NativeSyntheticEvent<{ value: string }>) => void;
};

/** Whether the native view is registered in this build. */
export function isQrScannerViewAvailable(): boolean {
  if (Platform.OS !== 'android') return false;
  try {
    return UIManager.hasViewManagerConfig(QR_SCANNER_VIEW_NAME);
  } catch {
    return false;
  }
}

let nativeView: HostComponent<NativeProps> | null = null;

interface QrScannerViewProps {
  style?: StyleProp<ViewStyle>;
  torchEnabled: boolean;
  onCodeScanned: (value: string) => void;
}

/** Render only after `isQrScannerViewAvailable()` returned `true`. */
export function QrScannerView({ style, torchEnabled, onCodeScanned }: QrScannerViewProps) {
  if (nativeView === null) {
    nativeView = requireNativeComponent<NativeProps>(QR_SCANNER_VIEW_NAME);
  }
  const Native = nativeView;
  return (
    <Native
      style={style}
      torchEnabled={torchEnabled}
      onCodeScanned={(event) => onCodeScanned(event.nativeEvent.value)}
    />
  );
}
