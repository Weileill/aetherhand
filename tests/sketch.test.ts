import { Vector3 } from 'three'
import { expect, test } from 'vitest'
import { solidFromStroke, type Solid } from '../src/sketch'
import type { Point } from '../src/types'

function polar(n: number, radius: (i: number) => number) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (i * 2 * Math.PI) / n
    return { x: 240 + radius(i) * Math.sin(a), y: 160 - radius(i) * Math.cos(a) }
  })
}

const star = polar(10, (i) => (i % 2 ? 43 : 100))
const pentagram = [0, 4, 8, 2, 6, 0].map((i) => star[i])
const heart = Array.from({ length: 120 }, (_, i) => {
  const t = (i * 2 * Math.PI) / 119
  return {
    x: 160 + 96 * Math.sin(t) ** 3,
    y: 200 - 6 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)),
  }
})

function assertCentered({ geometry, hull, depth }: Solid) {
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  expect(box.getCenter(new Vector3()).length()).toBeLessThan(1e-6)
  const { x, y, z } = box.getSize(new Vector3())
  expect(Math.max(x, y)).toBeCloseTo(1, 6)
  expect(z).toBeCloseTo(depth, 6)
  expect(hull.length).toBeGreaterThanOrEqual(3)
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i],
      b = hull[(i + 1) % hull.length],
      c = hull[(i + 2) % hull.length]
    expect((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)).toBeGreaterThan(0)
  }
}

// Each shared edge must occur in both directions exactly once.
function assertClosed({ geometry }: Solid) {
  const index = geometry.index!.array,
    positions = geometry.getAttribute('position')
  const normals = geometry.getAttribute('normal')
  const edges = new Set<number>()
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  const average = new Vector3(),
    direction = new Vector3()
  let minFacing = Infinity
  for (let i = 0; i < index.length; i += 3) {
    a.fromBufferAttribute(positions, index[i])
    b.fromBufferAttribute(positions, index[i + 1])
    c.fromBufferAttribute(positions, index[i + 2])
    average.set(0, 0, 0)
    for (let j = 0; j < 3; j++) {
      const x = index[i + j],
        y = index[i + ((j + 1) % 3)]
      average.add(direction.fromBufferAttribute(normals, x))
      edges.add(x * positions.count + y)
    }
    minFacing = Math.min(minFacing, b.sub(a).cross(c.sub(a)).dot(average))
  }
  expect(minFacing).toBeGreaterThan(0)
  expect(edges.size).toBe(index.length)
  for (const edge of edges) {
    const reverse = (edge % positions.count) * positions.count + Math.floor(edge / positions.count)
    if (!edges.has(reverse)) throw new Error('unpaired edge')
  }
}

test('a slightly wobbly circle with a small gap becomes a sphere', () => {
  const solid = solidFromStroke(polar(96, (i) => 90 + Math.sin(i) * 1.7).slice(0, -3))!
  expect(solid.ball).toBe(true)
  expect(solid.depth).toBe(1)
  assertCentered(solid)
})

test.each([
  ['triangle', polar(3, () => 110)],
  ['square', polar(4, () => 100).reverse()],
  ['heart', heart],
  ['concave star', star],
  ['crossing pentagram', pentagram],
  [
    'wavy outline',
    polar(140, (i) => 79 + 13 * Math.cos((i * Math.PI) / 14) + 6 * Math.sin((i * Math.PI) / 7)),
  ],
] as const)('%s becomes a closed solid with a counterclockwise collision hull', (_, stroke) => {
  const solid = solidFromStroke(stroke)!
  expect(solid.ball).toBe(false)
  assertCentered(solid)
  assertClosed(solid)
})

test('the star keeps its valleys, and screen up is positive Y', () => {
  const solid = solidFromStroke(pentagram)!
  const p = solid.geometry.getAttribute('position')
  let highestY = -1,
    tipX = 1,
    valleyRadius = 1
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > highestY) {
      highestY = p.getY(i)
      tipX = p.getX(i)
    }
    valleyRadius = Math.min(valleyRadius, Math.hypot(p.getX(i), p.getY(i)))
  }
  expect(Math.abs(tipX)).toBeLessThan(0.04)
  expect(valleyRadius).toBeLessThan(0.25)
})

test('an imperfect seam closes automatically, an unfinished outline needs explicit completion', () => {
  const sides = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ]
  expect(solidFromStroke(sides)).toBeNull()
  assertClosed(solidFromStroke(sides, true)!)
  assertClosed(solidFromStroke([...sides, { x: 4, y: 34 }])!)
  assertClosed(solidFromStroke([...sides, { x: 0, y: 3 }, { x: 3, y: -34 }])!)
  expect(solidFromStroke(sides.slice(0, 2), true)).toBeNull()
})

test('invalid, open, degenerate and ambiguous strokes produce no geometry', () => {
  const strokes: Point[][] = [
    [],
    star.slice(0, 3),
    star.slice(0, 7),
    star.map((p) => ({ ...p, y: 1 })),
    polar(16, () => 3),
    [...star, { x: NaN, y: 25 }],
    [0, 2, 1, 3, 0].map((i) => polar(4, () => 110)[i]),
  ]
  for (const stroke of strokes) expect(solidFromStroke(stroke)).toBeNull()
})
