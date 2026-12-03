import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, type MeshBasicMaterial } from 'three'
import { PHYSICS } from '../config/gameConfig'
import { refs } from '../store/refs'

const idle = new Color('#36322b')
const lit = new Color('#ffdb87')
const pulseMs = 320
const { minX, maxX } = PHYSICS.hole
const center = (minX + maxX) / 2
const width = maxX - minX - 0.03

/** One warm LED pulse for each prize that passes below the chute lip. */
export function ChuteLight() {
  const led = useRef<MeshBasicMaterial>(null)
  const state = useRef({ seen: refs.chutePulseCount, queued: 0, until: 0 })
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])

  useEffect(() => {
    const clear = () => {
      state.current.queued = 0
      state.current.until = 0
    }
    motion.addEventListener('change', clear)
    return () => motion.removeEventListener('change', clear)
  }, [motion])

  useFrame(() => {
    if (!led.current) return
    const now = performance.now()
    const pulse = state.current
    if (refs.chutePulseCount > pulse.seen) {
      pulse.queued += refs.chutePulseCount - pulse.seen
      pulse.seen = refs.chutePulseCount
    }
    if (motion.matches) {
      if (pulse.queued > 0) pulse.until = now + 560
      pulse.queued = 0
      led.current.color.lerpColors(idle, lit, now < pulse.until ? 0.54 : 0)
      return
    }
    if (now >= pulse.until && pulse.queued > 0) {
      pulse.queued--
      pulse.until = now + pulseMs
    }
    const progress = Math.max(0, 1 - (pulse.until - now) / pulseMs)
    const level = progress < 1 ? Math.sin(progress * Math.PI) * 0.88 : 0
    led.current.color.lerpColors(idle, lit, level)
  })

  return (
    <group position={[center, -0.155, 0.941]}>
      <mesh>
        <boxGeometry args={[width, 0.026, 0.016]} />
        <meshStandardMaterial color="#25232a" roughness={0.72} />
      </mesh>
      <mesh position={[0, 0, 0.009]}>
        <planeGeometry args={[width - 0.025, 0.009]} />
        <meshBasicMaterial ref={led} color={idle} toneMapped={false} />
      </mesh>
    </group>
  )
}
