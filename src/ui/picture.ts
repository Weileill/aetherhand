import type { CameraFrame } from '../types'
import { icon } from './icons'
import { $, modal, tip } from './shell'

export function compose(stage: HTMLCanvasElement, ink: HTMLCanvasElement) {
  const picture = document.createElement('canvas')
  picture.width = stage.width
  picture.height = stage.height
  const ctx = picture.getContext('2d')!
  ctx.drawImage(stage, 0, 0)
  ctx.drawImage(ink, 0, 0, picture.width, picture.height)
  return picture
}

export function photo(frame: CameraFrame) {
  const picture = document.createElement('canvas')
  picture.width = frame.source.width
  picture.height = frame.source.height
  const ctx = picture.getContext('2d')!
  if (frame.mirrored) {
    ctx.translate(picture.width, 0)
    ctx.scale(-1, 1)
  }
  ctx.drawImage(frame.source, 0, 0)
  return picture
}

export function preview(canvas: HTMLCanvasElement, raw: boolean) {
  canvas.toBlob((blob) => {
    if (!blob) {
      tip('圖片無法儲存，請再試一次')
      return
    }
    const url = URL.createObjectURL(blob)
    const file = new File([blob], `AetherHand-${raw ? 'photo' : 'screen'}-${Date.now()}.png`, {
      type: 'image/png',
    })
    const share = navigator.canShare?.({ files: [file] })
    modal(
      raw ? '相機照片' : '畫面截圖',
      `<img alt="圖片預覽" src="${url}"/>
    <div class="row"><a id="save" class="solid" download="${file.name}" href="${url}">${icon('save')}儲存圖片</a>
      ${share ? `<button id="share" class="solid">${icon('share')}分享</button>` : ''}</div>`,
    )
    if (share)
      $('share').onclick = async () => {
        try {
          await navigator.share({ files: [file] })
        } catch (err) {
          if ((err as Error).name !== 'AbortError') $('share').textContent = '請改用儲存'
        }
      }
    $('dialog').addEventListener('close', () => URL.revokeObjectURL(url), { once: true })
  }, 'image/png')
}
