import { HandTracker, distance, type Hand, type Pose } from '../hand'
import { spells } from '../spell'
import type { Point, RawHand, Spell } from '../types'
import { Motion } from './motion'
import { fitCircle, recognizeRune, type Circle } from './stroke'

export type GestureEvent =
  | { type: 'cut'; from: Point; to: Point; power: number }
  | {
      type: 'release'
      spell: 'orb' | 'sigil'
      mode: 'push' | 'crush'
      center: Point
      power: number
      layers: number
      radius: number
    }
  | { type: 'menu' | 'confirm' | 'close' | 'record' | 'clear' }

export interface GestureState {
  pose: Pose
  points: Point[]
  center: Point
  palmSize: number
  active: Spell | null
  power: number
  stroke: Point[]
  layers: number
  radius: number
  events: GestureEvent[]
}

export class GestureEngine {
  private tracker = new HandTracker()
  private motion = new Motion()
  private id = 0
  private lastSeen = -Infinity
  private menu = false
  private closing = false
  private bladeArmed = false
  private pinchedAt = Infinity
  private confirmed = false
  private recorded = false
  private lastThumb = -Infinity
  private lastFist = -Infinity
  private cooldown = -Infinity
  private nextShield = -Infinity
  private nextBurst = -Infinity
  private active: Spell | null = null
  private startedAt = 0
  private sustainedAt = 0
  private stroke: Point[] = []
  private lastStroke = -Infinity
  private circle: Circle | null = null
  private layers = 0

  reset() {
    this.tracker.reset()
    this.stop()
    this.id = 0
    this.recorded = this.menu = this.closing = false
    this.cooldown = this.lastSeen = this.lastThumb = this.nextShield = this.nextBurst = -Infinity
  }

  private stop(until = -Infinity) {
    this.motion.reset()
    this.active = null
    this.circle = null
    this.stroke = []
    this.layers = 0
    this.lastFist = this.lastStroke = -Infinity
    this.confirmed = this.bladeArmed = false
    this.pinchedAt = Infinity
    this.cooldown = Math.max(this.cooldown, until)
  }

  private power(time: number) {
    if (this.active === 'orb') return Math.min(1, 0.2 + ((time - this.startedAt) * 0.8) / spells.orb.chargeMs)
    if (this.active === 'sigil') return this.layers / spells.sigil.maxLayers
    return this.active ? 1 : 0
  }

  update(hands: RawHand[], timeMs: number, width: number, height: number, menuOpen: boolean): GestureState {
    const hand = this.tracker.update(hands, timeMs, width, height)
    const events: GestureEvent[] = []
    if (menuOpen !== this.menu) {
      this.stop()
      this.menu = menuOpen
      this.closing = false
    }
    if (hand && !hand.predicted) {
      if (this.id !== hand.id) {
        if (this.circle) this.motion.reset()
        else this.stop()
        this.id = hand.id
      }
      this.lastSeen = timeMs
      this.motion.add(hand, timeMs)
      if (menuOpen) this.updateMenu(hand, timeMs, events)
      else if (timeMs >= this.cooldown) this.cast(hand, timeMs, events)
    } else if (!hand && this.lastSeen !== -Infinity) {
      if (timeMs - this.lastSeen >= 1500) {
        this.reset()
        events.push({ type: 'clear' })
      } else if (!this.circle) {
        this.stop()
      }
    }

    return {
      pose: hand?.pose ?? 'none',
      points: hand?.points ?? [],
      center: this.circle?.center ?? hand?.center ?? { x: width / 2, y: height / 2 },
      palmSize: hand?.size ?? 0,
      active: this.active,
      power: this.power(timeMs),
      stroke: this.stroke,
      layers: this.layers,
      radius: this.circle?.radius ?? 0,
      events,
    }
  }

  private updateMenu(hand: Hand, time: number, events: GestureEvent[]) {
    if (this.closing) return
    if (hand.pinch && hand.pose !== 'fist') {
      this.pinchedAt = Math.min(time, this.pinchedAt)
      if (!this.confirmed && time - this.pinchedAt >= 55) {
        this.confirmed = true
        events.push({ type: 'confirm' })
      }
    } else {
      this.confirmed = false
      this.pinchedAt = Infinity
    }
    if (hand.pose === 'open' || hand.pose === 'chop') {
      const swipe = this.motion.swipe(4)
      if (swipe && Math.abs(swipe.x) > 0.75) {
        events.push({ type: 'close' })
        this.closing = true
        this.stop(time + spells.menu.cooldownMs)
      }
    }
  }

  private begin(spell: Spell, time: number) {
    this.active = spell
    this.startedAt = this.sustainedAt = time
    this.lastFist = -Infinity
    this.stroke = []
  }

  private cast(hand: Hand, time: number, events: GestureEvent[]) {
    const { pose, center, size } = hand
    const { heldMs, stillMs } = this.motion
    if (time - this.lastThumb > 300) this.recorded = false
    if (pose === spells.record.pose) this.lastThumb = time
    if (pose !== spells.menu.pose) this.bladeArmed = false
    else if (stillMs >= spells.menu.holdMs) this.bladeArmed = true

    if (this.active === 'orb' || this.active === 'sigil') {
      const crush = this.active === 'orb' && pose === 'fist' && time - this.sustainedAt <= 200
      if (crush || this.motion.pushed()) {
        events.push({
          type: 'release',
          spell: this.active,
          mode: crush ? 'crush' : 'push',
          center: this.circle?.center ?? center,
          power: this.power(time),
          layers: this.layers,
          radius: this.circle?.radius ?? size,
        })
        this.stop(time + spells[this.active].cooldownMs)
        return
      }
      if (this.circle) {
        this.draw(hand, time)
        return
      }
      if (pose === spells.orb.pose) this.sustainedAt = time
      if (time - this.sustainedAt <= 360) return
      this.active = null
    }

    if (pose === 'fist' && heldMs >= spells.lightning.holdMs) this.lastFist = time
    if (this.active) {
      if (pose === 'open' && (this.active === 'lightning' || hand.facing)) this.sustainedAt = time
      if (time - this.sustainedAt <= 110 && pose !== 'chop') return
      // Only cool down the spell that ended. A closing hand may already
      // be arming a burst, or a shield may be turning into a cut.
      if (this.active === 'lightning') this.nextBurst = time + spells.lightning.cooldownMs
      else this.nextShield = time + spells.shield.cooldownMs
      this.active = null
    }

    if (
      pose === spells.lightning.pose &&
      time >= this.nextBurst &&
      time - this.lastFist <= spells.lightning.windowMs
    ) {
      this.begin('lightning', time)
    } else if (
      pose === spells.shield.pose &&
      time >= this.nextShield &&
      hand.facing &&
      stillMs >= spells.shield.holdMs
    ) {
      this.begin('shield', time)
    } else if (pose === spells.orb.pose && heldMs >= spells.orb.holdMs) {
      this.begin('orb', time)
    } else if (pose === spells.record.pose && stillMs >= spells.record.holdMs && !this.recorded) {
      this.recorded = true
      events.push({ type: 'record' })
    } else if (this.bladeArmed) {
      const swipe = this.motion.swipe(spells.menu.minSpeed)
      if (swipe && swipe.y > 0.77) {
        events.push({ type: 'menu' })
        this.stop(time + spells.menu.cooldownMs)
      }
    } else if (pose === spells.cut.pose) {
      const swipe = this.motion.swipe(spells.cut.minSpeed)
      if (swipe) {
        // Require lateral motion relative to the middle finger.
        const m = hand.points[9],
          t = hand.points[12]
        const across = (t.x - m.x) * swipe.y - (t.y - m.y) * swipe.x
        if (Math.abs(across) > 0.5 * distance(m, t)) {
          events.push({ type: 'cut', from: swipe.from, to: swipe.to, power: swipe.power })
          this.stop(time + spells.cut.cooldownMs)
        }
      }
    } else {
      this.draw(hand, time)
    }
  }

  private draw(hand: Hand, time: number) {
    if (this.circle && (this.layers >= spells.sigil.maxLayers || time - this.startedAt < 200)) return
    const point = hand.points[8]
    const last = this.stroke[this.stroke.length - 1]
    const pause = time - this.lastStroke
    // Do not restart the dwell timer as the filtered tip settles.
    const threshold = this.circle && pause > 85 ? 0.1 : 0.055
    const moving = hand.pose === spells.sigil.pose && (!last || distance(point, last) > hand.size * threshold)
    if (this.circle && last && pause > 220) {
      if (recognizeRune(this.stroke, this.circle.radius)) this.layers++
      this.stroke = []
      return
    }
    if (!this.circle && pause > 350) this.stroke = []
    if (!moving) return
    if (this.circle && distance(point, this.circle.center) > this.circle.radius * 1.13) {
      this.stroke = []
      return
    }
    this.lastStroke = time
    this.stroke.push(point)
    if (this.stroke.length > 160) this.stroke.shift()
    if (!this.circle) {
      this.circle = fitCircle(this.stroke, hand.size)
      if (this.circle) {
        this.begin('sigil', time)
        this.layers = 1
      }
    }
  }
}
