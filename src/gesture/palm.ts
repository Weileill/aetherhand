import type { Point, RawHand } from '../types'

/** Slots of the wheel, clockwise from the top. */
export const SLOTS = 8

interface Pose extends Point {
  /** Length of the palm on screen, in CSS pixels. */
  size: number
  /** -1: the palm faces the lens, 1: the back of the hand does. */
  facing: number
  pitch: number
  /** Extension of each finger: about 1 if straight, below 0.2 in a fist. */
  fingers: number[]
  /** Fan of the fingertips relative to the width of the knuckles. */
  fan: number
  thumb: number
  gap: number
}

function measure(hand: RawHand, width: number, height: number): Pose | undefined {
  const { image: q, world: p } = hand
  if (hand.confidence < 0.58 || !q.every(Number.isFinite) || !p.every(Number.isFinite)) return
  const distance = (i: number, j: number) =>
    Math.hypot(p[3 * i] - p[3 * j], p[3 * i + 1] - p[3 * j + 1], p[3 * i + 2] - p[3 * j + 2])
  const palm = distance(0, 9),
    knuckles = distance(5, 17)
  if (palm < 1e-5 || knuckles < 1e-5) return
  const axis = (i: number, k: number) => p[i * 3 + k] - p[k]
  const cross = (i: number, j: number) => axis(5, i) * axis(17, j) - axis(5, j) * axis(17, i)
  const ny = cross(2, 0),
    nz = cross(0, 1)
  const norm = Math.hypot(cross(1, 2), ny, nz) * (hand.side === 'left' ? -1 : 1)
  if (Math.abs(norm) < 1e-9) return
  const x = (i: number) => q[3 * i] * width,
    y = (i: number) => q[3 * i + 1] * height
  const size = Math.max(Math.hypot(x(0) - x(9), y(0) - y(9)), 1.17 * Math.hypot(x(5) - x(17), y(5) - y(17)))
  if (!(size > 0)) return
  // The wrist and the knuckles hardly move when the fingers close.
  const center = (get: (i: number) => number) => 0.3 * get(0) + 0.175 * (get(5) + get(9) + get(13) + get(17))
  return {
    x: center(x),
    y: center(y),
    size,
    facing: nz / norm,
    pitch: ny / norm,
    fingers: [5, 9, 13, 17].map((i) => (distance(0, i + 3) - distance(0, i)) / palm),
    fan: distance(8, 20) / knuckles,
    thumb: distance(4, 5) / palm,
    gap: distance(4, 8) / palm,
  }
}

// Five spread fingers and a palm turned to the lens. Pinching, pointing and
// scooping all fold or join some of the fingers, and a hand that has just
// thrown something shows its back.
function spread(p: Pose, open: boolean) {
  const slack = open ? 1 : 0
  return (
    p.facing < -0.72 + 0.17 * slack &&
    Math.abs(p.pitch) < 0.5 + 0.12 * slack &&
    p.fan > 1.6 - 0.22 * slack &&
    p.thumb > 0.5 - 0.1 * slack &&
    p.gap > 0.72 - 0.1 * slack &&
    p.fingers.every((f) => f > 0.62 - 0.1 * slack)
  )
}

const DWELL = 400
const APPEAR = 110
const DROPOUT = 140
// Still allow a continuous stream on phones running the hand model at 5–7 Hz.
const FRAME_GAP = 220
const REACH = 0.4
const sector = (Math.PI * 2) / SLOTS

export interface PalmState {
  phase: 'idle' | 'charging' | 'open'
  /** Center of the palm when the menu appeared. */
  origin: Point
  size: number
  progress: number
  /** Displacement of the palm from the origin, in palm lengths. */
  offset: Point
  slot: number | null
  event?: 'open' | 'move' | 'cancel' | 'select'
}
const idle: PalmState = {
  phase: 'idle',
  origin: { x: 0, y: 0 },
  size: 0,
  progress: 0,
  offset: { x: 0, y: 0 },
  slot: null,
}

/** Hold up an open, spread palm to call the menu, lean the hand towards an
 * item, then make a fist. All decisions are hand-relative. */
export class PalmMenu {
  private state: PalmState = idle
  private since = 0
  private seen = -Infinity
  private side?: RawHand['side']
  /** After closing, the hand first has to do something else. */
  private spent = false
  private changed = Infinity
  private folded = Infinity
  private turned = Infinity
  private locked = false
  private history: { time: number; slot: number | null }[] = []

  reset() {
    this.state = idle
    this.seen = -Infinity
    this.spent = false
    this.changed = Infinity
  }
  /** Closed by touch while the palm is still up. */
  dismiss() {
    if (this.busy) this.close('cancel')
  }
  get open() {
    return this.state.phase === 'open'
  }
  /** The hand is about to open the menu, or holds it open. */
  get busy() {
    return this.state.phase !== 'idle'
  }
  private close(event: 'select' | 'cancel') {
    const last = { ...this.state, event }
    this.state = idle
    this.spent = true
    this.changed = Infinity
    return last
  }

  update(
    hand: RawHand | undefined,
    time: number,
    width: number,
    height: number,
    allowed: boolean,
  ): PalmState {
    if (!allowed && !this.busy && !this.spent) return idle
    const pose = hand && measure(hand, width, height)
    if (this.open) return this.steer(hand?.side === this.side ? pose : undefined, time)
    if (this.spent) {
      // The fist that confirmed a choice opens again. That is no request.
      const fist = pose && pose.fingers[0] < 0.45 && pose.fingers[3] < 0.45
      const other = !pose || (!fist && !spread(pose, true))
      this.changed = other ? Math.min(this.changed, time) : Infinity
      if (time - this.changed >= 380) this.spent = false
      return idle
    }
    // A new hand or a back-facing observation breaks the dwell. Only bridge
    // brief tracking gaps, never a whole pause in camera delivery.
    if (time - this.seen > FRAME_GAP || (pose && (hand?.side !== this.side || pose.facing > 0)))
      this.state = idle
    const steady = this.state.phase === 'charging'
    const inside = pose && pose.x > 0 && pose.y > 0 && pose.x < width && pose.y < height
    const ready = allowed && inside && hand!.confidence > 0.75 && spread(pose, steady)
    if (!ready) {
      if (!allowed || time - this.seen > DROPOUT) this.state = idle
      return this.state
    }
    this.seen = time
    const { origin, size } = this.state
    // A hand that is passing by does not mean the menu.
    if (!steady || Math.hypot(pose.x - origin.x, pose.y - origin.y) > size * 0.36) {
      this.since = time
      this.side = hand!.side
      this.state = { ...idle, phase: 'charging', origin: { x: pose.x, y: pose.y }, size: pose.size }
      return this.state
    }
    const held = time - this.since
    this.state = { ...this.state, progress: Math.max(0, (held - APPEAR) / (DWELL - APPEAR)) }
    if (held < DWELL) return this.state
    this.folded = this.turned = Infinity
    this.locked = false
    this.history = []
    this.state = {
      ...idle,
      phase: 'open',
      progress: 1,
      origin: { x: pose.x, y: pose.y },
      size: pose.size,
      event: 'open',
    }
    return this.state
  }

  private pick({ x, y }: Point, current: number | null) {
    const radius = Math.hypot(x, y)
    if (radius < (current === null ? REACH : REACH * 0.7)) return null
    const angle = Math.atan2(x, -y)
    if (current !== null) {
      const off = Math.abs(Math.atan2(Math.sin(angle - current * sector), Math.cos(angle - current * sector)))
      if (off < sector * 0.66) return current
    }
    return (Math.round(angle / sector) + SLOTS) % SLOTS
  }

  private steer(p: Pose | undefined, time: number): PalmState {
    const { event: _, ...previous } = this.state
    this.state = previous
    const gap = time - this.seen
    if (gap > 700) return this.close('cancel')
    if (!p || gap > FRAME_GAP) this.folded = this.turned = Infinity
    if (!p) return this.state
    const dt = Math.min(100, gap)
    this.seen = time
    if (p.facing > 0) {
      this.folded = Infinity
      this.turned = Math.min(this.turned, time)
      return time - this.turned > 260 ? this.close('cancel') : this.state
    }
    this.turned = Infinity
    const { origin, size, offset } = previous
    const k = 1 - Math.exp(-dt / 45)
    const next = {
      x: offset.x + k * ((p.x - origin.x) / size - offset.x),
      y: offset.y + k * ((p.y - origin.y) / size - offset.y),
    }
    const extension = p.fingers.reduce((sum, f) => sum + f, 0) / 4
    // Closing the hand pulls it aside. Return to what was highlighted just
    // before the fingers began to move, and hold on to it.
    const closing = extension < 0.56 || p.gap < 0.45
    let slot = previous.slot
    if (closing && !this.locked) {
      this.locked = true
      if (slot !== null) slot = this.history.find((h) => time - h.time <= 130)?.slot ?? slot
    } else if (!closing) {
      this.locked = false
      slot = this.pick(next, slot)
      this.history.push({ time, slot })
      while (time - this.history[0].time > 260) this.history.shift()
    }
    // An extended index with three curled fingers is pointing, not a fist.
    const fist = p.fingers.every((f) => f < 0.3)
    const pinch = p.gap < 0.27 && p.fingers.slice(1).every((f) => f > 0.5)
    this.folded = fist || pinch ? Math.min(this.folded, time) : Infinity
    this.state = { ...previous, offset: next, slot, event: slot !== previous.slot ? 'move' : undefined }
    if (time - this.folded >= 50) return this.close(slot === null ? 'cancel' : 'select')
    return this.state
  }
}
