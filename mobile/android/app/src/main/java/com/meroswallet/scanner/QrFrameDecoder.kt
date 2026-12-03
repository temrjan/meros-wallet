package com.meroswallet.scanner

import com.google.zxing.BinaryBitmap
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

/**
 * Reads a QR code from the luminance (Y) plane of one camera frame.
 *
 * Pure: no Android types, no I/O. The frame bytes are only read here, in
 * memory; nothing is kept after the call returns.
 */
object QrFrameDecoder {

  /**
   * @param luminance Y-plane bytes, row after row, `rowStride` bytes per row.
   * @param rowStride bytes per row in [luminance] (at least [width]).
   * @param width visible frame width in pixels.
   * @param height frame height in pixels.
   * @return the decoded text, or `null` when the frame holds no readable QR code.
   */
  fun decode(luminance: ByteArray, rowStride: Int, width: Int, height: Int): String? {
    if (width <= 0 || height <= 0 || rowStride < width) return null
    if (luminance.size < rowStride * (height - 1) + width) return null
    val source =
      PlanarYUVLuminanceSource(luminance, rowStride, height, 0, 0, width, height, false)
    return try {
      QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text
    } catch (_: ReaderException) {
      // No code, a damaged one, or a checksum failure: wait for the next frame.
      null
    }
  }
}

/**
 * Lets a value through unless it is the same as the last one let through less
 * than [intervalMs] ago. A code held in front of the camera is decoded on
 * every frame; the screen needs it once, and again only after a pause.
 */
class RepeatGate(private val intervalMs: Long) {
  private var lastValue: String? = null
  private var lastAt = 0L

  fun shouldEmit(value: String, nowMs: Long): Boolean {
    if (value == lastValue && nowMs - lastAt < intervalMs) return false
    lastValue = value
    lastAt = nowMs
    return true
  }
}
