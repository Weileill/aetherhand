import { FrameRing, copyFrame, surface } from '../camera/frames'
import { openCamera, watchFrames } from '../camera/stream'
import type { CameraFrame } from '../types'
import type { VisionRequest, VisionReply } from './messages'

/** A camera session is single-use. Stop it before switching cameras. */
export class Tracker {
  private readonly controller = new AbortController()
  private started = false

  constructor(
    private readonly onFrame: (frame: CameraFrame) => void,
    private readonly onError: (error: Error) => void,
    private readonly preview?: (video: HTMLVideoElement, mirrored: boolean) => void,
  ) {}

  async start(facing: 'user' | 'environment', hands: 1 | 2, delegate: 'CPU' | 'GPU' = 'CPU') {
    const { signal } = this.controller
    signal.throwIfAborted()
    if (this.started) throw new Error('相機已啟動。')
    this.started = true
    try {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
        throw new Error('請使用支援背景手勢追蹤的瀏覽器。')
      }
      // getUserMedia itself cannot be cancelled. openCamera closes a late
      // grant, while this race lets the UI exit even with the prompt open.
      const cancelled = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      const { video, track, mirrored } = await Promise.race([openCamera(facing, signal), cancelled])
      signal.throwIfAborted()
      if (track.readyState === 'ended') throw new Error('相機已中斷，請重新開啟。')
      const frames = new FrameRing(surface)
      const thumbnail = new OffscreenCanvas(1, 1).getContext('2d', { alpha: false })
      if (!thumbnail) throw new Error('此瀏覽器無法使用手勢追蹤。')
      const worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' })
      signal.addEventListener('abort', () => worker.terminate(), { once: true })

      const dispatch = () => {
        const frame = frames.take()
        if (!frame) return
        const {
          surface: { canvas },
          frameId,
          timeMs,
        } = frame
        const scale = Math.min(1, 480 / Math.min(canvas.width, canvas.height))
        copyFrame(thumbnail, canvas, Math.round(canvas.width * scale), Math.round(canvas.height * scale))
        const image = thumbnail.canvas.transferToImageBitmap()
        worker.postMessage({ type: 'detect', image, frameId, timeMs } satisfies VisionRequest, [image])
      }

      await new Promise<void>((resolve, reject) => {
        let ready = false
        const fail = (reason: unknown) => {
          if (signal.aborted) return
          const error = reason instanceof Error ? reason : new Error(String(reason))
          if (!ready) return reject(error)
          this.stop()
          this.onError(error)
        }
        const capture = () => {
          try {
            if (!video.videoWidth || !video.videoHeight) return
            const target = frames.write(performance.now())
            copyFrame(target, video, video.videoWidth, video.videoHeight)
            dispatch()
          } catch (error) {
            fail(error)
          }
        }
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        track.addEventListener('ended', () => fail(new Error('相機已中斷，請重新開啟。')), { signal })
        worker.onerror = (event) => fail(new Error(event.message || '手勢追蹤無法啟動。'))
        worker.onmessageerror = () => fail(new Error('無法取得手勢追蹤結果。'))
        worker.onmessage = ({ data }: MessageEvent<VisionReply>) => {
          if (signal.aborted) return
          if (data.type === 'error') return fail(new Error(data.reason))
          if (data.type === 'ready') {
            ready = true
            resolve()
            capture()
            return
          }
          const frame = frames.finish(data.frameId)
          if (!frame) return
          try {
            dispatch()
            this.onFrame({
              source: frame.surface.canvas,
              mirrored,
              frameId: frame.frameId,
              timeMs: frame.timeMs,
              inferenceMs: data.inferenceMs,
              hands: data.hands,
            })
          } catch (error) {
            fail(error)
          }
        }
        // Display the rear camera while the first visit is still loading the model.
        watchFrames(video, signal, () => {
          if (ready) capture()
          else this.preview?.(video, mirrored)
        })
        const base = new URL(import.meta.env.BASE_URL, document.baseURI).href
        worker.postMessage({ type: 'init', base, hands, delegate } satisfies VisionRequest)
      })
    } catch (error) {
      this.stop()
      throw error
    }
  }

  stop() {
    this.controller.abort()
  }
}
