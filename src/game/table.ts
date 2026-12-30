import { Body, Box, Sphere, Vec3, type Shape } from 'cannon-es'
import { Group, Mesh, MeshBasicMaterial, Object3D, SphereGeometry } from 'three'
import {
  basket,
  ball,
  star,
  die,
  toy,
  ballRadius,
  bucketHeight,
  dieSide,
  rimRadius,
  starSize,
} from '../models/toys'
import { Robot } from '../models/robot'
import { Studio, contact } from '../render/studio'
import type { Solid } from '../sketch'
import type { Point } from '../types'
import {
  createWorld,
  goal,
  obstacle,
  gravity,
  airDamping,
  aimAssist,
  aimedVelocity,
  fling,
  prism,
  type Sample,
} from './physics'

interface Piece {
  mesh: Object3D
  body: Body
  shade: ReturnType<typeof contact>
  r: number
  rest: number
  home: Vec3
  slot: number
  scored: number
  scale: number
}

function disposeTree(obj: Object3D) {
  obj.traverse((node) => {
    if (node instanceof Mesh) {
      node.geometry.dispose()
      if (Array.isArray(node.material)) for (const m of node.material) m.dispose()
      else node.material.dispose()
    }
  })
  obj.removeFromParent()
}

export class Table {
  private readonly world = createWorld()
  private readonly pieces: Piece[] = []
  private readonly target = goal(rimRadius, bucketHeight)
  private readonly bucket = basket()
  private readonly buddy = new Robot()
  private readonly bumper = obstacle()
  private readonly binShadow = contact(3.85, 3.78, 0.42)
  private readonly botShadow = contact(2.84, 1.9, 0.34)
  private readonly path = new Group()
  private readonly guideMaterial = new MeshBasicMaterial({ color: 0x259383 })
  private holding?: { piece: Piece; offset: Point; depth: number; saved: Vec3 }
  private history: Sample[] = []
  private lastDrag = 0
  private locked = false
  private showcase?: Piece
  private latest?: Piece
  private revealTime = 0
  private elapsed = 0
  private view = { x: 0, y: 0 }
  private compact = false
  private total = 0
  private lastBounce = -1
  constructor(
    private studio: Studio,
    private scored: (points: number) => void,
    private bounce: (speed: number) => void,
  ) {
    this.world.addBody(this.target)
    this.world.addBody(this.bumper)
    const geo = new SphereGeometry(0.038, 12, 8)
    for (let i = 0; i < 17; i++) this.path.add(new Mesh(geo, this.guideMaterial))
    this.path.visible = false
    this.studio.props.add(this.bucket, this.buddy.root, this.botShadow, this.binShadow, this.path)
    this.resize()
    this.reset()
  }
  resize() {
    this.cancel()
    const switched = this.compact !== this.studio.portrait
    this.compact = this.studio.portrait
    const x = this.compact ? 1.24 : 1.86
    const z = this.compact ? -1.77 : -1.47
    this.target.position.set(x, 0, z)
    this.target.aabbNeedsUpdate = true
    this.bucket.position.set(x, 0, z)
    this.binShadow.position.set(x, 0.002, z)
    const bx = this.compact ? -1.41 : -1.91
    this.bumper.position.set(bx, 0, z)
    this.bumper.aabbNeedsUpdate = true
    this.buddy.root.position.set(bx, 0, z)
    this.buddy.root.scale.setScalar(this.compact ? 0.97 : 1.1)
    this.botShadow.position.set(bx, 0.003, z)
    for (const p of this.pieces) {
      this.home(p)
      if (switched && p !== this.showcase) this.place(p)
    }
  }
  private home(p: Piece) {
    const gap = this.compact ? 1.74 : 2.32
    const i = p.slot
    const x = i < 3 ? (i - 1) * gap : (((i - 3) % 3) - 1) * gap * 0.65
    const z = i < 3 ? (i === 1 ? 2.21 : 1.67) : 0.2 + (i > 5 ? 0.44 : 0)
    p.home.set(x, p.rest + 0.014, z)
  }
  private add(mesh: Object3D, shape: Shape, r: number, rest: number, scale = 1) {
    mesh.traverse((n) => {
      if (n instanceof Mesh) n.castShadow = n.receiveShadow = true
    })
    const body = new Body({
      shape,
      mass: 0.65,
      linearDamping: 0.25,
      angularDamping: 0.43,
      sleepSpeedLimit: 0.17,
      sleepTimeLimit: 0.45,
    })
    let slot = 0
    while (this.pieces.some((item) => item.slot === slot)) slot++
    const p = {
      mesh,
      body,
      shade: contact(r * 3.45, r * 3.34, 0.29),
      r,
      rest,
      home: new Vec3(),
      scored: 0,
      slot,
      scale,
    }
    this.pieces.push(p)
    this.world.addBody(body)
    body.addEventListener(
      'collide',
      ({ contact }: { contact: { getImpactVelocityAlongNormal: () => number } }) => {
        if (body.velocity.y <= 0) body.linearDamping = 0.25
        const impact = Math.abs(contact.getImpactVelocityAlongNormal())
        if (impact > 1.75 && this.elapsed - this.lastBounce > 0.085) {
          this.bounce(impact)
          this.lastBounce = this.elapsed
        }
      },
    )
    this.studio.props.add(mesh, p.shade)
    this.home(p)
    this.place(p)
    return p
  }
  private place(p: Piece) {
    p.scored = 0
    p.body.position.copy(p.home)
    p.body.quaternion.setFromEuler(0, p.slot === 0 ? -0.41 : 0.25, 0)
    if (p.slot === 1) p.body.quaternion.setFromEuler(0.4, 0.28, -0.48)
    if (p.slot === 2) p.body.quaternion.setFromEuler(-Math.PI * 0.5, 0, -0.27)
    p.body.linearDamping = 0.25
    p.body.velocity.setZero()
    p.body.angularVelocity.setZero()
    p.body.wakeUp()
    p.body.collisionFilterMask = -1
    p.body.aabbNeedsUpdate = true
    p.mesh.scale.setScalar(p.scale)
  }
  private remove(p: Piece) {
    this.world.removeBody(p.body)
    disposeTree(p.mesh)
    p.shade.material.dispose()
    p.shade.removeFromParent()
    this.pieces.splice(this.pieces.indexOf(p), 1)
  }
  reset() {
    this.cancel()
    this.latest = this.showcase = undefined
    for (const p of [...this.pieces]) this.remove(p)
    const h = dieSide * 0.5
    this.add(die(), new Box(new Vec3(h, h, h)), h, h)
    this.add(ball(), new Sphere(ballRadius), ballRadius, ballRadius)
    const outline = Array.from({ length: 5 }, (_, i) => ({
      x: 0.481 * Math.cos((0.25 + i / 5) * Math.PI * 2),
      y: 0.481 * Math.sin((0.25 + i / 5) * Math.PI * 2),
    }))
    this.add(star(), prism(outline, 0.45 / starSize, starSize), starSize * 0.5, 0.225)
    this.scored((this.total = 0))
  }
  get hasModel() {
    return !!this.latest
  }
  async modelBlob() {
    if (!this.latest) throw new Error('No model')
    const mesh = this.latest.mesh.clone()
    mesh.name = 'AetherHand'
    mesh.position.set(0, 0, 0)
    mesh.quaternion.identity()
    mesh.scale.setScalar(this.latest.scale)
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
    const data = await new GLTFExporter().parseAsync(mesh, { binary: true })
    if (!(data instanceof ArrayBuffer)) throw new Error('Failed to serialize GLB')
    return new Blob([data], { type: 'model/gltf-binary' })
  }
  create(solid: Solid, color: string) {
    if (this.showcase) this.place(this.showcase)
    if (this.pieces.length >= 9) this.remove(this.pieces[3])
    const size = 1.28
    const shape = solid.ball ? new Sphere(size / 2) : prism(solid.hull, solid.depth, size)
    const p = this.add(toy(solid.geometry, color), shape, size * 0.5, size * 0.5, size)
    this.latest = this.showcase = p
    this.revealTime = this.elapsed
    p.body.position.set(0, 1.9, 0.91)
    p.mesh.position.set(0, 1.9, 0.91)
    p.mesh.rotation.set(-0.32, 0.73, 0)
    p.body.sleep()
    p.body.collisionFilterMask = 0
  }
  look(at: Point) {
    this.view.x = (at.x / this.studio.w() - 0.5) * 2
    this.view.y = 1 - (2 * at.y) / this.studio.h()
  }
  canPick(point: Point) {
    return !!this.pick(point)
  }
  private pick(point: Point) {
    const ray = this.studio.map(point)
    let best = Infinity,
      pick: Piece | undefined
    for (const p of this.pieces) {
      if (p.scored) continue
      const hit = ray.intersectObject(p.mesh, true)[0]
      const projected = this.studio.screen(p.body.position)
      const delta = Math.hypot(projected.x - point.x, projected.y - point.y)
      const rank = hit ? hit.distance : delta < Math.max(24, this.px() * 0.75) ? delta + 50 : Infinity
      if (rank < best) {
        pick = p
        best = rank
      }
    }
    return pick
  }
  private px() {
    const origin = this.studio.screen({ x: 0, y: 0, z: 0 })
    return this.studio.screen({ x: 1, y: 0, z: 0 }).x - origin.x
  }
  grab(point: Point, t: number) {
    const p = this.pick(point)
    if (!p) return false
    const screen = this.studio.screen(p.body.position)
    this.holding = {
      piece: p,
      offset: { x: screen.x - point.x, y: screen.y - point.y },
      depth: Math.max(0.75, p.body.position.z),
      saved: p.body.position.clone(),
    }
    p.body.sleep()
    p.body.collisionFilterMask = 0
    this.history = [{ ...point, t }]
    this.drag(point, t)
    return true
  }
  private solution() {
    const item = this.holding!
    const p = item.piece.body.position
    const aim = new Vec3(this.target.position.x, bucketHeight, this.target.position.z)
    const v = fling(this.history)
    const unit = this.px()
    if (aimAssist(this.studio.screen(p), this.studio.screen(aim), v, unit))
      return { ...aimedVelocity(p, aim, bucketHeight), assisted: true }
    const upward = Math.max(0, -v.y / unit)
    return {
      velocity: new Vec3(
        Math.max(-9, Math.min(9, (v.x / unit) * 0.62)),
        Math.min(8, upward * 0.67),
        -Math.min(9, upward * 0.51),
      ),
      duration: 1,
      assisted: false,
    }
  }
  get held() {
    return !!this.holding
  }
  get aimed() {
    return this.held && this.locked
  }
  drag(point: Point, t: number) {
    this.look(point)
    if (!this.holding) return
    const { piece, offset, depth } = this.holding
    const pos = this.studio.unproject({ x: point.x + offset.x, y: point.y + offset.y }, depth)
    piece.body.position.set(pos.x, Math.max(piece.rest + 0.21, pos.y), depth)
    this.history.push({ ...point, t })
    if (this.history.length > 20) this.history.shift()
    this.lastDrag = this.elapsed
    this.drawGuide()
  }
  private drawGuide() {
    const { velocity: v, duration, assisted } = this.solution()
    this.locked = assisted
    this.path.visible = true
    this.guideMaterial.color.setHex(assisted ? 0x189785 : 0xe57f3a)
    const pt = this.holding!.piece.body.position
    this.path.children.forEach((m, i) => {
      const k = ((i + 1) / 18) * duration
      m.position.set(pt.x + v.x * k, pt.y + v.y * k - (gravity * k * k) / 2, pt.z + v.z * k)
      m.visible = m.position.y > 0
    })
  }
  release(point: Point, t: number) {
    if (!this.holding) return
    this.drag(point, t)
    const b = this.holding.piece.body
    const { velocity, assisted } = this.solution()
    if (this.holding.piece === this.showcase) this.showcase = undefined
    b.collisionFilterMask = -1
    b.wakeUp()
    // The guide assumes free flight. Restore rolling resistance on contact.
    b.linearDamping = airDamping
    b.velocity.copy(velocity)
    b.angularVelocity.set(velocity.z * 0.63, velocity.x * 0.54, -velocity.x * 0.6)
    this.path.visible = false
    this.holding = undefined
    return assisted
  }
  cancel() {
    if (!this.holding) return
    const b = this.holding.piece.body
    b.position.copy(this.holding.saved)
    if (this.holding.piece !== this.showcase) {
      b.collisionFilterMask = -1
      b.wakeUp()
    }
    this.path.visible = false
    this.holding = undefined
  }
  update(dt: number) {
    this.elapsed += dt
    // A stationary mouse generates no move events. Let the predicted flick expire.
    if (this.holding && this.history.length > 1 && this.elapsed - this.lastDrag > 0.118) {
      this.history = this.history.slice(-1)
      this.drawGuide()
    }
    this.world.step(1 / 120, dt, 9)
    this.buddy.update(this.elapsed, this.view.x, this.view.y)
    const width = this.studio.w(),
      height = this.studio.h()
    for (const p of this.pieces) {
      const b = p.body,
        v = b.position
      if (this.showcase === p && this.holding?.piece !== p) {
        const age = this.elapsed - this.revealTime
        const ease = 1 - Math.exp(-age * 6)
        v.set(0, 1.93 + Math.sin(age * 2) * 0.066, 0.91)
        b.quaternion.setFromEuler(-0.32, 0.49 * Math.sin(age * 1.65) + 0.73 * (1 - ease), 0)
      } else if (!p.scored && this.holding?.piece !== p) {
        const d = Math.hypot(v.x - this.target.position.x, v.z - this.target.position.z)
        if (d < 0.98 && v.y < bucketHeight && b.velocity.y < 0) {
          this.scored(++this.total)
          this.buddy.cheer()
          p.scored = this.elapsed
          b.collisionFilterMask = 0
        }
        const screen = this.studio.screen(v)
        if (
          v.y < -0.5 ||
          v.z < -6 ||
          v.z > 4.5 ||
          screen.x < 0 ||
          screen.x > width ||
          screen.y > height * 0.91
        ) {
          this.place(p)
        }
      }
      if (p.scored) {
        const age = this.elapsed - p.scored
        if (age > 0.74) {
          this.place(p)
          b.position.y += 1.05
        } else p.mesh.scale.setScalar(p.scale * Math.max(0, 1 - age * 2.7))
      }
      const m = p.mesh
      m.position.set(v.x, v.y, v.z)
      m.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w)
      const elevation = Math.max(0, v.y - p.rest)
      p.shade.position.set(v.x, 0.007, v.z)
      p.shade.material.uniforms.opacity.value = p.scored ? 0 : 0.36 / (1 + elevation * 3)
    }
  }
}
