/**
 * ScanIcon — the scanner icon: four viewfinder corners and a horizontal scan
 * line. Used by the scan button on the wallet home and by the scan button in
 * the recipient field of the send form; the scan screen draws its viewfinder
 * with the same shape.
 *
 * The colour comes from the caller (`usePalette()`), so the icon follows the
 * theme like the text around it.
 */

import React from 'react';
import Svg, { Path } from 'react-native-svg';

const SHAPE =
  'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M4 12h16';

interface ScanIconProps {
  color: string;
  size?: number;
  /** In units of the 24-unit view box, so it scales with `size`. */
  strokeWidth?: number;
}

export function ScanIcon({ color, size = 22, strokeWidth = 1.8 }: ScanIconProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d={SHAPE} />
    </Svg>
  );
}
