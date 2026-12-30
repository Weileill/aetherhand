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
    <span id="lens"></span>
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
    <p class="caption">用手勢，在眼前的世界投出立體物件</p>
    <button id="start" class="solid">${icon('camera')}開啟後鏡頭</button>
    <button id="demo">${icon('play')}用照片試玩</button>
  </div>
  <footer><a href="https://commons.wikimedia.org/wiki/File:Sunset_in_Jiufen,_Taiwan_-_July_2023.jpg" target="_blank" rel="noopener">九份 · Jun Jie Yam</a><button id="privacy">相機與隱私</button></footer>
</section>
<div id="loading" hidden role="status">連接後鏡頭中</div>
<section id="hud" hidden>
  <div id="reticle" hidden aria-hidden="true"><i></i></div>
  <div id="aux">
    <div id="palette" class="glass" hidden>
      ${colors.map((color, i) => `<button class="swatch" style="--color:${color}" aria-label="${['藍色', '粉色', '橙色', '綠色', '紫色', '白色'][i]}" aria-pressed="${i === 0}">${icon('check')}</button>`).join('')}
      <input type="range" id="size" min="2" max="24" step="1" value="7" aria-label="畫筆粗細"/>
    </div>
    <div id="measure" hidden><button class="glass" id="calibrate">校正量尺</button><button class="glass" id="pixel" hidden>切回 px</button></div>
    <button id="export" class="glass" hidden>${icon('save')}儲存 GLB</button>
    <button id="freeze" class="glass" aria-pressed="false" hidden>定格</button>
  </div>
  <button id="current" aria-live="polite" title="快速切換"></button>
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
  $('undo').hidden = mode !== 'draw'
  $('measure').hidden = mode !== 'ruler'
  $('palette').hidden = mode !== 'draw' && mode !== 'make' && !(mode === 'throw' && kind === 'ink')
  $('size').hidden = mode !== 'draw'
  $('freeze').hidden = !live || mode === 'throw'
  $('slide').querySelector('span')!.textContent = live ? '張開手掌開選單' : '上滑選單'
  $('select-help').textContent = live ? '指向工具，捏合選取' : '點選工具'
  document
    .querySelectorAll<HTMLElement>('[data-tool]')
    .forEach((b) => b.setAttribute('aria-pressed', String([mode, kind].includes(b.dataset.tool as Tool))))
}
export function help() {
  modal(
    '手勢操作',
    `<div class="help">
  <p><strong>掌上選單</strong>　掌心朝鏡頭，五指張開停約半秒，手掌四周會出現環形選單。手往想要的項目移一點，亮起後握拳選取。在中央握拳、把手移開或翻面都會取消。八個項目位置固定，熟了可以直接往那個方向移。</p>
  <p><strong>食指上滑</strong>　只伸食指，其他手指收起，向上滑叫出完整選單，截圖、拍照、錄影和量尺都在這裡。指向一列，再捏合拇指和食指選取。</p>
  <p><strong>捏合成形</strong>　拇指和食指靠攏，稍微留縫也可以。小幅搓動讓物件變大。虛線是預計的飛行路線，圓環平貼在會打中的表面上。對準後鬆指，或向前甩出。</p>
  <p><strong>潑水</strong>　選「實景投擲」裡的「潑水」。掌心朝上，手指微彎向上撈。等掌中聚水後，手腕向前快速一甩。慢慢把手翻回來就會放掉水。</p>
  <p><strong>手繪造物</strong>　選色，捏合畫出封閉輪廓。鬆手成形後再次捏合即可投出。離開前可將最新造物匯出為 GLB。</p>
  <p><strong>量尺與畫筆</strong>　可定格背景再標記。量尺依已知長度校正，僅適合估算同一平面。截圖會保留標記，拍照只留下相機原圖。</p>
  <p><strong>錄製短片</strong>　選好物件後再選錄影，倒數三秒開始。只錄畫面，最長十秒。點「停止錄影」可提前結束，切到背景會取消。</p>
  <p><strong>觸控與滑鼠</strong>　點左下角的物件名稱開環形選單，從底部向上滑或按 ↑ 開完整選單。長按、拖曳再放開即可投擲。按 Esc 返回。</p>
  <p>整圈代表已估出表面，四角代表辨識到物件，虛線圈代表前方太遠，丟出去會直接飛走。遠近是用單張影像和你的手掌大小估算的，初次載入期間仍可投擲。</p>
  <p>手機詢問「動作與方向」時請允許，物件才能在你轉動手機時留在原地。純色或逆光的場景準確度較低。</p>
  </div>`,
  )
}
export function privacy() {
  modal(
    '相機與隱私',
    `<p>按下開啟後才會要求鏡頭權限，預設使用後鏡頭。手勢、物件和相對深度都在裝置上分析，不上傳影像，不開啟麥克風。離開分頁即停止相機。</p>
  <p>第一次實景投擲會在背景下載約 47 MB 的額外模型與運算程式。深度來自單鏡頭估算，未使用 LiDAR。</p>
  <p>MediaPipe 會將效能及使用量指標傳送給 Google。<a href="https://github.com/google-ai-edge/mediapipe#privacy-notice" target="_blank" rel="noopener">查看說明</a></p>
  <p>練習背景為 Jun Jie Yam 拍攝的 <a href="https://commons.wikimedia.org/wiki/File:Sunset_in_Jiufen,_Taiwan_-_July_2023.jpg" target="_blank" rel="noopener">九份夕陽</a>，採 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> 授權。</p>`,
  )
}
