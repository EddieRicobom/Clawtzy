const badgePath = `${import.meta.env.BASE_URL}cobblemon/jar/assets/cobblemon/textures/item/poke_balls/poke_ball.png`

/** Generates the arcade receipt for a capture. */
export async function createShareCard(opts: {
  title: string
  toyLine: string
  statLine: string
  footer: string
}): Promise<Blob | null> {
  const w = 640
  const h = 360
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#223e45')
  grad.addColorStop(1, '#101623')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  ctx.strokeStyle = '#72948e'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(18, 18, w - 36, h - 36, 20)
  ctx.stroke()
  ctx.fillStyle = '#9ce4c7'
  ctx.fillRect(40, 135, 50, 3)
  ctx.fillStyle = '#fff5dc'
  ctx.font = 'bold 44px system-ui, sans-serif'
  ctx.fillText(opts.title, 40, 113, 460)
  ctx.font = 'bold 26px system-ui, sans-serif'
  ctx.fillText(opts.toyLine, 40, 193, 540)
  ctx.fillStyle = '#c7d5d4'
  ctx.font = '22px system-ui, sans-serif'
  ctx.fillText(opts.statLine, 40, 233, 540)
  ctx.fillStyle = '#9ce4c7'
  ctx.font = '16px system-ui, sans-serif'
  ctx.fillText(opts.footer, 40, 305, 540)

  const badge = new Image()
  badge.src = badgePath
  try {
    await badge.decode()
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(badge, 514, 63, 76, 76)
  } catch {
    // Keep text available if the optional artwork cannot be loaded.
  }
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'))
}

export function downloadShareCard(blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'clawtzy-capture.png'
  document.body.append(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
