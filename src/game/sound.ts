// Short tactile cues. The camera session never opens an audio input.
export class Feedback {
  private ctx?: AudioContext
  enabled = true
  unlock() {
    if (!this.enabled || typeof AudioContext === 'undefined') return
    try {
      this.ctx ??= new AudioContext({ latencyHint: 'interactive' })
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
    } catch {
      this.enabled = false
    }
  }
  private pulse(from: number, to: number, level: number, duration: number) {
    const c = this.ctx
    if (!this.enabled || !c || document.hidden) return
    const osc = c.createOscillator()
    const gain = c.createGain()
    const t = c.currentTime
    osc.frequency.setValueAtTime(from, t).exponentialRampToValueAtTime(to, t + duration)
    gain.gain
      .setValueAtTime(0, t)
      .linearRampToValueAtTime(level, t + 0.004)
      .exponentialRampToValueAtTime(0.0001, t + duration)
    osc.connect(gain).connect(c.destination)
    osc.start(t)
    osc.stop(t + duration + 0.01)
  }
  bounce(speed: number) {
    this.pulse(165, 57, Math.min(0.14, speed * 0.012), 0.115)
  }
  click() {
    this.pulse(540, 320, 0.045, 0.073)
  }
  open() {
    this.pulse(320, 825, 0.046, 0.15)
  }
  score() {
    this.pulse(635, 1230, 0.073, 0.24)
  }
}
