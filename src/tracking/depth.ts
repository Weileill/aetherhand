import { copyFrame } from '../camera/frames'
import type { RawHand } from '../types'

// All maps stay in sensor coordinates, before front-camera reflection and cover crop.
// A zero is a hole (own hand, invalid depth), never a solid at the camera.
export interface DepthMap {
  width: number
  height: number
  distance: Float32Array
  luma: Uint8Array
  time: number
}
export type DepthJob = { base: string } | { image: ImageBitmap; hand?: Float32Array; time: number }

// No queue. Inference runs independently of the 30 Hz hands and the renderer.
export class DepthCamera {
  private worker?: Worker
  private small?: OffscreenCanvasRenderingContext2D
  private guard?: OffscreenCanvasRenderingContext2D
  private busy = false
  private disabled = false
  private latest?: DepthMap
  private next = 0
  private lastCheck = 0
  private longSide = 280
  private fresh = false

  get map() {
    return this.fresh ? this.latest : undefined
  }

  observe(source: HTMLCanvasElement, time: number, hand?: RawHand, aiming = false) {
    if (this.disabled) return
    try {
      const map = this.latest
      if (!map || time - map.time > 1250) this.fresh = false
      else if (time - this.lastCheck >= 100) {
        // Reject an old scan after a pan or cut. Ignore the gripper moving
        // across a small area of an otherwise stable background.
        this.lastCheck = time
        this.guard ??= new OffscreenCanvas(12, 16).getContext('2d', { willReadFrequently: true })!
        this.guard.drawImage(source, 0, 0, 12, 16)
        const data = this.guard.getImageData(0, 0, 12, 16).data
        let changed = 0
        for (let i = 0; i < map.luma.length; i++) if (Math.abs(map.luma[i] - data[i * 4 + 1]) > 32) changed++
        this.fresh = changed < map.luma.length * 0.41
      }
      if (this.busy || time < this.next) return
      if (!this.worker) {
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
          const elapsed = performance.now() - data.time
          if (elapsed > 480) this.longSide = 210
          this.next = Math.max(this.next, performance.now() + Math.min(800, elapsed * 0.65))
          this.latest = data
          this.fresh = false
          this.lastCheck = 0
        }
        this.busy = true
        worker.postMessage({
          base: new URL(import.meta.env.BASE_URL, document.baseURI).href,
        } satisfies DepthJob)
        return
      }
      const scale = this.longSide / Math.max(source.width, source.height)
      // ViT uses 14-pixel patches.
      const size = (n: number) => Math.max(84, 14 * Math.round((n * scale) / 14))
      this.small ??= new OffscreenCanvas(1, 1).getContext('2d', { alpha: false })!
      copyFrame(this.small, source, size(source.width), size(source.height))
      const image = this.small.canvas.transferToImageBitmap()
      this.busy = true
      this.next = time + (aiming ? 420 : hand ? 570 : 900)
      this.worker.postMessage({ image, hand: hand?.image, time } satisfies DepthJob, [image])
    } catch (e) {
      this.fail(e)
    }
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
    this.latest = undefined
    this.busy = this.disabled = this.fresh = false
    this.next = this.lastCheck = 0
    this.longSide = 280
  }
}
