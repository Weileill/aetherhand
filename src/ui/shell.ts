import { catalog, elements, emblem, type Skill } from './catalog'
import { icon } from './icons'

export function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}

function control(id: string, name: Parameters<typeof icon>[0], label: string, text = false) {
  return `<button id="${id}" class="control" title="${label}" aria-label="${label}">${icon(name)}${text ? `<span>${label}</span>` : ''}</button>`
}

export function shell() {
  el('app').innerHTML = `
    <header>
      <div class="brand"><img src="./mark.svg" width="47" height="41" alt="" />A<span>ETHER</span>H<span>AND</span></div>
      <span id="mode" class="mode">招式預覽</span>
      <nav aria-label="工具">
        ${control('guide', 'book', '招式圖鑑', true)}
        <b class="divider"></b>
        ${control('sound', 'volume', '音效')}
        ${control('settings', 'settings', '設定')}
        ${control('full', 'fullscreen', '全螢幕')}
      </nav>
    </header>
    <section class="showcase" aria-label="招式預覽">
      <div id="description" aria-live="polite">
        <div class="rune"><i></i><span id="english"></span></div>
        <h1 id="title"></h1>
        <p id="action"></p>
      </div>
      <div class="actions">
        <button id="enter" class="primary">${icon('camera')}啟動相機</button>
        <button id="cast" class="secondary">${icon('play')}試放招式</button>
      </div>
    </section>
    <div id="wheel" hidden>
      <div class="air">
        <div class="air-head">選擇元素</div>
        <div id="element-list">${elements.map((e, i) => `<button style="--hue:${e.color};--i:${i}" data-element="${i}">${emblem(catalog[e.skill])}<span>${e.label}</span></button>`).join('')}</div>
        <p id="air-tip">選擇元素，試放不同的元素球</p>
        <button id="close-air" aria-label="收起選單">${icon('close')}</button>
      </div>
    </div>
    <div id="cursor" hidden></div>
    <nav id="skills" aria-label="切換招式">
      ${control('previous', 'left', '上一招')}
      <div class="rail">
        ${catalog
          .map(
            (
              s,
              i,
            ) => `<button data-index="${i}" class="skill" style="--hue:${s.color}" aria-label="${s.title}" title="${s.demo}">
          <span class="stone"><i></i>${emblem(s)}</span>
          <span class="skill-name">${s.title}</span>
        </button>`,
          )
          .join('')}
      </div>
      ${control('next', 'right', '下一招')}
    </nav>
    <div id="live">
      <p id="status" aria-live="polite"></p>
      <div id="toolbar">
        ${control('exit', 'back', '結束相機')}
        ${control('air', 'menu', '元素選單')}
        ${control('rec', 'record', '倒數錄影')}
        ${control('reset', 'clear', '清除特效')}
        ${control('flip', 'switch', '切換鏡頭')}
      </div>
    </div>
    <div id="countdown" hidden></div>
    <button id="timer" aria-label="結束錄製" title="停止錄影" hidden></button>
    <span id="toast" role="status" hidden></span>
    <output id="stats" hidden></output>
    <dialog id="dialog" aria-labelledby="dialog-title">
      <div class="modal">
        <div class="modal-top"><h2 id="dialog-title"></h2>${control('dismiss', 'close', '關閉')}</div>
        <div id="content"></div>
      </div>
    </dialog>`
}

export function showSkill(i: number) {
  const skill = catalog[i]
  el('english').textContent = skill.en
  el('title').textContent = skill.title
  el('action').textContent = skill.action
  document.documentElement.style.setProperty('--accent', skill.color)
  document.querySelectorAll<HTMLButtonElement>('.skill').forEach((b, j) => {
    b.setAttribute('aria-pressed', String(i === j))
  })
  el('description').animate(
    [
      { opacity: 0.1, transform: 'translateY(6px)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 240, easing: 'ease-out' },
  )
}

export function guideEntry(skill: Skill, i: number) {
  return `<button class="entry" data-show="${i}" style="--hue:${skill.color}">
    ${emblem(skill)}<span><strong>${skill.title}</strong>${skill.detail}</span>${icon('right')}
  </button>`
}

export function modal(title: string, content: string) {
  el('dialog-title').textContent = title
  el('content').innerHTML = content
  el<HTMLDialogElement>('dialog').showModal()
  el('dialog').scrollTop = 0
}

let timer: number
export function toast(text: string, delay = 2600) {
  clearTimeout(timer)
  const t = el('toast')
  t.textContent = text
  t.hidden = false
  timer = window.setTimeout(() => (t.hidden = true), delay)
}
