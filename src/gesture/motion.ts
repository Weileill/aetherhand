import { distance, type Hand } from '../hand'
import type { Point } from '../types'

interface Sample {
  hand: Hand
  time: number
}

export class Motion {
  private history: Sample[] = []
  private anchor?: Point
  private poseSince = 0
  private stillSince = 0
  heldMs = 0
  stillMs = 0

  reset() {
    this.history.length = 0
    this.anchor = undefined
  }

  add(hand: Hand, time: number) {
    const last = this.history[this.history.length - 1]?.hand
    if (hand.pose !== last?.pose || (hand.pose === 'open' && hand.facing !== last?.facing)) {
      this.poseSince = time
      this.anchor = undefined
    }
    if (!this.anchor || distance(hand.center, this.anchor) > hand.size * 0.29) {
      this.stillSince = time
      this.anchor = hand.center
    }
    this.heldMs = time - this.poseSince
    this.stillMs = time - this.stillSince
    while (this.history.length && time - this.history[0].time > 340) this.history.shift()
    this.history.push({ hand, time })
  }

  pushed() {
    const current = this.history[this.history.length - 1]
    const width = distance(current.hand.points[5], current.hand.points[17])
    return (
      current.hand.pose === 'open' &&
      this.history.some(
        ({ time, hand }) =>
          current.time - time >= 65 &&
          current.hand.size > hand.size * 1.19 &&
          width > distance(hand.points[5], hand.points[17]) * 1.08 &&
          distance(hand.center, current.hand.center) < hand.size * 1.6,
      )
    )
  }

  swipe(minSpeed: number) {
    const { time, hand } = this.history[this.history.length - 1]
    let path = 0
    let best
    for (let i = this.history.length - 2; i >= 0; i--) {
      const sample = this.history[i]
      const dt = time - sample.time
      if (dt > 170 || sample.hand.pose !== hand.pose) break
      const from = sample.hand.center,
        to = hand.center
      path += distance(from, this.history[i + 1].hand.center)
      const displacement = distance(from, to)
      const speed = displacement / ((hand.size * dt) / 1000)
      if (dt < 45 || displacement < 0.63 * hand.size || displacement < path * 0.86 || speed < minSpeed)
        continue
      const x = (to.x - from.x) / displacement,
        y = (to.y - from.y) / displacement
      best = { from, to, x, y, power: Math.min(1, speed / 14) }
    }
    return best
  }
}
