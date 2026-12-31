import type { RawHand } from '../types'

export interface Reading {
  inferenceMs: number
  hands: RawHand[]
}
const median = (values: number[]) => values.slice().sort((a, b) => a - b)[values.length >> 1]

function same(a: RawHand[], b: RawHand[]) {
  if (a.length !== b.length) return false
  if (!a.length) return true
  // The palm menu also depends on handedness and the 3D finger joints.
  return a.every(({ image, world, side }, index) => {
    const other = b[index]
    if (side !== other.side || !other.image.every(Number.isFinite)) return false
    let distance = 0,
      metres = 0
    for (let i = 0; i < image.length; i += 3) {
      distance += Math.hypot(image[i] - other.image[i], image[i + 1] - other.image[i + 1])
      metres += Math.hypot(
        world[i] - other.world[i],
        world[i + 1] - other.world[i + 1],
        world[i + 2] - other.world[i + 2],
      )
    }
    const points = image.length / 3
    return distance / points < 0.03 && metres / points < 0.018
  })
}

/** Compares two backends on identical frames. Some phones run the model much
 * faster on the GPU, others are slower or return garbage without an error. */
export class Trial {
  private readonly cpu: number[] = []
  private readonly gpu: number[] = []
  private seen = 0
  private agreed = 0
  private warmup = 6
  add(cpu: Reading, gpu: Reading): 'CPU' | 'GPU' | undefined {
    if (this.warmup) {
      this.warmup--
      return
    }
    if (!Number.isFinite(gpu.inferenceMs) || gpu.inferenceMs <= 0) return 'CPU'
    this.cpu.push(cpu.inferenceMs)
    this.gpu.push(gpu.inferenceMs)
    if (cpu.hands.length) {
      this.seen++
      if (same(cpu.hands, gpu.hands)) this.agreed++
    }
    if (this.cpu.length < 24) return
    if (median(this.gpu) > median(this.cpu) * 0.72) return 'CPU'
    if (this.seen >= 16) return this.agreed / this.seen > 0.85 ? 'GPU' : 'CPU'
    return this.cpu.length > 240 ? 'CPU' : undefined
  }
}

/** Whether to show camera frames without waiting for their hand positions.
 * Waiting keeps objects exactly on the fingers, but a slow phone would turn
 * the whole picture into a slide show. */
export class Pace {
  private skipped = 0
  ms = 0
  live = false
  add(inferenceMs: number, fps = 20) {
    // The first runs include compilation.
    if (this.skipped < 4) {
      this.skipped++
      return
    }
    this.ms = this.ms ? this.ms + (inferenceMs - this.ms) * 0.08 : inferenceMs
    const budget = 1000 / Math.max(20, Math.min(30, fps))
    this.live = this.ms > budget * (this.live ? 0.72 : 1)
  }
  reset() {
    this.skipped = this.ms = 0
  }
}
