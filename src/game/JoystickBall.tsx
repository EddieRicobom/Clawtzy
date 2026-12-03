const radius = 0.055
const seam = 0.13
const halfShell = Math.PI / 2 - seam
const fullTurn = Math.PI * 2

/** Fits over the tip of the cabinet's existing articulated joystick. */
export function JoystickBall() {
  return (
    <group position={[0, 0.183, 0.104]} rotation={[-0.16, 0, 0]}>
      <mesh>
        <sphereGeometry args={[radius, 24, 10, 0, fullTurn, 0, halfShell]} />
        <meshStandardMaterial color="#ed4753" roughness={0.31} />
      </mesh>
      <mesh>
        <sphereGeometry args={[radius, 24, 4, 0, fullTurn, halfShell, seam * 2]} />
        <meshStandardMaterial color="#212a36" roughness={0.45} />
      </mesh>
      <mesh>
        <sphereGeometry args={[radius, 24, 10, 0, fullTurn, halfShell + seam * 2, halfShell]} />
        <meshStandardMaterial color="#f7f0e1" roughness={0.31} />
      </mesh>
      <mesh position={[0, 0, 0.051]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.018, 0.018, 0.009, 24]} />
        <meshStandardMaterial color="#212a36" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0, 0.056]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.012, 0.012, 0.004, 24]} />
        <meshStandardMaterial color="#fff5e6" roughness={0.34} />
      </mesh>
    </group>
  )
}
