import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
} from 'three'

export const vertexShader = `
  varying vec2 vUv;
  void main(){
    vUv=uv;
    gl_Position=vec4(position.xy*2.,0.,1.);
  }`

export const squareShader = `
  uniform vec2 uView, uCenter;
  uniform float uDiameter;
  varying vec2 vUv;
  void main(){
    vUv=uv;
    gl_Position=vec4((uCenter + position.xy*vec2(1.,-1.)*uDiameter)/uView*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  }`

export function plane(material: ShaderMaterial, order: number) {
  const mesh = new Mesh(new PlaneGeometry(1, 1), material)
  mesh.renderOrder = order
  mesh.frustumCulled = false
  return mesh
}

// Dynamic quads keep the entire arc tree (including branches) in one draw.
export class Batch {
  readonly geometry = new BufferGeometry()
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>
  private readonly pos: BufferAttribute
  private readonly params: BufferAttribute
  private n = 0

  constructor(view: Vector2, maxQuads: number, order: number, fragmentShader: string) {
    this.pos = new BufferAttribute(new Float32Array(maxQuads * 12), 3).setUsage(DynamicDrawUsage)
    this.params = new BufferAttribute(new Float32Array(maxQuads * 8), 2).setUsage(DynamicDrawUsage)
    this.geometry.setAttribute('position', this.pos)
    this.geometry.setAttribute('uv', this.params)
    const index = new Uint16Array(maxQuads * 6)
    for (let i = 0; i < maxQuads; i++) {
      const p = i * 4
      index.set([p, p + 1, p + 2, p, p + 2, p + 3], i * 6)
    }
    this.geometry.setIndex(new BufferAttribute(index, 1))
    const material = new ShaderMaterial({
      uniforms: { uView: { value: view }, uTint: { value: [0.1, 0.58, 1] } },
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      forceSinglePass: true,
      side: 2,
      vertexShader: `
        uniform vec2 uView;
        varying vec3 v;
        void main(){
          v=vec3(uv,position.z);
          gl_Position=vec4(position.xy/uView*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
        }`,
      fragmentShader: 'uniform vec3 uTint; varying vec3 v;\n' + fragmentShader,
    })
    this.mesh = new Mesh(this.geometry, material)
    this.mesh.renderOrder = order
    this.mesh.frustumCulled = false
  }

  vertex(x: number, y: number, u: number, v: number, brightness: number) {
    if (this.n >= this.pos.count) return
    this.pos.setXYZ(this.n, x, y, brightness)
    this.params.setXY(this.n, u, v)
    this.n++
  }

  sprite(x: number, y: number, halfW: number, halfH: number, brightness: number) {
    this.vertex(x - halfW, y - halfH, -1, -1, brightness)
    this.vertex(x + halfW, y - halfH, 1, -1, brightness)
    this.vertex(x + halfW, y + halfH, 1, 1, brightness)
    this.vertex(x - halfW, y + halfH, -1, 1, brightness)
  }

  flush(tint: number[]) {
    this.mesh.material.uniforms.uTint.value = tint
    this.mesh.visible = this.n > 0
    this.geometry.setDrawRange(0, (this.n / 4) * 6)
    if (this.n) {
      for (const a of [this.pos, this.params]) {
        a.clearUpdateRanges()
        a.addUpdateRange(0, this.n * a.itemSize)
        a.needsUpdate = true
      }
    }
    this.n = 0
  }
}
