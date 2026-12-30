import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, DoubleSide } from 'three'
import type { RawHand } from '../types'
import type { View } from '../game/flight'

// Draw an invisible, depth-only palm and tapered finger capsules in front
// of the virtual objects. When gripping, only the fingertips wrap over them.
export class HandMask {
  private coords = new Float32BufferAttribute(new Float32Array(3 * 3 * 600), 3)
  private geo = new BufferGeometry()
  readonly mesh = new Mesh(this.geo, new MeshBasicMaterial({ colorWrite: false, side: DoubleSide }))
  constructor() {
    this.geo.setAttribute('position', this.coords)
    this.mesh.renderOrder = -100
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }
  set(hand: RawHand | undefined, v: View, pinched: boolean) {
    this.mesh.visible = !!hand
    if (!hand) return
    const p = hand.image
    const x = (i: number) => (p[i * 3] - 0.5) * v.width
    const y = (i: number) => (0.5 - p[i * 3 + 1]) * v.height
    const span = Math.hypot(x(5) - x(17), y(5) - y(17))
    const radius = Math.min(
      Math.max(span, Math.hypot(x(0) - x(9), y(0) - y(9)) * 0.65) * 0.098,
      Math.min(v.width, v.height) * 0.06,
    )
    const k = 0.1 / v.focal
    let count = 0
    const add = (a: number, b: number) => this.coords.setXYZ(count++, a * k, b * k, -0.1)
    const dot = (i: number, r: number) => {
      for (let j = 0; j < 10; j++) {
        const angle = (j * Math.PI) / 5
        add(x(i), y(i))
        add(x(i) + Math.cos(angle) * r, y(i) + Math.sin(angle) * r)
        add(x(i) + Math.cos(angle + Math.PI / 5) * r, y(i) + Math.sin(angle + Math.PI / 5) * r)
      }
    }
    const bone = (i: number, j: number, r: number) => {
      const a = Math.atan2(y(i) - y(j), x(i) - x(j))
      const dx = Math.sin(a) * r,
        dy = -Math.cos(a) * r
      const side = (at: number, s: number) => add(x(at) + s * dx, y(at) + s * dy)
      side(i, 1)
      side(i, -1)
      side(j, 1)
      side(j, 1)
      side(i, -1)
      side(j, -1)
    }
    for (const root of [1, 5, 9, 13, 17]) {
      // The thumb wraps over the model. Keep the index behind it so
      // the visible finger never starts in the middle of the mesh.
      if (pinched && root !== 1) continue
      for (let j = 0; j < 3; j++) {
        const next = root + j
        const r = radius * (root === 1 ? 1.24 : root === 17 ? 0.82 : 1) * (1 - j * 0.08)
        bone(next, next + 1, r)
        dot(next + 1, r)
      }
    }
    if (!pinched) {
      const palm = [0, 1, 2, 5, 9, 13, 17]
      for (let i = 1; i < palm.length - 1; i++) {
        for (const index of [0, palm[i], palm[i + 1]]) add(x(index), y(index))
      }
      bone(0, 9, radius * 2.4)
    }
    this.geo.setDrawRange(0, count)
    this.coords.needsUpdate = true
  }
}
