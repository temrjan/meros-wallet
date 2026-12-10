/**
 * Modal — Phase 3 M2 Commit 2.
 *
 * Declarative wrapper over @gorhom/bottom-sheet's imperative
 * BottomSheetModal API. Adapter: useRef + useEffect maps `isOpen` →
 * `present()/dismiss()` calls.
 *
 * Two variants:
 * - 'sheet'      → 50% snap point (drawer-style)
 * - 'fullscreen' → 100% snap point (modal-style)
 *
 * Custom snap points override the variant default.
 *
 * Requires <BottomSheetModalProvider> wrapped at the app root (see App.tsx).
 */

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { BottomSheetModal, BottomSheetView } from '@gorhom/bottom-sheet';
import { BackHandler } from 'react-native';
import { cssInterop } from 'nativewind';
import { usePalette } from '../hooks/usePalette';

// Register className → style passthrough for gorhom's BottomSheetView so
// NativeWind utility classes (`bg-canvas`, padding helpers) actually
// apply. Without this, BottomSheetView's underlying Animated.View is
// not seen by NativeWind's compile-time pre-pass and className is dropped.
cssInterop(BottomSheetView, { className: 'style' });

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  variant?: 'sheet' | 'fullscreen';
  snapPoints?: (string | number)[];
}

export function Modal({
  isOpen,
  onClose,
  children,
  variant = 'sheet',
  snapPoints,
}: ModalProps) {
  const ref = useRef<BottomSheetModal>(null);
  const lastIsOpen = useRef(false);
  const p = usePalette();

  // The sheet's own surface (handle strip and the area below the content)
  // is white by default; paint it like the content so no strip shows when
  // the sheet is dragged past its content.
  const backgroundStyle = useMemo(
    () => ({ backgroundColor: p.canvas }),
    [p.canvas],
  );

  const resolvedSnapPoints = useMemo(
    () => snapPoints ?? (variant === 'fullscreen' ? ['100%'] : ['50%']),
    [snapPoints, variant],
  );

  useEffect(() => {
    // Skip redundant dismiss/present when state didn't actually flip.
    if (isOpen === lastIsOpen.current) {
      return;
    }
    lastIsOpen.current = isOpen;
    if (isOpen) {
      ref.current?.present();
    } else {
      ref.current?.dismiss();
    }
  }, [isOpen]);

  // Android Back closes an open sheet instead of leaving the app. Registered
  // only while open, so it sits above the navigator's own Back handling.
  useEffect(() => {
    if (!isOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      ref.current?.dismiss();
      return true;
    });
    return () => sub.remove();
  }, [isOpen]);

  // The sheet closed itself (swipe-down). Record that before telling the
  // consumer, so the effect above does not call `dismiss()` on a sheet that
  // is already gone: that call leaves the library in its "dismissing" state
  // and the next `present()` shows nothing.
  const handleDismiss = useCallback(() => {
    lastIsOpen.current = false;
    onClose();
  }, [onClose]);

  return (
    <BottomSheetModal
      ref={ref}
      snapPoints={resolvedSnapPoints}
      onDismiss={handleDismiss}
      enablePanDownToClose
      backgroundStyle={backgroundStyle}
    >
      <BottomSheetView className="flex-1 bg-canvas px-6 pt-2 pb-8">
        {children}
      </BottomSheetView>
    </BottomSheetModal>
  );
}
