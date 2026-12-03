package com.meroswallet.scanner

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.os.SystemClock
import android.widget.FrameLayout
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Back-camera preview that reads QR codes and reports their text to JS as
 * `onCodeScanned` with `{ value }`.
 *
 * The camera is held only while this view is attached to the window and the
 * app is in the foreground: the view is its own lifecycle owner, RESUMED in
 * that case and CREATED otherwise, so CameraX opens and closes the camera
 * with it. Leaving the scan screen detaches the view, which also unbinds the
 * use cases; dropping the view destroys its lifecycle for good.
 *
 * Frames are handled only in memory: the luminance plane is copied into a
 * reused buffer, decoded, and the frame is closed. Nothing is written to
 * storage, sent anywhere, or logged — neither the image nor the decoded text.
 */
@SuppressLint("ViewConstructor")
class QrScannerView(private val reactContext: ThemedReactContext) :
  FrameLayout(reactContext), LifecycleOwner {

  private val registry = LifecycleRegistry(this)
  override val lifecycle: Lifecycle
    get() = registry

  private val previewView =
    PreviewView(reactContext).apply {
      // TextureView-backed: it follows the parent's clipping and transforms
      // inside the React view tree, which a SurfaceView does not.
      implementationMode = PreviewView.ImplementationMode.COMPATIBLE
      scaleType = PreviewView.ScaleType.FILL_CENTER
    }

  private var cameraProvider: ProcessCameraProvider? = null
  private var camera: Camera? = null
  private var preview: Preview? = null
  private var analysis: ImageAnalysis? = null
  private var analysisExecutor: ExecutorService? = null

  /** Reused for every frame; touched only on the analysis thread. */
  private var luminance = ByteArray(0)

  private val repeatGate = RepeatGate(REPEAT_INTERVAL_MS)
  private var torchEnabled = false
  private var attached = false
  private var released = false
  private var hostLifecycle: Lifecycle? = null
  private val hostObserver = LifecycleEventObserver { _, _ -> syncLifecycle() }

  /**
   * React lays out its own views only; a native child such as the preview
   * needs an explicit measure and layout pass after it asks for one.
   */
  private val measureAndLayout = Runnable {
    measure(
      MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
    )
    layout(left, top, right, bottom)
  }

  init {
    addView(previewView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    registry.currentState = Lifecycle.State.CREATED
  }

  override fun requestLayout() {
    super.requestLayout()
    post(measureAndLayout)
  }

  fun setTorchEnabled(enabled: Boolean) {
    torchEnabled = enabled
    applyTorch()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (released) return
    attached = true
    hostLifecycle = (reactContext.currentActivity as? LifecycleOwner)?.lifecycle
    hostLifecycle?.addObserver(hostObserver)
    syncLifecycle()
    startCamera()
  }

  override fun onDetachedFromWindow() {
    attached = false
    hostLifecycle?.removeObserver(hostObserver)
    hostLifecycle = null
    stopCamera()
    syncLifecycle()
    super.onDetachedFromWindow()
  }

  /** Called when React drops the view: the camera is released for good. */
  fun release() {
    released = true
    attached = false
    hostLifecycle?.removeObserver(hostObserver)
    hostLifecycle = null
    stopCamera()
    registry.currentState = Lifecycle.State.DESTROYED
  }

  /** RESUMED only while attached and the app is in the foreground. */
  private fun syncLifecycle() {
    if (released) return
    val hostResumed = hostLifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) == true
    registry.currentState =
      if (attached && hostResumed) Lifecycle.State.RESUMED else Lifecycle.State.CREATED
  }

  private fun hasCameraPermission(): Boolean =
    ContextCompat.checkSelfPermission(reactContext, Manifest.permission.CAMERA) ==
      PackageManager.PERMISSION_GRANTED

  private fun startCamera() {
    if (!hasCameraPermission()) return
    val future = ProcessCameraProvider.getInstance(reactContext)
    future.addListener(
      {
        if (!attached || released) return@addListener
        val provider =
          try {
            future.get()
          } catch (_: Exception) {
            return@addListener
          }
        bindUseCases(provider)
      },
      ContextCompat.getMainExecutor(reactContext),
    )
  }

  private fun bindUseCases(provider: ProcessCameraProvider) {
    unbindUseCases()
    val newPreview =
      Preview.Builder().build().also { it.setSurfaceProvider(previewView.surfaceProvider) }
    val executor = Executors.newSingleThreadExecutor()
    val newAnalysis =
      ImageAnalysis.Builder()
        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
        .build()
        .also { it.setAnalyzer(executor) { image -> analyze(image) } }
    try {
      camera =
        provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, newPreview, newAnalysis)
    } catch (_: Exception) {
      // No usable back camera: the view stays empty, Paste link still works.
      newAnalysis.clearAnalyzer()
      executor.shutdown()
      return
    }
    cameraProvider = provider
    preview = newPreview
    analysis = newAnalysis
    analysisExecutor = executor
    applyTorch()
  }

  private fun unbindUseCases() {
    val provider = cameraProvider
    val bound = listOfNotNull(preview, analysis)
    if (provider != null && bound.isNotEmpty()) {
      provider.unbind(*bound.toTypedArray())
    }
    analysis?.clearAnalyzer()
    analysisExecutor?.shutdown()
    camera = null
    preview = null
    analysis = null
    analysisExecutor = null
  }

  private fun stopCamera() {
    unbindUseCases()
    cameraProvider = null
  }

  private fun applyTorch() {
    val bound = camera ?: return
    if (!bound.cameraInfo.hasFlashUnit()) return
    bound.cameraControl.enableTorch(torchEnabled)
  }

  private fun analyze(image: ImageProxy) {
    try {
      val plane = image.planes[0]
      val rowStride = plane.rowStride
      val size = rowStride * image.height
      if (luminance.size < size) luminance = ByteArray(size)
      val buffer = plane.buffer
      buffer.rewind()
      buffer.get(luminance, 0, minOf(buffer.remaining(), size))
      val text = QrFrameDecoder.decode(luminance, rowStride, image.width, image.height)
      if (text != null) post { emit(text) }
    } finally {
      image.close()
    }
  }

  private fun emit(value: String) {
    if (!attached || released) return
    if (!repeatGate.shouldEmit(value, SystemClock.elapsedRealtime())) return
    val dispatcher = UIManagerHelper.getEventDispatcher(reactContext) ?: return
    dispatcher.dispatchEvent(CodeScannedEvent(UIManagerHelper.getSurfaceId(this), id, value))
  }

  private companion object {
    /** The same code is reported again only after this pause. */
    const val REPEAT_INTERVAL_MS = 2_000L
  }
}
