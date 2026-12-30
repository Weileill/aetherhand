import { HandTracker } from '../hand'
import type { Point, RawHand } from '../types'

export interface Finger {
  point: Point | null
  pinched: boolean
  action: 'down' | 'up' | 'cancel' | 'menu' | null
  pointing: boolean
  palm?: number
}

const PINCH = 0.25
const RELEASE = 0.4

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
  private pinched = false
  private waitForOpen = false

  reset() {
    this.tracker.reset()
    this.swipe.reset()
    this.owner = null
    this.pinched = this.waitForOpen = false
  }

  update(hands: RawHand[], timeMs: number, width: number, height: number): Finger {
    const hand = this.tracker.update(hands, timeMs, width, height)
    if (!hand || (this.owner !== null && this.owner !== hand.id)) {
      const action = this.owner === null ? null : 'cancel'
      if (this.pinched) this.waitForOpen = true
      this.owner = null
      this.pinched = false
      this.swipe.interrupt()
      return { point: null, pinched: false, pointing: false, action }
    }
    this.owner = hand.id
    const point = hand.tip
    if (hand.time !== timeMs) {
      this.swipe.interrupt()
      return { point, palm: hand.size, pinched: this.pinched, pointing: false, action: null }
    }

    let action: Finger['action'] = null
    if (hand.gap >= RELEASE) {
      this.waitForOpen = false
      if (this.pinched) {
        this.pinched = false
        action = 'up'
        // Opening a pinch quickly straightens the index finger upwards.
        // Start a fresh stroke only after this release motion has ended.
        this.swipe.reset(timeMs + 260)
      }
    } else if (!this.pinched && !this.waitForOpen && hand.gap <= PINCH) {
      this.pinched = true
      action = 'down'
    }

    const pointing = hand.pointing && hand.gap >= RELEASE && !this.pinched
    if (!pointing) this.swipe.interrupt()
    else if (this.swipe.add(point, timeMs, hand.size, width, height)) action = 'menu'
    return { point, palm: hand.size, pinched: this.pinched, pointing, action }
  }
}
