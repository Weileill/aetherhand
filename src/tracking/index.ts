import { FrameRing, copyFrame, surface } from '../camera/frames'
import { openCamera, switchFormat, watchFrames, type Format } from '../camera/stream'
import { recall, remember } from '../storage'
import type { CameraFrame } from '../types'
import type { VisionRequest, VisionReply } from './messages'
import { Pace, Trial, type Reading } from './trial'

type Delegate = 'CPU' | 'GPU'
interface Model {
  worker: Worker
  delegate: Delegate
  ready: boolean
  /** When the frame in progress was sent, or 0. */
  sent: number
}

/** A camera session is single-use. Stop it before switching cameras. */
export class Tracker {
  private readonly controller = new AbortController()
  private started = false
  private readonly pace = new Pace()
  private model?: Model
  private rival?: Model
  private camera?: Awaited<ReturnType<typeof openCamera>>
  private target = 0
  private delivered = 0
  private fullSizePreview = false
  private setRate() {
    if (!this.camera) return
    const s = this.camera.track.getSettings()
    this.target = s.frameRate ?? this.camera.fps
    this.fullSizePreview = this.target > 50 || (s.width ?? 0) * (s.height ?? 0) > 1280 * 720
  }
  async setFormat(format: Format) {
    const camera = this.camera
    if (!camera) throw new Error('相機尚未就緒')
    try {
      camera.fps = await switchFormat(camera.track, this.controller.signal, format)
      camera.applied = format
    } finally {
      this.setRate()
    }
  }

  private get live() {
    return !!this.preview && (this.fullSizePreview || this.pace.live)
  }

  constructor(
    private readonly onFrame: (frame: CameraFrame) => void,
    private readonly onError: (error: Error) => void,
    /** A picture without hand positions, to be displayed right away. */
    private readonly preview?: (
      source: HTMLVideoElement | HTMLCanvasElement,
      mirrored: boolean,
      timeMs: number,
    ) => void,
  ) {}

  /** The video keeps decoding behind a frozen ruler or drawing. Restore
   * the latest full-size frame synchronously, even between camera callbacks. */
  refreshPreview() {
    if (!this.preview || !this.camera || this.camera.video.readyState < 2) return false
    const { video, mirrored } = this.camera
    this.preview(video, mirrored, performance.now())
    return true
  }

  get status() {
    const { width, height, frameRate } = this.camera?.track.getSettings() ?? {}
    return {
      inferenceMs: this.pace.ms,
      live: this.live,
      delegate: this.model?.delegate,
      trial: !!this.rival,
      width,
      height,
      fps: frameRate ?? this.target,
      delivered: this.delivered,
      format: this.camera?.applied ?? 'auto',
    }
  }

  async start(facing: 'user' | 'environment', hands: 1 | 2, format: Format = 'auto') {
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
      const camera = await Promise.race([openCamera(facing, signal, format), cancelled])
      signal.throwIfAborted()
      const { video, track, mirrored } = camera
      this.camera = camera
      this.setRate()
      if (track.readyState === 'ended') throw new Error('相機已中斷，請重新開啟。')
      const frames = new FrameRing(surface)
      const context = new OffscreenCanvas(1, 1).getContext('2d', { alpha: false })
      if (!context) throw new Error('此瀏覽器無法使用手勢追蹤。')
      const thumbnail = context
      const base = new URL(import.meta.env.BASE_URL, document.baseURI).href

      await new Promise<void>((resolve, reject) => {
        let ready = false
        let pending: number | undefined
        let rateStart = performance.now(),
          delivered = 0
        let lastHandAt = -Infinity,
          lastScanAt = -Infinity
        const countPicture = (now: number) => {
          delivered++
          if (now - rateStart < 1000) return
          this.delivered = Math.round((delivered * 1000) / (now - rateStart))
          rateStart = now
          delivered = 0
        }
        let watchdog: number | undefined
        let found = 0
        let trial: Trial | undefined
        let halves: { id: number; cpu?: Reading; gpu?: Reading } | undefined
        // A 'trying' marker surviving a restart may indicate a driver crash.
        const known = recall('delegate')
        if (known === 'trying') remember('delegate', 'CPU')
        let tested = known === 'trying' || known === 'CPU'

        const fail = (reason: unknown) => {
          if (signal.aborted) return
          const error = reason instanceof Error ? reason : new Error(String(reason))
          if (!ready) return reject(error)
          this.stop()
          this.onError(error)
        }
        const send = (model: Model, canvas: HTMLCanvasElement, frameId: number, timeMs: number) => {
          const scale = Math.min(1, 480 / Math.min(canvas.width, canvas.height))
          copyFrame(thumbnail, canvas, Math.round(canvas.width * scale), Math.round(canvas.height * scale))
          const image = thumbnail.canvas.transferToImageBitmap()
          model.sent = performance.now()
          model.worker.postMessage({ type: 'detect', image, frameId, timeMs } satisfies VisionRequest, [
            image,
          ])
        }
        const dispatch = () => {
          const model = this.model
          if (!model?.ready || model.sent) return
          // A live preview already owns the full-resolution video. Snapshot
          // only the newest frame when the worker can actually consume it.
          if (pending !== undefined) {
            const { videoWidth: w, videoHeight: h } = video
            if (!w || !h) return
            const s = this.fullSizePreview && this.preview ? Math.min(1, 480 / Math.min(w, h)) : 1
            copyFrame(frames.write(pending), video, Math.round(w * s), Math.round(h * s))
            pending = undefined
          }
          const frame = frames.take()
          if (!frame) return
          const {
            surface: { canvas },
            frameId,
            timeMs,
          } = frame
          send(model, canvas, frameId, timeMs)
          const { rival } = this
          if (rival?.ready && !rival.sent && found) {
            halves = { id: frameId }
            try {
              send(rival, canvas, frameId, timeMs)
            } catch {
              conclude('CPU')
            }
          }
        }
        const conclude = (verdict?: Delegate) => {
          clearInterval(watchdog)
          // Too few matching frames is inconclusive. Retry on a later visit.
          remember('delegate', verdict ?? known)
          trial = halves = undefined
          const { rival, model } = this
          this.rival = undefined
          if (verdict !== 'GPU') return rival?.worker.terminate()
          model?.worker.terminate()
          this.model = rival
          this.pace.reset()
          // Release the frame that the terminated worker may have been using.
          frames.discard()
          dispatch()
        }
        const challenge = () => {
          tested = true
          remember('delegate', 'trying')
          trial = new Trial()
          const started = performance.now()
          let lastHand = started
          try {
            const rival = (this.rival = launch('GPU'))
            watchdog = window.setInterval(() => {
              const now = performance.now()
              if (found) lastHand = now
              if ((!rival.ready && now - started > 6000) || (rival.sent && now - rival.sent > 2500))
                conclude('CPU')
              else if (now - lastHand > 3000 || now - started > 15000) conclude()
            }, 250)
          } catch {
            conclude('CPU')
          }
        }
        // Without its worker the current frame would block the ring forever.
        const recover = () => {
          remember('delegate', 'CPU')
          this.model?.worker.terminate()
          this.model = undefined
          this.pace.reset()
          frames.discard()
          this.model = launch('CPU')
        }
        const compare = (model: Model, id: number, reading: Reading) => {
          if (!trial || halves?.id !== id) return
          halves[model === this.rival ? 'gpu' : 'cpu'] = reading
          if (!halves.cpu || !halves.gpu) return
          const verdict = trial.add(halves.cpu, halves.gpu)
          halves = undefined
          if (verdict) conclude(verdict)
        }
        const launch = (delegate: Delegate): Model => {
          const worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' })
          const model: Model = { worker, delegate, ready: false, sent: 0 }
          signal.addEventListener('abort', () => worker.terminate(), { once: true })
          const lost = (reason: unknown) => {
            if (signal.aborted) return
            if (model === this.rival) conclude('CPU')
            else if (model !== this.model) return
            else if (delegate === 'GPU') recover()
            else fail(reason)
          }
          worker.onerror = (event) => {
            event.preventDefault()
            lost(new Error(event.message || '手勢追蹤無法啟動。'))
          }
          worker.onmessageerror = () => lost(new Error('無法取得手勢追蹤結果。'))
          worker.onmessage = ({ data }: MessageEvent<VisionReply>) => {
            if (signal.aborted || (model !== this.model && model !== this.rival)) return
            if (data.type === 'error') return lost(new Error(data.reason))
            if (data.type === 'ready') {
              model.ready = true
              if (model === this.rival || ready) return
              ready = true
              resolve()
              capture()
              return
            }
            model.sent = 0
            if (model === this.rival) return compare(model, data.frameId, data)
            const frame = frames.finish(data.frameId)
            if (!frame) return
            this.pace.add(data.inferenceMs, this.target)
            found = data.hands.length ? found + 1 : 0
            if (found) lastHandAt = frame.timeMs
            // Only slow phones need a second opinion, and only once a hand
            // has been in view for a while to compare the results.
            if (!tested && found > (known === 'GPU' ? 6 : 40) && this.pace.ms > 24) challenge()
            // Before the next frame is sent, which starts a new comparison.
            compare(model, data.frameId, data)
            try {
              dispatch()
              if (!this.live) countPicture(performance.now())
              this.onFrame({
                source: frame.surface.canvas,
                mirrored,
                frameId: frame.frameId,
                timeMs: frame.timeMs,
                inferenceMs: data.inferenceMs,
                hands: data.hands,
                live: this.live,
              })
            } catch (error) {
              return fail(error)
            }
          }
          try {
            worker.postMessage({ type: 'init', base, hands, delegate } satisfies VisionRequest)
          } catch (error) {
            worker.terminate()
            throw error
          }
          return model
        }
        const capture = () => {
          try {
            if (!video.videoWidth || !video.videoHeight) return
            const now = performance.now()
            const { model } = this
            if (model?.delegate === 'GPU' && model.sent && now - model.sent > 2500) recover()
            if (this.live) {
              this.preview?.(video, mirrored, now)
              countPicture(now)
              // Search at about 30 Hz while empty. On acquisition and for
              // half a second after loss keep every available sample.
              if (this.target > 50 && now - lastHandAt > 500 && now - lastScanAt < 28) return
            }
            lastScanAt = now
            pending = now
            dispatch()
          } catch (error) {
            fail(error)
          }
        }
        signal.addEventListener(
          'abort',
          () => {
            clearInterval(watchdog)
            if (trial) remember('delegate', known)
            reject(signal.reason)
          },
          { once: true },
        )
        track.addEventListener('ended', () => fail(new Error('相機已中斷，請重新開啟。')), { signal })
        // Display the rear camera while the first visit is still loading the model.
        watchFrames(video, signal, () => {
          if (ready) capture()
          else this.preview?.(video, mirrored, performance.now())
        })
        this.model = launch('CPU')
      })
    } catch (error) {
      this.stop()
      throw error
    }
  }

  stop() {
    this.camera = undefined
    this.controller.abort()
  }
}
