import { Mesh, PlaneGeometry, ShaderMaterial, Vector3, type Quaternion } from 'three'

const geometry = new PlaneGeometry(2, 2)
const offset = new Vector3()

/** Soft shadow on the plane that receives an object. It closes in, sharpens
 * and darkens on approach, which shows where the object is in the room. */
export class Shade {
  readonly mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { strength: { value: 0 }, core: { value: 0.3 } },
      vertexShader: `
        varying vec2 q;
        void main(){
          q=position.xy;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
      fragmentShader: `
        varying vec2 q;
        uniform float strength;
        uniform float core;
        void main(){
          float edge=1.-smoothstep(core,1.,length(q));
          gl_FragColor=vec4(vec3(.018,.02,.03),strength*edge*edge*(3.-2.*edge));
        }
      `,
    }),
  )
  constructor() {
    this.mesh.renderOrder = -2
    this.mesh.visible = false
  }

  /** `height` is the clearance above the surface and `light` points towards
   * the lamp, both in the axes and units of the scene. */
  set(
    at: Vector3,
    surface: Quaternion,
    normal: Vector3,
    radius: number,
    height: number,
    light: Vector3,
    strength: number,
  ) {
    const { mesh } = this
    const gap = Math.max(0, height) / Math.max(1e-3, radius)
    const u = mesh.material.uniforms
    u.strength.value = strength / (1 + 0.55 * gap * gap)
    u.core.value = 0.62 / (1 + 1.6 * gap)
    mesh.visible = u.strength.value > 0.01
    // Slide away from the lamp by the parallax of the clearance.
    const rise = Math.max(0.35, light.dot(normal))
    offset.copy(light).addScaledVector(normal, -light.dot(normal))
    mesh.position
      .copy(at)
      .addScaledVector(offset, -Math.min(height + radius * 0.18, radius * 3) / rise)
      .addScaledVector(normal, 0.0015)
    mesh.quaternion.copy(surface)
    mesh.scale.setScalar(radius * (1.18 + 0.5 * Math.min(gap, 3)))
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.material.dispose()
  }
}
