# Privacy Policy — Meros Wallet (`com.meroswallet`)

**Effective date:** December 3, 2026

Meros Wallet (`com.meroswallet`, source code at [`github.com/temrjan/meros-wallet`](https://github.com/temrjan/meros-wallet)) is a non-custodial Ethereum wallet for Android and iOS, built on an open-source Rust core (`AGPL-3.0-or-later`).

---

## 1. What Never Leaves Your Device

- **Seed phrase and private keys** — generated locally on your device and encrypted at rest in app-private storage using `Argon2id` key derivation and `AES-256-GCM`.
- **App PIN and unlock secret** — your 6-digit PIN never leaves the device. The encrypted wallet is opened by a random 256-bit unlock secret, which is kept in two local records: one sealed with a key derived from your PIN (`Argon2id` + `XChaCha20-Poly1305`), and one in hardware-backed Android Keystore / iOS Keychain storage, which biometric unlock reads.
- **Local state and operation journal** — selected network, theme, settings, PIN attempt counters, and your local transaction journal (`journal.db`) stay inside app-private storage on your phone.

We cannot view, recover, freeze, or access your seed phrase, private keys, PIN, or funds.

---

## 2. What We Do Not Collect

- **Zero analytics or telemetry** — no analytics SDKs, crash-reporting services, advertising identifiers, or tracking pixels.
- **No accounts or personal data** — no registration, email, phone number, or identity verification is used by the app.

---

## 3. Network Requests When Using the Wallet

To read balances and transaction history and to broadcast signed transactions, the app talks to public blockchain infrastructure. Where these requests go depends on `Settings → Privacy → Proxy routing`, which is **off by default**.

1. **Direct mode (default, `Proxy routing` off):**
   - JSON-RPC requests (balances, nonces, gas estimates, signed raw transactions, and receipts) go directly from your device to public RPC providers (`PublicNode`, `dRPC`, official L2 sequencer endpoints, and `Tenderly` on Sepolia; see [`crates/core/src/provider/chains.rs`](crates/core/src/provider/chains.rs)).
   - Transaction history requests go directly to the public Blockscout explorer API of each network (for example `eth.blockscout.com`; see [`crates/core/src/explorer.rs`](crates/core/src/explorer.rs)).
   - These providers see your IP address and your public wallet address (in the RPC requests and in the history request URL), or the signed transaction you broadcast.
2. **Proxy mode (`Proxy routing` on):**
   - Both JSON-RPC requests and Blockscout history requests go through our Cloudflare Worker at `https://rpc.rustokwallet.com` ([`deploy/rpc-proxy/`](deploy/rpc-proxy/)), which forwards JSON-RPC to public RPC providers (`PublicNode`, `dRPC`, the official Arbitrum and zkSync Era endpoints, and `Tenderly` on Sepolia) with automatic failover between them, and history requests to the same Blockscout explorers as in direct mode.
   - The upstream RPC providers and Blockscout see Cloudflare's IP address instead of yours.
   - **Cloudflare itself sees both your IP address and your wallet address**: in the forwarded JSON-RPC payloads and in the Blockscout query URLs.
   - The Worker keeps no database of users or addresses, and its persistent invocation logs are disabled (`observability = false` in [`deploy/rpc-proxy/wrangler.toml`](deploy/rpc-proxy/wrangler.toml)).
3. **When transaction history is requested:**
   History is fetched only when you open the `Activity` segment of the wallet screen or the `Recent activity` screen, when you pull to refresh on one of them, and after you send (the app then opens `Activity`). While a recent transaction is still pending and one of these lists is on screen, the history is checked again every 5 seconds. The wallet screen's `Assets` segment requests balances only, never history.
4. **Explorer links:**
   Tapping a transaction, or `Older transactions` on the `Recent activity` screen, opens the network's block explorer website (for example Etherscan) in your browser. That website sees your IP address and the transaction or address you open; this traffic does not go through `Proxy routing`.
5. **Pre-sign security scan (`txguard`):**
   In the mobile app, `txguard` decodes calldata and evaluates security rules locally on-device. (If you run the standalone `meros-api` / CLI address-check command from source, queried contract addresses are checked against the GoPlus Security API.)

---

## 4. Camera and Clipboard (QR scanner, Android)

- The `Scan` screen asks for the camera permission (`android.permission.CAMERA`) only when you open it. If you refuse, `Paste link` still works.
- Camera frames are analyzed only in memory on your device, to decode a QR code. They are never stored and never transmitted.
- From the decoded text — or from a link you paste — the app takes only a recipient address and the network named in the code. The network is shown as a notice and never changes the network you send from. Amounts and all other parameters in the code are ignored; token-transfer links and WalletConnect (`wc:`) codes are refused.
- The clipboard is read only when you tap `Paste link`.

---

## 5. Deleting Local Data

Uninstalling Meros Wallet (or clearing app storage in system settings) permanently deletes all local encrypted keystores, PIN records, preferences, and the local operation journal from your device. Back up your 12-word recovery phrase offline before uninstalling.

---

## 6. Legacy App (`com.rustok`)

Earlier releases distributed under the legacy Android application ID `com.rustok` use the same on-device security model and route optional proxy traffic through `https://rpc.rustokwallet.com` while that transition hostname remains active. All no-logging and Cloudflare visibility disclosures in Section 3 apply identically to that endpoint.

---

## 7. Contact

- Privacy questions: <privacy@meroswallet.com>
- Security reports: <security@meroswallet.com>
