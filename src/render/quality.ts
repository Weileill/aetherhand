export class Quality {
  private samples = 0
  private seconds = 0
  private slow = 0
  private fast = 0
  level = 2
  fps = 0
  get ratio() {
    return Math.min(
      window.devicePixelRatio,
      [0.8, 1.25, 2][this.level],
      Math.sqrt(3400000 / (innerWidth * innerHeight)),
    )
  }
  sample(dt: number) {
    if (dt <= 0 || dt > 1) return false
    this.samples++
    this.seconds += dt
    if (this.seconds < 1) return false
    this.fps = Math.round(this.samples / this.seconds)
    this.samples = this.seconds = 0
    this.slow = this.fps < 38 ? this.slow + 1 : 0
    this.fast = this.fps > 54 ? this.fast + 1 : 0
    if (this.slow >= 2 && this.level > 0) {
      this.level--
      this.slow = 0
      return true
    }
    if (this.fast >= 10 && this.level < 2) {
      this.level++
      this.fast = 0
      return true
    }
    return false
  }
}
