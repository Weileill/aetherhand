import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ viewport: { width: 1280, height: 800 } })

async function trace(page: Page, points: [number, number][]) {
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 6 })
  await page.mouse.up()
}
const item = (page: Page, id: string) => page.locator('[data-tool="' + id + '"]')
async function choose(page: Page, id: string) {
  await page.keyboard.press('ArrowUp')
  await item(page, id).click()
}
async function download(page: Page, id: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(id).click()])
  return readFile(await file.path())
}
async function grab(page: Page, x: number, y: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect(page.locator('#reticle')).toBeVisible()
  await page.mouse.move(x + 52, y - 23, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('#reticle')).toBeHidden()
  await expect(page.locator('#reset')).toBeVisible()
}

test('a missing rear camera never silently activates the selfie camera', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async (c) => {
      const constraints = c?.video as MediaTrackConstraints
      const setting = (constraints.facingMode as ConstrainDOMStringParameters)?.exact
      document.body.dataset.requests = (document.body.dataset.requests ?? '') + setting
      throw new DOMException('unavailable', 'OverconstrainedError')
    }
  })
  await page.goto('./')
  await expect(page.locator('#float')).toBeHidden()
  await page.locator('#start').click()
  await expect(page.locator('#fallback')).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-requests', 'environment')
  await page.locator('#try-demo').click()
  await expect(page.locator('#lens')).toHaveText('照片試玩')
})

test('a swipe opens the tool menu, a held prank can be thrown and cleared without a camera', async ({
  page,
}) => {
  const tracking: string[] = []
  page.on('request', (req) => {
    if (/\/models\/|\.worker-|ort-wasm|\/wasm\//.test(req.url())) tracking.push(req.url())
  })
  await page.goto('./')
  await page.locator('#demo').click()
  await expect(page.locator('#float')).toBeHidden()
  await trace(page, [
    [400, 761],
    [410, 504],
  ])
  await expect(page.locator('#tools button')).toHaveCount(7)
  await item(page, 'throw').click()
  await item(page, 'swirl').click()
  await expect(page.locator('#current')).toHaveText('便便')
  await grab(page, 400, 530)
  await page.locator('#reset').click()
  await expect(page.locator('#reset')).toBeHidden()
  expect(tracking).toEqual([])
})

test('scoop water in portrait, release it, and clear the scene', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('SHADER_ERROR')) errors.push(m.text())
  })
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'throw')
  await item(page, 'water').click()
  await expect(page.locator('#current')).toHaveText('潑水')
  await grab(page, 168, 527)
  await expect(page.locator('#float')).toBeHidden()
  await page.locator('#reset').click()
  await expect(page.locator('#reset')).toBeHidden()
  expect(errors).toEqual([])
})

test('a closed drawing becomes an equipped solid and a valid GLB', async ({ page }) => {
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'make')
  await page.getByRole('button', { name: '藍色' }).click()
  await trace(page, [
    [470, 500],
    [695, 212],
    [820, 511],
    [470, 500],
  ])
  await expect(page.locator('#current')).toHaveText('自塑物')
  const glb = await download(page, '#export')
  expect(glb.toString('ascii', 0, 4)).toBe('glTF')
  expect(glb.readUInt32LE(4)).toBe(2)
  expect(glb.readUInt32LE(8)).toBe(glb.byteLength)
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  const geometry = json.meshes[0].primitives[0]
  const bounds = json.accessors[geometry.attributes.POSITION]
  expect(bounds.max[2] - bounds.min[2]).toBeGreaterThan(0.1)
  const rgb = json.materials[geometry.material].pbrMetallicRoughness.baseColorFactor
  expect(rgb[2]).toBeGreaterThan(rgb[0])
  await grab(page, 640, 422)
  await choose(page, 'throw')
  await expect(item(page, 'custom')).toBeVisible()
})

test('resume a sketch, recall a landed model with silk, then snap to clear and open the menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('SHADER_ERROR')) errors.push(m.text())
  })
  await page.goto('./?debug')
  await page.locator('#demo').click()
  await choose(page, 'make')
  await trace(page, [
    [90, 500],
    [178, 265],
    [255, 345],
  ])
  await expect(page.locator('#finish')).toBeVisible()
  await trace(page, [
    [251, 348],
    [300, 536],
    [126, 503],
  ])
  await expect(page.locator('#export')).toBeVisible()
  const tune = page.locator('#tune'),
    debug = page.locator('#debug')
  await tune.click()
  await page.locator('[data-scale="150"]').click()
  await expect(page.locator('#factor-label')).toHaveText('150%')
  await page.locator('#close').click()
  const reticle = page.locator('#reticle')
  const hold = async (x: number) => {
    await page.mouse.move(x, 723)
    await page.mouse.down()
    await expect(reticle).toBeVisible()
    await expect(reticle).toHaveAttribute('data-surface', 'depth')
  }
  await hold(130)
  const first = (await reticle.boundingBox())!
  await page.mouse.up()
  await expect(debug).toContainText('items 1')
  await choose(page, 'make')
  await trace(page, [
    [105, 500],
    [208, 278],
    [301, 515],
    [110, 508],
  ])
  await expect(page.locator('#export')).toBeVisible()
  await hold(265)
  await page.mouse.up()
  await expect(debug).toContainText('items 2')
  await tune.click()
  await expect(page.locator('[data-design]')).toHaveCount(2)
  await page.locator('#silk').click()
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2)
  await expect(page.locator('#hint')).toHaveText('長按拉回')
  await hold(130)
  await expect(debug).toContainText('items 1')
  await page.mouse.up()
  await expect(debug).toContainText('items 2')
  await tune.click()
  await expect(page.locator('[data-design="1"]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#snap').click()
  await expect(debug).toContainText('items 0  web off  ash on')
  await expect(page.locator('#reset')).toBeHidden()
  await tune.click()
  await page.locator('#snap').click()
  await expect(page.locator('#float.snapped')).toBeVisible()
  expect(errors).toEqual([])
})

test('capture keeps ink and calibration converts a second distance', async ({ page }) => {
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'draw')
  await trace(page, [
    [220, 270],
    [720, 270],
  ])
  await page.locator('#snapshot').click()
  const img = page.locator('#body img')
  await expect(img).toBeVisible()
  expect(
    await img.evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      const c = document.createElement('canvas').getContext('2d')!
      c.drawImage(img, -415, -270)
      return Array.from(c.getImageData(0, 0, 1, 1).data)
    }),
  ).toEqual([20, 188, 236, 255])
  const png = await download(page, '#save')
  expect(png.toString('ascii', 1, 4)).toBe('PNG')
  await page.locator('#close').click()
  await page.keyboard.press('Control+z')
  await expect(page.locator('#undo')).toBeDisabled()
  await choose(page, 'ruler')
  await trace(page, [
    [200, 250],
    [400, 250],
  ])
  await expect(page.locator('#ink')).toHaveAttribute('aria-label', '距離 200 px')
  await page.locator('#calibrate').click()
  await page.locator('#length').fill('10')
  await page.locator('#scale button').click()
  await trace(page, [
    [200, 340],
    [600, 340],
  ])
  await expect(page.locator('#ink')).toHaveAttribute('aria-label', '距離 20.0 cm')
})

// Chromium's test camera has no facingMode. Verify the requested constraint,
// then remove just that field so the rest of the real capture pipeline runs.
async function fakeRear(page: Page) {
  await page.addInitScript(() => {
    const media = navigator.mediaDevices
    const get = media.getUserMedia.bind(media)
    media.getUserMedia = async (c) => {
      const video = c?.video as MediaTrackConstraints
      if (c?.audio !== false || (video.facingMode as ConstrainDOMStringParameters).exact !== 'environment')
        throw Error('unexpected lens')
      delete video.facingMode
      return get(c)
    }
  })
}
test('rear camera, real tracking worker, shutter, frozen reference and offline reopening', async ({
  page,
  context,
}) => {
  test.setTimeout(120000)
  await fakeRear(page)
  await page.goto('./')
  await page.locator('#start').click()
  await expect(page.locator('#lens')).toHaveText('後鏡頭')
  const ready = async () => {
    if (process.env.AETHERHAND_Y4M) {
      if (process.env.AETHERHAND_PINCH) {
        await expect(page.locator('#reticle')).toBeVisible({ timeout: 30000 })
        await expect(page.locator('#reset')).toBeVisible()
      } else await expect(page.locator('#float')).toBeVisible({ timeout: 30000 })
    } else await expect(page.locator('#live')).toHaveText('等待手勢', { timeout: 30000 })
  }
  await ready()
  if (!process.env.AETHERHAND_Y4M) {
    await expect(page.locator('#float')).toBeHidden()
    await choose(page, 'ruler')
    await page.locator('#freeze').click()
    const capture = async () => {
      await page.locator('#snapshot').click()
      const img = await download(page, '#save')
      await page.locator('#close').click()
      return img
    }
    const still = await capture()
    expect((await capture()).equals(still)).toBe(true)
    await page.locator('#freeze').click()
    // A slow source may only decode its next picture after the click.
    await expect.poll(async () => (await capture()).equals(still)).toBe(false)
  }
  if (await page.locator('#float').isHidden()) await page.keyboard.press('ArrowUp')
  await item(page, 'photo').click()
  await expect(page.locator('#title')).toHaveText('相機照片')
  const png = await download(page, '#save')
  expect(png.readUInt32BE(16)).toBeGreaterThan(300)
  expect(png.readUInt32BE(20)).toBeGreaterThan(200)
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const urls = (
          await Promise.all((await caches.keys()).map(async (key) => (await caches.open(key)).keys()))
        )
          .flat()
          .map((request) => new URL(request.url).pathname)
        return [
          '/models/hand_landmarker.task',
          '/wasm/vision_wasm_module_internal.js',
          '/wasm/vision_wasm_module_internal.wasm',
          '/assets/vision.worker-',
        ].every((part) => urls.some((url) => url.includes(part)))
      }),
    )
    .toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('#entry')).toBeVisible()
  await page.locator('#start').click()
  await ready()
})

test('both auxiliary models run on the camera image, independent of hand tracking', async ({ page }) => {
  test.setTimeout(110000)
  await page.addInitScript(() => {
    // Exercise real inference alongside the reduced-cost renderer used on
    // a device that has already measured a slow GPU.
    localStorage.setItem('aetherhand:quality', '2')
    const BackgroundWorker = window.Worker
    window.Worker = class extends BackgroundWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.addEventListener('message', ({ data }) => {
          if (data.distance?.some((v: number) => v > 0)) document.body.dataset.depth = 'ok'
          if (Array.isArray(data.boxes)) document.body.dataset.objects = 'ok'
        })
      }
    }
    // A stationary landscape exercises real depth inference without camera
    // permissions or any test footage of the user.
    navigator.mediaDevices.getUserMedia = async () => {
      const img = new Image()
      img.src = new URL('./jiufen.jpg', document.baseURI).href
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = 720
      canvas.height = 480
      const context = canvas.getContext('2d')!
      const stream = canvas.captureStream(12)
      const timer = window.setInterval(() => {
        if (!stream.active) {
          clearInterval(timer)
          return
        }
        context.drawImage(img, 0, 0, canvas.width, canvas.height)
      }, 75)
      return stream
    }
  })
  await page.goto('./')
  await page.locator('#start').click()
  await expect(page.locator('body')).toHaveAttribute('data-depth', 'ok', { timeout: 85000 })
  await expect(page.locator('body')).toHaveAttribute('data-objects', 'ok')
  // The roofs in the lower left are within reach, the sea is not.
  await page.mouse.move(375, 700)
  await page.mouse.down()
  await expect(page.locator('#reticle')).toHaveAttribute('data-surface', /depth|object/)
  await page.mouse.up()
  await expect(page.locator('#reset')).toBeVisible()
  await page.locator('#stop').click()
  await expect(page.locator('#entry')).toBeVisible()
})

test('a local clip records the composite, plays back and downloads', async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 720 })
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'clip')
  await expect(page.locator('#record')).toBeVisible()
  await page.mouse.move(171, 442)
  await page.mouse.down()
  await expect(page.locator('#reticle')).toBeVisible()
  await page.mouse.move(211, 388, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator('#reticle')).toBeHidden()
  await page.locator('#record').click()
  const video = page.locator('#replay')
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight]))
    .toEqual([480, 720])
  const data = await download(page, '#save')
  expect(data.byteLength).toBeGreaterThan(5000)
})

test('phone controls stay visible and the tools remain usable in landscape', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 620 })
  await page.goto('./')
  await page.locator('#demo').click()
  await choose(page, 'draw')
  await trace(page, [
    [55, 262],
    [260, 361],
  ])
  for (const selector of ['#stop', '#reset', '#snapshot', '#palette', '#lift', '#undo']) {
    await expect(page.locator(selector)).toBeInViewport({ ratio: 1 })
  }
  await page.locator('#reset').click()
  await expect(page.locator('#undo')).toBeDisabled()
  await page.setViewportSize({ width: 660, height: 320 })
  await trace(page, [
    [311, 287],
    [311, 112],
  ])
  for (const b of await page.locator('#tools button').all()) await expect(b).toBeInViewport({ ratio: 1 })
})

/** Replace the hand model by a script. Everything after it is real: the
 * worker protocol, frame locking, projection, gestures and rendering. */
async function puppet(page: Page, ms = { CPU: 12, GPU: 12 }) {
  await page.addInitScript((ms) => {
    const state = {
      fingers: [0, 0, 0, 0, 0],
      pinch: false,
      x: 0.5,
      y: 0.55,
      visible: false,
      back: false,
      crossed: false,
    }
    Object.assign(window, { hand: state, delegates: [] as string[] })
    const joints = () => {
      const list = [[0, 0, 0]]
      const chain = (x: number, y: number, angle: number, bones: number[], bend: number) => {
        list.push([x, y, 0])
        let p = [x, y, 0]
        bones.forEach((l, i) => {
          const fold = bend * [1.35, 3, 3.9][i]
          p = [
            p[0] + l * Math.sin(angle) * Math.cos(fold),
            p[1] + l * Math.cos(angle) * Math.cos(fold),
            p[2] + l * Math.sin(fold),
          ]
          list.push(p)
        })
      }
      const [thumb, ...rest] = state.fingers
      chain(0.026, 0.02, 0.74 - thumb * 1.2, [0.036, 0.03, 0.025], thumb * 0.3)
      const roots = [
        [0.028, 0.088],
        [0.008, 0.092],
        [-0.012, 0.087],
        [-0.03, 0.078],
      ]
      roots.forEach(([x, y], i) => chain(x, y, (1.4 - i) * 0.2, [0.04, 0.026, 0.021], rest[i]))
      if (state.pinch) list[4] = [list[8][0] + 0.006, list[8][1] - 0.008, list[8][2]]
      if (state.crossed) {
        list[4] = [-0.027, 0.073, 0.01]
        list[6] = [0.029, 0.122, 0]
        list[7] = [0.017, 0.144, 0]
        list[8] = [0.009, 0.159, 0]
        list[10] = [-0.005, 0.129, 0]
        list[11] = [0.002, 0.148, -0.008]
        list[12] = [0.012, 0.165, -0.013]
      }
      return state.back ? list.map(([x, y, z]) => [-x, y, -z]) : list
    }
    const Original = window.Worker
    window.Worker = class extends EventTarget {
      onmessage?: (e: { data: unknown }) => void
      delegate = 'CPU'
      constructor(url: string | URL, options?: WorkerOptions) {
        super()
        if (!String(url).includes('vision.worker')) return new Original(url, options) as never
      }
      postMessage(data: { type: string; delegate: string; image: ImageBitmap; frameId: number }) {
        if (data.type === 'init') {
          this.delegate = data.delegate
          ;(window as unknown as { delegates: string[] }).delegates.push(data.delegate)
          setTimeout(() => this.onmessage?.({ data: { type: 'ready' } }), 20)
          return
        }
        const { width, height } = data.image
        data.image.close()
        const hands: object[] = []
        if (state.visible) {
          const world = new Float32Array(63),
            image = new Float32Array(63)
          // At half a metre. The lens covers about 62 degrees.
          const scale = Math.max(width, height) / 1.2 / 0.5
          joints().forEach(([x, y, z], i) => {
            world.set([x, -y, -z], 3 * i)
            image.set([state.x + (x * scale) / width, state.y - ((y - 0.06) * scale) / height, 0], 3 * i)
          })
          hands.push({ image, world, side: 'right', confidence: 0.96 })
        }
        const inferenceMs = ms[this.delegate as 'CPU']
        if (inferenceMs < 0) return // Simulate a driver that never returns a prediction.
        setTimeout(
          () => this.onmessage?.({ data: { type: 'result', frameId: data.frameId, inferenceMs, hands } }),
          inferenceMs,
        )
      }
      terminate() {
        this.onmessage = undefined
      }
    } as never
  }, ms)
}
type Puppet = {
  fingers: number[]
  pinch: boolean
  x: number
  y: number
  visible: boolean
  back: boolean
  crossed: boolean
}
const act = (page: Page, change: Partial<Puppet>) =>
  page.evaluate((c) => void Object.assign((window as unknown as { hand: Puppet }).hand, c), change)

// A synthetic camera with a known frame rate. Chromium's default test
// pattern runs at 20 fps and can stop delivering frames under CPU pressure.
async function hdCamera(page: Page, fps: 30 | 60) {
  await page.addInitScript((fps) => {
    navigator.mediaDevices.getUserMedia = async (c) => {
      const video = c?.video as MediaTrackConstraints
      if (c?.audio !== false || (video.facingMode as ConstrainDOMStringParameters).exact !== 'environment')
        throw Error('unexpected lens')
      const canvas = document.createElement('canvas')
      canvas.width = 1280
      canvas.height = 720
      const ctx = canvas.getContext('2d')!
      const stream = canvas.captureStream(fps)
      const draw = () => {
        if (!stream.active) return
        ctx.fillStyle = '#84624a'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        requestAnimationFrame(draw)
      }
      draw()
      return stream
    }
  }, fps)
}

test('a hand calls the wheel, picks by direction and fist, then pinches, aims and throws', async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('SHADER_ERROR')) errors.push(m.text())
  })
  await puppet(page)
  await hdCamera(page, 30)
  // Keep the gesture and aim checks independent of full-screen bloom.
  await page.addInitScript(() => localStorage.setItem('aetherhand:quality', '2'))
  await page.goto('./?debug')
  await page.locator('#start').click()
  await expect(page.locator('#live')).toHaveText('等待手勢')
  await expect(page.locator('#debug')).toContainText('camera 1280×720 @ 30 fps')
  const ring = page.locator('#ring')
  await act(page, { visible: true })
  await expect(ring).toHaveClass('open')
  await expect(page.locator('#float')).toBeHidden()
  await act(page, { x: 0.68 })
  await expect(page.locator('[data-ring=ink]')).toHaveClass('active')
  await act(page, { fingers: [0.6, 1, 1, 1, 1] })
  await expect(ring).toBeHidden()
  await expect(page.locator('#current')).toHaveText('彩墨')
  // The same fist neither grabs nor calls the wheel again when it opens.
  await page.waitForTimeout(600)
  await expect(page.locator('#reticle')).toBeHidden()
  await act(page, { fingers: [0, 0, 0, 0, 0] })
  await page.waitForTimeout(900)
  await expect(ring).toBeHidden()

  await act(page, { x: 0.5, y: 0.7, back: true, fingers: [0, 0.4, 1, 1, 1], pinch: true })
  // Read both layers together. Separate round trips can straddle a frame
  // that loses the grip while the software renderer is catching up.
  const aim = () =>
    page.locator('#path').evaluate((c: HTMLCanvasElement) => {
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      const reticle = document.querySelector<HTMLElement>('#reticle')!
      return { reticle: reticle.getClientRects().length > 0, path: data.some((v) => v > 0) }
    })
  await expect.poll(aim).toEqual({ reticle: true, path: true })
  await expect(ring).toBeHidden()
  await act(page, { pinch: false, fingers: [0, 0, 0, 0, 0] })
  await expect(page.locator('#reset')).toBeVisible()
  await expect.poll(aim).toEqual({ reticle: false, path: false })
  expect(errors).toEqual([])
})

test('crossing fingers replaces the scene but preserves the hand in captures and requires a second pose to close', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (/shader error|SHADER_ERROR|INVALID_OPERATION/i.test(m.text())) errors.push(m.text())
  })
  await puppet(page)
  await hdCamera(page, 30)
  await page.goto('./')
  await page.locator('#start').click()
  await expect(page.locator('#live')).toHaveText('等待手勢')
  // Keep the synthetic fingers below the black hole so the palm and sky
  // can be sampled independently even with a cropped landscape camera.
  const seal = { visible: true, fingers: [0.6, 0, 0, 1, 1], crossed: true, y: 0.76 }
  await act(page, seal)
  const collapse = page.locator('#collapse')
  await expect(collapse).toBeVisible()
  // Hold past the transition, then check the actual exported pixels.
  await page.waitForTimeout(1450)
  await page.locator('#snapshot').click()
  const preview = page.locator('#dialog img')
  await expect(preview).toBeVisible()
  const frame = await preview.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const rgb = (x: number, y: number) =>
      Array.from(ctx.getImageData(x * canvas.width, y * canvas.height, 1, 1).data).slice(0, 3)
    return { core: rgb(0.5, 0.289), palm: rgb(0.5, 0.78), sky: rgb(0.8, 0.29) }
  })
  expect(Math.max(...frame.core)).toBeLessThan(23)
  expect(frame.sky[2]).toBeGreaterThan(frame.sky[0] + 20)
  expect(frame.palm[0]).toBeGreaterThan(95)
  expect(frame.palm[0]).toBeGreaterThan(frame.palm[2] + 20)
  await page.locator('#close').click()
  await act(page, { visible: false })
  await page.waitForTimeout(350)
  await act(page, seal)
  await page.waitForTimeout(420)
  await expect(collapse).toBeVisible()
  await act(page, { crossed: false, fingers: [0.6, 1, 1, 1, 1] })
  await page.waitForTimeout(530)
  await act(page, seal)
  await expect(page.locator('#tune')).toBeVisible()
  await expect(collapse).toBeHidden()
  expect(errors).toEqual([])
})

test('a 720p60 source stays live during slow inference and takes full-size photos', async ({ page }) => {
  await puppet(page, { CPU: 80, GPU: 20 })
  await hdCamera(page, 60)
  await page.goto('./?debug')
  await expect(page.locator('#gateway p')).toHaveCount(0)
  await page.locator('#start').click()
  const debug = page.locator('#debug')
  await expect(debug).toContainText('camera 1280×720 @ 60 fps')
  await expect(debug).toContainText('picture live')
  await expect(page.locator('#live')).toHaveText('等待手勢')
  await choose(page, 'photo')
  await expect(page.locator('#title')).toHaveText('相機照片')
  const photo = await download(page, '#save')
  expect([photo.readUInt32BE(16), photo.readUInt32BE(20)]).toEqual([1280, 720])
})

test('a slow phone keeps a fluent picture and moves the hand model to a faster GPU', async ({ page }) => {
  await puppet(page, { CPU: 95, GPU: 22 })
  await fakeRear(page)
  await page.goto('./?debug')
  await page.locator('#start').click()
  await expect(page.locator('#live')).toHaveText('等待手勢')
  await act(page, { visible: true, back: true })
  const debug = page.locator('#debug')
  await expect(debug).toContainText('picture live')
  await expect(debug).toContainText(/hand \d+ ms GPU/, { timeout: 30000 })
  await expect(debug).toContainText('picture locked')
  expect(await page.evaluate(() => (window as unknown as { delegates: string[] }).delegates)).toEqual([
    'CPU',
    'GPU',
  ])
  expect(await page.evaluate(() => localStorage.getItem('aetherhand:delegate'))).toBe('GPU')
})

test('a GPU trial that never answers times out without interrupting CPU tracking', async ({ page }) => {
  await puppet(page, { CPU: 37, GPU: -1 })
  await fakeRear(page)
  await page.goto('./?debug')
  await page.locator('#start').click()
  await expect(page.locator('#live')).toHaveText('等待手勢')
  await act(page, { visible: true, back: true })
  const debug = page.locator('#debug')
  await expect(debug).toContainText('testing GPU')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('aetherhand:delegate'))).toBe('CPU')
  await expect(debug).not.toContainText('testing GPU')
  await act(page, { visible: false })
  await expect(page.locator('#live')).toHaveText('等待手勢')
  await act(page, { visible: true, back: true })
  await expect(page.locator('#live')).toHaveText('追蹤中')
})

test('the wheel also works by touch and keyboard and stays inside a small screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('./')
  await page.locator('#demo').click()
  const current = page.locator('#current'),
    ring = page.locator('#ring')
  await current.click()
  for (const box of await Promise.all((await ring.locator('button').all()).map((b) => b.boundingBox()))) {
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(320)
  }
  await page.locator('[data-ring=ink]').click()
  await expect(ring).toBeHidden()
  await expect(current).toHaveText('彩墨')
  // Nothing has been drawn yet, so there is nothing to equip.
  await current.click()
  await page.locator('[data-ring=custom]').click()
  await expect(page.locator('#message')).toContainText('手繪造物')
  await expect(current).toHaveText('彩墨')
  await current.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(current).toHaveText('潑水')
  await current.click()
  await page.mouse.click(12, 150)
  await expect(ring).toBeHidden()
  await current.click()
  await page.locator('[data-ring=more]').click()
  await expect(page.locator('#tools')).toBeVisible()
})
