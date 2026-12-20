import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFrame, useLoader } from '@react-three/fiber'
import { RoundCuboidCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { TOY, TOY_TYPE_MAP, TOY_TYPES, type ToyTypeDef } from '../config/gameConfig'
import { withCobblemonOverlay } from './cobblemonTexture'
import { toyBodies, useGameStore, type ToyMeta } from '../store/gameStore'
import { buildCobblemonGeometry } from './cobblemonGeometry'
import { prizeColliderArgs, prizeMass } from './prizeCollider'

/** Grab controller manipulates toy rigid bodies directly through this registry */
export const toyRegistry = new Map<number, RapierRigidBody>()
/** Per-toy visual scale driven by the collect animation; consumed by ToyInstances */
const toyScale = new Map<number, number>()

const COLLECT_DELAY = 1500
const COLLECT_DURATION = 800
const BASE_URL = import.meta.env.BASE_URL

const _p = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const _base = new THREE.Matrix4()

/** Physics and collection state are independent of the species' visual geometry. */
function ToyBody({ id, spawn, args }: Pick<ToyMeta, 'id' | 'spawn'> & { args: ReturnType<typeof prizeColliderArgs> }) {
  const status = useGameStore((s) => s.toys.find((t) => t.id === id)?.status)
  const [gone, setGone] = useState(false)
  const bodyRef = useRef<RapierRigidBody | null>(null)
  const collect = useRef<{ start: number; fromY: number } | null>(null)

  useEffect(() => {
    toyScale.set(id, 1)
    return () => {
      toyScale.delete(id)
    }
  }, [id])

  // Delay briefly after a toy falls into the exit, then play the collect animation (recycle to prevent pile-up)
  useEffect(() => {
    if (status !== 'out') return
    const timer = window.setTimeout(() => {
      const body = bodyRef.current
      if (!body) return
      body.setBodyType(2, true) // KinematicPositionBased
      collect.current = { start: performance.now(), fromY: body.translation().y }
    }, COLLECT_DELAY)
    return () => window.clearTimeout(timer)
  }, [status])

  useFrame(() => {
    const c = collect.current
    const body = bodyRef.current
    if (!c || !body || gone) return
    const t = (performance.now() - c.start) / COLLECT_DURATION
    if (t >= 1) {
      // Immediately disable colliders (sensor + clear collision groups, no physics step needed), then park the rigid body off-screen
      for (let i = 0; i < body.numColliders(); i++) {
        const collider = body.collider(i)
        collider.setSensor(true)
        collider.setCollisionGroups(0)
      }
      body.wakeUp()
      body.setNextKinematicTranslation({ x: 30 + id * 2, y: -60, z: 30 })
      toyScale.set(id, 0)
      setGone(true)
      return
    }
    body.wakeUp()
    const pos = body.translation()
    body.setNextKinematicTranslation({
      x: pos.x,
      y: c.fromY + t * 0.45,
      z: pos.z,
    })
    toyScale.set(id, Math.max(0.01, 1 - t * t))
  })

  return (
    <RigidBody
      ref={(body) => {
        if (!body) return
        bodyRef.current = body
        toyRegistry.set(id, body)
        toyBodies.set(id, body)
        return () => {
          bodyRef.current = null
          toyRegistry.delete(id)
          toyBodies.delete(id)
        }
      }}
      colliders={false}
      position={spawn}
      userData={{ toyId: id }}
      ccd
      linearDamping={0.4}
      angularDamping={0.6}
    >
      <RoundCuboidCollider args={args} mass={prizeMass(args)} friction={0.68} restitution={0.08} />
    </RigidBody>
  )
}

export class CobblemonLoader extends THREE.Loader<THREE.BufferGeometry> {
  load(
    url: string,
    onLoad: (geometry: THREE.BufferGeometry) => void,
    onProgress?: (event: ProgressEvent) => void,
    onError?: (error: unknown) => void,
  ) {
    new THREE.FileLoader(this.manager).load(url, (source) => {
      try {
        const geometry = buildCobblemonGeometry(JSON.parse(source as string), TOY.radius * 2)
        geometry.rotateY(Math.PI)
        onLoad(geometry)
      } catch (error) {
        onError?.(error)
      }
    }, onProgress, onError)
  }
}

function pokemonTexturePaths({ texture, textureOverlay }: ToyTypeDef) {
  const base = `${BASE_URL}${texture}`
  return textureOverlay ? [base, `${BASE_URL}${textureOverlay}`] : [base]
}

export function clearPokemonAssets() {
  for (const pokemon of TOY_TYPES) {
    if (pokemon.model) useLoader.clear(CobblemonLoader, `${BASE_URL}${pokemon.model}`)
    if (pokemon.texture) useLoader.clear(THREE.TextureLoader, pokemonTexturePaths(pokemon))
  }
}

function ToyInstances({ ids, children }: { ids: number[]; children: ReactNode }) {
  const meshRef = useRef<THREE.InstancedMesh>(null)

  useFrame(() => {
    const mesh = meshRef.current
    if (!mesh) return
    for (let i = 0; i < ids.length; i++) {
      const body = toyRegistry.get(ids[i])
      const sc = toyScale.get(ids[i]) ?? 1
      if (!body || sc <= 0.001) {
        _base.makeScale(0, 0, 0)
      } else {
        const t = body.translation()
        const r = body.rotation()
        _p.set(t.x, t.y, t.z)
        _q.set(r.x, r.y, r.z, r.w)
        _s.setScalar(sc)
        _base.compose(_p, _q, _s)
      }
      mesh.setMatrixAt(i, _base)
    }
    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, ids.length]} castShadow receiveShadow frustumCulled={false}>
      {children}
    </instancedMesh>
  )
}

function TexturedPrize({ texture }: { texture: THREE.Texture }) {
  return (
    <>
      <meshStandardMaterial map={texture} alphaTest={0.5} roughness={0.85} shadowSide={THREE.FrontSide} />
      <meshDepthMaterial
        attach="customDepthMaterial"
        depthPacking={THREE.RGBADepthPacking}
        map={texture}
        alphaTest={0.5}
      />
    </>
  )
}

function configurePixelTexture(texture: THREE.Texture) {
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = THREE.NearestFilter
  texture.minFilter = THREE.NearestMipmapLinearFilter
  texture.needsUpdate = true
}

function ModelPokemonInstances({ pokemon, toys }: { pokemon: ToyTypeDef; toys: ToyMeta[] }) {
  const geometry = useLoader(CobblemonLoader, `${BASE_URL}${pokemon.model}`)
  const [baseTexture, overlay] = useLoader(THREE.TextureLoader, pokemonTexturePaths(pokemon))
  const texture = useMemo(() => withCobblemonOverlay(baseTexture, overlay), [baseTexture, overlay])
  useEffect(() => {
    configurePixelTexture(texture)
    if (texture !== baseTexture) return () => texture.dispose()
  }, [baseTexture, texture])
  const collider = useMemo(() => {
    geometry.computeBoundingBox()
    return prizeColliderArgs(geometry.boundingBox!)
  }, [geometry])
  const ids = useMemo(() => toys.map(({ id }) => id), [toys])

  return (
    <>
      {toys.map(({ id, spawn }) => <ToyBody key={id} id={id} spawn={spawn} args={collider} />)}
      <ToyInstances ids={ids}>
        <primitive object={geometry} attach="geometry" />
        <TexturedPrize texture={texture} />
      </ToyInstances>
    </>
  )
}

export function Toys() {
  const toys = useGameStore((s) => s.toys)
  const groups = useMemo(() => {
    const visuals = new Map<string, { pokemon: ToyTypeDef; toys: ToyMeta[] }>()
    for (const toy of toys) {
      const pokemon = TOY_TYPE_MAP[toy.type]
      const visual = `${pokemon.model}|${pokemon.texture}|${pokemon.textureOverlay ?? ''}`
      const group = visuals.get(visual)
      if (group) group.toys.push(toy)
      else visuals.set(visual, { pokemon, toys: [toy] })
    }
    return visuals
  }, [toys])
  return (
    <>
      {Array.from(groups, ([visual, group]) => (
        <ModelPokemonInstances key={visual} pokemon={group.pokemon} toys={group.toys} />
      ))}
    </>
  )
}
