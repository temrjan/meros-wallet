package com.meroswallet.scanner

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

/**
 * `QrScannerView` for JS (`src/components/QrScannerView.tsx`): prop
 * `torchEnabled`, direct event `onCodeScanned` with `{ value }`.
 *
 * A classic view manager. With the new architecture on, React Native renders
 * it through its built-in interop layer for such managers, and lists its name
 * for `UIManager.hasViewManagerConfig`, which is how the scan screen learns
 * that the camera view exists.
 */
class QrScannerViewManager : SimpleViewManager<QrScannerView>() {

  override fun getName(): String = NAME

  override fun createViewInstance(reactContext: ThemedReactContext): QrScannerView =
    QrScannerView(reactContext)

  @ReactProp(name = "torchEnabled", defaultBoolean = false)
  fun setTorchEnabled(view: QrScannerView, enabled: Boolean) {
    view.setTorchEnabled(enabled)
  }

  override fun onDropViewInstance(view: QrScannerView) {
    view.release()
    super.onDropViewInstance(view)
  }

  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
    mapOf(
      CodeScannedEvent.EVENT_NAME to
        mapOf("registrationName" to CodeScannedEvent.REGISTRATION_NAME),
    )

  companion object {
    const val NAME = "QrScannerView"
  }
}
