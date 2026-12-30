import './ui/style.css'
import type { CameraFrame, Point, Tool } from './types'
import { GestureEngine } from './gesture'
import { Tracker } from './tracking'
import { Table } from './game/table'
import { Feedback } from './game/sound'
import { Studio } from './render/studio'
import { solidFromStroke } from './sketch'

import { Board } from './ui/board'
import { icon } from './ui/icons'
import {
  $,
  buttonLabel,
  colors,
  help,
  modal,
  shell,
  showMode,
  throwHint,
  tip,
  type Command,
} from './ui/shell'
import { compose, photo, preview } from './ui/picture'

shell()
const dialog = $<HTMLDialogElement>('dialog')
const canvas = $<HTMLCanvasElement>('stage')
const pad = $<HTMLCanvasElement>('ink')
const board = new Board(pad)
const gestures = new GestureEngine()
const sound = new Feedback()
const menu = $('float')
const cursor = $('hand')
const cameraStatus = $('live')
const triggers = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tool]'))

if (!canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })) {
  $('app').innerHTML = '<div id="message">這張玩具桌需要 WebGL 2。請開啟硬體加速後重新載入。</div>'
  throw new Error('WebGL2 unavailable')
}
const stage = new Studio(canvas)
const table = new Table(
  stage,
  (n) => {
    $('count').textContent = String(n)
    if (n > 0) {
      sound.score()
      $('score').animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }],
        { duration: 430 },
      )
    }
  },
  (speed) => sound.bounce(speed),
)

let mode: Tool = 'throw'
let tracker: Tracker | undefined
let facing: 'user' | 'environment' = 'user'
let lastFrame: CameraFrame | undefined
let still: HTMLCanvasElement | undefined
let shotTimer: number | undefined
let captureWhenReady = false
let hover: HTMLElement | null = null
let lastAim = 0
let previousPoint: Point | undefined
let pointer: { source: number | 'hand'; start: Point } | undefined
let raf = 0
let lastRender = 0
let nextRender = 0

function updateControls() {
  $<HTMLButtonElement>('undo').disabled = !board.canUndo
  $('calibrate').textContent = board.calibrated ? '重新校正' : '校正量尺'
  $('pixel').hidden = !board.calibrated
  $('export').hidden = mode !== 'throw' || !table.hasModel
}
function show(tool: Tool) {
  cancel()
  if (tool === 'throw' && still) unfreeze()
  mode = tool
  board.mode = tool
  stage.setProps(tool === 'throw')
  stage.render()
  pad.classList.toggle('drawing', tool !== 'throw')
  pad.classList.remove('grab')
  board.paint()
  showMode(tool, !!tracker)
  updateControls()
}

function setHover(node: HTMLElement | null) {
  if (hover === node) return
  hover?.classList.remove('hand-over')
  hover = node
  node?.classList.add('hand-over')
}

function openMenu() {
  if (dialog.open || shotTimer !== undefined || !menu.hidden) return
  cancel()
  setHover(null)
  menu.hidden = false
  $('menu').setAttribute('aria-expanded', 'true')
  $('app').classList.add('in-menu')
  triggers.find((b) => b.dataset.tool === mode)?.focus({ preventScroll: true })
  sound.open()
}
function closeMenu() {
  if (menu.hidden) return
  menu.hidden = true
  $('app').classList.remove('in-menu')
  $('menu').setAttribute('aria-expanded', 'false')
  setHover(null)
  $('menu').focus({ preventScroll: true })
}
function command(key: Command) {
  closeMenu()
  cancel()
  sound.click()
  if (key === 'photo') {
    if (!tracker) consent(true)
    else if (lastFrame) countdown()
    else captureWhenReady = true
  } else if (key === 'snap') {
    stage.capture(() => preview(compose(canvas, pad), false))
  } else show(key)
}
function reset() {
  cancel()
  if (mode === 'throw') table.reset()
  else board.clear()
  sound.click()
  updateControls()
}

function begin(source: number | 'hand', point: Point, time: number) {
  if (pointer || !menu.hidden || dialog.open || shotTimer !== undefined) return
  pointer = { source, start: point }
  if (mode === 'throw') {
    if (table.grab(point, time)) {
      pad.classList.add('held')
      sound.click()
    }
  } else board.begin(point)
}
function move(source: number | 'hand', point: Point, time: number) {
  if (!menu.hidden || dialog.open) return
  if (mode === 'throw') {
    table.look(point)
    if (!pointer && source !== 'hand') pad.classList.toggle('grab', table.canPick(point))
  }
  if (pointer?.source !== source) return
  if (mode === 'throw') table.drag(point, time)
  else board.drag(point)
}
function end(source: number | 'hand', point: Point, time: number) {
  if (pointer?.source !== source) return
  const { start } = pointer
  pointer = undefined
  pad.classList.remove('held')
  if (mode === 'throw') {
    if (table.held) table.release(point, time)
    else if (
      source !== 'hand' &&
      start.y - point.y > 52 &&
      Math.abs(start.x - point.x) < (start.y - point.y) * 0.8
    )
      openMenu()
    return
  }
  const outline = board.end(point)
  if (mode === 'make' && outline) {
    const solid = solidFromStroke(outline)
    if (!solid) {
      tip('畫大一點，收筆時回到起點')
      return
    }
    table.create(solid, board.color)
    show('throw')
    sound.open()
    tip('物件已成形，試著把它丟進籃子')
  }
  updateControls()
}
function cancel() {
  if (!pointer) return
  if (mode === 'throw') table.cancel()
  else board.cancel()
  pointer = undefined
  pad.classList.remove('held')
}

function screen(e: PointerEvent) {
  return { x: e.clientX, y: e.clientY }
}
pad.onpointerdown = (e) => {
  if (e.button !== 0 || pointer) return
  pad.setPointerCapture(e.pointerId)
  begin(e.pointerId, screen(e), e.timeStamp)
}
pad.onpointermove = (e) => move(e.pointerId, screen(e), e.timeStamp)
pad.onpointerup = (e) => end(e.pointerId, screen(e), e.timeStamp)
pad.onlostpointercapture = pad.onpointercancel = (e) => {
  if (pointer?.source === e.pointerId) cancel()
}

function unfreeze() {
  still = undefined
  $('freeze').textContent = '定格畫面'
  $('freeze').setAttribute('aria-pressed', 'false')
  board.clearMeasurement()
  updateControls()
  if (lastFrame) stage.frame(lastFrame)
}

$('freeze').onclick = () => {
  if (!lastFrame) {
    tip('請等候鏡頭就緒')
    return
  }
  if (still) {
    unfreeze()
    return
  }
  const { source } = lastFrame
  still = document.createElement('canvas')
  still.width = source.width
  still.height = source.height
  still.getContext('2d')!.drawImage(source, 0, 0)
  stage.frame(lastFrame, still)
  stage.render()
  $('freeze').setAttribute('aria-pressed', 'true')
  $('freeze').textContent = '解除定格'
  tip('背景已固定，仍能用食指操作')
}

function fingerFrame(frame: CameraFrame) {
  lastFrame = frame
  const hands = stage.frame(frame, shotTimer === undefined ? still : undefined)
  if (captureWhenReady) countdown()
  if (dialog.open || shotTimer !== undefined) {
    cursor.hidden = true
    setHover(null)
    return
  }
  const f = gestures.update(hands, frame.timeMs, innerWidth, innerHeight)
  const p = f.point
  const t = frame.timeMs
  cursor.hidden = !p
  cameraStatus.classList.toggle('found', !!p)
  const status = p ? (f.pinched ? '已捏合' : '追蹤中') : '請將手放入鏡頭'
  if (cameraStatus.textContent !== status) cameraStatus.textContent = status
  if (!p || f.action === 'cancel') {
    if (pointer?.source === 'hand') cancel()
    previousPoint = undefined
    setHover(null)
    return
  }
  if (pointer && pointer.source !== 'hand') return
  cursor.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0)'
  cursor.classList.toggle('gripping', f.pinched)
  if (f.action === 'menu') {
    openMenu()
    return
  }
  // Aim before closing the fingers. The tip shifts towards the thumb on pinch.
  if (!f.pinched && !pointer) {
    const button = document.elementFromPoint(p.x, p.y)?.closest<HTMLElement>('button:not(:disabled)') ?? null
    if (button || t - lastAim > 140) setHover(button)
    if (button) lastAim = t
  }
  if (f.action === 'down') {
    const chosen = hover && t - lastAim < 240 ? hover : null
    if (chosen) {
      chosen.click()
      setHover(null)
      return
    }
    if (!menu.hidden) {
      closeMenu()
      return
    }
    begin('hand', previousPoint ?? p, t)
  } else if (f.action === 'up') {
    end('hand', previousPoint ?? p, t)
  } else move('hand', p, t)
  previousPoint = p
}

function consent(takePhoto = false) {
  modal(
    '啟用手勢相機',
    `<p>食指向上滑叫出選單。用食指指向物件，捏合拇指與食指抓住它，再鬆開。</p>
  <p>影像只在裝置上處理。MediaPipe 會將效能與使用量指標傳送給 Google，供測量、除錯和改善服務。<a href="https://github.com/google-ai-edge/mediapipe#privacy-notice" target="_blank" rel="noopener">隱私說明</a></p>
  <p>${takePhoto ? '鏡頭就緒後會倒數三秒，拍下不含 3D 物件和畫筆的照片。' : '切換到背景時會關閉鏡頭。照片和截圖只在你選擇儲存或分享後匯出。'}</p>
  <button class="solid" id="agree">${icon('camera')}同意並開啟相機</button>`,
  )
  $('agree').onclick = () => {
    dialog.close()
    void start(takePhoto)
  }
}

function stop() {
  cancel()
  tracker?.stop()
  tracker = undefined
  lastFrame = undefined
  cancelShot()
  stage.endCamera()
  gestures.reset()
  setHover(null)
  previousPoint = undefined
  cursor.hidden = true
  unfreeze()
  show(mode)
}

async function start(takePhoto = false) {
  stop()
  const fail = (e: Error) => {
    if (tracker !== session) return
    if (facing === 'environment') {
      facing = 'user'
      tip('未找到可用的後鏡頭，切回前鏡頭')
      void start(takePhoto)
      return
    }
    stop()
    const denial = e.name === 'NotAllowedError'
    tip(
      denial
        ? '尚未取得相機權限。允許後重試，或繼續觸控操作。'
        : e.name === 'NotFoundError'
          ? '找不到鏡頭。仍可用滑鼠和觸控操作。'
          : e.name === 'NotReadableError'
            ? '相機忙碌，請關閉其他使用鏡頭的程式後重試。'
            : '相機或手勢模型無法載入，請檢查網路與瀏覽器支援。',
      5700,
    )
  }
  const session = new Tracker(fingerFrame, fail)
  tracker = session
  captureWhenReady = takePhoto
  cameraStatus.textContent = '啟動鏡頭中…'
  cameraStatus.classList.remove('found')
  show(mode)
  try {
    await session.start(facing, 1)
    if (tracker !== session) return
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage('cache-tracking'))
    }
  } catch (e) {
    fail(e as Error)
  }
}

function cancelShot() {
  clearTimeout(shotTimer)
  shotTimer = undefined
  captureWhenReady = false
  $('countdown').hidden = true
  pad.style.visibility = ''
  document.body.classList.remove('shooting')
  stage.setProps(mode === 'throw')
  if (lastFrame && still) {
    stage.frame(lastFrame, still)
    stage.render()
  }
}
function countdown() {
  captureWhenReady = false
  let n = 3
  const button = $('countdown')
  button.hidden = false
  stage.setProps(false)
  pad.style.visibility = 'hidden'
  document.body.classList.add('shooting')
  const tick = () => {
    if (n === 0) {
      const frame = lastFrame
      cancelShot()
      if (frame) {
        sound.click()
        preview(photo(frame), true)
      }
      return
    }
    button.textContent = String(n--)
    sound.click()
    shotTimer = window.setTimeout(tick, 1000)
  }
  tick()
}

function calibrate() {
  if (board.px < 3) {
    tip('先在已知長度的物體兩端畫一條線')
    return
  }
  modal(
    '校正量尺',
    `<p>剛才的線長 ${Math.round(board.px)} px，請輸入對應的實際長度。鏡頭與被量物體要保持固定，並在相同平面測量。</p>
    <form id="scale"><label for="length">參考長度（公分）</label>
      <input id="length" type="number" inputmode="decimal" required min=".01" max="100000" step="any" placeholder="例如 10" />
      <button class="solid">套用比例</button>
    </form>`,
  )
  $('scale').onsubmit = (e) => {
    e.preventDefault()
    board.calibrate($<HTMLInputElement>('length').valueAsNumber)
    updateControls()
    dialog.close()
  }
  $('length').focus()
}

document.addEventListener('pointerdown', () => sound.unlock(), true)
$('camera').onclick = () => (tracker ? stop() : consent())
$('flip').onclick = () => {
  facing = facing === 'user' ? 'environment' : 'user'
  void start()
}
$('countdown').onclick = cancelShot
$('reset').onclick = reset
$('snapshot').onclick = () => command('snap')
$('menu').onclick = openMenu
$('close-menu').onclick = closeMenu
$('close').onclick = () => dialog.close()
$('help').onclick = help
$('fullscreen').hidden = !document.fullscreenEnabled
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    tip('無法切換全螢幕')
  }
}
$('audio').onclick = () => {
  sound.enabled = !sound.enabled
  buttonLabel($('audio'), sound.enabled ? '關閉音效' : '開啟音效')
  $('audio').innerHTML = icon(sound.enabled ? 'sound' : 'muted')
  sound.unlock()
  sound.click()
}
$('calibrate').onclick = calibrate
$('pixel').onclick = () => {
  board.calibrate(0)
  updateControls()
}
$('undo').onclick = () => {
  board.undo()
  updateControls()
}
$('export').onclick = async () => {
  try {
    const url = URL.createObjectURL(await table.modelBlob())
    const link = document.createElement('a')
    link.href = url
    link.download = 'AetherHand-' + Date.now() + '.glb'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 15000)
  } catch {
    tip('模型無法匯出，請再試一次')
  }
}
$('size').oninput = () => (board.width = +$<HTMLInputElement>('size').value)
const palette = document.querySelectorAll<HTMLButtonElement>('.swatch')
palette.forEach(
  (b, i) =>
    (b.onclick = () => {
      board.color = colors[i]
      palette.forEach((btn) => btn.setAttribute('aria-pressed', String(btn === b)))
    }),
)

dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close()
}
dialog.onclose = () => {
  gestures.reset()
  if (!dialog.open) $('body').replaceChildren()
}
menu.onclick = (e) => {
  if (e.target === menu) closeMenu()
}
triggers.forEach((b, i) => {
  b.style.setProperty('--n', String(i))
  b.onclick = () => command(b.dataset.tool as Command)
})
document.addEventListener('keydown', (e) => {
  if (dialog.open || e.target instanceof HTMLInputElement) return
  sound.unlock()
  if (e.key === 'Tab' && !menu.hidden) {
    const controls = [...triggers, $<HTMLButtonElement>('close-menu')]
    const i = controls.indexOf(document.activeElement as HTMLButtonElement)
    controls[(i + (e.shiftKey ? -1 : 1) + controls.length) % controls.length].focus()
    e.preventDefault()
  }
  if (e.key === 'Escape') {
    if (shotTimer !== undefined) cancelShot()
    else if (!menu.hidden) closeMenu()
    else if (pointer) cancel()
    else if (mode !== 'throw') show('throw')
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault()
    if (menu.hidden) openMenu()
    else {
      const i = triggers.indexOf(document.activeElement as HTMLButtonElement)
      triggers[(i + (e.key === 'ArrowUp' ? -1 : 1) + triggers.length) % triggers.length].focus()
    }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && mode === 'draw') {
    e.preventDefault()
    $('undo').click()
  }
})

function render(t: number) {
  if (document.hidden) return
  raf = requestAnimationFrame(render)
  // Keep the camera worker responsive while waiting for permission or interacting with a dialog.
  if (dialog.open || (tracker && !lastFrame) || (!menu.hidden && !tracker)) {
    lastRender = nextRender = 0
    return
  }
  if (t + 1 < nextRender) return
  const elapsed = lastRender ? t - lastRender : 1000 / 60
  const dt = Math.min(0.067, elapsed / 1000)
  lastRender = t
  nextRender = (t - nextRender < 16 ? nextRender : t) + 1000 / 60
  if (stage.props.visible) {
    stage.adapt(elapsed)
    table.update(dt)
    throwHint(!!tracker, table.held, table.aimed)
  }
  if (stage.props.visible || (tracker && (!still || shotTimer !== undefined))) stage.render()
}
function resize() {
  cancel()
  board.resize()
  stage.resize()
  table.resize()
  if (stage.props.visible) table.update(0)
  updateControls()
  stage.render()
}
function pause() {
  cancelAnimationFrame(raf)
  cancel()
  if (tracker) stop()
}
function resume() {
  cancelAnimationFrame(raf)
  nextRender = lastRender = 0
  resize()
  raf = requestAnimationFrame(render)
}
window.addEventListener('resize', resize)
window.addEventListener('pagehide', pause)
window.addEventListener('pageshow', (e) => {
  if (e.persisted) resume()
})
document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()))
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  pause()
  tip('正在恢復 3D 場景')
})
canvas.addEventListener('webglcontextrestored', resume)
show('throw')
resume()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data === 'offline-unavailable') tip('暫時無法快取手勢模型')
  })
  navigator.serviceWorker.register('./sw.js').catch(() => tip('無法啟用離線快取'))
}
