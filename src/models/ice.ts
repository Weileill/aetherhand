import { Float32BufferAttribute, IcosahedronGeometry, MeshPhysicalMaterial, Vector3 } from 'three'

/** A hewn block: the space inside of random planes, with worn edges. Normals
 * come from the same function, so every bevel catches a clean highlight. */
export function block(radius: number, detail: number, cuts: number, rnd: () => number) {
  const geometry = new IcosahedronGeometry(1, detail)
  const golden = Math.PI * (3 - Math.sqrt(5))
  const planes = Array.from({ length: cuts }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / cuts
    const angle = golden * i
    return new Vector3(Math.cos(angle) * Math.sqrt(1 - y * y), y, Math.sin(angle) * Math.sqrt(1 - y * y))
      .add(new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.5))
      .normalize()
      .divideScalar(0.8 + 0.2 * rnd())
  })
  const position = geometry.getAttribute('position'),
    normals = geometry.getAttribute('normal')
  const v = new Vector3(),
    n = new Vector3()
  const sharpness = 34
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i)
    let sum = 0
    n.set(0, 0, 0)
    for (const plane of planes) {
      const w = Math.exp(sharpness * (v.dot(plane) - 1))
      sum += w
      n.addScaledVector(plane, w)
    }
    v.multiplyScalar(radius / (1 + Math.log(sum) / sharpness))
    n.normalize()
    position.setXYZ(i, v.x, v.y, v.z)
    normals.setXYZ(i, n.x, n.y, n.z)
  }
  return geometry
}

/** Clear at the rim and cloudy inside, like ice that froze from all sides.
 * It bends the light of the room, which the environment map provides, and
 * lets some of the camera picture through. `thick` is in object units. */
export function iceMaterial(thick: number) {
  const material = new MeshPhysicalMaterial({
    color: 0xf2faff,
    roughness: 0.1,
    ior: 1.31,
    transparent: true,
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.thick = { value: thick }
    shader.vertexShader =
      'varying vec3 vBody; varying vec3 vRay;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
        #include <project_vertex>
        vec4 body=vec4(transformed,1.);
        mat4 place=modelViewMatrix;
        #ifdef USE_INSTANCING
          place=place*instanceMatrix;
        #endif
        vBody=body.xyz;
        // A rotation and a scale: the transpose turns the ray into the body.
        vRay=transpose(mat3(place))*(place*body).xyz;
      `,
      )
    shader.fragmentShader =
      `
      varying vec3 vBody; varying vec3 vRay;
      uniform float thick;
      float iceHash(vec3 p){
        p=fract(p*.3183099+.1);p*=17.;
        return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
      }
      float iceNoise(vec3 x){
        vec3 i=floor(x),f=fract(x);
        f=f*f*(3.-2.*f);
        return mix(mix(mix(iceHash(i),iceHash(i+vec3(1,0,0)),f.x),
                       mix(iceHash(i+vec3(0,1,0)),iceHash(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(iceHash(i+vec3(0,0,1)),iceHash(i+vec3(1,0,1)),f.x),
                       mix(iceHash(i+vec3(0,1,1)),iceHash(i+vec3(1,1,1)),f.x),f.y),f.z);
      }
      ` +
      shader.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `
          #include <normal_fragment_maps>
          // Melting leaves shallow dents that make the highlights swim.
          vec3 dent=vec3(iceNoise(vBody*9.),iceNoise(vBody*9.+7.),iceNoise(vBody*9.+13.))-.5;
          normal=normalize(normal+dent*.13);
        `,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          vec3 look=normalize(-vViewPosition);
          float facing=clamp(-dot(look,normal),0.,1.);
          float rim=pow(1.-facing,3.);
          vec3 inward=normalize(vRay);
          // Veils and air trapped along old fractures, seen at real depth.
          float veil=0.,flaw=0.;
          for(int i=0;i<4;i++){
            vec3 p=vBody+inward*thick*(float(i)+.6)*.24;
            float inside=1.-smoothstep(.1,.46,length(p));
            float n=iceNoise(p*vec3(7.,13.,7.)+n_seed);
            veil+=inside*smoothstep(.42,.86,n);
            float sheet=abs(dot(p,vec3(.62,.5,-.6))+.07*sin(p.x*11.+p.y*7.)-.05*float(i-1));
            flaw+=(1.-smoothstep(.0,.012,sheet))*smoothstep(.45,.7,iceNoise(p*9.+3.));
          }
          float cloud=clamp(veil*.36+flaw*.5,0.,.9);
          vec3 bent=refract(look,normal,1./1.31);
          vec3 through=vec3(.35);
          #ifdef ENVMAP_TYPE_CUBE_UV
            through=textureCubeUV(envMap,envMapRotation*bent,.18).rgb*envMapIntensity;
          #endif
          // Scattering inside of the block evens out the color of the room.
          through=mix(through,vec3(dot(through,vec3(.3,.5,.2))),.65);
          // Long paths absorb red. The rim gathers light from everywhere.
          vec3 tint=mix(vec3(.26,.66,1.),vec3(.56,.86,1.),facing);
          totalEmissiveRadiance+=through*tint*(1.-cloud)*.7;
          totalEmissiveRadiance+=vec3(.16,.46,.72)*(.16+rim*.8+cloud*.35)*(.45+dot(through,vec3(.33)));
          // Scattered light: only the cloudy parts take on diffuse shading.
          diffuseColor.rgb*=vec3(.8,.94,1.)*(.12+1.05*cloud);
          diffuseColor.a*=clamp(.6+.32*rim+.5*cloud,0.,.98);
        `.replace('n_seed', '2.7'),
        )
  }
  return material
}

/** Broken plates that stick to a surface. Each has a flat, tilted face and
 * rough edges, instead of meeting in a point. */
export function plates(cells: { center: Vector3; rim: Vector3[] }[], rnd: () => number) {
  const points: number[] = []
  const slope = new Vector3()
  for (const { center, rim } of cells) {
    const lift = 0.03 + 0.1 * rnd() ** 2
    slope.set(rnd() - 0.5, rnd() - 0.5, 0).multiplyScalar(0.9)
    const top = rim.map((p) => {
      const q = p.clone().lerp(center, 0.1 + 0.16 * rnd())
      q.z = Math.max(0.012, lift + (q.x - center.x) * slope.x + (q.y - center.y) * slope.y)
      return q
    })
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length
      points.push(...rim[i].toArray(), ...rim[j].toArray(), ...top[j].toArray())
      points.push(...rim[i].toArray(), ...top[j].toArray(), ...top[i].toArray())
      points.push(center.x, center.y, lift, ...top[i].toArray(), ...top[j].toArray())
    }
  }
  return new Float32BufferAttribute(points, 3)
}
