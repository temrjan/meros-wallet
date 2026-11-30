/**
 * ChainLogo — embedded circular network emblem (`v1.1.0`).
 *
 * Vector paths are extracted directly from `@web3icons/core@4.0.61` (MIT,
 * https://github.com/0xa3k5/web3icons — see `ASSETS-LICENSE.md` & `NOTICE.md`)
 * so zero network requests are made at runtime and `@web3icons/core` is not
 * added to runtime npm dependencies.
 *
 * When `testnet === true` (inferred from chainId/slug or passed explicitly),
 * renders a neutral slate circle (`#8A8F9C`), the parent L1/L2 monochrome
 * glyph, and an inner dashed white ring (`strokeDasharray="2.5 2.5"`).
 */

import React from 'react';
import Svg, { Circle, ClipPath, Defs, G, Path, Text as SvgText } from 'react-native-svg';

export interface ChainLogoProps {
  chainId: bigint | number;
  testnet?: boolean;
  name?: string;
  size?: number;
}

interface GlyphSpec {
  readonly bg: string;
  readonly paths: ReadonlyArray<{
    readonly d: string;
    readonly fill: string;
    readonly fillRule?: 'evenodd' | 'nonzero';
    readonly clipRule?: 'evenodd' | 'nonzero';
  }>;
  readonly defaultTestnet?: boolean;
}

// Vector path data adapted from `@web3icons/core@4.0.61` (`dist/svgs/networks/{background,mono}`).
const ETHEREUM_BRANDED: GlyphSpec = {
  bg: '#000000',
  paths: [
    { fill: '#8FFCF3', d: 'M12 4v5.912l5 2.237z' },
    { fill: '#CABCF8', d: 'm12 4-5 8.148 5-2.235z' },
    { fill: '#CBA7F5', d: 'M12 15.98V20l5-6.92z' },
    { fill: '#74A0F3', d: 'M12 20v-4.02l-5-2.9z' },
    { fill: '#CBA7F5', d: 'm12 15.049 5-2.9-5-2.236z' },
    { fill: '#74A0F3', d: 'm7 12.149 5 2.9V9.913z' },
    {
      fill: '#202699',
      fillRule: 'evenodd',
      clipRule: 'evenodd',
      d: 'm12 15.048-5-2.9L12 4l5 8.148zm-4.67-3.136 4.588-7.475v5.435zm-.068.204 4.656-2.068v4.768zm4.816-2.068v4.768l4.653-2.7zm0-.176 4.588 2.04-4.588-7.475z',
    },
    {
      fill: '#202699',
      fillRule: 'evenodd',
      clipRule: 'evenodd',
      d: 'm12 15.917-5-2.84L12 20l5-6.924zm-4.44-2.341 4.36 2.48v3.56zm4.519 2.48v3.56l4.36-6.04z',
    },
  ],
};

const ETHEREUM_MONO_TESTNET: GlyphSpec = {
  bg: '#8A8F9C',
  defaultTestnet: true,
  paths: [
    {
      fill: '#FFFFFF',
      d: 'M12 3v6.652l5.625 2.516zm0 0-5.625 9.166L12 9.652zm0 13.478V21l5.625-7.785zM12 21v-4.522l-5.625-3.263z',
    },
    {
      fill: '#FFFFFF',
      d: 'm12 15.43 5.625-3.263L12 9.652zm-5.625-3.263L12 15.43V9.652z',
    },
    {
      fill: '#FFFFFF',
      fillRule: 'evenodd',
      clipRule: 'evenodd',
      d: 'm12 15.43-5.625-3.262L12 3l5.625 9.166zm-5.25-3.528 5.162-8.41v6.115zm-.077.229 5.239-2.327v5.364zm5.418-2.327v5.364l5.233-3.037zm0-.197 5.162 2.295-5.162-8.41z',
    },
    {
      fill: '#FFFFFF',
      fillRule: 'evenodd',
      clipRule: 'evenodd',
      d: 'm12 16.407-5.625-3.195L12 21l5.625-7.789zm-4.995-2.633 4.906 2.79v4.005zm5.085 2.79v4.005l4.904-6.795z',
    },
  ],
};

const ARBITRUM_ONE_BRANDED: GlyphSpec = {
  bg: '#213147',
  paths: [
    {
      fill: '#12AAFF',
      d: 'm13.203 13.216-.787 2.124a.27.27 0 0 0 0 .183l1.354 3.655 1.565-.89-1.879-5.072c-.042-.117-.21-.117-.253 0m1.577-3.573a.135.135 0 0 0-.253 0l-.787 2.124a.27.27 0 0 0 0 .183l2.217 5.985 1.565-.89z',
    },
    {
      fill: '#9DCCED',
      d: 'M11.999 4.991a.24.24 0 0 1 .111.03l5.969 3.393a.22.22 0 0 1 .112.19v6.787a.22.22 0 0 1-.112.19l-5.969 3.395a.2.2 0 0 1-.111.029.24.24 0 0 1-.113-.03l-5.968-3.39a.22.22 0 0 1-.112-.19v-6.79a.22.22 0 0 1 .112-.19l5.969-3.393a.23.23 0 0 1 .111-.03m0-.991c-.213 0-.426.054-.616.163L5.416 7.556a1.21 1.21 0 0 0-.616 1.05v6.787c0 .433.234.834.616 1.05l5.968 3.394a1.25 1.25 0 0 0 1.232 0l5.968-3.394a1.21 1.21 0 0 0 .616-1.05V8.606a1.21 1.21 0 0 0-.616-1.05l-5.97-3.393A1.24 1.24 0 0 0 11.998 4',
    },
    {
      fill: '#FFFFFF',
      d: 'm8.052 17.943.55-1.482 1.105.905-1.034.93zm3.445-9.823H9.984a.27.27 0 0 0-.254.175l-3.243 8.757 1.565.89L11.623 8.3a.132.132 0 0 0-.127-.179',
    },
    {
      fill: '#FFFFFF',
      d: 'M14.144 8.12h-1.513a.27.27 0 0 0-.253.175l-3.704 10 1.565.89 4.032-10.886a.133.133 0 0 0-.127-.179',
    },
  ],
};

const ARBITRUM_MONO_TESTNET: GlyphSpec = {
  bg: '#8A8F9C',
  defaultTestnet: true,
  paths: [
    {
      fill: '#FFFFFF',
      d: 'm13.353 13.368-.885 2.39a.3.3 0 0 0 0 .205l1.523 4.112 1.76-1.001-2.113-5.706a.152.152 0 0 0-.285 0m1.774-4.019a.152.152 0 0 0-.285 0l-.885 2.39a.3.3 0 0 0 0 .205l2.494 6.732 1.761-1.001z',
    },
    {
      fill: '#FFFFFF',
      d: 'M11.998 4.115a.3.3 0 0 1 .126.033l6.715 3.818a.25.25 0 0 1 .126.214v7.635c0 .089-.048.17-.126.214l-6.715 3.819a.25.25 0 0 1-.126.032.3.3 0 0 1-.125-.032l-6.715-3.815a.25.25 0 0 1-.126-.215V8.182c0-.089.048-.17.126-.215l6.715-3.818a.26.26 0 0 1 .125-.034m0-1.115c-.238 0-.478.06-.692.183L4.593 7A1.36 1.36 0 0 0 3.9 8.182v7.635c0 .487.264.938.693 1.181l6.714 3.819a1.41 1.41 0 0 0 1.386 0l6.714-3.818a1.36 1.36 0 0 0 .693-1.182V8.182A1.36 1.36 0 0 0 19.407 7l-6.716-3.817A1.4 1.4 0 0 0 11.998 3',
    },
    {
      fill: '#FFFFFF',
      d: 'm7.559 18.685.617-1.666 1.244 1.018-1.163 1.046zm3.874-11.05H9.731a.3.3 0 0 0-.285.197l-3.649 9.852 1.761 1.001 4.018-10.849a.15.15 0 0 0-.143-.2',
    },
    {
      fill: '#FFFFFF',
      d: 'M14.412 7.635h-1.703a.3.3 0 0 0-.284.197l-4.167 11.25 1.761 1 4.535-12.246a.15.15 0 0 0-.142-.2',
    },
  ],
};

const BASE_BRANDED: GlyphSpec = {
  bg: '#0000FF',
  paths: [
    {
      fill: '#FFFFFF',
      d: 'M4 5.517c0-.52 0-.78.098-.98a.96.96 0 0 1 .44-.44C4.738 4 4.998 4 5.517 4h12.966c.52 0 .78 0 .98.098a.97.97 0 0 1 .439.44c.098.2.098.46.098.979v12.966c0 .52 0 .78-.098.98a.96.96 0 0 1-.44.439c-.2.098-.46.098-.979.098H5.517c-.52 0-.78 0-.98-.098a.96.96 0 0 1-.439-.44C4 19.263 4 19.002 4 18.484z',
    },
  ],
};

const OPTIMISM_BRANDED: GlyphSpec = {
  bg: '#FE0420',
  paths: [
    {
      fill: '#FFFFFF',
      fillRule: 'evenodd',
      clipRule: 'evenodd',
      d: 'M4.859 15.378q.87.622 2.233.622 1.647 0 2.633-.745.984-.754 1.385-2.277.24-.933.413-1.923.056-.353.056-.59 0-.776-.4-1.331a2.4 2.4 0 0 0-1.1-.845Q9.381 7.999 8.5 8q-3.238 0-4.018 3.055a36 36 0 0 0-.423 1.923 4 4 0 0 0-.058.6q0 1.166.859 1.8m4.133-2.467c-.22.851-.824 1.405-1.74 1.405-.907 0-1.216-.613-1.053-1.405q.206-1.078.412-1.822c.236-.919.792-1.405 1.74-1.405.903 0 1.198.605 1.042 1.405a26 26 0 0 1-.401 1.822m3.469 3.01a.24.24 0 0 0 .19.078h1.514a.33.33 0 0 0 .212-.079.33.33 0 0 0 .122-.206l.479-2.24h1.54c.973 0 1.733-.471 2.29-.891q.848-.63 1.125-1.943.068-.309.067-.595 0-.992-.756-1.52Q18.496 8 17.26 8h-2.962a.33.33 0 0 0-.212.08.33.33 0 0 0-.122.206l-1.538 7.428a.28.28 0 0 0 .034.206m5.413-5.304c-.14.612-.673 1.172-1.3 1.172h-1.28l.441-2.105h1.336c.455 0 .835.09.835.59q0 .148-.032.343',
    },
  ],
};

const ZKSYNC_BRANDED: GlyphSpec = {
  bg: '#000000',
  paths: [
    {
      fill: '#FFFFFF',
      fillRule: 'evenodd',
      clipRule: 'evenodd',
      d: 'm20 12-4.539-3.998v2.93l-4.506 2.931 4.506.002V16zM4 12l4.539 4v-2.9l4.475-2.934-4.473-.001V8z',
    },
  ],
};

const CHAIN_SPECS: Readonly<Record<string, GlyphSpec>> = {
  '1': ETHEREUM_BRANDED,
  '42161': ARBITRUM_ONE_BRANDED,
  '8453': BASE_BRANDED,
  '10': OPTIMISM_BRANDED,
  '324': ZKSYNC_BRANDED,
  '11155111': ETHEREUM_MONO_TESTNET,
  '421614': ARBITRUM_MONO_TESTNET,
};

export function ChainLogo({
  chainId,
  testnet,
  name,
  size = 24,
}: ChainLogoProps) {
  const key = chainId.toString();
  const spec = CHAIN_SPECS[key];
  const isTestnet = testnet ?? spec?.defaultTestnet ?? false;
  const clipId = `chainLogoClip_${key}`;
  const monogram = (name?.trim().charAt(0) ?? '?').toUpperCase();

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessibilityLabel={name !== undefined ? `${name} logo` : `Chain ${key} logo`}
    >
      <Defs>
        <ClipPath id={clipId}>
          <Circle cx="12" cy="12" r="12" />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${clipId})`}>
        <Circle cx="12" cy="12" r="12" fill={spec?.bg ?? '#66635C'} />
        {spec !== undefined ? (
          spec.paths.map((p, idx) => (
            <Path
              key={`${key}-${idx.toString()}`}
              d={p.d}
              fill={p.fill}
              fillRule={p.fillRule}
              clipRule={p.clipRule}
            />
          ))
        ) : (
          <SvgText
            x="12"
            y="16"
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fill="#FFFFFF"
          >
            {monogram}
          </SvgText>
        )}
      </G>
      <Circle
        cx="12"
        cy="12"
        r="11.5"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity={0.22}
        strokeWidth="1"
      />
      {isTestnet && (
        <Circle
          cx="12"
          cy="12"
          r="10.8"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeDasharray="2.5 2.5"
          opacity={0.85}
        />
      )}
    </Svg>
  );
}
