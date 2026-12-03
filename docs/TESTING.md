# Manual testing on a phone (Android)

The automated gates cover the logic: `cargo test --workspace` for Rust, and `npm run typecheck`, `npm run lint`, `npm run test` in `mobile/`. This checklist covers what only shows on a real phone: layout, system dialogs, biometrics, the camera, and the installed version.

Run it on an Android phone with a test build of the app and Sepolia test ETH.

## Before you start

- **The app id.** Every build of this repository uses the application id `com.meroswallet`. A test build installed over a real Meros Wallet installation **replaces** it. To keep the real wallet, give the test build its own application id at build time (for example an `applicationIdSuffix` set from a local, uncommitted Gradle init script), or use a phone without the real wallet.
- **Biometrics.** Step 5 changes the fingerprints enrolled on the phone. That also stops fingerprint unlock in other apps, including a real Meros Wallet installation on the same phone: know its PIN before you start.
- **Sepolia ETH.** A public Sepolia faucet, for example <https://cloud.google.com/application/web3/faucet/ethereum/sepolia>.

## Checklist

0. **Do not enter a real recovery phrase and do not move real money in the test build.** Use a new wallet and Sepolia test ETH only.

1. **New wallet.**
   - Create a wallet → set a PIN → confirm it.
   - The backup screen opens; choose `Skip for now — remind me later`.
   - In `Settings → Security`, `Recovery phrase` shows `Not backed up yet`.
   - Copy the address from `Receive` and send it some Sepolia ETH.

2. **Dock and scrolling.**
   - The dock holds two tabs, `Wallet` and `Settings`, and a round `Swap` button with a `SOON` badge.
   - A tap on `Swap` shows "Swap is coming soon" and leaves you on the same screen.
   - Scroll `Wallet` (turn `Show testnets` on so the list is long) and `Settings` to the end: the last row sits fully above `Swap` and its `SOON` badge.
   - Repeat in the light and the dark theme (`Settings → Appearance`).

3. **Settings.**
   - Sections in order: `Appearance`, `Security`, `Privacy`, `Smart account · EIP-7702`, `Advanced`, `About`.
   - `Security`: `Unlock with biometrics` (only on a phone with biometrics), auto-lock chips `30 s`, `1 min`, `5 min`, `Never` in one row, `Lock wallet now` locks at once, `Recovery phrase`.
   - `Privacy`: `Proxy routing` is off on a new install.
   - `Advanced → Transaction Inspector` opens the manual check; both the back button and system Back return to `Settings`.
   - After the backup quiz has passed, `Recovery phrase` shows `Backed up`, and a tap opens nothing.

4. **Version in `About`.**
   - `Version` shows `versionName (versionCode)` of the installed APK.
   - Compare with `adb shell dumpsys package <application id> | grep version`.

5. **Biometric unlock after a fingerprint change.**
   - Turn `Unlock with biometrics` on, lock the wallet, and check that fingerprint unlock works.
   - In Android settings add a fingerprint, then open the app.
   - Above the PIN pad: "Fingerprint unlock stopped working because the fingerprints or face data on this device changed. Your PIN still unlocks your wallet." and "Forgot your PIN? Restore your wallet with your 12-word recovery phrase."
   - A wrong PIN: the dots shake; no question.
   - The right PIN: the question "Use Fingerprint to unlock again?" appears before the wallet opens.
     - `Use Fingerprint` → the system fingerprint prompt → the wallet opens. Lock again: fingerprint unlock works, no banner.
     - Repeat the fingerprint change and answer `Use PIN only` → the wallet opens. On the next unlock there is no fingerprint prompt and no banner, and `Unlock with biometrics` is off.
     - Repeat and press system Back on the question → the wallet opens; on the next unlock the banner and the question come back.
     - Repeat, answer `Use Fingerprint`, and cancel the system prompt → "Biometric unlock is not set up. Use your PIN to unlock." and the wallet opens.
   - Remove the fingerprint you added.

6. **QR scanner and flashlight.** Needs a build that includes the native camera view (`QrScannerView`). Without it, the `Scan` screen says "Camera scanning is not available on this device. Use Paste link to read an address." and only `Paste link` can be checked.
   - From `Wallet`, tap the square scan button next to `Receive`. The camera permission is asked when the screen opens; allow it.
   - Scan another wallet's receive QR: `Send` opens with the recipient filled and the amount empty. Back returns to `Wallet`, not to the scanner.
   - On `Send`, type an amount and tap the scan icon in the recipient field. Scan a code: you return to the same `Send` with the new recipient and your amount unchanged.
   - With `Ethereum` selected, scan `ethereum:<address>@8453?value=1000000000000000000`: the recipient is filled, the amount is not, the network stays `Ethereum`, and "QR specifies Base; verify selected network before sending" shows under the recipient.
   - Scan `ethereum:<token address>/transfer?address=<address>&uint256=1`: "No valid Ethereum address found"; the scanner stays open.
   - Scan a `wc:` code: "WalletConnect links are not supported yet"; the scanner stays open.
   - `Light` turns the flashlight on, `Light off` turns it off.

7. **Camera permission refused.**
   - Clear the camera permission in Android settings, open `Scan`, and deny the permission.
   - The screen says "Camera access is off. Allow it in system settings, or use Paste link." and shows no camera picture.
   - Copy an address, tap `Paste link`: `Send` opens with that recipient.

8. **Remove the test app.** Uninstall it (`adb uninstall <application id>` or Android settings).
