import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile } from 'node:fs/promises'

// Keep both halves of the runtime and its notices on the locked npm version.
// The model is checked in so that npm run build never fetches an unpinned URL.
const model = new URL('../public/models/hand_landmarker.task', import.meta.url)
const hash = createHash('sha256')
  .update(await readFile(model))
  .digest('hex')
if (hash !== 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1') {
  throw new Error('hand_landmarker.task 校驗失敗，請從 Git 還原模型。')
}

const vision = new URL('.', import.meta.resolve('@mediapipe/tasks-vision'))
const wasm = new URL('../public/wasm/', import.meta.url)
await mkdir(wasm, { recursive: true })
for (const name of [
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
  'LICENSE',
  'NOTICE',
]) {
  const path = name.includes('.') ? 'wasm/' + name : name
  await copyFile(new URL(path, vision), new URL(name, wasm))
}
