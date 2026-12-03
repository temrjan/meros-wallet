package com.meroswallet.scanner

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.events.Event

/** `onCodeScanned` with `{ value }`: the text of one QR code, as decoded. */
class CodeScannedEvent(surfaceId: Int, viewId: Int, private val value: String) :
  Event<CodeScannedEvent>(surfaceId, viewId) {

  override fun getEventName(): String = EVENT_NAME

  // Every read is its own event; the view already drops quick repeats.
  override fun canCoalesce(): Boolean = false

  override fun getEventData(): WritableMap =
    Arguments.createMap().apply { putString("value", value) }

  companion object {
    const val EVENT_NAME = "topCodeScanned"
    const val REGISTRATION_NAME = "onCodeScanned"
  }
}
