import { CanvasTexture, type Texture } from 'three'

export function withCobblemonOverlay(base: Texture, overlay?: Texture): Texture {
  if (!overlay) return base
  const source = base.image as HTMLImageElement
  const canvas = document.createElement('canvas')
  canvas.width = source.naturalWidth
  canvas.height = source.naturalHeight
  const context = canvas.getContext('2d')!
  context.imageSmoothingEnabled = false
  context.drawImage(source, 0, 0)
  context.drawImage(overlay.image as HTMLImageElement, 0, 0, canvas.width, canvas.height)
  return new CanvasTexture(canvas)
}
