import {
  Color,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  MathUtils,
  PMREMGenerator,
  Vector3,
  type Texture,
  type WebGLRenderer,
} from 'three'

const width = 64,
  height = 32
const cols = 24,
  rows = 16
const { clamp, smoothstep, lerp } = MathUtils

/** Lights virtual objects with the picture around them. The camera sees one
 * side of the room. The side behind the lens is assumed to look alike. */
export class Ambient {
  private probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  private readonly half = new Uint16Array(width * height * 4)
  private readonly radiance = new Float32Array(cols * rows * 3)
  private readonly map = new DataTexture(this.half, width, height, undefined, HalfFloatType)
  private readonly pmrem: PMREMGenerator
  private target?: ReturnType<PMREMGenerator['fromEquirectangular']>
  private seeded = false
  private readonly toLight = new Vector3()
  /** Mean radiance and the color of the brightest area, both linear. */
  readonly mean = new Color(0.4, 0.4, 0.4)
  readonly key = new Color(1, 1, 1)
  reset() {
    this.seeded = false
  }

  constructor(renderer: WebGLRenderer) {
    this.pmrem = new PMREMGenerator(renderer)
    this.probe.canvas.width = cols
    this.probe.canvas.height = rows
    this.map.mapping = EquirectangularReflectionMapping
    this.map.minFilter = this.map.magFilter = LinearFilter
  }

  /** Read the picture. Ease in changes so that nothing flickers. */
  measure(picture: HTMLCanvasElement, up: Vector3, light: Vector3) {
    const p = this.probe
    p.drawImage(picture, 0, 0, cols, rows)
    const { data } = p.getImageData(0, 0, cols, rows)
    const ease = this.seeded ? 0.3 : 1
    this.seeded = true
    const count = cols * rows
    let r = 0,
      g = 0,
      b = 0,
      weight = 0,
      x = 0,
      y = 0
    const tint = [0, 0, 0]
    for (let i = 0; i < count; i++) {
      const luma = (data[4 * i] * 0.3 + data[4 * i + 1] * 0.59 + data[4 * i + 2] * 0.11) / 255
      // An 8-bit picture clips windows and lamps. Restore some of their power.
      const boost = 1 + 7 * smoothstep(luma, 0.8, 1)
      const w = luma ** 6
      weight += w
      x += w * (((i % cols) + 0.5) / cols - 0.5)
      y += w * (0.5 - (Math.floor(i / cols) + 0.5) / rows)
      for (let c = 0; c < 3; c++) {
        const linear = (data[4 * i + c] / 255) ** 2.2
        tint[c] += w * linear
        const k = 3 * i + c
        this.radiance[k] += ease * (linear * boost - this.radiance[k])
      }
      r += this.radiance[3 * i]
      g += this.radiance[3 * i + 1]
      b += this.radiance[3 * i + 2]
    }
    // Lift dark rooms a little. Objects have to stay visible.
    const level = (r * 0.3 + g * 0.59 + b * 0.11) / count
    const gain = clamp(lerp(1, 0.32 / (level + 0.02), 0.4), 0.8, 3)
    this.mean.setRGB((r / count) * gain, (g / count) * gain, (b / count) * gain)
    const peak = Math.max(tint[0], tint[1], tint[2], 1e-6)
    this.key.lerp(new Color(tint[0] / peak, tint[1] / peak, tint[2] / peak), ease)
    this.toLight.set((x / (weight + 1e-6)) * 2.4, (y / (weight + 1e-6)) * 0.8, 0.5).add(up)
    light.lerp(this.toLight.normalize(), ease).normalize()
    return { gain, level: level * gain }
  }

  /** Refresh the reflections. This costs a few milliseconds of GPU time. */
  reflect(up: Vector3, gain: number): Texture {
    const overhead = this.mean.r * 0.3 + this.mean.g * 0.59 + this.mean.b * 0.11
    for (let j = 0; j < height; j++) {
      const latitude = ((j + 0.5) / height - 0.5) * Math.PI
      const dy = Math.sin(latitude),
        ring = Math.cos(latitude)
      const v = clamp(0.5 - latitude / 2.3, 0, 1) * (rows - 1)
      for (let i = 0; i < width; i++) {
        const angle = ((i + 0.5) / width - 0.5) * Math.PI * 2
        const dx = Math.cos(angle) * ring,
          dz = Math.sin(angle) * ring
        const u = clamp(0.5 + Math.asin(clamp(dx / Math.max(ring, 1e-3), -1, 1)) / Math.PI, 0, 1) * (cols - 1)
        const a = Math.floor(v) * cols + Math.floor(u)
        const right = u < cols - 1 ? 1 : 0,
          below = v < rows - 1 ? cols : 0
        const fx = u % 1,
          fy = v % 1
        // A soft lamp overhead. Every room has light from above.
        const sky = 0.9 * overhead * smoothstep(dx * up.x + dy * up.y + dz * up.z, 0.35, 0.95)
        const k = 4 * (j * width + i)
        for (let c = 0; c < 3; c++) {
          const at = (n: number) => this.radiance[3 * n + c]
          const value =
            (at(a) * (1 - fx) + at(a + right) * fx) * (1 - fy) +
            (at(a + below) * (1 - fx) + at(a + below + right) * fx) * fy
          this.half[k + c] = DataUtils.toHalfFloat(Math.min(60, value * gain + sky))
        }
        this.half[k + 3] = DataUtils.toHalfFloat(1)
      }
    }
    this.map.needsUpdate = true
    this.target = this.pmrem.fromEquirectangular(this.map, this.target)
    return this.target.texture
  }
}
