import { useLayoutEffect, useRef } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { PHYSICS } from '../config/gameConfig'

const grassArt = `${import.meta.env.BASE_URL}art/tall-grass.png`
const { floorY } = PHYSICS

type Clump = { x: number; z: number; width: number; height: number; angle: number }

const tallClumps: Clump[] = [
  ...[-0.68, -0.36, -0.035, 0.31, 0.65].map((x, i) => ({
    x, z: -0.71, width: 0.34, height: i % 2 ? 0.25 : 0.21, angle: i % 2 ? -0.13 : 0.15,
  })),
  ...[-0.47, -0.16, 0.14, 0.45].map((z, i) => ({
    x: -0.72, z, width: 0.29, height: i % 2 ? 0.18 : 0.21, angle: Math.PI / 3,
  })),
  ...[-0.46, -0.14, 0.17].map((z) => ({
    x: 0.72, z, width: 0.30, height: 0.21, angle: -Math.PI / 3,
  })),
  ...[-0.67, -0.39, -0.12].map((x, i) => ({
    x, z: 0.705, width: 0.25, height: i === 1 ? 0.13 : 0.10, angle: i % 2 ? 0.24 : -0.10,
  })),
]

function placeClumps(mesh: THREE.InstancedMesh | null) {
  if (!mesh) return
  const piece = new THREE.Object3D()
  for (const [index, { x, z, width, height, angle }] of tallClumps.entries()) {
    piece.position.set(x, floorY + height / 2 - 0.006, z)
    piece.rotation.y = angle
    piece.scale.set(width, height, 1)
    piece.updateMatrix()
    mesh.setMatrixAt(index, piece.matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
  mesh.computeBoundingSphere()
}

/** Upright pixel-art grass around the perimeter of the prize bed. */
export function PrizeGrass() {
  const art = useLoader(THREE.TextureLoader, grassArt)
  const upright = useRef<THREE.InstancedMesh>(null)

  useLayoutEffect(() => {
    art.colorSpace = THREE.SRGBColorSpace
    art.magFilter = THREE.NearestFilter
    art.minFilter = THREE.NearestMipmapLinearFilter
    art.offset.set(0.035, 0.10)
    art.repeat.set(0.93, 0.77)
    art.needsUpdate = true
    placeClumps(upright.current)
  }, [art])

  return (
    <instancedMesh ref={upright} args={[undefined, undefined, tallClumps.length]} receiveShadow>
      <planeGeometry args={[1, 1]} />
      <meshStandardMaterial map={art} color="#b5d297" alphaTest={0.63} roughness={1} side={THREE.DoubleSide} />
    </instancedMesh>
  )
}
