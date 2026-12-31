import { expect, test } from 'vitest'
import { CastGesture } from '../src/gesture/cast'
import type { RawHand } from '../src/types'

function pose(kind: 'web' | 'ready' | 'snap', mirror = false, x = 280): RawHand {
  const joints = Array.from({ length: 21 }, () => [0, 0, 0])
  const web = kind === 'web'
  joints[4] = web ? [0.94, 1.18, 0] : kind === 'ready' ? [0.12, 1.14, 0.02] : [0.24, 1.45, 0.04]
  for (let i = 0; i < 4; i++) {
    const root = 5 + i * 4,
      u = [0.25, 0, -0.2, -0.38][i]
    joints[root] = [u, 1, 0]
    const ext = i === 0 || (i === 3 && web)
    joints[root + 1] = [u, ext ? 1.22 : 1.15, 0]
    joints[root + 2] = [u, ext ? 1.44 : 1, ext ? 0 : 0.32]
    joints[root + 3] = [u, ext ? 1.65 : 0.72, ext ? 0 : 0.14]
  }
  if (kind === 'ready') {
    joints[11] = [0, 1.17, 0.03]
    joints[12] = [0, 1.22, 0]
  }
  return {
    world: Float32Array.from(joints.flat(), (n) => n * 0.09),
    image: Float32Array.from(
      joints.flatMap(([u, v, z]) => [(x + (mirror ? -u : u) * 85) / 560, (500 - v * 85) / 720, z]),
    ),
    confidence: 0.98,
    side: mirror ? 'left' : 'right',
  }
}

test.each([true, false])(
  'a held silk pose fires once in the index direction and needs a reset (mirror %s)',
  (mirror) => {
    const cast = new CastGesture(),
      web = pose('web', mirror)
    const read = (t: number) => cast.update(web, t, 560, 720)
    expect(read(0).fire).toBeFalsy()
    const shot = read(72)
    expect(shot.fire).toBe(true)
    expect(shot.web!.target.y).toBeLessThan(web.image[25] * 720)
    expect(read(135).fire).toBe(false)
    cast.update(undefined, 170, 560, 720)
    expect(read(202).fire).toBe(false)
    expect(read(520).fire).toBe(false)
    expect(read(600).fire).toBe(true)
  },
)

test('a snap needs a quick fold on a steady wrist, then ignores the follow through', () => {
  const cast = new CastGesture()
  const prime = () => {
    cast.reset()
    for (const t of [0, 40, 85, 125]) expect(cast.update(pose('ready'), t, 560, 720).snap).toBeUndefined()
  }
  const finish = (t: number, x = 280) => cast.update(pose('snap', false, x), t, 560, 720)
  prime()
  expect(finish(165, 350).snap).toBeUndefined()
  prime()
  expect(finish(340).snap).toBeUndefined()
  prime()
  expect(finish(165).snap).toBeDefined()
  expect(finish(215)).toEqual({ pending: true })
  expect(finish(700).snap).toBeUndefined()
})
