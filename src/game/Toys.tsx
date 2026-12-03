import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useLoader } from '@react-three/fiber'
import { BallCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { PHYSICS, TOY, TOY_TYPE_MAP, TOY_TYPES, type ToyTypeDef } from '../config/gameConfig'
import { toyBodies, useGameStore } from '../store/gameStore'
import { buildCobblemonGeometry } from './cobblemonGeometry'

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
function ToyBody({ id, spawn }: { id: number; spawn: [number, number] }) {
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
      position={[spawn[0], PHYSICS.floorY + TOY.radius + 0.35 + (id % 5) * 0.16, spawn[1]]}
      userData={{ toyId: id }}
      linearDamping={0.4}
      angularDamping={0.6}
    >
      <BallCollider args={[TOY.radius]} density={TOY.density} />
    </RigidBody>
  )
}

class CobblemonLoader extends THREE.Loader<THREE.BufferGeometry> {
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

export function clearPokemonAssets() {
  for (const pokemon of TOY_TYPES) {
    useLoader.clear(CobblemonLoader, `${BASE_URL}${pokemon.model}`)
    useLoader.clear(THREE.TextureLoader, `${BASE_URL}${pokemon.texture}`)
  }
}

/** One instance group per visible species shares geometry, texture and draw calls. */
function PokemonInstances({ pokemon, ids }: { pokemon: ToyTypeDef; ids: number[] }) {
  const textureUrl = `${BASE_URL}${pokemon.texture}`
  const geometryUrl = `${BASE_URL}${pokemon.model}`
  const texture = useLoader(THREE.TextureLoader, textureUrl)
  const geometry = useLoader(CobblemonLoader, geometryUrl)
  const meshRef = useRef<THREE.InstancedMesh>(null)

  useEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace
    texture.magFilter = THREE.NearestFilter
    texture.minFilter = THREE.NearestMipmapLinearFilter
    texture.needsUpdate = true
  }, [texture])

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
    <instancedMesh ref={meshRef} args={[geometry, undefined, ids.length]} castShadow frustumCulled={false}>
      <meshStandardMaterial map={texture} alphaTest={0.5} roughness={0.85} side={THREE.DoubleSide} />
      <meshDepthMaterial
        attach="customDepthMaterial"
        depthPacking={THREE.RGBADepthPacking}
        map={texture}
        alphaTest={0.5}
        side={THREE.DoubleSide}
      />
    </instancedMesh>
  )
}

export function Toys() {
  const toys = useGameStore((s) => s.toys)
  const groups = useMemo(() => {
    const idsBySpecies = new Map<string, number[]>()
    for (const { id, type } of toys) {
      const ids = idsBySpecies.get(type)
      if (ids) ids.push(id)
      else idsBySpecies.set(type, [id])
    }
    return idsBySpecies
  }, [toys])
  return (
    <>
      {toys.map((t) => (
        <ToyBody key={t.id} id={t.id} spawn={t.spawn} />
      ))}
      {Array.from(groups, ([type, ids]) => (
        <PokemonInstances key={type} pokemon={TOY_TYPE_MAP[type]} ids={ids} />
      ))}
    </>
  )
}
