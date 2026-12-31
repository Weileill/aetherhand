import {
  DataTexture,
  FloatType,
  Mesh,
  PlaneGeometry,
  Quaternion,
  RedFormat,
  ShaderMaterial,
  Vector4,
} from 'three'
import type { DepthMap } from '../tracking/depth'
import type { View } from '../game/flight'
import type { Rect } from './layout'

/** Writes the measured depth of the room, so that walls and furniture hide
 * what falls behind them. A small setback tolerates uncertainty in scale and
 * keeps an impact on its support visible. */
export class DepthMask {
  private last?: DepthMap
  private readonly inverse = new Quaternion()
  readonly mesh = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      colorWrite: false,
      uniforms: {
        map: { value: null as DataTexture | null },
        crop: { value: new Vector4() },
        mirror: { value: 0 },
        turn: { value: this.inverse },
      },
      vertexShader: `
        varying vec2 lens;
        varying vec2 zed;
        varying vec2 scale;
        void main(){
          scale=vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
          zed=vec2(projectionMatrix[2][2],projectionMatrix[3][2]);
          lens=position.xy/scale;
          gl_Position=vec4(position.xy,0.,1.);
        }
      `,
      fragmentShader: `
        varying vec2 lens;
        varying vec2 zed;
        varying vec2 scale;
        uniform highp sampler2D map;
        uniform vec4 crop;
        uniform vec4 turn;
        uniform float mirror;
        void main(){
          // Look in the same direction through the older picture.
          vec3 ray=vec3(lens,-1.);
          ray+=2.*cross(turn.xyz,cross(turn.xyz,ray)+turn.w*ray);
          if(ray.z>-.15) discard;
          vec2 p=ray.xy*scale/-ray.z;
          p=(vec2(.5+.5*p.x,.5-.5*p.y)-crop.xy)/crop.zw;
          if(mirror>.5) p.x=1.-p.x;
          if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) discard;
          ivec2 size=textureSize(map,0);
          vec2 at=p*vec2(size)-.5;
          ivec2 cell=ivec2(floor(at));
          vec2 f=at-floor(at);
          vec4 w=vec4((1.-f.x)*(1.-f.y),f.x*(1.-f.y),(1.-f.x)*f.y,f.x*f.y);
          ivec2 top=size-1;
          vec4 v=vec4(
            texelFetch(map,clamp(cell,ivec2(0),top),0).r,
            texelFetch(map,clamp(cell+ivec2(1,0),ivec2(0),top),0).r,
            texelFetch(map,clamp(cell+ivec2(0,1),ivec2(0),top),0).r,
            texelFetch(map,clamp(cell+ivec2(1,1),ivec2(0),top),0).r);
          float near=max(max(v.x,v.y),max(v.z,v.w));
          float far=min(min(v.x,v.y),min(v.z,v.w));
          float inverse=dot(v,w);
          // Never bridge a depth jump. Follow its outline smoothly instead.
          if(near>far*1.21) inverse=dot(step(vec4((near+far)*.5),v),w)>.5?near:far;
          if(inverse<=0.) discard;
          float depth=1./(inverse*-ray.z);
          gl_FragDepth=clamp(.5+.5*(zed.y/depth-zed.x),0.,1.);
          gl_FragColor=vec4(0.);
        }
      `,
    }),
  )
  constructor() {
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -101
  }
  /** Rotation of the camera's surroundings since the map was photographed. */
  turn(by: Quaternion | undefined) {
    if (by) this.inverse.copy(by).invert()
    else this.inverse.identity()
  }
  set(map: DepthMap | undefined, crop: Rect, mirror: boolean, view: View) {
    this.mesh.visible = !!map
    const { uniforms } = this.mesh.material
    uniforms.mirror.value = mirror ? 1 : 0
    uniforms.crop.value.set(
      crop.x / view.width,
      crop.y / view.height,
      crop.w / view.width,
      crop.h / view.height,
    )
    if (map === this.last) return
    this.last = map
    let texture = uniforms.map.value
    if (!map) {
      texture?.dispose()
      uniforms.map.value = null
      return
    }
    const { width, height, distance } = map
    if (!texture || texture.image.width !== width || texture.image.height !== height) {
      texture?.dispose()
      texture = new DataTexture(new Float32Array(width * height), width, height, RedFormat, FloatType)
      uniforms.map.value = texture
    }
    const pixels = texture.image.data as Float32Array
    for (let i = 0; i < pixels.length; i++) {
      const d = distance[i]
      pixels[i] = d > 0 ? 1 / (d * 1.18) : 0
    }
    texture.needsUpdate = true
  }
}
