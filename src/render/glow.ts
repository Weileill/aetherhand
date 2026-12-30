import {
  CustomBlending,
  FramebufferTexture,
  LinearFilter,
  Mesh,
  NoBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'

const vertexShader = `
  varying vec2 v;
  void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }
`
const taps = [0.227, 0.1945, 0.1216, 0.0541, 0.0162]
const blur = `
  varying vec2 v;
  uniform sampler2D source;
  uniform vec2 step1;
  void main(){
    vec3 c=texture2D(source,v).rgb*${taps[0]};
    ${[1, 2, 3, 4].map((i) => `c+=(texture2D(source,v+step1*${i}.).rgb+texture2D(source,v-step1*${i}.).rgb)*${taps[i]};`).join('\n')}
    gl_FragColor=vec4(c,1.);
  }
`

/** Highlights spill over a few pixels, as they do in the lens next to them.
 * Works on the finished transparent canvas: no change where nothing shines,
 * and screenshots and recordings contain the same result. */
export class Glow {
  private readonly camera = new OrthographicCamera()
  private readonly small = [0, 1].map(() => new WebGLRenderTarget(1, 1, { depthBuffer: false }))
  private frame?: FramebufferTexture
  private readonly quad = new Mesh(new PlaneGeometry(2, 2))
  private readonly bright = new ShaderMaterial({
    uniforms: { source: { value: null }, texel: { value: new Vector2() } },
    vertexShader,
    fragmentShader: `
      varying vec2 v;
      uniform sampler2D source;
      uniform vec2 texel;
      vec3 shine(vec2 p){
        vec4 c=texture2D(source,p);
        float peak=max(c.r,max(c.g,c.b));
        return c.rgb*smoothstep(.76,1.,peak)*smoothstep(.3,.8,c.a);
      }
      void main(){
        vec3 c=shine(v+texel*vec2(-1.5,-.5))+shine(v+texel*vec2(.5,-1.5));
        c+=shine(v+texel*vec2(1.5,.5))+shine(v+texel*vec2(-.5,1.5));
        gl_FragColor=vec4(c*.25,1.);
      }
    `,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  })
  private readonly spread = new ShaderMaterial({
    uniforms: { source: { value: null }, step1: { value: new Vector2() } },
    vertexShader,
    fragmentShader: blur,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  })
  // Premultiplied "screen": light adds up without exceeding white.
  private readonly add = new ShaderMaterial({
    uniforms: { source: { value: null } },
    vertexShader,
    fragmentShader: `
      varying vec2 v;
      uniform sampler2D source;
      void main(){
        vec3 c=min(texture2D(source,v).rgb*.62,vec3(1.));
        gl_FragColor=vec4(c,max(c.r,max(c.g,c.b))*.6);
      }
    `,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  })

  constructor() {
    this.quad.frustumCulled = false
  }

  apply(renderer: WebGLRenderer) {
    const { width, height } = renderer.getDrawingBufferSize(new Vector2())
    if (this.frame?.image.width !== width || this.frame.image.height !== height) {
      this.frame?.dispose()
      this.frame = new FramebufferTexture(width, height)
      this.frame.minFilter = this.frame.magFilter = LinearFilter
      for (const t of this.small) t.setSize(Math.ceil(width / 5), Math.ceil(height / 5))
    }
    const frame = this.frame
    const [a, b] = this.small
    const { autoClear } = renderer
    renderer.copyFramebufferToTexture(frame)
    renderer.autoClear = false
    const pass = (material: ShaderMaterial, source: unknown, into: WebGLRenderTarget | null) => {
      material.uniforms.source.value = source
      this.quad.material = material
      renderer.setRenderTarget(into)
      renderer.render(this.quad, this.camera)
    }
    this.bright.uniforms.texel.value.set(1 / width, 1 / height)
    pass(this.bright, frame, a)
    this.spread.uniforms.step1.value.set(1.25 / a.width, 0)
    pass(this.spread, a.texture, b)
    this.spread.uniforms.step1.value.set(0, 1.25 / a.height)
    pass(this.spread, b.texture, a)
    pass(this.add, a.texture, null)
    renderer.autoClear = autoClear
  }
}
