import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RENDER } from '../config/gameConfig'
import { useGameStore } from '../store/gameStore'
import { refs } from '../store/refs'
import { stageGroupRef } from './Stage'

/** Minimap layout (CSS px), shared by the UI border layer and scissor rendering */
export function minimapLayout(width: number, height: number): { size: number; top: number; right: number } {
  if (width <= 640 && height > width) {
    const size = Math.min(100, Math.round(width * 0.25))
    return { size, top: height - size - 36, right: Math.floor((width - size) / 2) }
  }
  const size = Math.min(RENDER.minimapMaxSize, Math.round(width * 0.18), Math.round(height * 0.31))
  return { size, top: height <= 500 ? 92 : 103, right: width <= 640 ? 16 : 29 }
}

const BLIT_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

/** Linear → sRGB encode: render targets hold linear values, the canvas expects sRGB */
const BLIT_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(uMap, vUv).rgb;
    vec3 srgb = mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    gl_FragColor = vec4(srgb, 1.0);
  }
`

const MINIMAP_RT_SIZE = 320
const AIM_MARKER_Y = 1.45

function makeAimOverlay() {
  const scene = new THREE.Scene()
  const ringMaterial = new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, toneMapped: false })
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.155, 40), ringMaterial)
  ring.rotation.x = -Math.PI / 2
  const center = new THREE.Mesh(new THREE.CircleGeometry(0.058, 24), ringMaterial)
  const edge = new THREE.Mesh(new THREE.RingGeometry(0.038, 0.077, 4), ringMaterial)
  for (const marker of [center, edge]) marker.rotation.x = -Math.PI / 2
  scene.add(ring, center, edge)
  return { scene, ring, center, edge }
}

/**
 * Takes over the render loop: full-screen main camera render + orthographic top-down minimap.
 * The heavy second scene pass renders into a small target every 3rd frame only;
 * each frame merely blits that texture into the scissor region (r3f scaling-performance guidance).
 */
export function MinimapRenderer() {
  const { gl, scene, camera, size } = useThree()
  const orthoCam = useMemo(() => {
    // near/far clip out the cabinet top so we only look down into the interior (y ∈ [-0.8, 1.55])
    const cam = new THREE.OrthographicCamera(-1.05, 1.05, 1.05, -1.05, 3.45, 5.8)
    cam.position.set(0, 5, 0)
    return cam
  }, [])
  const rt = useMemo(
    () => new THREE.WebGLRenderTarget(MINIMAP_RT_SIZE, MINIMAP_RT_SIZE, { stencilBuffer: false }),
    [],
  )
  const blit = useMemo(() => {
    const blitScene = new THREE.Scene()
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const mat = new THREE.ShaderMaterial({
      vertexShader: BLIT_VERT,
      fragmentShader: BLIT_FRAG,
      uniforms: { uMap: { value: rt.texture } },
      depthTest: false,
      depthWrite: false,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
    blitScene.add(mesh)
    return { scene: blitScene, cam, mesh }
  }, [rt])
  const aim = useMemo(makeAimOverlay, [])
  const frame = useRef(0)
  const minimapOn = useGameStore((s) => s.settings.minimap)
  useEffect(() => () => rt.dispose(), [rt])
  useEffect(() => () => {
    blit.mesh.geometry.dispose()
    blit.mesh.material.dispose()
    aim.ring.material.dispose()
    for (const marker of [aim.ring, aim.center, aim.edge]) marker.geometry.dispose()
  }, [aim, blit])

  useFrame(() => {
    gl.autoClear = true
    gl.setScissorTest(false)
    gl.setViewport(0, 0, size.width, size.height)
    gl.render(scene, camera)

    // Photo mode: clean shot without the minimap; honor pending capture requests
    const photoMode = useGameStore.getState().photoMode
    if (refs.captureRequest) {
      refs.captureRequest = false
      const a = document.createElement('a')
      a.href = gl.domElement.toDataURL('image/png')
      a.download = `claw-photo-${Date.now()}.png`
      a.click()
    }
    if (!minimapOn || photoMode) return

    // Refresh the top-down capture every 3rd frame; toys move slowly enough
    frame.current++
    if (frame.current % 3 === 0 || frame.current === 1) {
      const az = refs.cameraAzimuth
      orthoCam.up.set(-Math.sin(az), 0, -Math.cos(az))
      orthoCam.lookAt(0, 0, 0)
      orthoCam.updateProjectionMatrix()

      // Only draw the cabinet interior: hide stage decorations and freeze shadow map updates
      const stage = stageGroupRef.current
      const prevStageVisible = stage?.visible ?? true
      const prevShadowAuto = gl.shadowMap.autoUpdate
      if (stage) stage.visible = false
      gl.shadowMap.autoUpdate = false
      const prevTarget = gl.getRenderTarget()
      gl.setRenderTarget(rt)
      gl.render(scene, orthoCam)
      gl.setRenderTarget(prevTarget)
      if (stage) stage.visible = prevStageVisible
      gl.shadowMap.autoUpdate = prevShadowAuto
    }

    // Cheap per-frame blit of the cached texture into the scissor region
    const { size: mmSize, top, right } = minimapLayout(size.width, size.height)
    const px = Math.round(size.width - right - mmSize)
    const py = Math.round(size.height - top - mmSize)
    gl.autoClear = false
    gl.setScissorTest(true)
    gl.setScissor(px, py, mmSize, mmSize)
    gl.setViewport(px, py, mmSize, mmSize)
    gl.render(blit.scene, blit.cam)
    if (refs.aimVisible) {
      const { x, z } = refs.clawPos
      const target = refs.aimTarget
      aim.ring.position.set(x, AIM_MARKER_Y, z)
      aim.ring.material.color.set(target?.zone === 'center' ? '#91f7bc' : target ? '#ffd257' : '#9fd8ff')
      aim.center.visible = target?.zone === 'center'
      aim.edge.visible = target?.zone === 'edge'
      if (target) {
        const marker = target.zone === 'center' ? aim.center : aim.edge
        marker.position.set(target.x, AIM_MARKER_Y, target.z)
      }
      gl.render(aim.scene, orthoCam)
    }
    gl.setScissorTest(false)
    gl.autoClear = true
  }, 1)

  return null
}
