# Meros Wallet Notice

## Copyright

Copyright (c) 2025-2026 Temrjan Khasenov. All rights reserved.

## Dual License

Meros Wallet is dual-licensed:

- **GNU Affero General Public License v3.0 or later** — see `LICENSE`.
  Default for all source code in this repository.
- **Commercial License** — see `LICENSE-COMMERCIAL.md`. Available from
  the copyright holder for uses that cannot comply with AGPL-3.0
  obligations (for example, closed-source mobile app store distribution).

Unless you have signed a Commercial License Agreement with the copyright
holder, your use of Meros Wallet is governed by AGPL-3.0-or-later.

## Trademarks

"Meros Wallet" and "txguard" are trademarks of Temrjan Khasenov.
See `TRADEMARK.md` for the trademark policy.

Third-party blockchain network names and logos (including Ethereum, Arbitrum,
Base, Optimism, and ZKsync) are trademarks or brand marks of their respective
owners and are used solely to identify supported networks without implying
endorsement or affiliation.

## Visual Assets and Third-Party Open-Licensed Assets

Meros Wallet proprietary logos, app icons, and brand imagery are licensed separately
from source code under `ASSETS-LICENSE.md`.

Third-party visual and typographic assets bundled in `mobile/` are explicitly
carved out from Meros Wallet's proprietary asset reservation and remain governed by
their upstream open licenses (see `ASSETS-LICENSE.md` for full notices):

- **`Noto Serif`** (`mobile/assets/fonts/NotoSerif-{Regular,Medium,SemiBold}.ttf`):
  Copyright 2022 The Noto Project Authors
  (`https://github.com/notofonts/latin-greek-cyrillic`), licensed under the
  **SIL Open Font License, Version 1.1** (`mobile/assets/fonts/OFL.txt`).
- **Network & Token Vector Icons** (`mobile/src/components/ChainLogo.tsx`,
  `mobile/src/components/AssetAvatar.tsx`): vector path data adapted from
  **`@web3icons/core` `v4.0.61`** (`https://github.com/0xa3k5/web3icons`,
  Copyright (c) 2024 0xa3k5), licensed under the **MIT License**.

## Contributions

Contributions are accepted under the Developer Certificate of Origin
(DCO). See `CONTRIBUTING.md`.

By contributing, you grant the Meros Wallet project the right to distribute
your contribution under both the AGPL-3.0-or-later open source license
and any commercial license the copyright holder may offer.

## Third-Party Software

Meros Wallet depends on open source libraries listed in `Cargo.lock` and
`package-lock.json`. Rust license compliance is enforced via `cargo deny check`
using the policy in `deny.toml`.
