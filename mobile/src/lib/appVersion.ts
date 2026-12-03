/**
 * The version of the installed app, as its manifest declares it.
 *
 * On Android the native module `MerosAppInfo` (`android/app/src/main/java/
 * com/meroswallet/AppInfoModule.kt`) reads `versionName` and `versionCode` of the
 * installed package from the package manager — the values the release build
 * stamped into the APK, not the `version` of `package.json`.
 *
 * Without that module (iOS, which `v1.1.0` does not ship, or a JS-only
 * environment) the version is unknown, and callers say so rather than
 * show a number that may not be the installed one.
 */

import { NativeModules } from 'react-native';

export interface InstalledAppVersion {
  readonly versionName: string;
  readonly versionCode: number;
}

interface AppInfoNativeModule {
  getVersion: () => Promise<unknown>;
}

function nativeModule(): AppInfoNativeModule | undefined {
  const mod = (NativeModules as Record<string, unknown>).MerosAppInfo;
  if (typeof mod !== 'object' || mod === null) return undefined;
  const { getVersion } = mod as { getVersion?: unknown };
  return typeof getVersion === 'function'
    ? { getVersion: getVersion as () => Promise<unknown> }
    : undefined;
}

/**
 * The installed version, or `undefined` when the platform has no source
 * for it or the source answers with something else.
 */
export async function getInstalledAppVersion(): Promise<InstalledAppVersion | undefined> {
  const mod = nativeModule();
  if (mod === undefined) return undefined;
  const value: unknown = await mod.getVersion();
  if (typeof value !== 'object' || value === null) return undefined;
  const { versionName, versionCode } = value as Record<string, unknown>;
  if (typeof versionName !== 'string' || versionName === '') return undefined;
  if (typeof versionCode !== 'number' || !Number.isInteger(versionCode)) return undefined;
  return { versionName, versionCode };
}

/** `1.1.0 (2)`: the version name and, in parentheses, the version code. */
export function formatAppVersion(version: InstalledAppVersion): string {
  return `${version.versionName} (${version.versionCode})`;
}
