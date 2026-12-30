import type { Quaternion } from 'three'

/** Box in the original sensor image, before display cropping or mirroring. */
export type Detection = {
  x: number
  y: number
  width: number
  height: number
  score: number
  label: string
}

export type ObjectRequest =
  { type: 'init'; base: string } | { type: 'frame'; image: ImageBitmap; timeMs: number }

export type ObjectReply =
  | { type: 'ready' }
  | { type: 'result'; boxes: Detection[]; timeMs: number }
  | { type: 'error'; message: string }

// Match a foreground arm against the landmarks from the exact sensor
// frame used by the detector. A cropped hand is often labelled "person".
export function isGripper(box: Detection, joints?: Float32Array) {
  if (!joints) return false
  let inside = 0,
    left = 1,
    top = 1,
    right = 0,
    bottom = 0
  for (let i = 0; i < joints.length; i += 3) {
    const x = joints[i],
      y = joints[i + 1]
    if (
      x < box.x - 0.025 ||
      x > box.x + box.width + 0.025 ||
      y < box.y - 0.025 ||
      y > box.y + box.height + 0.025
    )
      continue
    inside++
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (inside < 12) return false
  const fills = ((right - left) * (bottom - top)) / (box.width * box.height)
  return fills > 0.34 || (box.label === 'person' && (fills > 0.13 || inside >= 18))
}

const interval = 200
const idle = 1300
const lifetime = 450
const empty: readonly Detection[] = []

/** Optional, lower-rate companion to hand tracking. At most one inference
 * is outstanding. New camera frames never queue behind a slow inference. */
export class ObjectTracker {
  private worker?: Worker
  private preview?: OffscreenCanvasRenderingContext2D
  private loading?: HTMLCanvasElement
  private landmarks?: Float32Array
  private taken?: Quaternion
  private disabled = false
  private busy = false
  private latest = -Infinity
  private submitted = -Infinity
  private frameArrival = 0
  private deadline = 0
  private started = 0
  private elapsed = 0
  private result?: { boxes: Detection[]; timeMs: number; deadline: number; pose?: Quaternion }

  get pose() {
    return this.result?.pose
  }

  get detections(): readonly Detection[] {
    // Use both clocks: the stream may stall, or it may skip forward while a
    // previous detection is still in flight.
    const result = this.result
    if (
      !result ||
      this.latest - result.timeMs >= Math.max(lifetime, this.elapsed * 3.5) ||
      performance.now() >= result.deadline
    ) {
      return empty
    }
    return result.boxes
  }

  observe(source: HTMLCanvasElement, timeMs: number, hand?: Float32Array, pose?: Quaternion): void {
    if (this.disabled || !Number.isFinite(timeMs) || timeMs <= this.latest) return
    if (!source.width || !source.height) return
    this.latest = timeMs
    this.frameArrival = performance.now()
    if (!this.worker || this.loading) {
      // Until the model is ready keep only the latest frame-locked surface.
      this.loading = source
      this.landmarks = hand
      this.taken = pose
      if (!this.worker) this.start()
    } else if (
      !this.busy &&
      timeMs - this.submitted >= Math.max(hand ? interval : idle, this.elapsed * 2.5)
    ) {
      // Nothing can be thrown without a hand. Slow phones also need a pause
      // between runs, as the hand model shares the same processor.
      this.landmarks = hand
      this.taken = pose
      this.send(source)
    }
  }

  private start() {
    try {
      const worker = new Worker(new URL('./objects.worker.ts', import.meta.url), { type: 'module' })
      this.worker = worker
      worker.onerror = (event) => {
        event.preventDefault()
        if (this.worker === worker) this.fail(event.message)
      }
      worker.onmessageerror = () => {
        if (this.worker === worker) this.fail('Invalid object detector response')
      }
      worker.onmessage = ({ data }: MessageEvent<ObjectReply>) => {
        if (this.worker !== worker) return
        if (data.type === 'error') return this.fail(data.message)
        if (data.type === 'ready') {
          const source = this.loading
          this.loading = undefined
          if (source && performance.now() - this.frameArrival < lifetime) this.send(source)
          return
        }
        this.busy = false
        this.elapsed = performance.now() - this.started
        this.result = {
          boxes: data.boxes.filter((box) => !isGripper(box, this.landmarks)),
          timeMs: data.timeMs,
          deadline: this.deadline,
          pose: this.taken,
        }
      }
      const base = new URL(import.meta.env.BASE_URL, document.baseURI).href
      worker.postMessage({ type: 'init', base } satisfies ObjectRequest)
    } catch (error) {
      this.fail(error)
    }
  }

  private send(source: HTMLCanvasElement) {
    try {
      // Keep the aspect ratio. MediaPipe handles the model's square input.
      const ratio = Math.min(1, 512 / Math.max(source.width, source.height))
      const width = Math.round(source.width * ratio)
      const height = Math.round(source.height * ratio)
      this.preview ??= new OffscreenCanvas(width, height).getContext('2d', { alpha: false })!
      const { canvas } = this.preview
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      this.preview.drawImage(source, 0, 0, width, height)
      const image = canvas.transferToImageBitmap()
      this.busy = true
      this.started = performance.now()
      this.submitted = this.latest
      this.deadline = this.frameArrival + Math.max(lifetime, this.elapsed * 3.5)
      this.worker!.postMessage({ type: 'frame', image, timeMs: this.latest } satisfies ObjectRequest, [image])
    } catch (error) {
      this.fail(error)
    }
  }

  private fail(error: unknown) {
    this.stop()
    this.disabled = true
    console.warn('物件辨識未啟用，保留畫面追蹤。', error)
  }

  stop(): void {
    this.worker?.terminate()
    this.worker = undefined
    this.preview = undefined
    this.landmarks = this.taken = undefined
    this.loading = undefined
    this.disabled = this.busy = false
    this.elapsed = 0
    this.latest = this.submitted = -Infinity
    this.result = undefined
  }
}
