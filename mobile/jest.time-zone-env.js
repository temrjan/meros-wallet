/* eslint-env node */
/**
 * Jest environment that runs one test file in a fixed time zone.
 *
 * A test file opts in with a docblock:
 *
 *   @jest-environment ./jest.time-zone-env.js
 *   @jest-environment-options {"timeZone": "Asia/Tashkent"}
 *
 * Assigning `process.env.TZ` inside a test file does not work: the file
 * sees a copy of `process.env`, so the runtime never learns of the change.
 * This environment sets the real variable before the file runs and
 * restores it afterwards, so other files in the same worker keep the
 * machine's zone.
 */

const ReactNativeEnv = require('@react-native/jest-preset/jest/react-native-env.js');

module.exports = class TimeZoneEnv extends ReactNativeEnv {
  constructor(config, context) {
    super(config, context);
    const timeZone = config.projectConfig.testEnvironmentOptions.timeZone;
    if (typeof timeZone !== 'string' || timeZone === '') {
      throw new Error(
        'jest.time-zone-env.js needs @jest-environment-options {"timeZone": "..."}',
      );
    }
    this.timeZone = timeZone;
  }

  async setup() {
    this.previousTimeZone = process.env.TZ;
    process.env.TZ = this.timeZone;
    await super.setup();
  }

  async teardown() {
    if (this.previousTimeZone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = this.previousTimeZone;
    }
    await super.teardown();
  }
};
