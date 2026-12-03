import { useEffect, useRef, useState } from 'react'
import {
  AmbientLight, DirectionalLight, MeshStandardMaterial, NearestFilter,
  OrthographicCamera, Scene, SRGBColorSpace, TextureLoader, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { ToyTypeDef } from '../config/gameConfig'
import { buildCobblemonRig } from '../game/cobblemonGeometry'
import { prepareCobblemonIdle } from '../game/cobblemonAnimation'
import { useT } from '../i18n'

export function PokemonPreview({ pokemon, onSettled }: { pokemon: ToyTypeDef; onSettled?: () => void }) {
  const A = useT().album
  const frameRef = useRef<HTMLDivElement>(null)
  const previewLabel = A.preview(pokemon.name)
  const turnRef = useRef<(angle: number) => void>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  useEffect(() => {
    if (status !== 'loading') onSettled?.()
  }, [status, onSettled])
  useEffect(() => {
    const { model: modelPath, texture: texturePath, animation, idleAnimation } = pokemon
    const frame = frameRef.current!
    const canvas = document.createElement('canvas')
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', previewLabel)
    const controller = new AbortController()
    const base = import.meta.env.BASE_URL
    const scene = new Scene()
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
    camera.position.set(1.1, 0.65, 2.5)
    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
    } catch {
      setStatus('error')
      return
    }
    frame.append(canvas)

    const draw = () => renderer.render(scene, camera)
    const controls = new OrbitControls(camera, canvas)
    controls.enablePan = false
    controls.minZoom = 0.8
    controls.maxZoom = 2.4
    controls.update()
    controls.addEventListener('change', draw)
    const resize = new ResizeObserver(() => {
      const { width, height } = frame.getBoundingClientRect()
      if (!width || !height) return
      const aspect = width / height
      const halfHeight = 1.22 / Math.min(aspect, 1)
      camera.top = halfHeight
      camera.bottom = -halfHeight
      camera.left = -halfHeight * aspect
      camera.right = halfHeight * aspect
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
      renderer.setSize(width, height, false)
      draw()
    })
    resize.observe(frame)

    const key = new DirectionalLight(2.4)
    key.position.set(3, 4, 4)
    scene.add(new AmbientLight(0xffffff, 2.1), key)
    const material = new MeshStandardMaterial({ alphaTest: 0.5, roughness: 0.85 })
    let rig: ReturnType<typeof buildCobblemonRig> | undefined
    let frameId = 0
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onContextLost = () => {
      cancelAnimationFrame(frameId)
      controller.abort()
      canvas.hidden = true
      setStatus('error')
    }
    canvas.addEventListener('webglcontextlost', onContextLost)

    async function load() {
      const response = await fetch(`${base}${modelPath}`, { signal: controller.signal })
      if (!response.ok) throw new Error('Could not load Pokémon model')
      const document = await response.json()
      const texture = await new TextureLoader().loadAsync(`${base}${texturePath}`)
      if (controller.signal.aborted) {
        texture.dispose()
        return
      }
      material.map = texture
      texture.colorSpace = SRGBColorSpace
      texture.magFilter = NearestFilter
      rig = buildCobblemonRig(document, material)
      const loadedRig = rig
      loadedRig.object.rotation.y = Math.PI
      scene.add(loadedRig.object)
      turnRef.current = (angle) => {
        loadedRig.object.rotation.y += angle
        draw()
      }
      draw()
      setStatus('ready')

      if (!animation || !idleAnimation) return
      const clip = await fetch(`${base}${animation}`, { signal: controller.signal })
      if (!clip.ok) return
      const pose = prepareCobblemonIdle(await clip.json(), idleAnimation, loadedRig)
      if (!pose || controller.signal.aborted) return
      let lastFrame = 0
      let elapsed = 0
      function animate(now: number) {
        frameId = requestAnimationFrame(animate)
        if (reducedMotion.matches || now - lastFrame < 1000 / 30) return
        if (lastFrame) elapsed += Math.min((now - lastFrame) / 1000, 0.05)
        lastFrame = now
        pose?.(elapsed)
        draw()
      }
      frameId = requestAnimationFrame(animate)
    }
    void load().catch(() => {
      if (!controller.signal.aborted && !rig) {
        canvas.hidden = true
        setStatus('error')
      }
    })
    return () => {
      controller.abort()
      turnRef.current = null
      canvas.removeEventListener('webglcontextlost', onContextLost)
      resize.disconnect()
      controls.dispose()
      cancelAnimationFrame(frameId)
      rig?.dispose()
      material.map?.dispose()
      material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    }
  }, [pokemon, previewLabel])

  return (
    <>
      <div className="album-preview" ref={frameRef}>
        {status === 'error' && <p role="status">{A.previewError}</p>}
        {status === 'loading' && <p role="status">{A.loadingPreview}</p>}
      </div>
      {pokemon.substitute && <p>{A.substitutePreview}</p>}
      {status === 'ready' && (
        <div className="album-preview-controls">
          <button type="button" aria-label={A.rotateLeft} onClick={() => turnRef.current?.(-Math.PI / 4)}>↺</button>
          <p>{A.previewHint}</p>
          <button type="button" aria-label={A.rotateRight} onClick={() => turnRef.current?.(Math.PI / 4)}>↻</button>
        </div>
      )}
    </>
  )
}
