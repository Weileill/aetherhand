const paths = {
  book: '<path d="M12 6c-3-2-6-2-10-2v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-4 0-7 0-10 2Zm0 0v14"/>',
  volume: '<path d="M11 4 5 9H2v6h3l6 5zM15 8c2 2 2 6 0 8m3-11c4 4 4 10 0 14"/>',
  mute: '<path d="M11 4 5 9H2v6h3l6 5zM16 9l6 6m0-6-6 6"/>',
  settings:
    '<path d="m9.3 4 .6-2h4.2l.6 2 2.1 1.2 2.1-.5 2.2 3.7-1.5 1.7v3.8l1.5 1.7-2.2 3.7-2.1-.5-2.1 1.2-.6 2H9.9l-.6-2-2.1-1.2-2.1.5-2.2-3.7 1.5-1.7v-3.8L2.9 8.4l2.2-3.7 2.1.5Z"/><circle cx="12" cy="12" r="3.5"/>',
  camera: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m16 10 6-3v10l-6-3"/>',
  fullscreen: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
  play: '<path d="m8 4 12 8-12 8Z" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="11" stroke="none"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  close: '<path d="m5 5 14 14M5 19 19 5"/>',
  switch: '<path d="m16 3 4 4-4 4M3 12c0-3 2-5 5-5h12M8 21l-4-4 4-4m13-1c0 3-2 5-5 5H4"/>',
  record: '<circle cx="12" cy="12" r="9.6"/><circle cx="12" cy="12" r="5.5" stroke="none" fill="#ff675e"/>',
  stop: '<rect x="5" y="5" width="14" height="14" fill="#ff6969" stroke="none" rx="2"/>',
  clear:
    '<path d="m10 3-2.3 6.5L2 12l5.7 2.5L10 21l2.5-6.5L18 12l-5.5-2.5Zm9 0v5m-2.5-2.5h5M19 17v4m-2-2h4"/>',
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  share: '<path d="M12 14V2m-5 5 5-5 5 5M6 10H3v11h18V10h-3"/>',
  menu: '<path d="m12 2 10 6-10 6L2 8Zm-10 11 10 6 10-6M5 18l7 4 7-4"/>',
}
export function icon(key: keyof typeof paths) {
  return `<svg viewBox="0 0 24 24" class="icon" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${paths[key]}</svg>`
}
