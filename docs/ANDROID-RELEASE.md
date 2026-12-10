# Android Release Guide

Production Android releases of Meros Wallet (`applicationId = "com.meroswallet"`) ship as a standalone `arm64-v8a` APK signed locally with an offline app-signing key (`v2 + v3` signature schemes) alongside `SHA256SUMS`.

Google Play receives the same code as an Android App Bundle (AAB) signed with a separate upload key; see [§7](#7-publishing-to-google-play).

Release builds and signing keys are kept strictly offline on the maintainer's workstation — no signing keys or keystore passwords are stored in GitHub Secrets.

---

## 1. Distribution Channels

- **GitHub Releases (`temrjan/meros-wallet`)** — canonical `meros-wallet-v<version>-arm64-v8a.apk` + `SHA256SUMS`.
- **Obtainium** — automatic verified updates directly from `https://github.com/temrjan/meros-wallet`.
- **Google Play** — `arm64-v8a` AAB uploaded with the upload key; Google Play signs the delivered APKs with the same app-signing key ([§7](#7-publishing-to-google-play)).

Because Android enforces signing-certificate continuity across in-place upgrades across all channels, **the app-signing keystore is permanent**: losing it prevents users from updating without uninstalling. Maintain an encrypted offline backup before publishing the first release.

---

## 2. Offline Signing Keystore

### 2.1 Generate the app-signing keystore (one-time)

```bash
mkdir -p ~/Keys
chmod 700 ~/Keys

keytool -genkeypair -v \
  -keystore ~/Keys/meros-app-signing.keystore \
  -storetype PKCS12 \
  -alias meros \
  -keyalg RSA \
  -keysize 4096 \
  -validity 10000
```

Record the SHA-256 certificate fingerprint so users and catalogs can verify future releases:

```bash
keytool -list -v \
  -keystore ~/Keys/meros-app-signing.keystore \
  -alias meros | grep SHA256
```

### 2.2 Configure `mobile/android/keystore.properties`

```bash
cp mobile/android/keystore.properties.example mobile/android/keystore.properties
chmod 600 mobile/android/keystore.properties
```

Populate `storeFile`, `keyAlias`, and `password`. `keystore.properties` is gitignored; when it is absent, local `assembleRelease` fails closed rather than falling back to the debug keystore. `bundleRelease` never uses this key ([§7.3](#73-build-the-signed-aab)).

---

## 3. Building the Signed Release APK Locally

Requires Node.js >= 22.11, Rust (`aarch64-linux-android` and `x86_64-linux-android` targets + `cargo-ndk`), Android SDK (`build-tools;36.0.0`, `ndk;27.1.12297006`), and **JDK 17**.

1. **Build the Rust FFI bridge in release profile** (`--release` keeps `overflow-checks = true` from root `Cargo.toml` and strips internal staticlib symbols via `--exclude-libs`):

   ```bash
   npm run ubrn:android:release -w packages/react-native-meros-bridge
   ```

   > Always run `ubrn:android:release` before a release Gradle build so CMake links an optimized `libmeros_mobile_bindings.a` rather than a debug staticlib left by `ubrn:android`.

2. **Assemble and sign the standalone `arm64-v8a` APK**:

   ```bash
   cd mobile/android
   JAVA_HOME=/path/to/jdk-17 ./gradlew assembleRelease \
     -PreactNativeArchitectures=arm64-v8a \
     -PversionCode=1 \
     -PversionName=2.0.0 \
     --no-daemon
   ```

   Increment `-PversionCode` monotonically on every public release (`1`, `2`, `3`, ...). The sequence is shared with Google Play ([§7.1](#71-one-versioncode-sequence-for-all-channels)).

   Output: `mobile/android/app/build/outputs/apk/release/app-release.apk`.

---

## 4. Pre-Release Verification Gates

Run all four checks on the produced APK before testing on hardware and publishing:

```bash
APK="mobile/android/app/build/outputs/apk/release/app-release.apk"
BUILD_TOOLS="$ANDROID_HOME/build-tools/36.0.0"

# 1. Verify v2 + v3 signatures and confirm non-debug certificate
"$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$APK"

# 2. Confirm only arm64-v8a native libraries are packaged (~7.9 MiB bridge .so)
unzip -l "$APK" | grep 'lib/.*\.so$'

# 3. Confirm zero external-storage permissions in merged manifest
"$BUILD_TOOLS/aapt2" dump permissions "$APK"

# 4. Confirm 16 KB ELF page alignment (Android 15+ requirement)
"$BUILD_TOOLS/zipalign" -c -P 16 4 "$APK"
```

Generate the release artifact name and checksum file:

```bash
cp "$APK" meros-wallet-v2.0.0-arm64-v8a.apk
sha256sum meros-wallet-v2.0.0-arm64-v8a.apk > SHA256SUMS
```

Install `meros-wallet-v2.0.0-arm64-v8a.apk` on a physical Android device (`adb install -r meros-wallet-v2.0.0-arm64-v8a.apk`) and complete live smoke testing (wallet creation/import, single-prompt PIN unlock, RPC proxy toggle, and Sepolia transfer) before uploading `meros-wallet-v2.0.0-arm64-v8a.apk` and `SHA256SUMS` to GitHub Releases.

---

## 5. Secretless CI Release Check

`.github/workflows/android-release.yml` (`Android Release Build Check`) is a manual `workflow_dispatch` job that validates `ubrn:android:release` + `assembleRelease` (`-PreactNativeArchitectures=arm64-v8a -PallowUnsignedRelease=true`), native ABI packaging, manifest permissions, and 16 KB page alignment on clean `ubuntu-latest` runners without any secrets.

---

## 6. Supported Architectures

- **Production standalone APK:** `arm64-v8a` (64-bit ARM devices, Android 7.0+ / `minSdkVersion 24`).
- **Emulator development:** `x86_64` remains configured in `packages/react-native-meros-bridge/ubrn.config.yaml` and `mobile/android/gradle.properties` for local Android Emulator runs.
- 32-bit Android ABIs (`armeabi-v7a`, `x86`) are not supported.

---

## 7. Publishing to Google Play

Google Play accepts new apps only as an Android App Bundle. The bundle is built from the same commit and with the same `arm64-v8a` restriction as the APK.

Two keys are involved, and they are never interchanged:

| Key | Keystore | Signs | Lives |
| --- | --- | --- | --- |
| App-signing key (`alias meros`) | `meros-app-signing.keystore` | GitHub / Obtainium APKs locally; Google Play APKs through Play App Signing | Offline, plus one encrypted copy held by Google Play |
| Upload key (`alias upload`) | `meros-upload.keystore` | Only the AAB sent to Google Play | Offline; replaceable through Google Play support if lost |

Because Play App Signing uses the **existing** app-signing key, an APK from GitHub Releases or Obtainium and an APK delivered by Google Play carry the same signing certificate and can update each other in place.

### 7.1 One `versionCode` sequence for all channels

Android installs an update only when its `versionCode` is higher than the installed one, whichever channel it comes from. Google Play also refuses a `versionCode` it has already received.

- Every published artifact — GitHub APK or Google Play AAB — takes the next unused integer. Never publish two different builds under one `versionCode`.
- When the same commit goes to both channels, build the APK and the AAB with the **same** `-PversionCode` and `-PversionName`.
- History: `1` — `v2.0.0` APK (GitHub Releases); `2` — `2.0.0` AAB (first Google Play upload, same code as `v2.0.0`); `3` — `2.0.1` AAB (Google Play only); `4` — `v2.0.2` APK and `2.0.2` AAB. The next release on any channel starts at `5`.

### 7.2 Generate the upload keystore (one-time)

```bash
keytool -genkeypair -v \
  -keystore ~/Keys/meros-upload.keystore \
  -storetype PKCS12 \
  -alias upload \
  -keyalg RSA \
  -keysize 4096 \
  -validity 10000

keytool -exportcert -rfc \
  -keystore ~/Keys/meros-upload.keystore \
  -alias upload \
  -file ~/Keys/meros-upload-cert.pem
```

`meros-upload-cert.pem` is the public upload certificate that Google Play asks for when the app-signing key is supplied by the developer. Then configure the build:

```bash
cp mobile/android/upload-keystore.properties.example mobile/android/upload-keystore.properties
chmod 600 mobile/android/upload-keystore.properties
```

Populate `storeFile` and `keyAlias`. Either add `password`, or leave it out and export `MEROS_UPLOAD_KEYSTORE_PASSWORD` in the shell that runs the build so that the password is not written to disk. `upload-keystore.properties` is gitignored.

### 7.3 Build the signed AAB

Build the Rust FFI bridge as in [§3](#3-building-the-signed-release-apk-locally), then:

```bash
cd mobile/android
read -rs MEROS_UPLOAD_KEYSTORE_PASSWORD && export MEROS_UPLOAD_KEYSTORE_PASSWORD   # skip when the properties file holds the password
JAVA_HOME=/path/to/jdk-17 ./gradlew bundleRelease \
  -PplayUpload=true \
  -PreactNativeArchitectures=arm64-v8a \
  -PversionCode=2 \
  -PversionName=2.0.0 \
  --no-daemon
```

Output: `mobile/android/app/build/outputs/bundle/release/app-release.aab`.

The build keeps each key on its own artifact and fails closed otherwise:

- `bundleRelease` requires `-PplayUpload=true` and signs with the upload key; it never signs with the app-signing key.
- `assembleRelease` / `installRelease` sign with the app-signing key and refuse `-PplayUpload=true`.
- `-PplayUpload=true` without a complete `upload-keystore.properties` (and password) stops the build.

A release Gradle build replaces the contents of its output folders. Copy a finished APK or AAB out of `app/build/outputs/` before starting another build.

### 7.4 Verify the AAB before upload

Requires [`bundletool`](https://github.com/google/bundletool/releases) (`bundletool-all-<version>.jar`).

```bash
AAB="mobile/android/app/build/outputs/bundle/release/app-release.aab"
BUILD_TOOLS="$ANDROID_HOME/build-tools/36.0.0"
BUNDLETOOL="java -jar /path/to/bundletool-all.jar"

# 1. Structural validation
$BUNDLETOOL validate --bundle="$AAB"

# 2. Only arm64-v8a native libraries
unzip -Z1 "$AAB" | grep '/lib/'

# 3. No Google Play services, Firebase, or ML Kit classes (ZXing must be found, so the search is real)
unzip -p "$AAB" 'base/dex/classes*.dex' > /tmp/meros-aab.dex
grep -aq 'Lcom/google/zxing/' /tmp/meros-aab.dex && echo "zxing present"
grep -aoE 'Lcom/google/(mlkit|android/gms|firebase)/' /tmp/meros-aab.dex | sort -u   # expect no output

# 4. Same permissions as the APK release: INTERNET, CAMERA, biometrics; no external storage
$BUNDLETOOL dump manifest --bundle="$AAB" --xpath='/manifest/uses-permission/@android:name'

# 5. 16 KB page alignment of the APKs Google Play would generate for an arm64 device
echo '{"supportedAbis":["arm64-v8a"],"supportedLocales":["en"],"screenDensity":420,"sdkVersion":35}' > /tmp/meros-device.json
$BUNDLETOOL build-apks --bundle="$AAB" --output=/tmp/meros.apks --device-spec=/tmp/meros-device.json --overwrite
mkdir -p /tmp/meros-apks && unzip -o -q /tmp/meros.apks -d /tmp/meros-apks
find /tmp/meros-apks -name '*.apk' -exec "$BUILD_TOOLS/zipalign" -c -P 16 4 {} \; -print

# 6. Signed with the upload key: the SHA-256 must equal the upload certificate, not the app-signing one
jarsigner -verify "$AAB"
keytool -printcert -jarfile "$AAB" | grep SHA256
keytool -printcert -file ~/Keys/meros-upload-cert.pem | grep SHA256
```

**Store screenshots.** Release builds set `FLAG_SECURE` and cannot be captured; build the separate debug-signed screenshot app with `./gradlew assembleScreenshots -PscreenshotBuild=true -PreactNativeArchitectures=arm64-v8a` (after `ubrn:android:release`), install `app/build/outputs/apk/screenshots/app-screenshots.apk` next to the real app (`com.meroswallet.screenshots`, launcher name "Meros Screens"), and never publish it — the build refuses `-PscreenshotBuild=true` together with any release or bundle task.

### 7.5 Play App Signing with the existing key (one-time)

In Play Console, choose to use your own app-signing key (export and upload a key from a Java keystore), download the encryption public key offered there together with `pepk.jar`, and run:

```bash
java -jar pepk.jar \
  --keystore=/path/to/meros-app-signing.keystore \
  --alias=meros \
  --output=meros-app-signing-pepk.zip \
  --include-cert \
  --rsa-aes-encryption \
  --encryption-key-path=/path/to/encryption_public_key.pem
```

Upload `meros-app-signing-pepk.zip` and `meros-upload-cert.pem` in the same Play Console dialog. The output archive contains the app-signing private key encrypted for Google; delete it after the upload. After enrolment, Play Console must show the app-signing certificate SHA-256 beginning with `26:AD:E4` — the same value as the GitHub release APK.
