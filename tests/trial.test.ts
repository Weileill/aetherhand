import { expect, test } from 'vitest'
import { Pace, Trial, type Reading } from '../src/tracking/trial'

const reading = (inferenceMs: number, x?: number): Reading => ({
  inferenceMs,
  hands:
    x === undefined
      ? []
      : [
          {
            image: new Float32Array(63).fill(x),
            world: new Float32Array(63),
            side: 'right',
            confidence: 0.9,
          },
        ],
})
function judge(cpu: (i: number) => Reading, gpu: (i: number) => Reading) {
  const trial = new Trial()
  for (let i = 0; i < 400; i++) {
    const verdict = trial.add(cpu(i), gpu(i))
    if (verdict) return verdict
  }
}

test('the GPU takes over only if it is clearly faster and finds the same hand', () => {
  const slow = () => reading(60, 0.5)
  // The first runs of a GPU backend compile shaders.
  expect(judge(slow, (i) => reading(i < 5 ? 900 : 18, 0.505))).toBe('GPU')
  expect(judge(slow, () => reading(50, 0.5))).toBe('CPU')
  expect(judge(slow, () => reading(18, 0.62))).toBe('CPU')
  expect(judge(slow, () => reading(18, NaN))).toBe('CPU')
  expect(judge(slow, () => reading(NaN, 0.5))).toBe('CPU')
  expect(judge(slow, () => reading(18))).toBe('CPU')
  const wrong = reading(18, 0.5)
  wrong.hands[0].side = 'left'
  expect(judge(slow, () => wrong)).toBe('CPU')
  wrong.hands[0].side = 'right'
  wrong.hands[0].world[8] = NaN
  expect(judge(slow, () => wrong)).toBe('CPU')
  // Empty pictures prove nothing. Give up instead of running both forever.
  expect(
    judge(
      () => reading(60),
      () => reading(18),
    ),
  ).toBe('CPU')
})

test('the picture runs ahead of a slow hand model, without flapping at the limit', () => {
  const pace = new Pace()
  const run = (ms: number, n = 60) => {
    for (let i = 0; i < n; i++) pace.add(ms)
    return pace.live
  }
  pace.add(1500)
  expect(run(14)).toBe(false)
  expect(run(43)).toBe(false)
  expect(run(80)).toBe(true)
  expect(run(43)).toBe(true)
  expect(run(20)).toBe(false)
})
