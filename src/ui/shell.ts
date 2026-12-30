import type { Tool } from '../types'
import { icon, type Icon } from './icons'

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const tools = [
  ['throw', '3D 投擲', '按住任一物件，朝籃子拋出', '捏住物件，往籃子揮動再放開'],
  ['make', '畫出立體物件', '畫一個封閉輪廓，放開後變成玩具', '捏合畫出封閉輪廓，鬆開成形'],
  ['draw', '空中畫筆', '按住拖曳畫畫，可切換筆色', '捏合後移動食指作畫，鬆開收筆'],
  ['ruler', '測量距離', '拖曳連接兩點，量出畫面距離', '捏住起點，移到終點再放開'],
  ['snap', '畫面截圖', '保存含物件、畫筆或量尺的畫面', ''],
  ['photo', '相機拍照', '倒數三秒，拍下純相機影像', ''],
] as const
export const colors = ['#f27136', '#249685', '#5288dc', '#ffc143', '#9e75ca', '#292b30']
export type Command = Tool | 'snap' | 'photo'
function btn(id: string, ic: Icon, label: string, style = '') {
  return `<button id="${id}" class="icon ${style}" title="${label}" aria-label="${label}">${icon(ic)}</button>`
}

export function shell() {
  $('app').innerHTML = `
  <header>
    <div class="brand"><img src="./mark.svg" alt="" width="38" height="38"/>AetherHand</div>
    <nav>
      ${btn('flip', 'flip', '切換前後鏡頭')}
      <button id="camera">${icon('camera')}<span>開啟相機</span></button>
      <i></i>
      ${btn('audio', 'sound', '關閉音效')}
      ${btn('help', 'info', '使用說明')}
      ${btn('fullscreen', 'full', '全螢幕')}
    </nav>
  </header>
  <aside id="context">
    <div id="current" aria-live="polite"></div>
    <div id="score" aria-live="polite" aria-atomic="true">${icon('score')}<span id="count">0</span><span>次投中</span></div>
  </aside>
  <span id="live" hidden>等待手勢</span>
  <button class="light" id="freeze" hidden aria-pressed="false">定格畫面</button>
  <div id="palette" hidden>
    ${colors.map((color, i) => `<button class="swatch" style="--color:${color}" aria-label="${['橘色', '綠色', '藍色', '黃色', '紫色', '黑色'][i]}" aria-pressed="${i === 0}">${icon('check')}</button>`).join('')}
    <input type="range" id="size" min="2" max="24" step="1" value="7" aria-label="畫筆粗細"/>
  </div>
  <div id="measure" hidden><button class="light" id="calibrate">校正量尺</button><button class="light" id="pixel" hidden>切回 px</button></div>
  <button id="export" class="light" title="匯出最新的立體物件" hidden>${icon('save')}儲存 GLB</button>
  <div id="actions">
    ${btn('undo', 'undo', '復原上一筆', 'light')}
    ${btn('reset', 'reset', '重設桌面', 'light')}
    ${btn('snapshot', 'snap', '畫面截圖', 'light')}
  </div>
  <div id="launcher">
    <p id="hint"></p>
    <button id="menu" aria-haspopup="dialog" aria-expanded="false" title="食指向上滑，或按鍵盤 ↑">
      ${icon('menu')}<span>工具選單</span><kbd>${icon('up')}</kbd>
    </button>
  </div>
  <div id="float" hidden role="dialog" aria-modal="true" aria-label="工具選單">
    <div id="choices">
    ${tools.map(([id, title]) => `<button data-tool="${id}"><b>${icon(id)}</b><span>${title}</span></button>`).join('')}
    ${btn('close-menu', 'close', '收起選單', 'light')}
    </div>
  </div>
  <div id="hand" hidden></div>
  <div id="message" hidden role="status"></div>
  <button id="countdown" hidden title="取消拍照"></button>
  <dialog id="dialog" aria-labelledby="title">
    <div class="heading"><h2 id="title"></h2>${btn('close', 'close', '關閉視窗')}</div>
    <div id="body"></div>
  </dialog>`
}

export function modal(title: string, body: string) {
  $('title').textContent = title
  $('body').innerHTML = body
  const dialog = $<HTMLDialogElement>('dialog')
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
let tipTimer: number
export function tip(message: string, delay = 2400) {
  clearTimeout(tipTimer)
  $('message').textContent = message
  $('message').hidden = false
  tipTimer = window.setTimeout(() => ($('message').hidden = true), delay)
}
export function buttonLabel(b: HTMLElement, label: string) {
  b.setAttribute('aria-label', label)
  b.title = label
}

export function throwHint(live: boolean, held: boolean, aimed: boolean) {
  const next = held ? (aimed ? '已對準籃口，鬆開投擲' : '朝籃口移動，等虛線變綠') : tools[0][live ? 3 : 2]
  const hint = $('hint')
  if (hint.textContent !== next) hint.textContent = next
}

export function showMode(mode: Tool, live: boolean) {
  const item = tools.find((x) => x[0] === mode)!
  $('current').textContent = item[1]
  $('hint').textContent = item[live ? 3 : 2]
  $('score').hidden = mode !== 'throw'
  $('undo').hidden = mode !== 'draw'
  $('measure').hidden = mode !== 'ruler'
  $('palette').hidden = mode !== 'draw' && mode !== 'make'
  $('size').hidden = mode !== 'draw'
  $('live').hidden = !live
  $('freeze').hidden = !live || mode === 'throw'
  $('menu').querySelector('span')!.textContent = live ? '食指上滑' : '工具選單'
  buttonLabel($('menu'), live ? '工具選單，食指向上滑' : '工具選單，或按鍵盤 ↑')
  $('flip').hidden = !live
  $('camera').innerHTML = icon('camera') + '<span>' + (live ? '關閉相機' : '開啟相機') + '</span>'
  document.body.classList.toggle('camera', live)
  buttonLabel($('reset'), mode === 'throw' ? '重設桌面' : '清除畫面')
  document
    .querySelectorAll('[data-tool]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-tool') === mode)))
}

export function help() {
  modal(
    '使用說明',
    `<p>食指向上滑，即可叫出浮動選單。指向工具後，捏合拇指與食指來選取。也可點擊「工具選單」或按 ↑，按 Esc 返回。</p>
    <div class="how">${tools.map(([id, label, mouse, finger]) => `<section>${icon(id)}<div><strong>${label}</strong><p>${finger || mouse}。</p></div></section>`).join('')}</div>
    <p>量距離或畫圖時，按「定格畫面」可固定背景並繼續操作。量尺先顯示像素。沿已知長度畫線，再按「校正量尺」輸入公分，即可估算同一平面上的距離。</p>
    <p>沒開鏡頭也能用滑鼠和觸控。用按住拖曳代替捏合，在空白桌面往上滑就能開選單。投中後玩具會自動回到桌面。</p><p>手繪玩具最多保留六個。可將最新作品存成 GLB 模型，離開或重設桌面前請先儲存。</p>`,
  )
}
