import { PHYSICS, TOY } from '../config/gameConfig'

export type PrizePosition = [x: number, y: number, z: number]

/** Fill the bed with staggered rows, leaving the chute free as the smaller colliders settle. */
export function buildPrizePile(): PrizePosition[] {
  const { radius } = TOY
  const { floorY, hole, wallX, wallZBack, wallZFront } = PHYSICS
  const spacing = 0.24
  const rowDepth = spacing * Math.sqrt(3) / 2
  const rise = 0.19
  const clearance = radius + 0.005
  const chuteLip = 0.05
  const fits = (x: number, z: number) => x + clearance <= wallX
    && x - clearance >= -wallX
    && z + clearance <= wallZFront
    && z - clearance >= wallZBack
    && (x + clearance <= hole.minX - chuteLip || z + clearance <= hole.minZ - chuteLip)

  let layer: PrizePosition[] = []
  for (let row = 0; row < 7; row++) {
    const z = wallZBack + clearance + row * rowDepth
    for (let column = 0; column < 7; column++) {
      const x = -wallX + clearance + (column + (row % 2) / 2) * spacing
      if (fits(x, z)) layer.push([x, floorY + 0.15, z])
    }
  }

  const pile = [...layer]
  for (let level = 1; level < 5; level++) {
    const below = layer
    const hasSupport = (x: number, z: number) => below.some(([bx, , bz]) =>
      Math.abs(bx - x) < 1e-4 && Math.abs(bz - z) < 1e-4)
    layer = []
    for (const [x, y, z] of below) {
      const aboveX = x + spacing / 2
      const aboveZ = z + rowDepth / 3
      if (fits(aboveX, aboveZ)
        && hasSupport(x + spacing, z)
        && hasSupport(aboveX, z + rowDepth)) {
        layer.push([aboveX, y + rise, aboveZ])
      }
    }
    pile.push(...layer)
  }
  return pile
}
