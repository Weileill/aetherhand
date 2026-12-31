const lowest = 3
const frames = 30

/** Picks a rendering cost from the time between frames. Resolution is only
 * reduced while that helps: a phone in low power mode is capped at 30 fps
 * and a busy processor will not speed up from drawing fewer pixels. */
export class Quality {
  private count = 0
  private sum = 0
  private worst = [0, 0, 0]
  private settling = 0
  private slow = 0
  private smooth = 0
  private patience = 10
  private hold = 0
  private raised = false
  private gaps = 0
  private origin?: { level: number; pace: number }
  /** Mean milliseconds per frame in the last window, without outliers. */
  pace = 0
  constructor(public level = 0) {
    this.level = Math.max(0, Math.min(lowest, Math.round(level) || 0))
  }

  private clear() {
    this.count = this.sum = 0
    this.worst.fill(0)
  }
  private change(level: number) {
    this.level = level
    // Reallocating the drawing buffer is slow by itself.
    this.settling = 8
    this.slow = this.smooth = 0
    return true
  }

  /** Returns true if the level changed. */
  sample(dt: number) {
    // One long gap is a hidden tab or a model starting up. Several in a row
    // are a phone that cannot keep up at all.
    if (dt >= 100) {
      if (++this.gaps >= 3 && this.level < lowest) {
        this.clear()
        this.gaps = 0
        return this.change(this.level + 1)
      }
      if (dt > 250) {
        this.clear()
        return false
      }
    } else this.gaps = 0
    if (this.settling) {
      this.settling--
      return false
    }
    this.sum += dt
    // A few hitches from an impact or a model starting up say nothing
    // about the steady cost of a frame.
    const least = this.worst.indexOf(Math.min(...this.worst))
    this.worst[least] = Math.max(this.worst[least], dt)
    if (++this.count < frames) return false
    this.pace = (this.sum - this.worst[0] - this.worst[1] - this.worst[2]) / (frames - 3)
    this.clear()
    if (this.hold) this.hold--

    if (this.pace > 23) {
      this.smooth = 0
      this.slow++
      if (this.hold || (this.slow < 2 && this.pace < 30 && !this.raised)) return false
      if (this.raised) this.patience = Math.min(80, this.patience * 2)
      this.raised = false
      this.origin ??= { level: this.level, pace: this.pace }
      if (this.level < lowest) return this.change(this.level + 1)
      const { level, pace } = this.origin
      this.origin = undefined
      this.hold = 40
      return this.pace > pace * 0.88 && level !== this.level && this.change(level)
    }
    this.slow = 0
    this.origin = undefined
    this.raised = false
    if (this.pace > 18.5 || !this.level) this.smooth = 0
    else if (++this.smooth >= this.patience) {
      this.raised = true
      return this.change(this.level - 1)
    }
    return false
  }
}
