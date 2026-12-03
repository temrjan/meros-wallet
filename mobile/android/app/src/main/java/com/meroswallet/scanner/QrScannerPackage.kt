package com.meroswallet.scanner

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/** Registers [QrScannerViewManager]; added by hand in `MainApplication`. */
class QrScannerPackage : ReactPackage {
  override fun createViewManagers(
    reactContext: ReactApplicationContext
  ): List<ViewManager<in Nothing, in Nothing>> = listOf(QrScannerViewManager())
}
