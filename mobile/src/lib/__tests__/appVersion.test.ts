/**
 * appVersion — the installed version comes from the native module, in the
 * `X (N)` format, and an absent or malformed answer reads as unknown.
 */

import { NativeModules } from 'react-native';
import { formatAppVersion, getInstalledAppVersion } from '../appVersion';

const modules = NativeModules as Record<string, unknown>;

describe('appVersion', () => {
  afterEach(() => {
    delete modules.RustokAppInfo;
  });

  it('reads the version name and code from the native module', async () => {
    modules.RustokAppInfo = {
      getVersion: jest.fn(async () => ({ versionName: '1.1.0-test.d9e0237', versionCode: 7 })),
    };
    const version = await getInstalledAppVersion();
    expect(version).toEqual({ versionName: '1.1.0-test.d9e0237', versionCode: 7 });
    expect(formatAppVersion(version!)).toBe('1.1.0-test.d9e0237 (7)');
  });

  it('is unknown without the native module', async () => {
    await expect(getInstalledAppVersion()).resolves.toBeUndefined();
  });

  it.each([
    ['no object', null],
    ['an empty name', { versionName: '', versionCode: 2 }],
    ['a code that is not a whole number', { versionName: '1.1.0', versionCode: '2' }],
  ])('is unknown when the module answers with %s', async (_name, answer) => {
    modules.RustokAppInfo = { getVersion: jest.fn(async () => answer) };
    await expect(getInstalledAppVersion()).resolves.toBeUndefined();
  });
});
