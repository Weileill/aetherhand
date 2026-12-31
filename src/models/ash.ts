import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  Object3D,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three'

export interface Remnant {
  center: Vector3
  radius: number
  color: string
  shape?: Object3D
}

/** Sample the visible meshes before disposal. All clouds share one draw
 * call and the GPU handles the expanding front, vortices and fading dust. */
export function disintegrate(items: Remnant[], low: boolean) {
  const xyz: number[] = [],
    random: number[] = [],
    tint: number[] = []
  const point = new Vector3()
  const count = Math.min(low ? 260 : 610, Math.ceil((low ? 1000 : 2500) / items.length))
  for (const item of items) {
    const color = new Color(item.color)
    const meshes: Mesh[] = []
    item.shape?.updateMatrixWorld(true)
    item.shape?.traverseVisible((m) => {
      if (m instanceof Mesh && !('isInstancedMesh' in m) && m.geometry.getAttribute('position')?.count > 5)
        meshes.push(m)
    })
    for (let i = 0; i < count; i++) {
      const mesh = meshes.length ? meshes[i % meshes.length] : undefined
      if (mesh && i % 5 !== 0) {
        const p = mesh.geometry.getAttribute('position')
        point.fromBufferAttribute(p, Math.floor(Math.random() * p.count)).applyMatrix4(mesh.matrixWorld)
      } else {
        point.randomDirection().multiplyScalar(item.radius * Math.cbrt(Math.random()))
        point.z *= 0.4
        point.add(item.center)
      }
      xyz.push(point.x, point.y, point.z)
      // The sign of the radius selects soft wisps instead of flakes.
      random.push(Math.random(), Math.random(), Math.random(), i < count * 0.085 ? -item.radius : item.radius)
      tint.push(color.r, color.g, color.b)
    }
  }
  const geom = new BufferGeometry()
  geom.setAttribute('position', new Float32BufferAttribute(xyz, 3))
  geom.setAttribute('seed', new Float32BufferAttribute(random, 4))
  geom.setAttribute('tone', new Float32BufferAttribute(tint, 3))
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock: { value: 0 }, density: { value: 1 } },
    vertexShader: `
      attribute vec4 seed;
      attribute vec3 tone;
      uniform float clock,density;
      varying vec4 shade;
      varying float smoke, phase;
      void main(){
        smoke=step(seed.w,0.);
        phase=seed.y*17.0;
        float t=max(0.,clock-.13*seed.z);
        float burst=1.-exp(-t*6.);
        vec3 p=position;
        float a=seed.x*6.283185;
        float unit=abs(seed.w)*.65-position.z*.039;
        vec3 direction=vec3(cos(a),sin(a),seed.y-.5);
        p+=direction*unit*burst*(.3+seed.z);
        p.y+=unit*t*(.42+seed.y*1.65);
        p.x+=unit*t*(.87+.56*sin(4.*t+seed.z*12.+p.y*14.));
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        float ember=step(.9,fract(seed.x*8.33+seed.y));
        float fleck=(1.2+3.8*seed.y+ember*1.5)*(1.-smoothstep(.42,1.57,t));
        float puff=(18.+48.*burst)*(1.+seed.x*.42);
        gl_PointSize=max(1.,density*mix(fleck,puff,smoke));
        vec3 ash=mix(vec3(.013,.017,.027),vec3(.59,.61,.64),pow(seed.z,6.));
        vec3 c=mix(mix(tone,ash,smoothstep(.0,.29,t)),vec3(1.,.52,.15),ember*(1.-smoothstep(.08,.68,t)));
        float disappear=1.-smoothstep(.29+seed.y*.41,1.13+seed.z*.51,t);
        shade=vec4(mix(c,ash*.73+.035,smoke),mix(.97,.34,smoke)*disappear);
      }
    `,
    fragmentShader: `
      varying vec4 shade;
      varying float phase,smoke;
      uniform float clock;
      float hash(vec2 p){
        vec3 z=fract(vec3(p.xyx)*vec3(.11369,.13787,.10993));
        z+=dot(z,z.yzx+19.19);
        return fract((z.x+z.y)*z.z);
      }
      float grain(vec2 p){
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
          mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x), f.y);
      }
      void main(){
        vec2 q=gl_PointCoord*2.-1.;
        float alpha;
        if(smoke>.5){
          vec2 v=q*2.+vec2(phase,clock*.84);
          float g=grain(v)*.56+grain(v*2.6+clock)*.30+grain(v*6.)*.14;
          alpha=smoothstep(.11,.77,g)*(1.-smoothstep(.06,.99,length(q)+.53*(.47-g)));
        }else{
          float d=abs(q.x)+.72*abs(q.y);
          alpha=1.-smoothstep(.48,1.04,d);
        }
        gl_FragColor=vec4(shade.rgb,shade.a*alpha);
        #include <colorspace_fragment>
      }
    `,
  })
  const cloud = new Points(geom, material)
  cloud.frustumCulled = false
  cloud.renderOrder = 7
  return {
    cloud,
    update: (age: number, density: number) => {
      material.uniforms.clock.value = age
      material.uniforms.density.value = density
    },
    dispose: () => {
      cloud.removeFromParent()
      geom.dispose()
      material.dispose()
    },
  }
}
