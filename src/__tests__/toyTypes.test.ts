import { describe, expect, it } from 'vitest'
import { TOY, TOY_TYPES, TOY_TYPE_MAP, rollToyType } from '../config/gameConfig'
import { buildCobblemonGeometry } from '../game/cobblemonGeometry'

describe('toy types', () => {
  it('map covers every type with consistent keys', () => {
    for (const def of TOY_TYPES) {
      expect(TOY_TYPE_MAP[def.key]).toBe(def)
    }
  })

  it('includes 50 distinct species with local models and textures', () => {
    expect(TOY_TYPES).toHaveLength(50)
    expect(new Set(TOY_TYPES.map(({ dex }) => dex)).size).toBe(50)
    expect(new Set(TOY_TYPES.map(({ key }) => key)).size).toBe(50)
    for (const { key, model, texture } of TOY_TYPES) {
      expect(model).toBe(`cobblemon/${key}/model.geo.json`)
      expect(texture).toBe(`cobblemon/${key}/texture.png`)
    }
  })

  it('bakes a parent bone rotation and box UVs within the prize collider', () => {
    const geometry = buildCobblemonGeometry({
      'minecraft:geometry': [{
        description: { texture_width: 32, texture_height: 32 },
        bones: [
          { name: 'root', pivot: [0, 0, 0], rotation: [0, 0, 90] },
          { name: 'child', parent: 'root', pivot: [0, 0, 0], cubes: [
            { origin: [0, 0, 0], size: [2, 4, 6], uv: [0, 0], mirror: true },
          ] },
        ],
      }],
    }, TOY.radius * 2)
    geometry.computeBoundingBox()

    const { x, y } = geometry.boundingBox!.max
    const uv = geometry.getAttribute('uv')
    expect(x / y).toBeCloseTo(2)
    expect(uv.count).toBe(36)
    expect(uv.getX(0)).toBeGreaterThan(uv.getX(2))
    expect(geometry.boundingSphere?.radius).toBeCloseTo(TOY.radius, 5)
    geometry.dispose()
  })

  it('rollToyType respects the catalogue boundaries', () => {
    expect(rollToyType(() => 0).key).toBe(TOY_TYPES[0].key)
    expect(rollToyType(() => 0.999999).key).toBe(TOY_TYPES[TOY_TYPES.length - 1].key)
  })

  it('gives every species an equal interval in the draw', () => {
    TOY_TYPES.forEach((species, index) => {
      expect(rollToyType(() => (index + 0.01) / TOY_TYPES.length)).toBe(species)
      expect(rollToyType(() => (index + 0.99) / TOY_TYPES.length)).toBe(species)
    })
  })
})
