import type { Quaternion } from 'three'
import { copyFrame } from '../camera/frames'
import { Turn } from '../game/space'
import type { RawHand } from '../types'
import type { Sight } from './anchors'

// All maps stay in sensor coordinates, before front-camera reflection and cover crop.
// A zero is a hole (own hand, invalid depth), never a solid at the camera.
export interface DepthMap {
  width: number
  height: number
  distance: Float32Array
  luma: Uint8Array
  time: number
  /** Where a point of the current frame lies in this older map. */
  warp?: Turn
}
export type DepthJob =
  { base: string } | { image: ImageBitmap; hand?: Float32Array; metres?: number; time: number }

export interface View {
  hand?: RawHand
  /** Measured distance of that hand, which fixes the scale of the map. */
  metres?: number
  aiming?: boolean
  sight?: Sight
}

const sizes = [280, 224, 168]

// Fast scans have time to refresh when a hand crosses the picture. Only
// an almost unchanged view can use a delayed scan beyond the usual limit.
export function matchesScene(luma: Uint8Array, pixels: Uint8ClampedArray, delayed: boolean) {
  let changed = 0,
    difference = 0
  for (let i = 0; i < luma.length; i++) {
    const d = Math.abs(luma[i] - pixels[i * 4 + 1])
    if (d > 32) changed++
    difference += d
  }
  return delayed
    ? changed <= 0.025 * luma.length && difference < 7 * luma.length
    : changed < 0.41 * luma.length
}

// No queue. Depth runs independently of hand detection and the renderer.
export class DepthCamera {
  private worker?: Worker
  private small?: OffscreenCanvasRenderingContext2D
  private guard?: OffscreenCanvasRenderingContext2D
  private busy = false
  private disabled = false
  private latest?: DepthMap
  private taken?: Quaternion
  /** Camera rotation when the latest map was photographed. */
  pose?: Quaternion
  private sent = -Infinity
  private rest = 0
  private lastCheck = 0
  private size = 0
  private fresh = false
  elapsed = 0

  get map() {
    return this.fresh ? this.latest : undefined
  }

  /** Match the displayed frame, even if hand inference is several frames behind. */
  align(source: HTMLCanvasElement | HTMLVideoElement, time: number, sight?: Sight) {
    if (!this.latest) return
    try {
      this.inspect(source, time, sight)
    } catch (e) {
      this.fail(e)
    }
  }

  private inspect(source: HTMLCanvasElement | HTMLVideoElement, time: number, sight?: Sight) {
    const map = this.latest
    if (!map) return
    if (sight && this.pose) {
      // The measured rotation moves the old map into the new picture.
      map.warp = new Turn(sight.pose, this.pose, sight.sensor)
      this.fresh = time - map.time < 4000 && sight.pose.angleTo(this.pose) < 0.6
      return
    }
    map.warp = undefined
    const age = time - map.time
    if (age > 6500) this.fresh = false
    else if (time - this.lastCheck >= 100) {
      // Reject an old scan after a pan or cut. Ignore the gripper moving
      // across a small area of an otherwise stable background.
      this.lastCheck = time
      this.guard ??= new OffscreenCanvas(12, 16).getContext('2d', { willReadFrequently: true })!
      this.guard.drawImage(source, 0, 0, 12, 16)
      const data = this.guard.getImageData(0, 0, 12, 16).data
      const delayed = age > Math.max(1250, Math.min(3200, this.elapsed * 2.4 + 500))
      this.fresh = matchesScene(map.luma, data, delayed)
    }
  }

  observe(source: HTMLCanvasElement, time: number, { hand, metres, aiming, sight }: View = {}) {
    if (this.disabled) return
    try {
      // Nobody is about to throw without a hand in view. Keep one map warm.
      const interval = aiming ? 420 : hand ? 570 : 3000
      if (this.busy || time < Math.max(this.rest, this.sent + interval)) return
      if (!this.worker) return this.open()
      const scale = sizes[this.size] / Math.max(source.width, source.height)
      // ViT uses 14-pixel patches.
      const size = (n: number) => Math.max(84, 14 * Math.round((n * scale) / 14))
      this.small ??= new OffscreenCanvas(1, 1).getContext('2d', { alpha: false })!
      copyFrame(this.small, source, size(source.width), size(source.height))
      const image = this.small.canvas.transferToImageBitmap()
      this.busy = true
      this.sent = time
      this.taken = sight?.pose
      this.worker.postMessage({ image, hand: hand?.image, metres, time } satisfies DepthJob, [image])
    } catch (e) {
      this.fail(e)
    }
  }
  private open() {
    const worker = (this.worker = new Worker(new URL('./depth.worker.ts', import.meta.url), {
      type: 'module',
    }))
    worker.onerror = (e) => {
      e.preventDefault()
      if (worker === this.worker) this.fail(e.message)
    }
    worker.onmessageerror = () => {
      if (worker === this.worker) this.fail('Invalid depth response')
    }
    worker.onmessage = ({ data }: MessageEvent<DepthMap | 'ready' | { error: string }>) => {
      if (worker !== this.worker) return
      this.busy = false
      if (data === 'ready') return
      if ('error' in data) return this.fail(data.error)
      this.elapsed = performance.now() - data.time
      if (this.elapsed > (this.size ? 700 : 480) && this.size < sizes.length - 1) this.size++
      // Leave the core idle at least as long as it worked. Phones throttle.
      this.rest = performance.now() + Math.min(2400, this.elapsed * 1.1)
      this.latest = data
      this.pose = this.taken
      this.fresh = false
      this.lastCheck = 0
    }
    this.busy = true
    worker.postMessage({
      base: new URL(import.meta.env.BASE_URL, document.baseURI).href,
    } satisfies DepthJob)
  }
  private fail(e: unknown) {
    this.stop()
    this.disabled = true
    console.warn('深度估算暫時無法使用，改以物件尺寸與畫面追蹤估算。', e)
  }
  stop() {
    this.worker?.terminate()
    this.worker = undefined
    this.guard = this.small = undefined
    this.latest = this.pose = this.taken = undefined
    this.busy = this.disabled = this.fresh = false
    this.sent = -Infinity
    this.rest = this.lastCheck = this.size = this.elapsed = 0
  }
}
