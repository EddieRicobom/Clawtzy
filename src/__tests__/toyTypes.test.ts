import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import pikachuModel from '../../public/cobblemon/jar/assets/cobblemon/bedrock/pokemon/models/0025_pikachu/pikachu_male.geo.json'
import pikachuAnimation from '../../public/cobblemon/jar/assets/cobblemon/bedrock/pokemon/animations/0025_pikachu/pikachu.animation.json'
import yveltalModel from '../../public/cobblemon/source/blockbench/pokemon/gen6/0717_yveltal/yveltal.geo.json'
import yveltalAnimation from '../../public/cobblemon/source/blockbench/pokemon/gen6/0717_yveltal/yveltal.animation.json'
import buzzwoleModel from '../../public/cobblemon/source/blockbench/pokemon/gen7/0794_buzzwole/buzzwole.geo.json'
import buzzwoleAnimation from '../../public/cobblemon/source/blockbench/pokemon/gen7/0794_buzzwole/buzzwole.animation.json'
import { TOY, TOY_TYPES, TOY_TYPE_MAP, rollToyType } from '../config/gameConfig'
import { prepareCobblemonIdle } from '../game/cobblemonAnimation'
import { buildCobblemonGeometry, buildCobblemonRig } from '../game/cobblemonGeometry'

const addonDocuments = import.meta.glob('../../public/cobblemon/addons/**/assets/**/*.json', {
  eager: true, import: 'default',
})
const addonTextures = import.meta.glob('../../public/cobblemon/addons/**/assets/**/*.png')

describe('toy types', () => {
  it('map covers every type with consistent keys', () => {
    for (const def of TOY_TYPES) {
      expect(TOY_TYPE_MAP[def.key]).toBe(def)
    }
  })

  it('includes all 1025 species with a visual for each', () => {
    expect(TOY_TYPES).toHaveLength(1025)
    expect(new Set(TOY_TYPES.map(({ dex }) => dex)).size).toBe(1025)
    expect(new Set(TOY_TYPES.map(({ key }) => key)).size).toBe(1025)
    expect(TOY_TYPES.filter(({ substitute }) => !substitute)).toHaveLength(959)
    for (const { model, texture, animation, substitute } of TOY_TYPES) {
      expect(model).toMatch(/^cobblemon\/(jar|source|addons)\//)
      expect(texture).toMatch(/^cobblemon\/(jar|source|addons)\//)
      if (animation) expect(animation).toMatch(/^cobblemon\/(jar|source|addons)\//)
      expect(model.endsWith('/substitute.geo.json')).toBe(Boolean(substitute))
    }
  })

  it.each(TOY_TYPES.filter(({ model }) => model.startsWith('cobblemon/addons/')))(
    'renders the imported $name prize and plays its original idle in the Pokédex',
    ({ model, texture, textureOverlay, animation, idleAnimation }) => {
      expect(animation).toBeDefined()
      expect(idleAnimation).toBeDefined()
      const document = addonDocuments[`../../public/${model}`]
      const clips = addonDocuments[`../../public/${animation}`]
      expect(addonTextures[`../../public/${texture}`]).toBeDefined()
      if (textureOverlay) expect(addonTextures[`../../public/${textureOverlay}`]).toBeDefined()

      const material = new MeshBasicMaterial()
      const prize = buildCobblemonGeometry(document, TOY.radius * 2)
      const rig = buildCobblemonRig(document, material)
      try {
        expect(prize.getAttribute('position').count).toBeGreaterThan(0)
        const pose = prepareCobblemonIdle(clips, idleAnimation!, rig)
        expect(pose).toBeTypeOf('function')
        const snapshot = () => [...rig.joints.values()].flatMap(({ group }) => [
          ...group.position.toArray(), ...group.quaternion.toArray(), ...group.scale.toArray(),
        ])
        pose!(0)
        const rest = snapshot()
        const moved = [0.25, 0.6, 1.1, 2.3, 3.7].some((time) => {
          pose!(time)
          return snapshot().some((axis, index) => Math.abs(axis - rest[index]) > 1e-5)
        })
        expect(moved).toBe(true)
      } finally {
        prize.dispose()
        rig.dispose()
        material.dispose()
      }
    },
  )

  it('includes the original markings layer for Arceus', () => {
    expect(TOY_TYPE_MAP.arceus.textureOverlay).toMatch(/\/arceus_emmisive\.png$/)
  })

  it.each([
    { def: TOY_TYPE_MAP.yveltal, document: yveltalModel, animation: yveltalAnimation },
    { def: TOY_TYPE_MAP.buzzwole, document: buzzwoleModel, animation: buzzwoleAnimation },
  ])('renders and animates $def.name using its original assets', ({ def, document, animation }) => {
    expect(def.substitute).toBeUndefined()
    expect(def.model).toContain('/source/')
    const material = new MeshBasicMaterial()
    const prize = buildCobblemonGeometry(document, TOY.radius * 2)
    const rig = buildCobblemonRig(document, material)
    try {
      expect(prize.getAttribute('position').count).toBeGreaterThan(0)
      const pose = prepareCobblemonIdle(animation, def.idleAnimation!, rig)
      expect(pose).toBeTypeOf('function')
      pose?.(0.6)
    } finally {
      prize.dispose()
      rig.dispose()
      material.dispose()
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

  it.each([
    { size: [4, 2, 0], uv: { south: { uv: [0, 0] }, north: { uv: [16, 0] }, east: { uv: [8, 0], uv_size: [4, 2] } }, differentSides: true },
    { size: [-4, 2, 0], uv: { south: { uv: [4, 0] } }, differentSides: false },
  ])('renders one side of a flat prize at a time ($size)', ({ size, uv, differentSides }) => {
    const document = {
      'minecraft:geometry': [{
        description: { texture_width: 32, texture_height: 32 },
        bones: [{ name: 'root', pivot: [0, 0, 0], cubes: [{ origin: [0, 0, 0], size, uv }] }],
      }],
    }
    const material = new MeshBasicMaterial()
    const geometry = buildCobblemonGeometry(document, 2)
    const rig = buildCobblemonRig(document, material)
    try {
      expect(geometry.getAttribute('position').count).toBe(12)
      for (const object of [new Mesh(geometry, material), rig.object]) {
        object.updateMatrixWorld(true)
        const hitFrom = (side: number) => {
          const ray = new Raycaster(new Vector3(0.1, 0.1, side), new Vector3(0, 0, -side))
          const hits = ray.intersectObject(object)
          expect(hits).toHaveLength(1)
          expect(hits[0].point.z).toBe(0)
          expect(hits[0].normal?.z).toBe(side)
          return hits[0].uv!.x
        }
        const front = hitFrom(1)
        const back = hitFrom(-1)
        if (differentSides) {
          expect(front).toBeLessThan(0.125)
          expect(back).toBeGreaterThan(0.5)
        } else {
          expect(front).toBeCloseTo(back)
        }
      }
    } finally {
      rig.dispose()
      geometry.dispose()
      material.dispose()
    }
  })

  it('plays time expressions from the mod on the original model bones', () => {
    const { idleAnimation } = TOY_TYPE_MAP.pikachu
    const material = new MeshBasicMaterial()
    const rig = buildCobblemonRig(pikachuModel, material)
    try {
      const pose = prepareCobblemonIdle(pikachuAnimation, idleAnimation!, rig)!
      const ear = rig.joints.get('ear_left')!.group
      pose(0)
      const rotation = ear.rotation.x
      pose(0.25)
      expect(ear.rotation.x).not.toBeCloseTo(rotation)
    } finally {
      rig.dispose()
      material.dispose()
    }
  })

  it('gives every species an equal interval in the draw', () => {
    TOY_TYPES.forEach((species, index) => {
      expect(rollToyType(() => (index + 0.01) / TOY_TYPES.length)).toBe(species)
      expect(rollToyType(() => (index + 0.99) / TOY_TYPES.length)).toBe(species)
    })
  })
})
