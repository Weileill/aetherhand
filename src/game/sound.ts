// Short tactile cues. The camera session never opens an audio input.
export class Feedback {
  private ctx?: AudioContext
  enabled = true
  private samples = new Map<string, AudioBuffer>()
  private loading = false
  private async prepare(ctx: AudioContext) {
    if (this.loading) return
    this.loading = true
    await Promise.all(
      ['snap', 'silk', 'ash'].map(async (key) => {
        if (this.samples.has(key)) return
        try {
          const response = await fetch(
            new URL(import.meta.env.BASE_URL + 'sfx/' + key + '.mp3', document.baseURI),
          )
          if (response.ok) this.samples.set(key, await ctx.decodeAudioData(await response.arrayBuffer()))
        } catch {
          /* A synthesized transient covers the first offline visit. */
        }
      }),
    )
    this.loading = false
  }
  private play(key: string, level: number, rate = 1, delay = 0) {
    const ctx = this.ctx,
      buffer = this.samples.get(key)
    if (!this.enabled || !ctx || !buffer || document.hidden) return false
    const src = ctx.createBufferSource(),
      volume = ctx.createGain()
    src.buffer = buffer
    src.playbackRate.value = rate
    volume.gain.value = level
    src.connect(volume).connect(ctx.destination)
    src.start(ctx.currentTime + delay)
    return true
  }
  horizon(open: boolean) {
    if (open) {
      this.play('ash', 0.21, 0.68)
      this.pulse(116, 36, 0.14, 1.35)
      this.noise(240, 1700, 0.065, 0.83)
      this.pulse(43, 30, 0.12, 2.1)
    } else {
      this.play('silk', 0.24, 0.62)
      this.pulse(56, 153, 0.08, 0.74)
    }
  }
  silk() {
    if (!this.play('silk', 0.48)) this.noise(6800, 520, 0.29, 0.19)
    this.pulse(360, 84, 0.05, 0.105)
  }
  snap(clear: boolean) {
    if (!this.play('snap', 0.74, clear ? 1 : 1.13)) this.noise(6900, 1200, 0.42, 0.072)
    this.pulse(149, clear ? 38 : 88, clear ? 0.21 : 0.08, clear ? 0.52 : 0.16)
    if (clear) {
      if (!this.play('ash', 0.22, 1, 0.043)) this.noise(3800, 180, 0.19, 1.15)
    } else this.pulse(660, 1180, 0.034, 0.23)
  }
  unlock() {
    if (!this.enabled || typeof AudioContext === 'undefined') return
    try {
      this.ctx ??= new AudioContext({ latencyHint: 'interactive' })
      if (this.samples.size < 3) void this.prepare(this.ctx)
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
