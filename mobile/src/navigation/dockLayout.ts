/**
 * Geometry of the floating dock drawn by `CustomTabBar`, and the bottom
 * space a docked screen's scroll list must reserve so that its last row can
 * scroll fully above the dock.
 *
 * The dock is positioned absolutely over the tab screens, so the screens do
 * not shrink for it. `useDockClearance()` is the one place that turns these
 * sizes into a padding: `CustomTabBar` and the docked screens read the same
 * numbers.
 */

import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Height of the left capsule that holds the tabs. */
export const DOCK_CAPSULE_HEIGHT = 62;
/** Space between the capsule's outer edge and the active tab pill. */
export const DOCK_CAPSULE_INSET = 6;
/** Height of the active tab pill: the capsule height minus the inset on both sides. */
export const DOCK_TAB_HEIGHT = DOCK_CAPSULE_HEIGHT - 2 * DOCK_CAPSULE_INSET;
/** Outer diameter of the round `Swap` button, its border included. */
export const DOCK_SWAP_DIAMETER = 70;
/** Width of the `paper` ring around the `Swap` button. */
export const DOCK_SWAP_BORDER = 4;
/** How far the `SOON` badge rises above the top of the `Swap` button. */
export const DOCK_SOON_OVERHANG = 9;
/** Gap between the dock and the bottom safe-area edge. */
export const DOCK_BOTTOM_GAP = 14;
/** Gaps between the dock and the left and right screen edges. */
export const DOCK_LEFT_GAP = 14;
export const DOCK_RIGHT_GAP = 12;
/** Free space between a list's last row and the top of the `SOON` badge. */
const DOCK_CLEARANCE_GAP = 16;

/** Height of the dock above the safe-area edge, from its bottom gap to the top of the `SOON` badge. */
export const DOCK_HEIGHT =
  DOCK_BOTTOM_GAP +
  Math.max(DOCK_CAPSULE_HEIGHT, DOCK_SWAP_DIAMETER) +
  DOCK_SOON_OVERHANG;

/** Bottom padding for a scroll list on a docked screen, for a given bottom safe-area inset. */
export function dockClearance(bottomInset: number): number {
  return bottomInset + DOCK_HEIGHT + DOCK_CLEARANCE_GAP;
}

/** `dockClearance()` for the device's current bottom safe-area inset. */
export function useDockClearance(): number {
  return dockClearance(useSafeAreaInsets().bottom);
}
