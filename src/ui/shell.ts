import { icon, type Icon } from './icons'
import type { Kind } from '../models/projectiles'
import type { Tool } from '../types'
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const colors = ['#14bcec', '#f24583', '#ffab37', '#6dddad', '#a386ff', '#fafafa']
export const objects: Record<Kind, string> = {
  ice: '冰晶',
  water: '潑水',
  ink: '彩墨',
  swirl: '便便',
  custom: '自塑物',
}
const names: Record<Tool, string> = {
  throw: '實景投擲',
  make: '手繪造物',
  draw: '空中畫筆',
  ruler: '測量距離',
}
export type Command = Tool | Kind | 'photo' | 'snap' | 'back' | 'clip'
const tools: [Command, string, Icon][] = [
  ['throw', names.throw, 'throw'],
  ['make', names.make, 'make'],
  ['draw', names.draw, 'draw'],
  ['ruler', names.ruler, 'ruler'],
  ['snap', '畫面截圖', 'snap'],
  ['photo', '相機拍照', 'photo'],
  ['clip', '錄製短片', 'camera'],
]
const kinds: [Command, string, Icon][] = [
  ['ice', objects.ice, 'ice'],
  ['water', objects.water, 'water'],
  ['ink', objects.ink, 'ink'],
  ['swirl', objects.swirl, 'swirl'],
  ['custom', objects.custom, 'make'],
  ['back', '返回工具', 'back'],
]
function btn(id: string, ic: Icon, label: string) {
  return `<button class="icon" id="${id}" title="${label}" aria-label="${label}">${icon(ic)}</button>`
}
function entries(items: [Command, string, Icon][]) {
  return items
    .map(
      ([id, name, ic], i) =>
        `<button class="item" data-tool="${id}" style="--i:${i}"><b>${icon(ic)}</b><span>${name}</span></button>`,
    )
    .join('')
}
export function shell() {
  $('app').innerHTML = `
<div id="shade"></div>
<header id="top">

  <div id="system" hidden>
    <button id="lens" title="相機畫質"></button>
    <span id="live" role="status" hidden>啟動中</span>
  </div>
  <nav>
    ${btn('audio', 'sound', '關閉音效')}
    ${btn('help', 'info', '使用說明')}
    ${btn('fullscreen', 'full', '全螢幕')}
    ${btn('flip', 'flip', '切換鏡頭')}
    ${btn('stop', 'close', '退出相機或試玩')}
  </nav>
</header>
<section id="entry">
  <div id="gateway">
    <div id="emblem" aria-hidden="true">
      <svg viewBox="0 0 240 240"><g fill="none" stroke="currentColor">
        <circle cx="120" cy="120" r="100" opacity=".38"/><circle cx="120" cy="120" r="92" stroke-width="3" stroke-dasharray="0.8 6.426"/>
        <path d="M90 32a93 93 0 0 1 60 0m58 58a93 93 0 0 1 0 60m-58 58a93 93 0 0 1-60 0M32 150a93 93 0 0 1 0-60" stroke-width="2"/>
        <path d="M11 120h28m162 0h28M120 11v28m0 162v28"/>
        <path d="M120 18 222 120 120 222 18 120z" opacity=".5"/>
        <path d="m120 8 5 11-5 9-5-9zM8 120l11-5 9 5-9 5zm224 0-11-5-9 5 9 5zM120 232l5-11-5-9-5 9z" fill="#fbbe63" stroke="none"/>
      </g></svg>
      <img src="./mark.svg" alt="" width="96" height="96"/>
    </div>
    <h1>AETHER<span>HAND</span></h1>
    <button id="start" class="solid">${icon('camera')}開啟後鏡頭</button>
    <button id="demo">${icon('play')}照片試玩</button>
  </div>
  <footer><a href="https://commons.wikimedia.org/wiki/File:Sunset_in_Jiufen,_Taiwan_-_July_2023.jpg" target="_blank" rel="noopener">九份 · Jun Jie Yam</a><button id="privacy">相機與隱私</button></footer>
</section>
<div id="loading" hidden role="status">連接後鏡頭中</div>
<section id="hud" hidden>
  <div id="reticle" hidden aria-hidden="true"><i></i></div>
  <div id="aux">
    <button class="glass" id="tune" aria-label="投擲設定"></button>
    <button class="glass" id="finish" hidden>成形</button>
    <div id="palette" class="glass" hidden>
      ${colors.map((color, i) => `<button class="swatch" style="--color:${color}" aria-label="${['藍色', '粉色', '橙色', '綠色', '紫色', '白色'][i]}" aria-pressed="${i === 0}">${icon('check')}</button>`).join('')}
      <input type="range" id="size" min="2" max="24" step="1" value="7" aria-label="畫筆粗細"/>
    </div>
    <div id="measure" hidden><button class="glass" id="calibrate">校正量尺</button><button class="glass" id="pixel" hidden>切回 px</button></div>
    <button id="export" class="glass" hidden>${icon('save')}儲存 GLB</button>
    <button id="freeze" class="glass" aria-pressed="false" hidden>定格</button>
  </div>
  <button id="current" aria-live="polite" title="快速切換"></button>
  <button id="collapse" class="glass" hidden>解除領域</button>
  <div id="lift"><div id="hint"></div><div id="slide">${icon('lift')}<span>上滑選單</span></div></div>
  <div id="actions">
    ${btn('undo', 'undo', '復原上一筆')}
    ${btn('reset', 'clean', '清除畫面')}
    ${btn('snapshot', 'shutter', '畫面截圖')}
  </div>
</section>
<div id="ring" hidden role="dialog" aria-label="掌上選單"></div>
<div id="float" hidden role="dialog" aria-modal="true" aria-label="手勢選單">
 <div class="stack">
   <div id="menu-title"></div>
   <div class="entries" id="tools">${entries(tools)}</div><div class="entries" id="kinds" hidden>${entries(kinds)}</div>
   ${btn('close-menu', 'close', '收起選單')}
   <span id="select-help"></span>
 </div>
</div>
<div id="hand" hidden></div>
<div id="message" hidden role="status"></div>
<button id="countdown" hidden title="取消倒數"></button>
<button id="record" hidden>停止錄影</button>
<dialog id="dialog" aria-labelledby="title"><div class="heading"><h2 id="title"></h2>${btn('close', 'close', '關閉視窗')}</div><div id="body"></div></dialog>`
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

export function showMode(mode: Tool, kind: Kind, live: boolean) {
  const mark: Icon = mode === 'throw' ? (kind === 'custom' ? 'make' : kind) : mode
  $('current').innerHTML =
    icon(mark) + '<span>' + (mode === 'throw' ? objects[kind] : names[mode]) + '</span>'
  $('tune').hidden = mode !== 'throw'
  $('undo').hidden = mode !== 'draw'
  $('measure').hidden = mode !== 'ruler'
  $('palette').hidden = mode !== 'draw' && mode !== 'make' && !(mode === 'throw' && kind === 'ink')
  $('size').hidden = mode !== 'draw'
  $('freeze').hidden = !live || mode === 'throw'
  $('slide').querySelector('span')!.textContent = live ? '張掌開選單' : '上滑開選單'
  $('select-help').textContent = live ? '指向後捏合' : ''
  document
    .querySelectorAll<HTMLElement>('[data-tool]')
    .forEach((b) => b.setAttribute('aria-pressed', String([mode, kind].includes(b.dataset.tool as Tool))))
}
export function help() {
  modal(
    '手勢操作',
    `<div class="help">
  <p><strong>掌上選單</strong>　掌心朝鏡頭，五指撐開 0.4 秒。移向項目後握拳，回到中央握拳可取消。</p>
  <p><strong>完整選單</strong>　食指上滑，指向工具後捏合。</p>
  <p><strong>投擲</strong>　拇指和食指捏出物件，搓動放大，鬆指或甩手投出。虛線圈表示目標太遠。</p>
  <p><strong>潑水</strong>　掌心朝上，手指併攏微彎，上撈後向前甩腕。</p>
  <p><strong>造物</strong>　捏合畫輪廓，接近起點鬆手成形。可從端點續畫，或點「成形」補線。</p>
  <p><strong>蛛絲</strong>　投擲時伸出拇指、食指與小指，中指及無名指彎向掌心。瞄準造物，黏住後捏合拉回。</p>
  <p><strong>彈指</strong>　拇指扣住中指，快速彈開。場上有物件就清場，空場開選單。</p>
  <p><strong>領域展開</strong>　食指和中指交叉，其餘手指收起，停一下。鬆開再比一次即可解除。</p>
  <p><strong>設定</strong>　點鏡頭名稱切換畫質。「大小」可調尺寸、選造物或用觸控施展手勢。</p>
  <p><strong>量尺</strong>　先用已知長度校正，僅能估算同一平面。</p>
  <p><strong>拍攝</strong>　截圖含物件和筆跡，拍照只存原圖。短片最長 10 秒，無聲。</p>
  <p><strong>觸控</strong>　點左下角切換物件，底部上滑開完整選單。長按拖曳，放開投出。</p>
  <p>允許「動作與方向」可減少轉動手機時的落點偏移。</p>
  </div>`,
  )
}
export function privacy() {
  modal(
    '相機與隱私',
    `<p>相機經授權才開啟，離開分頁即關閉。影像在裝置上處理，不上傳，也不啟用麥克風。</p>
  <p>首次實景投擲會下載約 47 MB。深度由單鏡頭估算，未使用 LiDAR。</p>
  <p>MediaPipe 會將效能及使用量指標傳送給 Google。<a href="https://github.com/google-ai-edge/mediapipe#privacy-notice" target="_blank" rel="noopener">查看說明</a></p>
  <p>練習背景為 Jun Jie Yam 拍攝的 <a href="https://commons.wikimedia.org/wiki/File:Sunset_in_Jiufen,_Taiwan_-_July_2023.jpg" target="_blank" rel="noopener">九份夕陽</a>，採 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> 授權。</p>`,
  )
}
