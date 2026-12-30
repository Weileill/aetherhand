/** Inverse distance (1/m) = gain * network output + shift. */
export interface Fit {
  gain: number
  shift: number
}
/** Known distance of the holding hand and the network output on it. */
export interface Ruler {
  raw: number
  metres: number
}

// Farther than any throw. Leaves room for the network's error near zero.
const HORIZON = 0.05

/** The network returns inverse depth in an arbitrary unit. Its zero lies
 * close to infinity, so that one known distance fixes the unit. */
export function fromHand({ raw, metres }: Ruler): Fit | undefined {
  if (!(raw > 0.05) || !(metres > 0.1)) return
  return { gain: (1 / metres - HORIZON) / raw, shift: HORIZON }
}
/** Without a hand in view assume that the nearest surface is within reach. */
export function fromScene(near: number): Fit | undefined {
  if (!(near > 0.05)) return
  return { gain: (0.85 - HORIZON) / near, shift: HORIZON }
}

/** Least squares over the pixels that did not change since the last map.
 * Aligning successive maps keeps a wall in place when a near object enters. */
export class Overlap {
  private n = 0
  private x = 0
  private y = 0
  private xx = 0
  private xy = 0
  add(raw: number, inverse: number) {
    this.n++
    this.x += raw
    this.y += inverse
    this.xx += raw * raw
    this.xy += raw * inverse
  }
  fit(minimum: number): Fit | undefined {
    const { n } = this
    if (n < minimum) return
    const variance = this.xx - (this.x * this.x) / n
    if (variance / n < 0.004) return
    const gain = (this.xy - (this.x * this.y) / n) / variance
    const shift = (this.y - gain * this.x) / n
    return gain > 0 ? { gain, shift } : undefined
  }
}

/** Combine both cues. The overlap keeps the scale steady between frames and
 * the hand slowly removes the drift that would otherwise accumulate. */
export class Calibration {
  private fit?: Fit
  private metric = false
  next(near: number, overlap?: Fit, ruler?: Ruler): Fit | undefined {
    const known = ruler && fromHand(ruler)
    if (known && !this.metric) {
      this.metric = true
      return (this.fit = known)
    }
    const fit = overlap ?? this.fit ?? fromScene(near)
    if (!fit) return
    let { gain, shift } = fit
    if (known) {
      const error = 1 / ruler!.metres / (gain * ruler!.raw + shift)
      const pull = Math.max(0.5, Math.min(2, error)) ** 0.25
      gain *= pull
      shift *= pull
      // Settle on the shape that a known zero implies.
      shift += (HORIZON - shift) * 0.1
    }
    return (this.fit = { gain, shift })
  }
}

export function metres(raw: number, { gain, shift }: Fit) {
  return Math.max(0.12, Math.min(12, 1 / Math.max(0.01, gain * raw + shift)))
}
