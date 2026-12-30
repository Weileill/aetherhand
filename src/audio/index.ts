import type { Spell } from '../types'

type Cue = Spell | 'click' | 'release' | 'impact' | 'cancel' | 'count' | 'start' | 'stop'
type Held = 'lightning' | 'shield' | 'orb' | 'sigil'

function unit(value: number) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

function noiseBuffer(ctx: AudioContext, seconds: number, channels = 1) {
  const buffer = ctx.createBuffer(channels, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate)
  for (let ch = 0; ch < channels; ch++) {
    const samples = buffer.getChannelData(ch)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  }
  return buffer
}

// A short stereo room shared by all voices. The two independent tails start
// after the dry hit, keeping the leading edge of a slash or a click distinct.
function room(ctx: AudioContext, input: AudioNode, output: AudioNode) {
  const impulse = noiseBuffer(ctx, 0.95, 2)
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    const start = Math.round((0.019 + channel * 0.005) * ctx.sampleRate)
    const scale = 1.95 / Math.sqrt(ctx.sampleRate)
    data.fill(0, 0, start)
    let last = 0
    for (let i = start; i < data.length; i++) {
      last += 0.53 * (data[i] - last)
      data[i] = last * scale * (1 - i / data.length) ** 4
    }
  }
  const space = ctx.createConvolver()
  space.normalize = false
  space.buffer = impulse
  const lowCut = ctx.createBiquadFilter()
  lowCut.type = 'highpass'
  lowCut.frequency.value = 290
  input.connect(lowCut).connect(space).connect(output)
}

interface Voice {
  spell: Held
  output: GainNode
  sources: AudioScheduledSourceNode[]
  pitch: AudioParam
  cutoff: AudioParam
  nextSpark: number
  power: number
}

class Mixer {
  readonly capture?: MediaStreamAudioDestinationNode
  private readonly master: GainNode
  private readonly bus: GainNode
  private readonly noise: AudioBuffer
  private voice?: Voice

  constructor(
    readonly ctx: AudioContext,
    muted: boolean,
  ) {
    this.noise = noiseBuffer(ctx, 2.31)
    this.bus = ctx.createGain()
    this.master = ctx.createGain()
    this.master.gain.value = muted ? 0 : 0.85
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.ratio.value = 5
    compressor.knee.value = 8
    compressor.attack.value = 0.003
    compressor.release.value = 0.16
    this.bus.connect(compressor)
    room(ctx, this.bus, compressor)
    compressor.connect(this.master).connect(ctx.destination)
    // Only the synthesized mix reaches the recorder. No microphone is opened.
    this.capture = ctx.createMediaStreamDestination?.()
    if (this.capture) this.master.connect(this.capture)
  }

  mute(muted: boolean) {
    if (muted) this.sustain(null, 0)
    this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.008)
  }

  private hiss() {
    const source = this.ctx.createBufferSource()
    source.buffer = this.noise
    source.loop = true
    return source
  }

  private band(center: number, q: number) {
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = center
    filter.Q.value = q
    return filter
  }

  play(event: Cue, power: number) {
    const c = this.ctx
    const now = c.currentTime
    const level = 0.63 + 0.37 * power
    const rate = 0.86 + 0.28 * power
    // A voice is either an oscillator or, when Q is supplied, a sweeping
    // noise band. Schedule the entire envelope on the audio clock.
    const hit = (
      delay: number,
      from: number,
      to: number,
      length: number,
      gain: number,
      attack = 0.003,
      pan = 0,
      q = 0,
    ) => {
      const t = now + delay
      const envelope = c.createGain()
      const node = q ? this.band(from, q) : c.createOscillator()
      const source = 'start' in node ? node : this.hiss()
      if (source !== node) source.connect(node)
      node.frequency.setValueAtTime(from * rate, t).exponentialRampToValueAtTime(to * rate, t + length)
      const peak = gain * level
      envelope.gain
        .setValueAtTime(0, t)
        .linearRampToValueAtTime(peak, t + attack)
        .exponentialRampToValueAtTime(peak * 0.016, t + length * 0.92)
        .linearRampToValueAtTime(0, t + length)
      node.connect(envelope)
      if (pan) {
        const spatial = c.createStereoPanner()
        spatial.pan.value = pan
        envelope.connect(spatial).connect(this.bus)
      } else {
        envelope.connect(this.bus)
      }
      if ('buffer' in source) source.start(t, Math.random() * this.noise.duration)
      else source.start(t)
      source.stop(t + length)
    }
    const shards = (offset: number, n: number, gain: number) => {
      for (let i = 0; i < n; i++) {
        const f = 1030 + 2320 * Math.random()
        hit(
          offset + 0.036 * i,
          f,
          f * 0.87,
          0.21 + 0.17 * Math.random(),
          gain / (1 + 0.34 * i),
          0.002,
          (i % 2 ? 1 : -1) * (0.3 + 0.52 * Math.random()),
        )
      }
    }
    switch (event) {
      case 'lightning':
        hit(0, 3800, 480, 0.15, 0.53, 0.001, -0.42, 0.85)
        hit(0, 173, 41, 0.23, 0.37)
        hit(0.029, 1920, 134, 0.076, 0.14, 0.001, 0.45)
        hit(0.087, 1800, 4650, 0.11, 0.31, 0.001, 0.55, 0.52)
        break
      case 'cut':
        hit(0, 4800, 370, 0.22 / rate, 0.54, 0.022, -0.64, 0.74)
        hit(0.044, 470, 2500, 0.25 / rate, 0.61, 0.043, 0.67, 0.46)
        hit(0.097, 169, 35, 0.52, 0.55)
        hit(0.105, 1130, 854, 0.74, 0.1, 0.002, 0.23)
        shards(0.14, 4, 0.045)
        hit(1.03, 1300, 156, 0.32, 0.3, 0.14, 0, 0.53)
        hit(1.18, 115, 37, 0.41, 0.43)
        break
      case 'shield':
        hit(0, 76, 216, 0.45, 0.25, 0.033)
        hit(0, 460, 2900, 0.56, 0.24, 0.093, 0, 1.54)
        hit(0.18, 672, 603, 0.57, 0.075, 0.012, -0.35)
        hit(0.215, 992, 986, 0.69, 0.051, 0.012, 0.35)
        hit(0.42, 239, 80, 0.21, 0.19)
        break
      case 'orb':
        hit(0, 37, 189, 0.57, 0.38, 0.067)
        hit(0.025, 1160, 82, 0.84, 0.66, 0.14, 0, 0.45)
        hit(0.17, 730, 2840, 0.49, 0.16, 0.078, 0.34, 1.63)
        break
      case 'sigil':
        hit(0, 720, 3550, 0.78, 0.22, 0.27, 0, 1.34)
        hit(0.11, 393, 388, 1.43, 0.14, 0.024)
        hit(0.12, 803, 797, 1.26, 0.06, 0.01, -0.53)
        hit(0.17, 1185, 1177, 1.03, 0.044, 0.01, 0.53)
        shards(0.25, 5, 0.031)
        break
      case 'menu':
        hit(0, 190, 2850, 0.4, 0.32, 0.084, 0, 1.16)
        hit(0.079, 427, 456, 0.41, 0.12, 0.007)
        hit(0.149, 1175, 1177, 0.51, 0.048, 0.006, 0.38)
        hit(0.204, 1722, 1725, 0.31, 0.036, 0.002, -0.38)
        break
      case 'impact':
        hit(0, 253, 59, 0.23, 0.44)
        hit(0, 1800, 360, 0.24, 0.36, 0.001, 0, 0.63)
        hit(0.015, 604, 331, 0.33, 0.13, 0.003, -0.33)
        hit(0.04, 1148, 890, 0.47, 0.055, 0.003, 0.46)
        break
      case 'release':
        hit(0, 490, 1930, 0.2, 0.42, 0.06, 0, 0.61)
        hit(0.067, 167, 34, 0.78, 0.55)
        hit(0.073, 2430, 106, 0.82, 0.59, 0.006, 0, 0.44)
        if (this.voice?.spell === 'sigil') {
          shards(0.08, 8, 0.07)
          hit(0.11, 481, 465, 1.28, 0.12, 0.016)
        } else {
          hit(0.103, 231, 53, 0.78, 0.67, 0.023, -0.38, 0.49)
          hit(0.136, 1380, 84, 0.62, 0.41, 0.022, 0.42, 1.15)
        }
        break
      case 'cancel':
        hit(0, 650, 98, 0.23, 0.18)
        hit(0, 2700, 251, 0.29, 0.25, 0.019, 0, 1.56)
        shards(0.037, 4, 0.026)
        break
      case 'click':
        hit(0, 1320, 610, 0.068, 0.117)
        break
      case 'count':
        hit(0, 820, 799, 0.17, 0.16)
        break
      case 'record':
        hit(0, 340, 534, 0.29, 0.14)
        break
      case 'start':
        hit(0, 490, 1110, 0.29, 0.14)
        break
      case 'stop':
        hit(0, 931, 404, 0.28, 0.15)
        break
    }
  }

  // Persistent voices are built once per held gesture. The render loop only
  // modulates those parameters that actually change, with short glides.
  private hold(spell: Held): Voice {
    const c = this.ctx
    const output = c.createGain()
    output.gain.value = 0
    output.connect(this.bus)
    const hum = c.createOscillator()
    hum.type = spell === 'lightning' ? 'triangle' : 'sine'
    const air = this.hiss()
    const filter = this.band(500, spell === 'orb' ? 0.62 : 1.92)
    const breath = c.createGain()
    breath.gain.value = spell === 'orb' ? 2.62 : spell === 'lightning' ? 1.59 : 0.61
    air.connect(filter).connect(breath).connect(output)
    hum.connect(output)
    // Amplitude modulation from the same clock as the carrier, independent of FPS.
    const pulse = c.createOscillator()
    pulse.frequency.value = { orb: 7.5, lightning: 57, shield: 2.4, sigil: 3.8 }[spell]
    const amount = c.createGain()
    amount.gain.value = 0.47 * breath.gain.value
    pulse.connect(amount).connect(breath.gain)
    const drift = c.createGain()
    drift.gain.value = spell === 'lightning' ? 58 : 8
    pulse.connect(drift).connect(hum.detune)
    const sources = [hum, air, pulse]
    for (const source of sources) source.start()
    return { spell, output, sources, pitch: hum.frequency, cutoff: filter.frequency, nextSpark: 0, power: -1 }
  }

  sustain(spell: Spell | null, power: number) {
    const t = this.ctx.currentTime
    if (this.voice && this.voice.spell !== spell) {
      this.voice.output.gain.setTargetAtTime(0, t, 0.036)
      for (const source of this.voice.sources) source.stop(t + 0.31)
      this.voice = undefined
    }
    if (spell !== 'shield' && spell !== 'lightning' && spell !== 'orb' && spell !== 'sigil') return
    const v = (this.voice ??= this.hold(spell))
    if (Math.abs(power - v.power) > 0.014) {
      const target = (hz: number, cutoff: number, volume: number) => {
        if (v.power < 0) {
          v.pitch.setValueAtTime(hz, t)
          v.cutoff.setValueAtTime(cutoff, t)
        } else {
          v.pitch.setTargetAtTime(hz, t, 0.045)
          v.cutoff.setTargetAtTime(cutoff, t, 0.075)
        }
        v.output.gain.setTargetAtTime(volume, t, 0.085)
      }
      switch (spell) {
        case 'lightning':
          target(97 + 52 * power, 1460 + 1720 * power, 0.042 + 0.036 * power)
          break
        case 'orb':
          target(64 + 54 * power, 168 + 327 * power, 0.037 + 0.029 * power)
          break
        case 'shield':
          target(141 + 11 * power, 595 + 188 * power, 0.033 + 0.025 * power)
          break
        case 'sigil':
          target(192 + 11 * power, 1200 + 840 * power, 0.032 + 0.022 * power)
          break
      }
      v.power = power
    }
    if ((spell === 'orb' || spell === 'lightning') && t > v.nextSpark) {
      const arc = spell === 'lightning'
      v.nextSpark = t + (arc ? 0.074 : 0.18) + Math.random() * (0.37 - 0.25 * power)
      const source = this.hiss()
      const filter = this.band(arc ? 1980 + Math.random() * 1800 : 990 + Math.random() * 600, 0.53)
      const gain = this.ctx.createGain()
      gain.gain
        .setValueAtTime(0, t)
        .linearRampToValueAtTime(arc ? 2.54 : 0.94, t + 0.001)
        .exponentialRampToValueAtTime(0.001, t + 0.071)
      source.connect(filter).connect(gain).connect(v.output)
      source.start(t, Math.random() * this.noise.duration)
      source.stop(t + 0.072)
    }
  }
}

export class Sound {
  private mixer?: Mixer
  private muted = false

  get stream(): MediaStream | undefined {
    return this.mixer?.capture?.stream
  }

  unlock() {
    if (typeof AudioContext === 'undefined') return
    if (!this.mixer) {
      // A suspended or unavailable output device must not block the camera.
      let context: AudioContext | undefined
      try {
        context = new AudioContext({ latencyHint: 'interactive' })
        this.mixer = new Mixer(context, this.muted)
      } catch {
        void context?.close().catch(() => {})
        return
      }
    }
    const ctx = this.mixer.ctx
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  }

  mute(muted: boolean) {
    if (this.muted === muted) return
    this.muted = muted
    this.mixer?.mute(muted)
  }

  play(event: Cue, power = 0.5) {
    if (!this.muted) this.mixer?.play(event, unit(power))
  }

  sustain(active: Spell | null, power: number) {
    if (!this.muted) this.mixer?.sustain(active, unit(power))
  }
}
