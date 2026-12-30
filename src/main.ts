import './ui/base.css'
import './ui/panels.css'
import { GestureEngine, type GestureState } from './gesture'
import { Tracker } from './tracking'
import { Sound } from './audio'
import type { CameraFrame, Point, Spell } from './types'
import { Stage } from './render/stage'
import { catalog, elements } from './ui/catalog'
import { icon } from './ui/icons'
import { el, guideEntry, modal, shell, showSkill, toast } from './ui/shell'
import { Wheel } from './ui/wheel'
import { Recording } from './ui/recording'

shell()
const canvas = el<HTMLCanvasElement>('stage')
const dialog = el<HTMLDialogElement>('dialog')
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const sound = new Sound()
const gestures = new GestureEngine()
const recording = new Recording(canvas, sound)
let muted = false
let index = 0
let live = false
let tracker: Tracker | undefined
let state: GestureState | null = null
let facing: 'user' | 'environment' = 'user'
let hands: 1 | 2 = 1
let selectedElement = 0
let castAt = 0
let releasedAt = 0
let lastSlash = 0
let lastStats = 0
let raf = 0
let lastStep = 0
let prev = 0
let deadline = 0
let startPoint: Point | null = null
let lastInference = 0
let latency = 0
let sequence = 0
let pointer = -1
const selected = () => catalog[index]
const setStatus = (s: string) => {
  if (el('status').textContent !== s) el('status').textContent = s
}
const wheel = new Wheel((i) => {
  selectElement(i)
  if (live) closeMenu()
  else choose(3)
}, closeMenu)

function setup() {
  if (!canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })) {
    el('app').innerHTML =
      '<section class="showcase"><h2>需要 WebGL 2</h2><p>請開啟瀏覽器硬體加速，或改用支援 WebGL 2 的裝置。</p><div class="actions"><a href="./aetherhand.mp4" class="primary">觀看招式展示</a></div></section>'
    throw new Error('WebGL 2 unavailable')
  }
  return new Stage(canvas)
}
const stage = setup()
stage.soft = motion.matches
document.body.classList.toggle('soft', stage.soft)

function selectElement(i: number) {
  selectedElement = i
  stage.orbTint = elements[i].rgb
  toast('元素球已切換為「' + elements[i].label + '」', 1650)
}

function clear() {
  state = null
  wheel.hide()
  gestures.reset()
  stage.clear()
  sound.sustain(null, 0)
  startPoint = null
  pointer = -1
  stage.preview.goal.x = stage.preview.goal.y = 0
  releasedAt = 0
}

function closeMenu() {
  wheel.hide()
  sound.play('cancel')
}

function menu() {
  wheel.show(live)
  sound.play('menu')
}

function slice(a: Point, b: Point, power: number) {
  stage.cut(a, b, power)
  sound.play('cut', power)
  lastSlash = performance.now()
}

function autoSlash(second = false) {
  const pv = stage.preview
  const { x, y } = pv.center,
    r = pv.size
  const slope = second ? 0.85 : -0.6
  slice({ x: x - r, y: y - r * slope }, { x: x + r, y: y + r * slope }, 1)
}

function choose(next: number, quiet = false) {
  index = (next + catalog.length) % catalog.length
  showSkill(index)
  if (live) {
    toast(selected().action)
    return
  }
  clear()
  castAt = performance.now()
  lastStep = 0
  const id = selected().id
  if (id === 'menu') menu()
  else if (id === 'cut') autoSlash()
  else if (!quiet) sound.play(id)
}

function release(crush = false) {
  if (releasedAt) return
  sound.play('release', state?.power ?? 1)
  sound.sustain(null, 0)
  stage.release(crush)
  releasedAt = performance.now()
}

function pointCast(p: Point) {
  if (live) {
    if (state?.active === 'shield') {
      stage.hit(p)
      sound.play('impact')
    }
    return
  }
  const id = selected().id
  if (id === 'cut') {
    if (startPoint && Math.hypot(p.x - startPoint.x, p.y - startPoint.y) > 28) slice(startPoint, p, 1)
    else autoSlash(!lastStep++)
  } else if (id === 'shield') {
    stage.hit(p)
    sound.play('impact')
  } else if (id !== 'menu') release(id === 'orb')
}

function pointerDown(e: PointerEvent) {
  if (dialog.open || wheel.open || pointer !== -1) return
  startPoint = { x: e.clientX, y: e.clientY }
  pointer = e.pointerId
  canvas.setPointerCapture(pointer)
}
canvas.onpointerdown = pointerDown
canvas.onpointermove = (e) => {
  if (pointer !== e.pointerId || !startPoint || live || selected().id === 'cut') return
  const goal = stage.preview.goal
  goal.x = Math.min(innerWidth * 0.21, Math.max(-innerWidth * 0.33, e.clientX - startPoint.x))
  goal.y = Math.min(innerHeight * 0.21, Math.max(-innerHeight * 0.16, e.clientY - startPoint.y))
}
function resetDrag() {
  pointer = -1
  startPoint = null
  stage.preview.goal.x = stage.preview.goal.y = 0
}
canvas.onpointerup = (e) => {
  if (e.pointerId !== pointer) return
  pointCast({ x: e.clientX, y: e.clientY })
  resetDrag()
}
canvas.onpointercancel = resetDrag

function onCamera(frame: CameraFrame) {
  if (!live) return
  const hands = stage.frame(frame)
  lastInference = frame.inferenceMs
  latency = performance.now() - frame.timeMs
  if (dialog.open) {
    state = null
    gestures.reset()
    return
  }
  const before = state
  state = gestures.update(hands, frame.timeMs, innerWidth, innerHeight, wheel.open)
  if (wheel.open) wheel.track(state.points[8], state.pose === 'pinch')
  for (const event of state.events) {
    switch (event.type) {
      case 'cut':
        slice(event.from, event.to, event.power)
        break
      case 'menu':
        menu()
        break
      case 'close':
        closeMenu()
        break
      case 'confirm':
        wheel.confirm()
        break
      case 'clear':
        clear()
        return
      case 'record':
        recording.toggle()
        break
      case 'release':
        release(event.mode === 'crush')
        break
    }
  }
  if (state.active && state.active !== before?.active) {
    releasedAt = 0
    sound.play(state.active, state.power)
  }
  const name = catalog.find((s) => s.id === state!.active)?.title
  let hint = selected().action
  if (!state.points.length) hint = '把手放進鏡頭，張掌停住即可展開護盾'
  if (state.pose === 'thumbUp') hint = '保持拇指朝上即可' + (recording.busy ? '停止錄影' : '倒數錄影')
  if (state.stroke.length) hint = '用食指畫一個完整的圓'
  if (performance.now() - lastSlash < 1120) hint = '空間切割'
  if (name) hint = name
  if (state.active === 'orb')
    hint = elements[selectedElement].label + '元素球 · ' + Math.round(state.power * 100) + '%'
  if (state.active === 'sigil') hint = '畫陣詠唱 · ' + state.layers + ' 層，推掌釋放'
  if (wheel.open) hint = wheel.label ? '捏合以選擇「' + wheel.label + '」' : '張掌向旁揮可關閉'
  setStatus(hint)
}

function leave() {
  sequence++
  recording.stop()
  tracker?.stop()
  tracker = undefined
  live = false
  document.body.classList.remove('live')
  el('mode').textContent = '招式預覽'
  stage.endCamera()
  choose(index, true)
}

async function start() {
  const id = ++sequence
  tracker?.stop()
  clear()
  live = true
  stage.endCamera()
  document.body.classList.add('live')
  el('mode').textContent = '相機模式'
  setStatus('正在啟動相機與手部追蹤…')
  const fail = (error: Error) => {
    if (id !== sequence) return
    if (facing === 'environment') {
      facing = 'user'
      toast('後鏡頭無法使用，已切回前鏡頭。')
      void start()
      return
    }
    leave()
    const message =
      error.name === 'NotAllowedError'
        ? '未取得相機權限。可在瀏覽器的網站設定允許使用相機，或繼續預覽招式。'
        : error.name === 'NotFoundError'
          ? '找不到相機，你仍可使用下方招式預覽。'
          : error.name === 'NotReadableError'
            ? '無法讀取相機，請關閉其他正在使用鏡頭的程式後重試。'
            : error.message
    toast(message, 6000)
  }
  tracker = new Tracker(onCamera, fail)
  try {
    await tracker.start(facing, hands)
    if (id === sequence) {
      setStatus('請把手放進鏡頭')
      if (import.meta.env.PROD && 'serviceWorker' in navigator) {
        void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage('cache-tracking'))
      }
    }
  } catch (err) {
    fail(err as Error)
  }
}

function consent() {
  modal(
    '啟動相機',
    `
    <p>將手掌放進鏡頭，張開五指停住就能展開護盾。所有招式都可用一隻手完成。</p>
    <p>影像只在裝置上處理，不會上傳。MediaPipe 會將效能與使用量指標傳送給 Google，用於測量、除錯與改善服務。
    <a href="https://github.com/google-ai-edge/mediapipe#privacy-notice" target="_blank" rel="noopener">隱私說明</a></p>
    <label class="field">使用方式<select id="hands"><option value="1">手持 · 單手</option><option value="2">立架 · 追蹤雙手</option></select></label>
    <p>特效包含強光。可開啟柔和模式降低亮度與閃動。</p>
    <label class="field">柔和模式<input type="checkbox" id="soft"></label>
    <button id="consent" class="primary">${icon('camera')}同意並開啟相機</button>`,
  )
  setSoft()
  el<HTMLSelectElement>('hands').value = String(hands)
  el('consent').onclick = () => {
    hands = el<HTMLSelectElement>('hands').value === '1' ? 1 : 2
    dialog.close()
    void start()
  }
}

function setSoft() {
  const soft = el<HTMLInputElement>('soft')
  soft.checked = stage.soft
  soft.onchange = () => {
    stage.soft = soft.checked
    document.body.classList.toggle('soft', stage.soft)
  }
}

function settings() {
  modal(
    '設定',
    `
    <label class="field">柔和模式<input type="checkbox" id="soft"></label>
    <label class="field">顯示效能資訊<input type="checkbox" id="debug"></label>
    <label class="field">元素球<select id="element">${elements.map((e, i) => `<option value="${i}">${e.label}</option>`).join('')}</select></label>
    <p>錄影會倒數 3 秒，最長 30 秒。只錄製施法畫面和特效音，不收錄麥克風或操作按鈕。</p>
    <button id="film" class="primary">${icon(recording.busy ? 'stop' : 'record')}${recording.busy ? '停止錄影' : '倒數錄影'}</button>`,
  )
  setSoft()
  const debug = el<HTMLInputElement>('debug')
  debug.checked = !el('stats').hidden
  debug.onchange = () => (el('stats').hidden = !debug.checked)
  const element = el<HTMLSelectElement>('element')
  element.value = String(selectedElement)
  element.onchange = () => selectElement(Number(element.value))
  el('film').onclick = () => {
    dialog.close()
    recording.toggle()
  }
}

function guide() {
  modal(
    '招式圖鑑',
    `<p>${live ? '所有手勢都已開放。選擇招式可切換畫面提示。' : '選一招進入預覽。點擊或拖曳畫面即可試玩。'}</p>
    <div>${catalog.map(guideEntry).join('')}</div>
    <p><strong>倒數錄影</strong>　對鏡頭比讚並停住一秒，倒數三秒後開始錄影。再次比讚可停止。把手移出畫面 1.5 秒即可清除特效。</p>`,
  )
  dialog.querySelectorAll<HTMLButtonElement>('[data-show]').forEach(
    (b, i) =>
      (b.onclick = () => {
        dialog.close()
        choose(i)
      }),
  )
}

function syncSound() {
  sound.mute(muted || document.hidden)
  const button = el('sound')
  button.title = muted ? '開啟音效' : '關閉音效'
  button.setAttribute('aria-label', button.title)
  button.innerHTML = icon(muted ? 'mute' : 'volume')
}
document.addEventListener('pointerdown', () => sound.unlock(), { capture: true })
el('dismiss').onclick = () => dialog.close()
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close()
}
dialog.onclose = () => {
  if (!dialog.open) el('content').replaceChildren()
}
el('enter').onclick = consent
el('exit').onclick = leave
el('cast').onclick = () => {
  if (selected().id === 'shield') {
    stage.hit(stage.preview.center)
    sound.play('impact')
  } else if (['lightning', 'orb', 'sigil'].includes(selected().id)) {
    if (releasedAt) choose(index)
    else release(selected().id === 'orb')
  } else choose(index)
  if (selected().id !== 'menu') toast(selected().demo, 2100)
}
el('settings').onclick = settings
el('guide').onclick = guide
el('previous').onclick = () => choose(index - 1)
el('next').onclick = () => choose(index + 1)
el('flip').onclick = () => {
  if (recording.busy) {
    toast('請先停止錄影再切換鏡頭。')
    return
  }
  facing = facing === 'user' ? 'environment' : 'user'
  void start()
}
el('sound').onclick = () => {
  muted = !muted
  syncSound()
  sound.play('click')
}
el('reset').onclick = () => {
  clear()
  sound.play('cancel')
  toast('已清除特效')
}
el('air').onclick = () => (wheel.open ? closeMenu() : menu())
el('full').hidden = !document.fullscreenEnabled
el('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    toast('此瀏覽器目前無法切換全螢幕。')
  }
}
document.querySelectorAll<HTMLButtonElement>('.skill').forEach((b, i) => (b.onclick = () => choose(i)))

window.addEventListener('keydown', (e) => {
  if (dialog.open || e.altKey || e.ctrlKey || e.metaKey) return
  sound.unlock()
  if (e.key === 'Escape') {
    if (live) {
      if (wheel.open) closeMenu()
      else leave()
    }
    return
  }
  if (e.key === 'ArrowRight') choose(index + 1)
  else if (e.key === 'ArrowLeft') choose(index - 1)
  else if (/^[1-6]$/.test(e.key)) choose(Number(e.key) - 1)
  else if (e.key === ' ' && !live && e.target === document.body) {
    e.preventDefault()
    choose(index)
  }
})

function render(t: number) {
  if (document.hidden) return
  // Preserve fractional timing on high-refresh panels (90, 120, 144 Hz).
  if (prev && t + 1 < deadline) {
    raf = requestAnimationFrame(render)
    return
  }
  deadline = (prev && t - deadline < 16 ? deadline : t) + 1000 / 60
  const dt = prev ? Math.min(1, (t - prev) * 0.001) : 1 / 60
  prev = t
  const id = selected().id
  const elapsed = t - castAt
  if (!live) {
    if (id === 'cut' && !dialog.open && !stage.soft) {
      if (!lastStep && elapsed > 490 && t - lastSlash > 460) {
        autoSlash(true)
        lastStep++
      }
      if (t - lastSlash > 2450) {
        lastStep = 0
        castAt = t
        autoSlash()
      }
    }
    if (releasedAt && t - releasedAt > 940) {
      releasedAt = 0
      castAt = t
      sound.play(id, 0.42)
    }
  }
  const sustaining: Spell | null = live ? (state?.active ?? null) : elapsed < 4800 ? id : null
  sound.sustain(
    dialog.open || releasedAt ? null : sustaining,
    live ? (state?.power ?? 0) : Math.min(1, elapsed / 1250),
  )
  stage.draw(dt, live ? null : id, state, wheel.open, recording.recorder.recording)
  if (!el('stats').hidden && t - lastStats > 350) {
    lastStats = t
    el('stats').textContent =
      stage.quality.fps +
      ' FPS   ' +
      ['L', 'M', 'H'][stage.quality.level] +
      (live
        ? '\n推論 ' +
          lastInference.toFixed(1) +
          ' ms\n擷取到結果 ' +
          latency.toFixed(1) +
          ' ms\n' +
          (state?.pose ?? '')
        : '')
  }
  raf = requestAnimationFrame(render)
}
function pause() {
  cancelAnimationFrame(raf)
  if (live) leave()
  else recording.stop()
  sound.mute(true)
}
window.addEventListener('resize', () => stage.resize())
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
  else {
    syncSound()
    prev = 0
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(render)
  }
})
window.addEventListener('pagehide', pause)
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  pause()
  toast('圖形處理中斷，正在恢復。')
})
function resume() {
  stage.resize()
  syncSound()
  prev = 0
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(render)
}
window.addEventListener('pageshow', (event) => {
  if (event.persisted) resume()
})
canvas.addEventListener('webglcontextrestored', resume)
syncSound()
choose(0, true)
raf = requestAnimationFrame(render)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data === 'offline-unavailable') toast('追蹤模型暫時無法離線使用。')
  })
  navigator.serviceWorker.register('./sw.js').catch(() => toast('無法啟用離線快取。'))
}
