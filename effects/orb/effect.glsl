// Two independently advected flows shear across a projected sphere. Reusing
// the same field outside the silhouette lets filaments curl off the limb.
float plasmaNoise(vec2 p) {
  vec2 f = fract(p);
  vec2 q = floor(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash21(q), hash21(q+vec2(1,0)), f.x),
             mix(hash21(q+vec2(0,1)), hash21(q+vec2(1,1)), f.x), f.y);
}

float clouds(vec2 p) {
  const mat2 octave = mat2(1.64, 1.32, -1.32, 1.64);
  float f = 0.54 * plasmaNoise(p);
  p = octave*p;
  f += 0.27 * plasmaNoise(p);
  p = octave*p;
  f += 0.135 * plasmaNoise(p);
  return f + 0.0675 * plasmaNoise(octave*p);
}

// Lit particle and its trail on an inclined orbit. z<0 lies behind the core.
vec2 orbit(vec2 p, float angle, float tilt, float radius, float phase, float block, float px) {
  vec2 local = spin(angle)*p;
  vec2 q = local / vec2(1.0,tilt);
  float a = atan(q.y, q.x+0.00001);
  float d = length(q) - radius;
  float trail = fract((phase - a)*sign(phase)/turn);
  float tail = pow(1.0-trail,2.4);
  float vis = mix(1.0, 1.0-block, smoothstep(-0.1, 0.1, q.y));
  float ribbon = stroke(d,0.006+0.011*tail,px/tilt)*tail;
  float wire = stroke(d-0.047*cos(trail*7.2),0.005,px/tilt)*tail;
  float light = (ribbon+0.57*wire) * (0.87+0.13*cos(32.0*a));
  float haze = 0.76*bloom(d,0.045)*(0.08+tail);
  vec2 offset = local - radius*vec2(cos(phase),sin(phase)*tilt);
  float bead = star(offset,0.28);
  return vec2(light + 1.9*bead,haze + 1.35*bloom(length(offset),0.097))*vis;
}

void main() {
  float t = uTime;
  float power = clamp01(uPower);
  float charge = smoothstep(0.0,0.50,t);
  float heat = 1.0 - smoothstep(0.0,0.72,uRelease);
  float blast = smoothstep(0.0,0.24,uRelease) * heat;
  float strength = mix(1.0,0.55,uSoft);
  float growth = (0.68+0.32*power) * mix(0.25,1.0,charge);
  float size = growth * (1.0+0.016*sin(4.0*t)+0.22*blast);
  vec2 p = (vUv - 0.5)/(0.32*size);
  float px = fwidth(p.x);
  float r = length(p);
  if (r > 2.54 || heat == 0.0) discard;

  float z = sqrt(max(0.0,1.0-r*r));
  float whirl = 1.42 / (0.7+r*r);
  vec2 q = spin(-0.54*t + whirl) * p;
  vec2 wind = vec2(-0.44*t,0.37*t);
  float curl = clouds(2.45*q+wind);
  float haze = clouds(3.7*q-1.13*wind+vec2(0.7*curl,-0.45*curl));
  float density = clouds(5.4*q+vec2(curl,haze)*2.92+0.83*wind);
  float shear = abs(density-0.54+0.13*(curl-0.5));
  float noise = 0.58*curl + 0.42*haze;
  float radius = r + (0.5-noise)*0.24 + (0.5-density)*0.054;
  float skin = 1.0-smoothstep(0.97,1.03,radius);
  float limb = bloom(radius-0.94,0.079);
  float pressure = bloom(radius-0.89,0.28);
  float spread = min(0.085,fwidth(density)*0.33);
  float vein = bloom(shear,0.039+spread*0.45);
  float fissure = bloom(shear,0.011+spread) * (0.018/(0.018+spread));

  float core = length(p+vec2(0.13,-0.02)+(noise-0.5)*0.37);
  float fuel = bloom(core,0.43+0.08*power);
  float light = clamp01(dot(vec3(p,z),vec3(-0.46,0.69,0.55)));
  float fire = 0.42*vein + 0.44*fissure + 0.82*density + 0.52*haze + 0.54*limb;
  float plasma = max(0.0,fire*0.95 + 1.15*fuel + 0.40*light - 1.12);
  float flame = smoothstep(0.35,0.72,noise+0.32*(1.0-r)+0.17*vein);
  float plume = flame * (1.0-smoothstep(1.0,1.42,r));
  float corona = 0.75*limb + 0.51*pressure + 0.52*plume;
  vec2 halo = orbit(p, -0.32+0.24*cos(t*0.65),0.41,1.22,3.7*t,skin,px);
  halo += orbit(p, 0.84+0.19*sin(t*0.42),0.60,1.14,-2.8*t+0.29-turn,skin,px)*0.68;
  halo += orbit(p, -0.72+0.28*sin(t*0.59),0.71,1.29,2.2*t+3.12,skin,px)*0.56;

  vec3 color = mix(uColor, vec3(1.0), 0.04);
  vec3 dark = tintDeep();
  vec3 warm = mix(dark,color,0.30);
  vec3 hot = mix(sqrt(color),vec3(1.0),0.15);
  vec3 rgb = dark*skin*(0.12+0.19*light);
  rgb += warm * corona * (0.69+0.39*power)*(1.0-0.82*skin);
  rgb += color * (plasma + 0.31*limb + 0.14*vein)*skin;
  rgb += hot * (0.32*plume*vein + 0.26*bloom(radius-0.985,0.021));
  rgb += hot * smoothstep(0.46,1.46,plasma) * skin;
  rgb += vec3(1.0) * (0.57*smoothstep(0.95,1.71,plasma)+0.33*fuel*fuel)*skin;
  rgb *= 1.0-0.56*clamp01(halo.y);
  rgb += warm * halo.y + hot * halo.x * (0.89+0.44*power);
  rgb += (hot*star(p,0.37)*power + color*bloom(r,0.69)*blast*2.0)*strength;

  float wave = bloom(length(vUv-0.5)/0.32 - 1.78*uRelease,0.06);
  rgb = rgb*heat + wave*blast*strength*hot;
  float alpha = skin + (1.0-skin)*clamp01(0.47*plume + 0.46*halo.x + 0.19*limb);
  float reveal = smoothstep(0.0,0.22,t) * (1.0-smoothstep(1.29,1.55,length(vUv-0.5)/0.32));
  gl_FragColor = vec4(rgb * mix(1.0,0.78,uSoft),alpha*heat) * reveal * (1.0-smoothstep(1.4,2.48,r));
}
