import { Color, DoubleSide, ShaderMaterial } from 'three'

export const CABINET_GLASS_LAYER = 1

export function makeCabinetGlass(strength: number) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    uniforms: {
      strength: { value: strength },
      tint: { value: new Color('#83afa9') },
      highlight: { value: new Color('#def9ed') },
    },
    vertexShader: /* glsl */ `
      varying vec3 worldPoint;
      varying vec3 worldNormal;
      void main() {
        worldPoint = (modelMatrix * vec4(position, 1.0)).xyz;
        worldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float strength;
      uniform vec3 tint;
      uniform vec3 highlight;
      varying vec3 worldPoint;
      varying vec3 worldNormal;
      void main() {
        vec3 surface = normalize(worldNormal);
        vec3 eye = normalize(cameraPosition - worldPoint);
        float grazing = pow(1.0 - clamp(abs(dot(surface, eye)), 0.0, 1.0), 3.0);
        float axis = mix(worldPoint.x, worldPoint.z, step(0.6, abs(surface.x)));
        float strip = axis + (worldPoint.y - 0.9) * 0.15;
        float sheen = (1.0 - smoothstep(0.012, 0.07, abs(strip + 0.53))) * 0.58;
        sheen += (1.0 - smoothstep(0.018, 0.12, abs(strip + 0.67))) * 0.32;
        sheen *= smoothstep(0.08, 0.65, worldPoint.y) * (1.0 - abs(surface.y));
        float alpha = strength * (0.029 + 0.16 * grazing + 0.18 * sheen);
        gl_FragColor = vec4(mix(tint, highlight, 0.25 + 0.66 * sheen), alpha);
        #include <colorspace_fragment>
      }
    `,
  })
}
