package com.meroswallet

import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * The version of the installed APK, read from its manifest through the
 * package manager: `versionName` and `versionCode` as the build stamped them
 * (`-PversionName` / `-PversionCode` in the release workflow). Read by
 * `src/lib/appVersion.ts` for Settings → About.
 */
class AppInfoModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = NAME

  @ReactMethod
  fun getVersion(promise: Promise) {
    try {
      val info = installedPackageInfo()
      val version = Arguments.createMap()
      version.putString("versionName", info.versionName ?: "")
      version.putDouble("versionCode", versionCodeOf(info).toDouble())
      promise.resolve(version)
    } catch (e: PackageManager.NameNotFoundException) {
      promise.reject("E_APP_VERSION", e)
    }
  }

  private fun installedPackageInfo(): PackageInfo {
    val context = reactApplicationContext
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.packageManager.getPackageInfo(
        context.packageName,
        PackageManager.PackageInfoFlags.of(0),
      )
    } else {
      @Suppress("DEPRECATION")
      context.packageManager.getPackageInfo(context.packageName, 0)
    }
  }

  private fun versionCodeOf(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      info.versionCode.toLong()
    }

  companion object {
    const val NAME = "MerosAppInfo"
  }
}
