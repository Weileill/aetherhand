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
  private noise(from: number, to: number, volume: number, duration: number) {
    const c = this.ctx
    if (!this.enabled || !c || document.hidden) return
    const data = c.createBuffer(1, Math.ceil(c.sampleRate * duration), c.sampleRate)
    const a = data.getChannelData(0)
    for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1
    const src = c.createBufferSource(),
      filter = c.createBiquadFilter(),
      gain = c.createGain()
    const t = c.currentTime
    src.buffer = data
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(from, t).exponentialRampToValueAtTime(to, t + duration)
    gain.gain
      .setValueAtTime(0, t)
      .linearRampToValueAtTime(volume, t + duration * 0.11)
      .exponentialRampToValueAtTime(0.0001, t + duration)
    src.connect(filter).connect(gain).connect(c.destination)
    src.start()
  }
  fill() {
    this.noise(320, 1600, 0.1, 0.42)
    this.pulse(335, 740, 0.028, 0.095)
  }
  throw(kind: string) {
    if (kind === 'water') this.noise(420, 3600, 0.21, 0.38)
    else this.noise(3000, 220, 0.32, 0.38)
  }
  hit(kind: string) {
    if (kind === 'water') {
      this.noise(1150, 180, 0.43, 0.27)
      this.noise(4600, 2000, 0.21, 0.65)
      this.pulse(180, 480, 0.045, 0.13)
    } else if (kind === 'ice') {
      this.noise(5500, 980, 0.3, 0.4)
      this.pulse(2170, 1820, 0.045, 0.28)
      this.pulse(3590, 3210, 0.022, 0.23)
    } else {
      this.noise(850, 190, 0.37, 0.31)
      this.pulse(kind === 'swirl' ? 126 : 205, 48, 0.13, 0.19)
      this.pulse(341, 118, 0.048, 0.09)
    }
  }
  click() {
    this.pulse(540, 320, 0.045, 0.073)
  }
  open() {
    this.pulse(320, 825, 0.046, 0.15)
  }
}
