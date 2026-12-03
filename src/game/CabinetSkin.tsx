import { useEffect, useMemo } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { TOY_TYPE_MAP } from '../config/gameConfig'
import { CobblemonLoader } from './Toys'

const base = import.meta.env.BASE_URL
const sideArt = `${base}art/retro-cabinet.png`
const ballArt = `${base}cobblemon/jar/assets/cobblemon/textures/item/poke_balls/poke_ball.png`

function makeMarquee() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 200
  const ctx = canvas.getContext('2d')!
  // A printed enamel sign: high-contrast lettering stays legible at game-camera distance.
  ctx.fillStyle = '#18383c'
  ctx.fillRect(0, 0, 1024, 200)
  ctx.fillStyle = '#f1eadb'
  ctx.fillRect(10, 10, 1004, 180)
  ctx.fillStyle = '#3e2946'
  ctx.fillRect(18, 18, 988, 164)
  ctx.fillStyle = '#9ce4c7'
  ctx.fillRect(28, 28, 968, 5)
  ctx.fillStyle = '#fa6a70'
  ctx.fillRect(28, 167, 968, 5)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '900 100px sans-serif'
  ctx.fillStyle = '#182f35'
  ctx.fillText('CLAWTZY', 512, 105, 700)
  ctx.fillStyle = '#fff6e5'
  ctx.fillText('CLAWTZY', 512, 99, 700)
  ctx.font = 'bold 17px monospace'
  ctx.fillStyle = '#9ce4c7'
  ctx.fillText('THE PRIZE ARCADE', 512, 153)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function PokemonBadge({ species, x, facing }: { species: 'pikachu' | 'eevee'; x: number; facing: number }) {
  const pokemon = TOY_TYPE_MAP[species]
  const geometry = useLoader(CobblemonLoader, `${base}${pokemon.model}`)
  const texture = useLoader(THREE.TextureLoader, `${base}${pokemon.texture}`)
  useEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace
    texture.magFilter = THREE.NearestFilter
    texture.needsUpdate = true
  }, [texture])
  return (
    <mesh geometry={geometry} position={[x, -0.855, 0.98]} rotation={[0, facing, 0]} scale={0.69}>
      <meshStandardMaterial map={texture} alphaTest={0.5} roughness={0.82} />
    </mesh>
  )
}

/** Cabinet graphics sit on the opaque surfaces, away from glass, controls, and prize opening. */
export function CabinetSkin() {
  const [side, ball] = useLoader(THREE.TextureLoader, [sideArt, ballArt])
  const marquee = useMemo(makeMarquee, [])
  useEffect(() => () => marquee.dispose(), [marquee])
  useEffect(() => {
    side.colorSpace = THREE.SRGBColorSpace
    ball.colorSpace = THREE.SRGBColorSpace
    ball.magFilter = THREE.NearestFilter
    side.needsUpdate = true
    ball.needsUpdate = true
  }, [side, ball])

  return (
    <>
      {[-1, 1].map((direction) => (
        <mesh key={direction} position={[direction * 0.934, -0.845, -0.035]} rotation={[0, direction * Math.PI / 2, 0]} receiveShadow>
          <planeGeometry args={[1.45, 1.44]} />
          <meshStandardMaterial map={side} roughness={0.8} />
        </mesh>
      ))}
      <group position={[0, 2.249, 0.973]} rotation={[0.162, 0, 0]}>
        <mesh position={[0, 0, -0.018]}>
          <boxGeometry args={[1.75, 0.43, 0.035]} />
          <meshStandardMaterial color="#18383c" roughness={0.52} metalness={0.18} />
        </mesh>
        <mesh>
          <planeGeometry args={[1.69, 0.376]} />
          <meshBasicMaterial map={marquee} toneMapped={false} />
        </mesh>
        {[-0.725, 0.725].map((x) => (
          <mesh key={x} position={[x, 0, 0.002]}>
            <planeGeometry args={[0.134, 0.134]} />
            <meshBasicMaterial map={ball} alphaTest={0.45} toneMapped={false} />
          </mesh>
        ))}
      </group>
      <mesh position={[0.466, -0.855, 0.929]}>
        <boxGeometry args={[0.71, 0.335, 0.012]} />
        <meshStandardMaterial color="#e9dfcb" roughness={0.6} />
      </mesh>
      <mesh position={[0.466, -0.855, 0.937]}>
        <planeGeometry args={[0.67, 0.295]} />
        <meshStandardMaterial color="#24464a" roughness={0.66} />
      </mesh>
      <PokemonBadge species="pikachu" x={0.293} facing={0.25} />
      <PokemonBadge species="eevee" x={0.635} facing={-0.25} />
      <mesh position={[0.465, -0.855, 0.94]}>
        <planeGeometry args={[0.13, 0.13]} />
        <meshBasicMaterial map={ball} alphaTest={0.45} toneMapped={false} />
      </mesh>
    </>
  )
}
