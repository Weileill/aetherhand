import type { DepthMap } from '../tracking/depth'
import { fromScene, metres } from '../tracking/scale'

/** Distances for the practice photo, estimated once with the same network.
 * Gray levels are its inverse depth. Trying the app needs no model download.
 * Everything is moved closer, so that the hills are in reach as well. */
export async function scenery(url: string): Promise<DepthMap> {
  const image = new Image()
  image.src = url
  await image.decode()
  const { naturalWidth: width, naturalHeight: height } = image
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  const { data } = ctx.getImageData(0, 0, width, height)
  const raw = Float32Array.from({ length: width * height }, (_, i) => data[4 * i])
  const near = raw.slice().sort()[Math.floor(raw.length * 0.968)]
  const fit = fromScene(near)!
  return { width, height, distance: raw.map((v) => metres(v, fit) / 2), luma: new Uint8Array(0), time: 0 }
}
