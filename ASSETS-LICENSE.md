# Meros Wallet Assets License

## Scope

This document covers the **Meros Wallet brand and proprietary visual assets** of the
Meros Wallet project, which are licensed **separately from the source code**, except
for the **Third-Party Open-Licensed Assets** explicitly carved out below.

Meros Wallet proprietary assets covered include, but are not limited to:

- The Meros Wallet logo (split-ring "M" emblem and monogram, including `brand/icon.svg`) in any size or format
- App icons (`ic_launcher`, iOS, Android, desktop)
- Brand imagery (marketing materials, promotional screenshots)
- Custom illustrations and artwork created specifically for the Meros Wallet brand

---

## License for Meros Wallet Proprietary Brand Assets

Copyright (c) 2025-2026 Temrjan Khasenov. All rights reserved.

**Meros Wallet proprietary brand assets are NOT licensed under AGPL-3.0-or-later.**

All rights to Meros Wallet proprietary brand assets are reserved. You may not copy,
modify, distribute, publicly display, or prepare derivative works based on
Meros Wallet proprietary brand assets without prior written permission from
Temrjan Khasenov.

---

## Third-Party Open-Licensed Assets (Explicit Carve-Out)

The following third-party font and vector icon assets included in this
repository are **NOT** subject to the proprietary "All Rights Reserved"
reservation above and remain governed solely by their respective upstream open
licenses:

### 1. `Noto Serif` Typeface (`SIL Open Font License 1.1`)

- **Files:** `mobile/assets/fonts/NotoSerif-Regular.ttf`,
  `mobile/assets/fonts/NotoSerif-Medium.ttf`,
  `mobile/assets/fonts/NotoSerif-SemiBold.ttf`
- **Copyright:** Copyright 2022 The Noto Project Authors
  (`https://github.com/notofonts/latin-greek-cyrillic`)
- **License:** SIL Open Font License, Version 1.1 — full license text bundled
  at `mobile/assets/fonts/OFL.txt`.

### 2. Network & Token Vector Icons — `@web3icons/core` (`MIT License`)

- **Files:** Embedded SVG vector path data in
  `mobile/src/components/ChainLogo.tsx` and
  `mobile/src/components/AssetAvatar.tsx`
- **Source:** `@web3icons/core` `v4.0.61`
  (`https://github.com/0xa3k5/web3icons`)
- **Copyright & License (MIT),** verbatim from `LICENCE` at the upstream tag
  `@web3icons/core@4.0.61` (the npm package ships no license file):
  > MIT License
  >
  > Copyright (c) 2024 0xa3k5
  >
  > Permission is hereby granted, free of charge, to any person obtaining a copy
  > of this software and associated documentation files (the "Software"), to deal
  > in the Software without restriction, including without limitation the rights
  > to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  > copies of the Software, and to permit persons to whom the Software is
  > furnished to do so, subject to the following conditions:
  >
  > The above copyright notice and this permission notice shall be included in all
  > copies or substantial portions of the Software.
  >
  > THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  > IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  > FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  > AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  > LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  > OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  > SOFTWARE.
- **Third-Party Network Trademarks Disclaimer:** Network names and emblems
  (Ethereum, Arbitrum, Base, Optimism, ZKsync) are trademarks or brand marks of
  their respective owners. They are displayed strictly for Nominative Fair Use
  to identify supported blockchain networks and do not imply endorsement,
  sponsorship, or affiliation with Meros Wallet.

---

## Relationship to the Source Code License

- `LICENSE` (AGPL-3.0-or-later) covers source code and text artifacts:
  `.rs`, `.ts`, `.tsx`, `.toml`, `.md`, build scripts, configuration.
- `ASSETS-LICENSE.md` (this file) covers Meros Wallet proprietary brand assets and
  lists the third-party open-licensed font/icon carve-outs above.

**Merely committing a proprietary Meros Wallet brand asset into this AGPL-3.0
repository does NOT relicense that asset under AGPL-3.0.**

---

## Design Repository

Authoritative source files for Meros Wallet proprietary brand assets (for example
Figma exports, vector sources, layered files) may be maintained in a separate
private repository. That separation is an organizational choice and does not
affect their licensing status.

---

## Forks

If you fork Meros Wallet under AGPL-3.0-or-later, you **MUST**:

1. Remove or replace all proprietary Meros Wallet logos, app icons, and brand imagery
   with your own (third-party `Noto Serif` font files and `@web3icons/core`
   network vectors remain governed by SIL OFL 1.1 and MIT respectively).
2. Rename the project per `TRADEMARK.md` before any public distribution.

A fork that ships with the original Meros Wallet logo or app icon is in violation of
this Assets License, regardless of compliance with the source code license.

---

## Contact

For asset licensing inquiries, please contact:

- **Copyright holder:** Temrjan Khasenov
- **Contact:** <legal@meroswallet.com>
