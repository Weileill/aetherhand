import { $, modal } from './shell'
import type { Tracker } from '../tracking'
import type { Throws } from '../game/throws'
import { formats, type Format } from '../camera/stream'
import { recall, remember } from '../storage'

export function cameraFormat(lens: string): Format {
  const value = recall('camera-' + lens)
  return value && Object.hasOwn(formats, value) ? (value as Format) : 'auto'
}
export function cameraPanel(tracker: Tracker, lens: string) {
  const current = tracker.status
  const label = () => {
    const { width, height, fps } = tracker.status
    return width && height ? width + ' × ' + height + '　' + Math.round(fps) + ' fps' : '相機啟動中'
  }
  modal(
    '相機畫質',
    `<p id="spec" role="status"></p>
  <div class="presets">${Object.entries(formats)
    .map(
      ([key, value]) =>
        '<button data-format="' +
        key +
        '" aria-pressed="' +
        (key === current.format) +
        '">' +
        value +
        '</button>',
    )
    .join('')}</div>
  <p>自動依鏡頭選擇畫質。前後鏡頭分開記憶。</p>`,
  )
  const spec = $('spec')
  spec.textContent = label()
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-format]'))
  for (const b of buttons)
    b.onclick = async () => {
      const choice = b.dataset.format as Format
      buttons.forEach((btn) => (btn.disabled = true))
      spec.textContent = '切換中…'
      try {
        await tracker.setFormat(choice)
        remember('camera-' + lens, choice)
        spec.textContent = label()
        buttons.forEach((btn) => btn.setAttribute('aria-pressed', String(btn === b)))
      } catch {
        spec.textContent = '不支援此設定 · ' + label()
      } finally {
        buttons.forEach((btn) => (btn.disabled = false))
      }
    }
}

export function equipment(
  field: Throws,
  select: (i: number) => void,
  aim: () => void,
  snap: () => void,
  expand: () => void,
) {
  const list = field.designs
  modal(
    '投擲設定',
    `
  <label class="size-label" for="factor">物件大小 <output id="factor-label"></output></label>
  <input type="range" id="factor" min="50" max="200" step="5" value="${Math.round(field.scale * 100)}">
  <div class="presets sizes">${[50, 100, 150, 200].map((n) => '<button data-scale="' + n + '">' + n / 100 + '×</button>').join('')}</div>
  ${
    list.length
      ? `<div class="size-label">造物 <small>${list.length} / 8</small></div>
    <div class="presets designs">${list.map((design, i) => `<button data-design="${i}" aria-pressed="${field.kind === 'custom' && field.selected === i}" aria-label="造物 ${i + 1}"><svg viewBox="0 0 100 100"><polygon fill="${design.color}" points="${design.outline}"/></svg></button>`).join('')}</div>`
      : ''
  }
  <div class="row"><button id="silk" class="solid">瞄準射絲</button><button id="snap" class="solid">彈指</button></div>
  <button id="expand" class="solid">領域展開</button>`,
  )
  const factor = $<HTMLInputElement>('factor')
  const sync = () => {
    field.scale = +factor.value / 100
    $('factor-label').textContent = factor.value + '%'
    document
      .querySelectorAll<HTMLButtonElement>('[data-scale]')
      .forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.scale === factor.value)))
    $('tune').textContent = '大小 ' + field.scale + '×'
  }
  sync()
  factor.oninput = () => {
    sync()
    remember('scale', factor.value)
  }
  document.querySelectorAll<HTMLButtonElement>('[data-scale]').forEach(
    (b) =>
      (b.onclick = () => {
        factor.value = b.dataset.scale!
        sync()
        remember('scale', factor.value)
      }),
  )
  document
    .querySelectorAll<HTMLButtonElement>('[data-design]')
    .forEach((b) => (b.onclick = () => select(+b.dataset.design!)))
  $('silk').onclick = aim
  $('snap').onclick = snap
  $('expand').onclick = expand
}
