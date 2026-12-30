import { readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { relative, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Generate a scoped cache with a content-derived version. The preview does
// not need the tracking worker, inference binary or model. Cache those only
// once the user has enabled the camera and initialized it successfully.
const dist = new URL('../dist/', import.meta.url)
const digest = createHash('sha256')
const shell = [],
  tracking = [],
  spatial = [],
  hashes = {}
for (const file of (await readdir(dist, { recursive: true, withFileTypes: true })).filter((f) =>
  f.isFile(),
)) {
  const path = relative(fileURLToPath(dist), join(file.parentPath, file.name)).replaceAll('\\', '/')
  if (path === 'sw.js') continue
  const content = await readFile(new URL(path, dist))
  digest.update(path).update(content)
  if (path.startsWith('wasm/') && !/\.(js|wasm)$/.test(path)) continue
  if (path.startsWith('models/') && path.endsWith('.txt')) continue
  if (/^(models\/(depth-|efficientdet)|assets\/((depth|objects)\.worker|ort-wasm))/.test(path))
    spatial.push(path)
  else if (/^(models\/|wasm\/|assets\/vision\.worker)/.test(path)) tracking.push(path)
  else shell.push(path)
  // Large files keep their own cache across releases while unchanged.
  if (!shell.includes(path)) hashes[path] = createHash('sha256').update(content).digest('hex').slice(0, 14)
}
const worker = await readFile(new URL('./worker.js', import.meta.url), 'utf8')
const version = digest.update(worker).digest('hex').slice(0, 14)
const lists = JSON.stringify({ shell, tracking, spatial, version, hashes })
await writeFile(new URL('sw.js', dist), 'const manifest=' + lists + '\n' + worker)
