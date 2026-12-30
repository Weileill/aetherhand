interface Shot<T> {
  surface: T
  frameId: number
  timeMs: number
}

/**
 * One slot is on screen, one may be in inference, the third is replaceable.
 * Even when the camera runs faster than inference no FIFO lag can accumulate.
 */
export class FrameRing<T> {
  private readonly slots: Shot<T>[]
  private displayed?: Shot<T>
  private inFlight?: Shot<T>
  private latest?: Shot<T>
  private sequence = 0

  constructor(create: () => T) {
    this.slots = Array.from({ length: 3 }, () => ({ surface: create(), frameId: 0, timeMs: 0 }))
  }

  write(timeMs: number): T {
    const slot = this.latest ?? this.slots.find((s) => s !== this.displayed && s !== this.inFlight)!
    slot.frameId = ++this.sequence
    slot.timeMs = timeMs
    this.latest = slot
    return slot.surface
  }

  take() {
    if (this.inFlight || !this.latest) return
    this.inFlight = this.latest
    this.latest = undefined
    return this.inFlight
  }

  /** The worker was terminated. Keep the current display slot protected. */
  discard() {
    this.inFlight = undefined
  }

  finish(frameId: number) {
    if (this.inFlight?.frameId !== frameId) return
    this.displayed = this.inFlight
    this.inFlight = undefined
    return this.displayed
  }
}

export function surface() {
  const ctx = document.createElement('canvas').getContext('2d', { alpha: false })
  if (!ctx) throw new Error('無法建立相機影格緩衝區。')
  return ctx
}

export function copyFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: HTMLCanvasElement | HTMLVideoElement,
  width: number,
  height: number,
) {
  if (ctx.canvas.width !== width) ctx.canvas.width = width
  if (ctx.canvas.height !== height) ctx.canvas.height = height
  ctx.drawImage(source, 0, 0, width, height)
}
