# Meros Wallet

Self-custody multi-chain Ethereum wallet for Android and iOS, built in Rust with on-device pre-sign security analysis (`txguard`).

**Status:** Android (`arm64-v8a`) + Rust workspace (`meros-core`, `txguard`, CLI, self-hosted HTTP API); iOS supported from source.

**Releases:** [GitHub Releases](https://github.com/temrjan/meros-wallet/releases) | **Privacy:** [PRIVACY.md](PRIVACY.md)

---

## What is this?

Meros Wallet is a non-custodial Ethereum wallet built around two principles:

1. **Your keys, unified multi-chain view** — one BIP-39 recovery phrase (`m/44'/60'/0'/0/0`) controls your address across Ethereum, Arbitrum One, Base, Optimism, and zkSync Era (plus Sepolia and Arbitrum Sepolia testnets). Balances and activity appear together while you explicitly select the network for every transfer.
2. **Pre-sign verification on device** — before you sign a transaction, `txguard` decodes calldata and evaluates security rules locally on your phone. The workspace also includes a CLI (`meros`) and an optional self-hosted HTTP API (`meros-api`) with `revm` simulation and GoPlus address checks.

The mobile app (Android + iOS) is the primary interface, backed by a shared Rust core via `uniffi-bindgen-react-native`.

---

## Features

- **Multi-chain wallet** — unified balance, send, and receive across 5 mainnet chains, plus the Sepolia and Arbitrum Sepolia testnets when `Show testnets` is on
- **Two-tab layout** — `Wallet` and `Settings` in a floating dock; the round `Swap` button is marked `SOON` and a tap only shows "Swap is coming soon"
- **BIP39 seed phrase** — MetaMask-compatible path (`m/44'/60'/0'/0/0`), cross-device recovery
- **txguard analysis** — pre-sign security scan with risk meter and per-finding breakdown; `Settings → Advanced → Transaction Inspector` checks a pasted transaction by hand
- **PIN + Biometric lock** — Argon2id-hashed PIN, Face ID / fingerprint unlock, auto-lock after inactivity
- **Onboarding** — create a wallet (PIN first, then the recovery-phrase backup with a short quiz, which can be postponed until the phrase is shown) or import from a seed phrase; after a biometric change the PIN still unlocks, and the recovery phrase restores a forgotten PIN
- **Activity history** — `Assets | Activity` on the wallet screen and a `Recent activity` screen; history is loaded only when one of them is opened, with pending-state tracking and explorer links
- **QR scanner (Android)** — `Scan` from the wallet screen or from the recipient field of `Send`; reads only a recipient address (a bare `0x…` address or an `ethereum:` link), never an amount, and refuses token-transfer links (`/transfer`) and WalletConnect (`wc:`) codes; `Paste link` reads the same from the clipboard
- **Theme** — light / dark / system with design-token consistency across the UI

---

## Download (Android)

Signed standalone `arm64-v8a` APKs (`v2 + v3` APK Signature Scheme) and `SHA256SUMS` are published directly:

- **Direct APK + `SHA256SUMS`:** [GitHub Releases](https://github.com/temrjan/meros-wallet/releases)
- **Automatic updates via [Obtainium](https://github.com/ImranR98/Obtainium):** add app source URL `https://github.com/temrjan/meros-wallet`
- **Signing certificate SHA-256 (`CN=Meros Wallet`):**
  `26:AD:E4:76:68:2B:A9:05:D3:30:22:92:DC:3C:8D:9D:02:2D:B5:5C:E4:C4:E3:48:BC:CA:B8:F8:0C:93:59:71`

See [`docs/ANDROID-RELEASE.md`](docs/ANDROID-RELEASE.md) for reproducible build steps and signature/checksum verification.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Mobile App (Android / iOS)                │
│  ┌──────────────────────────┐  ┌──────────────────────────┐ │
│  │ Wallet tab               │  │ Settings tab             │ │
│  │ • Hero balance           │  │ • Appearance, Security   │ │
│  │ • Assets | Activity      │  │ • Privacy (proxy)        │ │
│  │ • Send / Receive / Scan  │  │ • Smart account (7702)   │ │
│  │ • Recent activity        │  │ • Transaction Inspector  │ │
│  └──────────────────────────┘  └──────────────────────────┘ │
│  Dock: Wallet · Settings · Swap (SOON, not available yet)   │
│  ┌─────────────────────────────────────────────────────────┐│
│  │  React Navigation v7  •  Zustand 5  •  NativeWind v4   ││
│  │  Reanimated 4  •  MMKV  •  Keychain  •  Argon2id       ││
│  └─────────────────────────────────────────────────────────┘│
└───────────────────────────┬─────────────────────────────────┘
                            │ JS ↔ Rust Bridge
┌───────────────────────────▼─────────────────────────────────┐
│          react-native-meros-bridge                           │
│          (uniffi-bindgen-react-native 0.31)                 │
└───────────────────────────┬─────────────────────────────────┘
                            │ FFI
┌───────────────────────────▼─────────────────────────────────┐
│                      Rust Workspace                          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐ │
│  │ meros-core  │  │   txguard   │  │     meros-api       │ │
│  │             │  │             │  │                     │ │
│  │ • keyring   │  │ • parser    │  │  Axum HTTP server   │ │
│  │ • provider  │  │ • rules     │  │  /health            │ │
│  │ • router    │  │ • simulator │  │  /check-address     │ │
│  │ • send      │  │ • enrichment│  │  /decode            │ │
│  │ • explorer  │  │             │  │                     │ │
│  │ • explainer │  │ 8 security  │  │  Self-hosted        │ │
│  │ • convert   │  │ rules       │  │  (see deploy/)      │ │
│  └─────────────┘  └─────────────┘  └─────────────────────┘ │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐ │
│  │ meros (CLI) │  │ meros-types │  │meros-mobile-bindings│ │
│  │             │  │             │  │                     │ │
│  │  CLI binary │  │ Shared DTOs │  │  uniffi FFI exports │ │
│  │  (decode,   │  │  (no crypto │  │  for iOS / Android  │ │
│  │   analyze,  │  │   deps)     │  │                     │ │
│  │   wallet,   │  │             │  │                     │ │
│  │   send)     │  │             │  │                     │ │
│  └─────────────┘  └─────────────┘  └─────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Mobile** | React Native 0.85.2, React 19.2.3, TypeScript 5.8 |
| **Navigation** | React Navigation v7 (bottom-tabs, native-stack) |
| **Styling** | NativeWind v4, TailwindCSS 3.4, design-token system |
| **State** | Zustand 5, MMKV (persistent), React Native Keychain (secrets) |
| **Animations** | Reanimated 4.3, React Native Worklets, Gesture Handler |
| **Bridge** | uniffi-bindgen-react-native 0.31.0-2 |
| **Language** | Rust (edition 2024) |
| **EVM** | revm v36, alloy-evm v0.30 |
| **Ethereum** | alloy-rs v1.8 (provider, signer, primitives, consensus) |
| **Crypto** | BIP39 (m/44'/60'/0'/0/0), AES-256-GCM, Argon2id, secp256k1 |
| **HTTP** | Axum 0.8, Tower HTTP (CORS, trace) |
| **Async** | Tokio, Futures |
| **Serialization** | Serde, Serde JSON |
| **CLI** | clap v4 |
| **Logging** | tracing, tracing-subscriber |

---

## Quick Start

### Mobile App

**Prerequisites:** Node.js ≥ 22.11, Rust (`cargo-ndk` + Android NDK targets), JDK 17 + Android SDK (for Android) or Xcode + CocoaPods (for iOS).

```bash
# 1. Install workspace dependencies + build debug Rust bridge bindings (from repo root)
npm install
npm run ubrn:android -w packages/react-native-meros-bridge

# 2. Start Metro bundler
cd mobile && npx react-native start --port 8081

# 3. Android (separate terminal, requires JDK 17)
cd mobile/android && ./gradlew app:installDebug -PreactNativeDevServerPort=8081
# Windows: .\gradlew.bat app:installDebug -PreactNativeDevServerPort=8081

# iOS (macOS only, after building iOS bridge bindings)
npm run ubrn:ios -w packages/react-native-meros-bridge
cd mobile/ios && pod install && cd .. && npx react-native run-ios
```

For physical Android devices:
```bash
adb reverse tcp:8081 tcp:8081
```

> **Detailed mobile docs:** See [`mobile/README.md`](mobile/README.md) for onboarding flow, bridge surface, DEV escape hatches, and Android/Windows specifics.

### Rust Workspace

```bash
# Run all tests
cargo test --workspace

# Build CLI
cargo build -p meros --release

# Run API server locally
cargo run -p meros-api
```

### CLI Examples

Install the CLI without cloning the repository:

```bash
cargo install --git https://github.com/temrjan/meros-wallet meros
```

#### Transaction Security Analysis

```bash
# Decode ERC-20 approve calldata
meros decode \
  --to 0xdAC17F958D2ee523a2206206994597C13D831ec7 \
  --data 0x095ea7b3000000000000000000000000000000000000000000000000000000000000dead00000000000000000000000000000000000000000000000000000000000f4240

# Full security analysis (parse + rules + verdict)
# Exit codes: 0=allow, 1=warn, 2=block
meros analyze \
  --to 0xdAC17F958D2ee523a2206206994597C13D831ec7 \
  --data 0x095ea7b3000000000000000000000000000000000000000000000000000000000000deadffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff
```

#### Wallet Operations

```bash
# Generate a new encrypted wallet
meros wallet new --password "your-secure-password"

# Check unified balance across Ethereum, Arbitrum, Base, Optimism, zkSync
meros wallet balance 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045

# Show wallet info from keystore file
meros wallet info --keystore 0xabc...def.json --password "your-password"

# Send ETH (txguard security check mandatory, testnet by default)
meros wallet send --keystore wallet.json --password "pwd" --to 0xd8dA...6045 --amount 0.1
```

---

## Security Rules (txguard)

| Rule | Severity | Trigger |
|------|----------|---------|
| `unlimited_approval` | Warning | `approve(spender, type(uint256).max)` |
| `set_approval_for_all` | Warning | `setApprovalForAll(operator, true)` |
| `permit_to_unknown` | Danger | EIP-2612 permit to unknown spender |
| `permit_unlimited` | Warning | Permit with `value == U256::MAX` |
| `known_scam` | Forbidden | Address in scam database |
| `unknown_function` | Warning | Unrecognized function selector |
| `value_with_calldata` | Warning | ETH sent with contract call |
| `send_to_contract` | Info | Transfer to contract address |

---

## Supported Chains

| Chain | ID | Status |
|-------|---:|--------|
| Ethereum | 1 | Active |
| Arbitrum One | 42161 | Active |
| Base | 8453 | Active |
| Optimism | 10 | Active |
| zkSync Era | 324 | Active |
| Sepolia | 11155111 | Testnet |
| Arbitrum Sepolia | 421614 | Testnet |

---

## txguard API (Self-Hosted)

Optional self-hosted HTTP server for transaction security analysis (`meros-api`, Axum) — see `deploy/`.

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Health check |
| `/check-address` | POST | Address security check via GoPlus (malicious flag, risk level, risks) |
| `/decode` | POST | Decode and analyze raw EVM transaction (action, risk score, findings) |

```bash
# Check address
curl -X POST https://your-meros-api-host/check-address \
  -H "Content-Type: application/json" \
  -d '{"address": "0xdAC17F958D2ee523a2206206994597C13D831ec7"}'

# Decode transaction
curl -X POST https://your-meros-api-host/decode \
  -H "Content-Type: application/json" \
  -d '{"to": "0xdAC17F958D2ee523a2206206994597C13D831ec7", "data": "0x095ea7b3000000000000000000000000000000000000000000000000000000000000dead00000000000000000000000000000000000000000000000000000000000f4240"}'
```

Self-hosted deployment configuration via Docker + Caddy is provided in `deploy/`, and the stateless RPC failover worker lives in `deploy/rpc-proxy/`.

---

## Tests

Pre-commit gates (enforced in CI across Rust and React Native):
```bash
# Rust
cargo fmt --all --check
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace --all-features

# Mobile
cd mobile && npm run typecheck && npm run lint && npm run test
```

---

## Project Layout

```
meros-wallet/
├── brand/                           # Brand icon source (see ASSETS-LICENSE.md)
├── mobile/                          # React Native app (primary UI)
│   ├── src/
│   │   ├── screens/                 # Wallet, Send / Receive / Scan, Settings, Onboarding
│   │   ├── components/              # Design system primitives
│   │   ├── navigation/              # AppShell, navigators
│   │   ├── stores/                  # Zustand + MMKV state
│   │   ├── hooks/                   # Selectors and logic
│   │   ├── lib/                     # Bridge, formatting, explorers
│   │   └── theme/                   # Design tokens
│   ├── android/                     # Gradle project
│   └── ios/                         # Xcode project
│
├── packages/
│   └── react-native-meros-bridge/   # uniffi JS ↔ Rust bridge package
│
├── crates/                          # Rust workspace
│   ├── txguard/                     # Transaction security engine
│   ├── core/                        # Wallet logic (keyring, provider, router, send)
│   ├── types/                       # Shared DTOs
│   ├── api/                         # Axum HTTP server
│   ├── cli/                         # CLI binary
│   └── meros-mobile-bindings/       # uniffi FFI exports
│
├── deploy/                          # Docker + Caddy + Cloudflare RPC proxy
└── docs/                            # Android release guide, design tokens, manual phone checklist
```

---

## License

Meros Wallet is dual-licensed:

- **[AGPL-3.0-or-later](LICENSE)** — open source. Free for any use that complies with AGPL terms, including making source code of derivative works and network-accessible services available to users.
- **[Commercial License](LICENSE-COMMERCIAL.md)** — available from the copyright holder for uses that cannot comply with AGPL-3.0 (e.g. closed-source Apple App Store or Google Play distribution, bundling into proprietary products).

See [`NOTICE.md`](NOTICE.md) for a summary of licensing, trademarks, and contribution terms.

### Trademarks

"Meros Wallet" and "txguard" are trademarks of Temrjan Khasenov. Source code is AGPL-3.0, but the marks are not — see [`TRADEMARK.md`](TRADEMARK.md).

### Visual assets

Logos, icons, and brand imagery are **not** under AGPL-3.0. See [`ASSETS-LICENSE.md`](ASSETS-LICENSE.md).

### Contributing

Contributions are accepted under the Developer Certificate of Origin (DCO). See [`CONTRIBUTING.md`](CONTRIBUTING.md).

Copyright (c) 2025-2026 Temrjan Khasenov.
