import './ui/style.css'
import './ui/preferences.css'
import { cameraPanel, cameraFormat, equipment } from './ui/preferences'
import { CastGesture, type ShotLine } from './gesture/cast'
import { DomainGesture } from './gesture/domain'
import type { CameraFrame, Point, Tool } from './types'
import type { Kind } from './models/projectiles'
import { GestureEngine } from './gesture'
import { WaterGesture } from './gesture/water'
import { PalmMenu } from './gesture/palm'
import { Tracker } from './tracking'
import { Throws } from './game/throws'
import { scenery } from './game/scenery'
import { PALM, type Sample } from './game/flight'
import { palmTurn } from './hand/orient'
import { Feedback } from './game/sound'
import { Studio } from './render/studio'
import { solidFromStroke } from './sketch'
import { Board } from './ui/board'
import { FlightPath } from './ui/path'
import { Ring, wheel } from './ui/ring'
import { Clip } from './ui/recording'
import { icon } from './ui/icons'
import { $, buttonLabel, colors, help, modal, shell, showMode, tip, privacy, type Command } from './ui/shell'
import { photo, preview } from './ui/picture'
import { recall } from './storage'

shell()
const dialog = $<HTMLDialogElement>('dialog')
const pad = $<HTMLCanvasElement>('ink')
const canvas = $<HTMLCanvasElement>('stage')
const sample = $<HTMLImageElement>('sample')
const board = new Board(pad)
const gestures = new GestureEngine()
const water = new WaterGesture()
const palmMenu = new PalmMenu()
const sound = new Feedback()
const menu = $('float')
const ring = new Ring($('ring'), pickRing, closeRing)
const cursor = $('hand')
const cameraStatus = $('live')
const triggerList = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tool]'))
const reticle = $('reticle')
// Start where this device ended up last time. Smoothing edges is fixed
// for the lifetime of a canvas, so weak devices go without it.
const tier = Number(recall('quality')) || 0

if (!canvas.getContext('webgl2', { antialias: tier < 2, alpha: true, powerPreference: 'high-performance' })) {
  $('app').innerHTML = '<div id="message">需要 WebGL 2，請開啟硬體加速後重新載入。</div>'
  throw new Error('WebGL2 unavailable')
}
const stage = new Studio(canvas, $<HTMLCanvasElement>('backdrop'), tier)
const field = new Throws(stage, (kind) => sound.hit(kind))
const cast = new CastGesture()
const seal = new DomainGesture()
let aiming = false
let suppressUntil = -Infinity
const savedScale = Number(recall('scale'))
if (savedScale >= 50 && savedScale <= 200) field.scale = savedScale / 100
$('tune').textContent = '大小 ' + field.scale + '×'
const clip = new Clip(stage, pad)
const path = new FlightPath($<HTMLCanvasElement>('path'))

type Screen = 'home' | 'starting' | 'demo' | 'camera'
type Facing = 'user' | 'environment'
let screen: Screen = 'home'
let mode: Tool = 'throw'
let tracker: Tracker | undefined
let facing: Facing = 'environment'
let frame: CameraFrame | undefined
let frozen = false
let shotTimer: number | undefined
let submenu = false
let hover: HTMLElement | null = null
let hoverAt = -Infinity
let thrownAt = -Infinity
let previous: Point | undefined
let outward: Point | undefined
let palmPose: Pick<Sample, 'distance' | 'turn'> = {}
let pointer:
  { source: number | 'hand'; start: Point; time: number; swipe: boolean; timer?: number } | undefined
let lastRender = 0
let raf = 0

function controls() {
  const home = screen === 'home'
  const live = screen === 'camera'
  document.body.classList.toggle('inside', !home)
  $('entry').hidden = !home
  $('system').hidden = home
  $('hud').hidden = home || screen === 'starting'
  $('loading').hidden = screen !== 'starting'
  $('flip').hidden = !live
  $<HTMLButtonElement>('lens').disabled = !live
  buttonLabel($('flip'), facing === 'environment' ? '切換至前鏡頭' : '切換至後鏡頭')
  $('stop').hidden = home
  cameraStatus.hidden = !live
  $('lens').textContent = screen === 'demo' ? '照片試玩' : facing === 'environment' ? '後鏡頭' : '一般鏡頭'
  updateActions()
}
function updateActions() {
  $<HTMLButtonElement>('undo').disabled = !board.canUndo
  $('calibrate').textContent = board.calibrated ? '重新校正' : '校正量尺'
  $('pixel').hidden = !board.calibrated
  $('reset').hidden =
    (mode === 'make' && !board.outline) ||
    (mode === 'throw' && !field.active) ||
    (mode === 'draw' && !board.canUndo)
  $('finish').hidden = mode !== 'make' || !board.outline
  $('export').hidden = mode !== 'throw' || field.kind !== 'custom' || !field.hasModel
  $('freeze').textContent = frozen ? '解除定格' : '定格'
  $('freeze').setAttribute('aria-pressed', String(frozen))
}
function hint() {
  const text = aiming
    ? '點選目標射絲'
    : mode === 'throw' && field.linked
      ? tracker
        ? '捏合拉回'
        : '長按拉回'
      : mode === 'throw' && field.kind === 'water'
        ? tracker
          ? field.held
            ? '向前甩腕'
            : '掌心朝上撈水'
          : field.held
            ? '放開潑水'
            : '長按盛水'
        : mode === 'throw'
          ? field.held
            ? '鬆手投出'
            : tracker
              ? '捏合抓取'
              : '長按抓取'
          : mode === 'make'
            ? board.outline
              ? '從端點續畫或點成形'
              : '畫出封閉輪廓'
            : mode === 'draw'
              ? tracker
                ? '捏合畫線'
                : '拖曳畫線'
              : '連接兩點測距'
  if ($('hint').textContent !== text) $('hint').textContent = text
}
function show(tool: Tool) {
  cancel()
  setAim(false)
  cast.reset()
  gestures.reset()
  if (tool === 'throw' && frozen) unfreeze()
  mode = tool
  board.mode = tool
  stage.props.visible = tool === 'throw'
  board.paint()
  showMode(mode, field.kind, !!tracker)
  updateActions()
  hint()
}

function setHover(node: HTMLElement | null) {
  if (node === hover) return
  hover?.classList.remove('hand-over')
  hover = node
  node?.classList.add('hand-over')
  cursor.classList.toggle('target', !!node)
}
function visibleItems() {
  return triggerList.filter((b) => !b.hidden && b.parentElement?.id === (submenu ? 'kinds' : 'tools'))
}
function openMenu(kinds = false, keyboard = false, snap?: Point) {
  if (screen === 'home' || screen === 'starting' || dialog.open || shotTimer !== undefined || clip.busy)
    return
  cancel()
  setHover(null)
  setAim(false)
  submenu = kinds
  menu.classList.toggle('snapped', !!snap)
  if (snap) {
    menu.style.setProperty('--snap-x', snap.x + 'px')
    menu.style.setProperty('--snap-y', snap.y + 'px')
  }
  $('tools').hidden = kinds
  $('kinds').hidden = !kinds
  document.querySelector<HTMLElement>('[data-tool=custom]')!.hidden = !field.hasModel
  $('menu-title').textContent = kinds ? '選擇投擲物' : '手勢選單'
  menu.hidden = false
  $('app').classList.add('in-menu')
  if (keyboard) visibleItems()[0]?.focus({ preventScroll: true })
  if (!snap) sound.open()
}
function closeMenu() {
  if (menu.hidden) return
  menu.hidden = true
  menu.classList.remove('snapped')
  $('app').classList.remove('in-menu')
  setHover(null)
}
function openRing(at: Point, live: boolean) {
  if (!['demo', 'camera'].includes(screen) || dialog.open || shotTimer !== undefined || clip.busy) {
    // Never let the hand steer a wheel that nobody can see.
    palmMenu.dismiss()
    return
  }
  closeMenu()
  cancel()
  setHover(null)
  ring.show(at, (key) => key === 'custom' && !field.hasModel, live ? '移動手掌，握拳選取' : '')
  $('app').classList.add('in-ring')
  sound.open()
  navigator.vibrate?.(12)
}
function closeRing() {
  palmMenu.dismiss()
  if ($('ring').hidden) return
  ring.close()
  $('app').classList.remove('in-ring')
}
function pickRing(slot: number) {
  const [key] = wheel[slot]
  closeRing()
  if (key === 'more') openMenu(false, document.activeElement?.matches(':focus-visible'))
  else if (key === 'custom' && !field.hasModel) tip('請先使用「手繪造物」')
  else command(key)
}
/** Returns true while the wheel owns the hand. */
function palmFrame(hand: CameraFrame['hands'][number] | undefined, t: number) {
  const wheelOpen = palmMenu.open
  if (ring.open && !wheelOpen) return true
  const allowed = !pointer && !field.held && menu.hidden && !clip.busy && t - thrownAt > 900
  const state = palmMenu.update(hand, t, innerWidth, innerHeight, allowed || wheelOpen)
  if (state.event === 'open') openRing(state.origin, true)
  else if (state.phase === 'open' && !state.event) ring.steer(state)
  else if (state.event === 'move') {
    ring.steer(state)
    if (state.slot !== null) sound.click()
  } else if (state.event) {
    ring.close()
    $('app').classList.remove('in-ring')
    if (state.event === 'select') pickRing(state.slot!)
    // A tool change resets input. Rearm last so the selection fist
    // cannot grab, draw or scoop in the newly selected tool.
    gestures.resume(t)
    water.wait(t + 450)
  } else if (state.phase === 'charging') ring.charge(state.origin, state.progress)
  else if (!ring.open) ring.close()
  return wheelOpen || state.phase === 'open'
}
function command(key: Command) {
  if (key === 'throw' || key === 'back') {
    openMenu(key === 'throw', document.activeElement?.matches(':focus-visible'))
    return
  }
  closeMenu()
  cancel()
  sound.click()
  if (key === 'photo') {
    if (frame) countdown()
    else if (tracker) tip('請等候鏡頭就緒')
    else requestRear()
  } else if (key === 'clip') {
    if (!clip.supported) {
      tip('瀏覽器不支援錄影')
      return
    }
    countdown(true)
  } else if (key === 'snap') {
    preview(stage.capture(pad, field.held), false)
  } else if (key === 'ice' || key === 'swirl' || key === 'ink' || key === 'custom' || key === 'water') {
    field.equip(key)
    show('throw')
  } else show(key)
}
function setAim(value: boolean) {
  aiming = value
  $('app').classList.toggle('shooting-silk', value)
  $('tune').textContent = value ? '取消射絲' : '大小 ' + field.scale + '×'
  hint()
}
function web(line: ShotLine) {
  field.shoot(line)
  sound.silk()
  gestures.reset()
  water.reset()
  palmMenu.reset()
  setAim(false)
  updateActions()
}
function domainUI() {
  document.body.classList.toggle('in-domain', stage.immersed)
  $('collapse').hidden = !stage.expanded
  if (screen === 'home') {
    cameraStatus.textContent = '啟動中'
    return
  }
  cameraStatus.textContent = stage.expanded ? '領域展開' : '等待手勢'
  if (!stage.immersed) {
    updateActions()
    hint()
  }
}
function switchDomain(origin: Point = { x: 0.5, y: 0.39 }) {
  const t = performance.now()
  cancel()
  if (frozen) unfreeze()
  closeRing()
  closeMenu()
  setAim(false)
  setHover(null)
  previous = undefined
  cursor.hidden = true
  gestureReset(t)
  const domain = stage.prepareDomain()
  domain.toggle(t, origin)
  if (frame) domain.frame(frame)
  domainUI()
  sound.horizon(domain.open)
  navigator.vibrate?.(domain.open ? [13, 55, 29] : 13)
}
function gestureReset(t: number) {
  cast.reset(t + 250)
  gestures.resume(t)
  water.wait(t + 350)
  palmMenu.reset()
}
function snap(at: Point, t: number) {
  // In drawing and measuring tools a snap only opens the menu. Don't
  // clear a hidden throw scene or discard the unfinished outline.
  const cleared = mode === 'throw' && field.dissolve()
  cancel()
  setAim(false)
  gestures.resume(t)
  cast.reset(t + 430)
  suppressUntil = t + 430
  closeRing()
  cursor.hidden = true
  sound.snap(cleared)
  navigator.vibrate?.(cleared ? [16, 26, 31] : 12)
  if (!cleared) openMenu(false, false, at)
  updateActions()
  hint()
}
function sculpt(outline: Point[], finish = false) {
  const solid = solidFromStroke(outline, finish)
  if (!solid) {
    if (finish) tip('多畫幾筆，讓輪廓有面積')
    updateActions()
    hint()
    return
  }
  field.create(solid, board.color)
  board.clear()
  show('throw')
  if (tracker) gestures.resume(performance.now())
  sound.open()
}
function reset() {
  cancel()
  setAim(false)
  if (mode === 'throw') field.clear()
  else board.clear()
  sound.click()
  updateActions()
}

function sampled(p: Point, time: number, palm: number): Sample {
  return palm ? { ...p, time, palm, outward, ...palmPose } : { ...p, time, palm }
}
function grab(p: Point, time: number, palm: number) {
  const linked = field.linked
  field.begin(sampled(p, time, palm))
  if (linked) {
    showMode(mode, field.kind, !!tracker)
    updateActions()
    sound.silk()
  }
  if (field.kind === 'water') sound.fill()
  else sound.click()
  hint()
}
function begin(source: number | 'hand', p: Point, time: number, palm = 0) {
  if (
    pointer ||
    !menu.hidden ||
    ring.open ||
    dialog.open ||
    shotTimer !== undefined ||
    !['demo', 'camera'].includes(screen)
  )
    return
  // A pointer may start an upward swipe from the bottom edge in every mode.
  const swipe = source !== 'hand' && p.y > innerHeight - 94
  pointer = { source, start: p, time, swipe }
  if (swipe) return
  if (mode !== 'throw') {
    board.begin(p)
    return
  }
  if (source === 'hand') grab(p, time, palm)
  else {
    const press = pointer
    press.timer = window.setTimeout(() => {
      if (press === pointer && !press.swipe) grab(press.start, time, palm)
    }, 190)
  }
}
function move(source: number | 'hand', p: Point, time: number, palm = 0) {
  if (pointer?.source !== source || !menu.hidden || dialog.open) return
  const { start } = pointer
  if (pointer.swipe) return
  if (mode === 'throw') {
    if (!field.held) {
      if (Math.hypot(p.x - start.x, p.y - start.y) < 14) return
      clearTimeout(pointer.timer)
      if (start.y - p.y > Math.abs(start.x - p.x)) {
        pointer.swipe = true
        return
      }
      grab(start, pointer.time, palm)
    }
    field.move(sampled(p, time, palm))
  } else board.drag(p)
}
function end(source: number | 'hand', p: Point, time: number) {
  if (pointer?.source !== source) return
  const { start, swipe, timer } = pointer
  clearTimeout(timer)
  pointer = undefined
  if (swipe || (mode === 'throw' && !field.held)) {
    if (start.y - p.y > 44 && Math.abs(start.x - p.x) < (start.y - p.y) * 0.9) openMenu()
    return
  }
  if (mode === 'throw') {
    if (field.release(time)) sound.throw(field.kind)
    if (source === 'hand') thrownAt = time
    hint()
  } else {
    const outline = board.end(p)
    if (mode === 'make' && outline) sculpt(outline)
  }
  updateActions()
}
function cancel() {
  water.reset()
  if (!pointer) return
  clearTimeout(pointer.timer)
  if (!pointer.swipe) {
    if (mode === 'throw') field.cancel()
    else board.cancel()
  }
  pointer = undefined
  if (mode === 'make') updateActions()
  hint()
}
function position(e: PointerEvent) {
  return { x: e.clientX, y: e.clientY }
}
pad.onpointerdown = (e) => {
  if (stage.immersed || e.button !== 0 || pointer) return
  if (aiming) {
    web({
      origin: { x: innerWidth * 0.49, y: innerHeight * 0.86 },
      target: position(e),
      palm: Math.min(innerWidth, innerHeight) * 0.22,
    })
    return
  }
  pad.setPointerCapture(e.pointerId)
  begin(e.pointerId, position(e), e.timeStamp)
}
pad.onpointermove = (e) => move(e.pointerId, position(e), e.timeStamp)
pad.onpointerup = (e) => end(e.pointerId, position(e), e.timeStamp)
pad.onlostpointercapture = pad.onpointercancel = (e) => {
  if (pointer?.source === e.pointerId) cancel()
}

function unfreeze() {
  frozen = false
  board.clearMeasurement()
  if (frame && !tracker?.refreshPreview()) stage.background(frame.source, frame.mirrored)
  updateActions()
}
$('freeze').onclick = () => {
  if (!frame) {
    tip('請等候鏡頭就緒')
    return
  }
  if (frozen) {
    unfreeze()
    return
  }
  frozen = true
  updateActions()
  tip('背景已定格')
}

function fingerFrame(incoming: CameraFrame) {
  if (screen !== 'camera' && screen !== 'starting') return
  if (screen === 'starting') cameraReady()
  if (
    frame &&
    (frame.source.width !== incoming.source.width || frame.source.height !== incoming.source.height)
  ) {
    cancel()
    // Full-size and preview streams can carry the same field of view at
    // different resolutions. Keep the normalized anchors in that case.
    const before = frame.source.width / frame.source.height
    const after = incoming.source.width / incoming.source.height
    if (Math.abs(before / after - 1) > 0.01) {
      field.clear()
      field.stopTracking()
      board.clearMeasurement()
    }
    gestures.reset()
    cast.reset()
    updateActions()
  }
  frame = incoming
  const hands = stage.frame(incoming, !!incoming.live || (frozen && !still))
  const metres = field.observe(incoming, !stage.immersed && mode === 'throw' && !dialog.open && !!menu.hidden)
  if (dialog.open || shotTimer !== undefined) {
    closeRing()
    if (pointer?.source === 'hand') cancel()
    cursor.hidden = true
    setHover(null)
    return
  }
  const t = incoming.timeMs
  if (t < suppressUntil || aiming) return
  const throwing = mode === 'throw' && menu.hidden
  if (menu.hidden && !ring.open && (!pointer || pointer.source === 'hand')) {
    const result = seal.update(hands[0], t, innerWidth, innerHeight)
    if (result.toggle) {
      switchDomain(result.toggle)
      return
    }
    if (result.reserved && !pointer) {
      stage.prepareDomain()
      cursor.hidden = true
      setHover(null)
      previous = undefined
      return
    }
  }
  if (stage.immersed) return
  if (menu.hidden && !ring.open && (!pointer || (throwing && pointer.source === 'hand'))) {
    const action = cast.update(hands[0], t, innerWidth, innerHeight)
    if (action.snap) {
      snap(action.snap, t)
      return
    }
    if (throwing && action.web && !field.held) {
      if (action.fire) web(action.web)
      field.tether(action.web.origin, action.web.palm)
      cameraStatus.textContent = field.linked ? '已黏附' : '射絲'
    }
    if ((throwing || mode === 'make') && action.pending && !pointer) {
      cursor.hidden = true
      setHover(null)
      previous = undefined
      return
    }
  } else cast.reset()
  if (palmFrame(hands[0], t)) {
    cursor.hidden = true
    previous = undefined
    return
  }
  const scooping = throwing && field.kind === 'water' && !field.linked
  const making = mode === 'make' && menu.hidden
  const f = gestures.update(
    hands,
    t,
    innerWidth,
    innerHeight,
    throwing && !scooping ? 'throw' : making ? 'make' : 'tool',
  )
  const p = f.point
  cursor.hidden = !p || palmMenu.busy || (throwing && (scooping ? !f.pointing || field.held : f.pinched))
  document.body.classList.toggle('tracking', !!p)
  cameraStatus.classList.toggle('found', !!p)
  const status = p
    ? scooping
      ? field.held
        ? '已盛水'
        : '追蹤中'
      : f.pinched
        ? '已捏合'
        : '追蹤中'
    : '等待手勢'
  if (cameraStatus.textContent !== status) cameraStatus.textContent = status
  if (scooping && (!pointer || pointer.source === 'hand')) {
    palmPose = {}
    if (f.action === 'menu') {
      openMenu()
      return
    }
    // A spread palm calls the menu. Water needs the fingers together.
    const scoop = water.update(palmMenu.busy ? undefined : hands[0], t, innerWidth, innerHeight, f.pointing)
    if (scoop?.action === 'cancel') cancel()
    else if (scoop) {
      setHover(null)
      if (scoop.action === 'fill') begin('hand', scoop.point, t, scoop.palm)
      else {
        if (scoop.predicted) field.predict(scoop.point, t)
        else move('hand', scoop.point, t, scoop.palm)
        if (scoop.action === 'splash') end('hand', scoop.point, t)
      }
    }
    if (p) cursor.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0)'
    previous = undefined
    return
  }
  if (!p || f.action === 'cancel') {
    if (pointer?.source === 'hand') cancel()
    previous = undefined
    setHover(null)
    return
  }
  if (pointer && pointer.source !== 'hand') return
  cursor.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0)'
  cursor.classList.toggle('gripping', f.pinched)
  if (f.action === 'menu' && menu.hidden) {
    openMenu()
    previous = p
    return
  }
  if (f.stale) {
    if (throwing && pointer?.source === 'hand' && f.prediction) {
      field.predict(f.prediction, t)
      if (f.action === 'up') end('hand', f.prediction, t)
    }
    return
  }
  const gripPoint = (throwing || making) && f.grip ? f.grip : p
  if (making && f.pinched)
    cursor.style.transform = 'translate3d(' + gripPoint.x + 'px,' + gripPoint.y + 'px,0)'
  // Joints in metres give the distance and rotation even if the palm is
  // foreshortened. The object sits at the fingertips, not at the wrist.
  let reach = f.palm
  palmPose = {}
  if (throwing && hands[0]) {
    const { world } = hands[0]
    if (metres) {
      let middle = 0
      for (let i = 2; i < 63; i += 3) middle += world[i] / 21
      palmPose = {
        distance: metres + (world[14] + world[26]) / 2 - middle,
        turn: palmTurn(hands[0], incoming.mirrored),
      }
      reach = (PALM * stage.view.focal) / metres
    }
  }
  if (f.pinched && hands[0]) {
    const joint = hands[0].image
    const dx = gripPoint.x - (joint[0] + joint[15]) * 0.5 * innerWidth
    const dy = gripPoint.y - (joint[1] + joint[16]) * 0.5 * innerHeight
    const length = Math.hypot(dx, dy)
    if (length > 10) {
      const base = f.action === 'down' ? undefined : outward
      const x = dx / length + (base?.x ?? 0) * 1.5
      const y = dy / length + (base?.y ?? 0) * 1.5
      const norm = Math.hypot(x, y)
      outward = { x: x / norm, y: y / norm }
    } else outward = undefined
  }
  if (!f.pinched && !pointer && (f.pointing || t - hoverAt > 150)) {
    // The index tip moves toward the thumb on pinch. Retain a briefly
    // confirmed target and disallow camera/session controls by gesture.
    const button =
      document
        .elementFromPoint(p.x, p.y)
        ?.closest<HTMLElement>('#float button,#aux button,#actions button:not(:disabled)') ?? null
    if (button || t - hoverAt > 150) setHover(button)
    if (button) hoverAt = t
  }
  if (f.action === 'down') {
    const chosen = hover && t - hoverAt < 240 ? hover : null
    if (chosen) {
      chosen.click()
      gestures.resume(t)
      setHover(null)
      previous = undefined
      return
    }
    if (!menu.hidden) {
      previous = p
      return
    }
    begin('hand', mode === 'throw' || making ? gripPoint : (previous ?? p), t, reach)
  } else if (f.action === 'up') {
    if (throwing) move('hand', gripPoint, t, reach)
    end('hand', previous ?? p, t)
  } else if (hands[0]) move('hand', gripPoint, t, reach)
  previous = making && f.pinched ? gripPoint : p
}

function requestRear() {
  modal('相機拍照', '<p>開啟後，上滑選「拍照」。</p><button id="rear" class="solid">開啟後鏡頭</button>')
  $('rear').onclick = () => {
    dialog.close()
    void start('environment')
  }
}
function stop() {
  clip.discard()
  closeMenu()
  closeRing()
  palmMenu.reset()
  thrownAt = suppressUntil = -Infinity
  cast.reset()
  cancel()
  tracker?.stop()
  tracker = undefined
  frame = undefined
  frozen = false
  cancelShot()
  setHover(null)
  previous = outward = undefined
  palmPose = {}
  document.body.classList.remove('tracking')
  gestures.reset()
  field.clear()
  field.stopTracking()
  field.motion.stop()
  field.scenery = undefined
  seal.reset()
  path.draw(undefined, 0)
  cursor.hidden = reticle.hidden = true
  $('message').hidden = true
  screen = 'home'
  board.clearMeasurement()
  show('throw')
  stage.clear()
  domainUI()
  controls()
}
function cameraReady() {
  screen = 'camera'
  cameraStatus.textContent = '載入手勢中'
  controls()
}
async function start(side: Facing) {
  stop()
  // iOS only asks for motion access during the tap itself.
  void field.motion.start()
  facing = side
  screen = 'starting'
  field.prepare()
  $('loading').textContent = side === 'environment' ? '連接後鏡頭中…' : '連接鏡頭中…'
  cameraStatus.classList.remove('found')
  const fail = (error: Error) => {
    if (tracker !== session) return
    stop()
    const unavailable = error.name === 'NotFoundError' || error.name === 'OverconstrainedError'
    const alt = unavailable && side === 'environment'
    const why =
      error.name === 'NotAllowedError'
        ? '請在瀏覽器允許相機權限後重試。'
        : error.name === 'NotReadableError'
          ? '鏡頭正被使用，請關閉其他相機程式再試。'
          : alt
            ? '可改用其他鏡頭或照片試玩。'
            : unavailable
              ? '裝置沒有可用的相機。'
              : '請檢查網路連線，並使用支援 WebGL 2、Worker 和 OffscreenCanvas 的瀏覽器。'
    modal(
      alt ? '找不到後鏡頭' : '無法啟動手勢相機',
      `<p>${why}</p>
       ${alt ? '<button id="fallback" class="solid">使用其他鏡頭（可能是前鏡頭）</button>' : ''}
       <button id="retry" class="${alt ? '' : 'solid'}">重試後鏡頭</button>
       <button id="try-demo">用照片試玩</button>`,
    )
    if (alt)
      $('fallback').onclick = () => {
        dialog.close()
        void start('user')
      }
    $('retry').onclick = () => {
      dialog.close()
      void start('environment')
    }
    $('try-demo').onclick = () => {
      dialog.close()
      void demo()
    }
  }
  const session: Tracker = new Tracker(fingerFrame, fail, (source, mirror, time) => {
    if (tracker !== session) return
    if (screen === 'starting') cameraReady()
    if (frozen && !still) return
    stage.background(source, mirror)
    field.follow(source, time, mirror)
  })
  tracker = session
  show('throw')
  controls()
  try {
    await session.start(facing, 1, cameraFormat(facing))
    if (tracker !== session) return
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage('cache-tracking'))
    }
  } catch (e) {
    fail(e as Error)
  }
}
async function demo() {
  stop()
  screen = 'demo'
  field.prepare()
  controls()
  show('throw')
  try {
    await sample.decode()
    if (screen !== 'demo') return
    stage.background(sample)
    const map = await scenery('./jiufen-depth.png')
    if (screen === 'demo') field.scenery = map
  } catch {
    tip('照片載入失敗，仍可操作手勢工具')
  }
}
function cancelShot() {
  clearTimeout(shotTimer)
  shotTimer = undefined
  $('countdown').hidden = true
  pad.style.visibility = ''
  document.body.classList.remove('shooting')
  stage.props.visible = mode === 'throw'
  if (frozen && still) stage.background(still)
  still = undefined
}
let still: HTMLCanvasElement | undefined
function countdown(recording = false) {
  let n = 3
  const button = $('countdown')
  if (frozen && !recording) {
    still = document.createElement('canvas')
    still.width = stage.backdrop.width
    still.height = stage.backdrop.height
    still.getContext('2d')!.drawImage(stage.backdrop, 0, 0)
  }
  button.hidden = false
  if (!recording) {
    stage.props.visible = false
    pad.style.visibility = 'hidden'
  }
  document.body.classList.add('shooting')
  const tick = () => {
    if (n === 0) {
      // The hand model can use a smaller source than the preview. Capture the
      // full camera frame before cancelShot restores a frozen background.
      const picture =
        !recording && frame
          ? photo(frame.live ? { source: stage.backdrop, mirrored: false } : frame)
          : undefined
      cancelShot()
      if (recording) {
        sound.open()
        clip.start()
      } else if (picture) {
        sound.click()
        preview(picture, true)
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
    tip('請先標出已知長度')
    return
  }
  modal(
    '校正量尺',
    `<p>移動鏡頭或更換平面後需重新校正。</p>
  <form id="scale"><label for="length">參考長度（公分）</label>
    <input id="length" type="number" inputmode="decimal" required min=".01" max="100000" step="any" placeholder="例如 10" />
    <button class="solid">套用比例</button>
  </form>`,
  )
  $('scale').onsubmit = (e) => {
    e.preventDefault()
    board.calibrate($<HTMLInputElement>('length').valueAsNumber)
    updateActions()
    dialog.close()
  }
  $('length').focus()
}
document.addEventListener('pointerdown', () => sound.unlock(), true)
$('start').onclick = () => void start('environment')
$('demo').onclick = () => void demo()
$('stop').onclick = stop
$('flip').onclick = () => void start(facing === 'user' ? 'environment' : 'user')
$('countdown').onclick = cancelShot
$('reset').onclick = reset
$('finish').onclick = () => {
  if (board.outline) sculpt(board.outline, true)
}
$('lens').onclick = () => {
  if (!tracker || !frame || clip.busy || shotTimer !== undefined) return
  cancel()
  if (frozen) unfreeze()
  cameraPanel(tracker, facing)
}
$('tune').onclick = () => {
  if (aiming) {
    setAim(false)
    return
  }
  cancel()
  equipment(
    field,
    (i) => {
      dialog.close()
      field.selectDesign(i)
      show('throw')
    },
    () => {
      dialog.close()
      setAim(true)
    },
    () => {
      dialog.close()
      snap({ x: innerWidth * 0.5, y: innerHeight * 0.62 }, performance.now())
    },
    () => {
      dialog.close()
      switchDomain()
    },
  )
}
$('collapse').onclick = () => {
  if (stage.expanded) switchDomain()
}
$('current').onclick = (e) => {
  openRing({ x: innerWidth / 2, y: innerHeight / 2 }, false)
  // A click by keyboard has no position.
  if (!e.detail) ring.focus()
}
$('snapshot').onclick = () => command('snap')
$('close-menu').onclick = closeMenu
$('close').onclick = () => dialog.close()
$('help').onclick = help
$('privacy').onclick = privacy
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
  updateActions()
}
$('undo').onclick = () => {
  board.undo()
  updateActions()
}
$('export').onclick = async () => {
  try {
    const file = await field.export()
    if (!file) return
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = 'AetherHand-' + Date.now() + '.glb'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 15000)
  } catch {
    tip('無法匯出模型，請再試一次')
  }
}
$('size').oninput = () => (board.width = +$<HTMLInputElement>('size').value)
const palette = document.querySelectorAll<HTMLButtonElement>('.swatch')
palette.forEach(
  (b, i) =>
    (b.onclick = () => {
      field.color = board.color = colors[i]
      palette.forEach((btn) => btn.setAttribute('aria-pressed', String(btn === b)))
    }),
)

dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close()
}
dialog.onclose = () => {
  gestures.reset()
  previous = undefined
  if (!dialog.open) $('body').replaceChildren()
}
menu.onclick = (e) => {
  if (e.target === menu) closeMenu()
}
triggerList.forEach((b) => (b.onclick = () => command(b.dataset.tool as Command)))
document.addEventListener('keydown', (e) => {
  if (dialog.open || e.target instanceof HTMLInputElement || screen === 'home') return
  sound.unlock()
  if (stage.immersed) {
    if (e.key === 'Escape' && stage.expanded) switchDomain()
    return
  }
  if (e.key === 'Escape') {
    if (clip.busy) clip.stop()
    else if (shotTimer !== undefined) cancelShot()
    else if (ring.open) closeRing()
    else if (!menu.hidden) submenu ? openMenu(false, true) : closeMenu()
    else if (aiming) setAim(false)
    else if (pointer) cancel()
    else if (mode !== 'throw') show('throw')
  }
  if (ring.open && /^(Arrow|Tab)/.test(e.key)) {
    e.preventDefault()
    ring.turn(/Left|Up/.test(e.key) || e.shiftKey ? -1 : 1)
    return
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || (e.key === 'Tab' && !menu.hidden)) {
    e.preventDefault()
    if (menu.hidden) openMenu(false, true)
    else {
      const entries = [...visibleItems(), $<HTMLButtonElement>('close-menu')]
      const i = entries.indexOf(document.activeElement as HTMLButtonElement)
      const delta = e.key === 'ArrowUp' || e.shiftKey ? -1 : 1
      entries[i < 0 ? 0 : (i + delta + entries.length) % entries.length].focus()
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
  // Draw at 60 to 90 fps. Displays at 120 Hz skip every second frame.
  if (screen === 'home' || t - lastRender < 10) return
  const dt = t - lastRender
  lastRender = t
  // No hand result at all (e.g. a stalled worker) is not a release.
  if (field.held && pointer?.source === 'hand' && frame && t - frame.timeMs > 420) {
    cancel()
    gestures.resume(t)
    water.wait(t + 250)
  }
  const active = field.active,
    linked = field.linked
  const mark = field.update(t)
  if (active !== field.active || linked !== field.linked) {
    updateActions()
    hint()
  }
  reticle.hidden = !mark
  if (mark) {
    if (reticle.dataset.surface !== mark.surface) reticle.dataset.surface = mark.surface
    // Lay the marker flat on the surface that will be hit.
    const k = 1 + field.strength * 0.32
    const tilt = mark.tilt.map((v) => (v * k).toFixed(4)).join()
    reticle.style.transform = `matrix(${tilt},${mark.x.toFixed(2)},${mark.y.toFixed(2)})`
  }
  path.draw(mark, t)
  stage.render(field.held, dt)
  // Capturing a still can also render the last frame of a collapse.
  if (!stage.immersed && document.body.classList.contains('in-domain')) {
    gestureReset(t)
    domainUI()
  }
  clip.frame(t)
}
// Open the page with ?debug to read how this device copes.
if (new URLSearchParams(location.search).has('debug')) {
  const panel = document.createElement('pre')
  panel.id = 'debug'
  document.body.append(panel)
  setInterval(() => {
    const { pace, level } = stage.quality
    const hand = tracker?.status
    const { depthMs, mapped, gyro } = field.diagnostics
    const { items, web, ash } = field.effects
    const lines = [
      `camera ${hand?.width ?? '-'}×${hand?.height ?? '-'} @ ${hand?.fps || '-'} fps  preview ${hand?.delivered || '-'} fps`,
      `render ${pace ? Math.round(1000 / pace) : '-'} fps  tier ${level}`,
      `hand ${hand?.inferenceMs.toFixed(0) ?? '-'} ms ${hand?.delegate ?? ''}${hand?.trial ? ' (testing GPU)' : ''}`,
      `picture ${hand?.live ? 'live' : 'locked to hand'}`,
      `depth ${depthMs.toFixed(0)} ms ${mapped ? 'ok' : '-'}`,
      `gyro ${gyro ? 'on' : 'off'}`,
      `items ${items}  web ${web}  ash ${ash ? 'on' : 'off'}`,
    ]
    panel.textContent = lines.join('\n')
  }, 500)
}
function resize() {
  if (clip.busy) clip.stop()
  cancel()
  closeRing()
  board.resize()
  stage.resize()
  path.resize()
  updateActions()
}
function pause() {
  cancelAnimationFrame(raf)
  cancel()
  clip.discard()
  if (tracker) stop()
}
function resume() {
  cancelAnimationFrame(raf)
  lastRender = 0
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
controls()
resume()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data === 'offline-unavailable') tip('暫時無法快取手勢模型')
  })
  navigator.serviceWorker.register('./sw.js').catch(() => tip('無法啟用離線快取'))
}
