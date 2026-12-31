import { HandTracker, opened, type Track } from '../hand'
import { coast } from './predict'
import type { Point, RawHand } from '../types'

export interface Finger {
  point: Point | null
  /** Smoothed thumb/index midpoint in CSS pixels for holding objects. */
  grip?: Point
  stale?: boolean
  /** Temporary position for an already held projectile only. */
  prediction?: Point
  pinched: boolean
  action: 'down' | 'up' | 'cancel' | 'menu' | null
  pointing: boolean
  palm?: number
}

const PINCH = 0.25
const RELEASE = 0.4
type Interaction = 'throw' | 'tool' | 'make'

// During a forward flick the fingertips can overlap in projection as the
// thumb rolls past the index. Require a coordinated wrist lift, hand speed
// and a change of finger alignment. Moving an intact pinch is still a drag.
function pushed(history: Track[], hand: Track) {
  for (const prior of history) {
    const dt = (hand.time - prior.time) / 1000
    if (dt < 0.08) break
    const palm = (prior.size + hand.size) * 0.5
    const lift = (prior.grip.y - hand.grip.y) / palm
    const wristLift = (prior.wrist.y - hand.wrist.y) / palm
    if (lift < 0.4 || lift < 2.4 * dt || wristLift < 0.22) continue
    if (prior.thumbOffset > 0.2 && prior.thumbOffset - hand.thumbOffset > 0.15) return true
  }
  return false
}

// A rising pinch can be lost at the peak. Allow a slightly earlier
// release only when both the wrist lift and thumb roll were already real.
function breakingGrip(history: Track[], last: Track, missing: number) {
  if (last.time - history[0].time < 95) return false
  return history.some((s) => {
    const dt = (last.time - s.time) / 1000
    if (dt < 0.08 || dt > 0.23) return false
    const palm = (last.size + s.size) / 2
    const lift = (s.grip.y - last.grip.y) / palm
    const roll = s.thumbOffset - last.thumbOffset
    const wrist = (s.wrist.y - last.wrist.y) / palm
    const closing = s.span - last.span
    if (lift <= Math.max(0.3, 2.1 * dt) || wrist <= 0.12 || s.thumbOffset <= 0.21) return false
    // A smaller roll needs another cue, and gets an extra frame to recover.
    return roll > 0.09 || (missing >= 85 && wrist > 0.18 && closing > 0.045 && roll > 0.055)
  })
}

class UpSwipe {
  private samples: { point: Point; time: number }[] = []
  private peak: number | null = null
  private blockedUntil = -Infinity

  reset(until = -Infinity) {
    this.samples.length = 0
    this.peak = null
    this.blockedUntil = until
  }

  add(point: Point, time: number, size: number, width: number, height: number) {
    const minimum = Math.min(48, Math.min(width, height) * 0.095)
    const travel = Math.max(minimum, Math.min(size * 0.72, height * 0.17))
    if (this.peak !== null) {
      this.peak = Math.min(this.peak, point.y)
      // A single long motion should never toggle the menu twice.
      if (point.y - this.peak < 0.45 * travel) return false
      this.peak = null
    }
    if (time < this.blockedUntil) return false

    while (this.samples.length && time - this.samples[0].time > 340) this.samples.shift()
    this.samples.push({ point, time })
    let length = 0
    let largestStep = 0
    for (let i = this.samples.length - 2; i >= 0; i--) {
      const start = this.samples[i]
      const next = this.samples[i + 1].point
      const dy = start.point.y - next.y
      length += Math.hypot(start.point.x - next.x, dy)
      largestStep = Math.max(largestStep, dy)
      const rise = start.point.y - point.y
      // Reject a single tracking jump followed by the filter settling.
      if (largestStep > 0.84 * rise || time - start.time < 45 || rise < travel) continue
      if (rise < 0.8 * length || Math.abs(start.point.x - point.x) > 0.67 * rise) continue
      this.reset(time + 550)
      this.peak = point.y
      return true
    }
    return false
  }

  interrupt() {
    this.samples.length = 0
    this.peak = null
  }
}

export class GestureEngine {
  private tracker = new HandTracker()
  private swipe = new UpSwipe()
  private owner: number | null = null
  private holding: 'precision' | 'relaxed' | 'throw' | 'make' | null = null
  private releaseSince = Infinity
  private rearmGap = 0
  private lostThrowAt = Infinity
  private nearSince = Infinity
  private nearSamples = 0
  private openAt = -Infinity
  private thrownAt = -Infinity
  private history: Track[] = []

  reset() {
    this.tracker.reset()
    this.swipe.reset()
    this.owner = null
    this.rearmGap = 0
    this.lostThrowAt = Infinity
    this.thrownAt = -Infinity
    this.resetGrip()
  }

  /** The hand was busy with another control. Whatever it does now, such as
   * a closed fist, must not grab. A new and deliberate pinch still can. */
  resume(time: number) {
    this.reset()
    this.rearmGap = 0.66
    this.lostThrowAt = time
  }

  private clearApproach() {
    this.nearSince = Infinity
    this.nearSamples = 0
  }

  private resetGrip() {
    this.releaseSince = Infinity
    this.clearApproach()
    // Losing sight of the follow-through must not clear the release guard.
    this.openAt = -Infinity
    this.holding = null
    this.history.length = 0
  }

  private interact(hand: Track, mode: Interaction): Finger['action'] {
    const { gap, span, time } = hand
    const open = opened(hand)
    if (open) this.openAt = time
    if (gap >= this.rearmGap) this.rearmGap = 0

    if (this.holding === 'make') {
      // Require a sustained open hand. The midpoint jumps sideways during
      // separation, so stop sampling the outline while release is pending.
      if (gap < 0.61 || (span < 0.4 && gap < 0.75)) this.releaseSince = Infinity
      else this.releaseSince = Math.min(time, this.releaseSince)
      if (time - this.releaseSince < 78) return null
      this.releaseSince = Infinity
      return this.release(time, false)
    }
    if (this.holding) {
      while (this.history.length && time - this.history[0].time > 290) this.history.shift()
      const flick = this.holding === 'throw' && pushed(this.history, hand)
      const released = this.holding === 'precision' ? gap >= RELEASE : open || gap >= 0.79
      if (!flick && !released) {
        if (this.holding === 'throw') this.history.push(hand)
        return null
      }
      return this.release(time, flick)
    }

    // Until the thumb returns below the index, a follow-through can look
    // exactly like a second pinch. A deliberate wide opening also rearms it.
    if (this.thrownAt !== -Infinity) {
      if (time - this.thrownAt < 240) return null
      if (!open && (!hand.opposed || hand.thumbOffset < 0.17) && time - this.thrownAt < 1050) return null
      this.thrownAt = -Infinity
    }
    if (mode === 'make') {
      // In a side view, even touching fingers can have an estimated 3D
      // separation of half a palm. Require a sustained, opposed grip then.
      const relaxed = gap > 0.38
      if (
        gap > 0.56 ||
        span > 0.55 ||
        this.rearmGap ||
        (gap > 0.27 && !hand.opposed) ||
        (relaxed && span < 0.14)
      ) {
        this.clearApproach()
        return null
      }
      this.nearSince = Math.min(this.nearSince, time)
      if (++this.nearSamples < 2 || time - this.nearSince < (relaxed ? 75 : 32)) return null
      this.holding = 'make'
      return 'down'
    }
    const throwing = mode === 'throw'
    if (this.rearmGap) {
      // A long tracking loss cancels the old object. The same hand may
      // re-enter already gripping. Require a stable new hold before a new
      // throw, without ever retriggering a tool or menu selection.
      if (!throwing || time - this.lostThrowAt < 270) return null
      if (!hand.opposed || gap > 0.56 || span > 0.55) {
        this.clearApproach()
        return null
      }
      this.nearSince = Math.min(this.nearSince, time)
      this.nearSamples++
      if (time - this.nearSince < 110 || this.nearSamples < 3) return null
      this.rearmGap = 0
    }
    // Tools normally use a precise pinch. Also accept a deliberate narrowing
    // from an open C-shape. A held object may already be between the fingers
    // when a hand first enters the throw scene.
    const near = hand.opposed && gap <= 0.56 && span <= 0.55 && span > 0.14
    if (near && (throwing || time - this.openAt < 750)) {
      this.nearSince = Math.min(this.nearSince, time)
      this.nearSamples++
    } else this.clearApproach()
    const held = time - this.nearSince
    if (gap > PINCH && (held < 75 || (this.nearSamples < 3 && held < 125))) return null
    this.holding = throwing ? 'throw' : gap > PINCH ? 'relaxed' : 'precision'
    if (throwing) this.history.push(hand)
    return 'down'
  }

  private release(time: number, flick: boolean) {
    this.holding = null
    this.clearApproach()
    this.history.length = 0
    this.thrownAt = flick ? time : -Infinity
    this.swipe.reset(time + 260)
    return 'up' as const
  }

  update(
    hands: RawHand[],
    timeMs: number,
    width: number,
    height: number,
    mode: Interaction = 'tool',
  ): Finger {
    const holding = this.holding === 'throw'
    const hand = this.tracker.update(
      hands,
      timeMs,
      width,
      height,
      holding ? 190 : this.holding === 'make' ? 230 : 120,
      holding,
    )
    if (!hand || (this.owner !== null && this.owner !== hand.id)) {
      const action = this.holding ? 'cancel' : null
      if (this.holding) {
        this.lostThrowAt = this.holding === 'throw' ? timeMs : Infinity
        this.rearmGap = this.holding === 'make' ? 0 : this.holding === 'precision' ? RELEASE : 0.66
      }
      // A fully opened hand on re-entry can rearm the next pinch, but a
      // missing sample by itself must not clear the follow-through guard.
      if (hand && opened(hand) && timeMs - this.thrownAt >= 240) this.thrownAt = -Infinity
      this.owner = null
      this.resetGrip()
      this.swipe.interrupt()
      return { point: null, pinched: false, pointing: false, action }
    }
    this.owner = hand.id
    const point = hand.tip
    if (hand.time !== timeMs || hand.confidence < 0.58) {
      this.clearApproach()
      this.releaseSince = Infinity
      this.swipe.interrupt()
      const last = this.history.at(-1)
      const motion =
        mode === 'throw' && this.holding === 'throw' && last
          ? coast(this.history, (s) => s.grip, last.grip, last.size, timeMs)
          : undefined
      const cast =
        motion &&
        last &&
        !hands.length &&
        motion.missing >= 55 &&
        motion.rise > 2 &&
        breakingGrip(this.history, last, motion.missing)
      const action = cast ? this.release(timeMs, true) : null
      return {
        point,
        stale: true,
        prediction: motion?.point,
        grip: hand.grip,
        palm: hand.size,
        pinched: !!this.holding,
        pointing: false,
        action,
      }
    }

    let action = this.interact(hand, mode)
    const pointing = hand.pointing && hand.gap >= RELEASE && !this.holding
    if (!pointing || !hand.upright || hand.gap < 0.62 || this.thrownAt !== -Infinity) this.swipe.interrupt()
    else if (this.swipe.add(point, timeMs, hand.size, width, height)) action = 'menu'
    return {
      point,
      grip: hand.grip,
      palm: hand.size,
      pinched: !!this.holding,
      pointing,
      action,
      stale: this.releaseSince !== Infinity || undefined,
    }
  }
}
