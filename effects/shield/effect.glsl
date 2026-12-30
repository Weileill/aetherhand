// Coordinates of the closest hexagonal plate on two offset lattices.
vec2 hexLocal(vec2 p) {
  const vec2 spacing = vec2(1.0, 1.73205081);
  vec2 a = mod(p + 0.5*spacing, spacing)-0.5*spacing;
  vec2 b = mod(p, spacing)-0.5*spacing;
  return dot(a,a) < dot(b,b) ? a : b;
}

float hexRadius(vec2 p) {
  vec2 a = abs(p);
  return max(a.x, dot(a, vec2(0.5,0.8660254)));
}

void main() {
  vec2 p = (vUv - 0.5)/0.32;
  float px = fwidth(p.x);
  float t = uTime;
  float energy = mix(1.0, 0.55, uSoft);
  float entry = smoothstep(0.0, 0.55, t);
  float heat = (1.0-smoothstep(0.0,0.36,t)) * energy*smoothstep(0.0,0.07,t);
  float dissolve = smoothstep(0.08,1.0,uRelease);

  // A shallow rotating dome. The pressure wave deflects the cells in front of it.
  float phase = 2.42;
  float age = mod(t + 1.48,phase);
  float tick = floor((t + 1.48)/phase);
  vec2 hit = spin(2.40*tick) * vec2(-0.40,0.26);
  if (uHitAge < 1.18 && uImpact.x >= 0.0) {
    age = uHitAge;
    hit = (uImpact-0.5)/0.32;
  }
  vec2 ray = p-hit;
  float dist = length(ray);
  float front = dist - age*1.82;
  float wave = (bloom(front,0.063) + 0.35*bloom(front+0.162,0.035))
             * (1.0-smoothstep(0.17,1.08,age));
  float punch = exp2(-age*7.6);
  float lens = dot(p,p);
  if (lens>2.38) discard;
  vec2 surface = p + ray*(0.09*wave*energy);
  vec2 grid = spin(0.055*sin(1.32*t)) * surface * (4.0 + 1.38*lens);
  vec2 cell = hexLocal(grid);
  vec2 id = grid-cell;
  float seed = hash21(floor(2.0*id+0.5));
  float rank = length(id)/5.38;
  float alive = smoothstep(-0.38,0.0, t*3.4-0.4-rank-0.21*seed);
  alive *= 1.0-smoothstep(0.0,0.62,dissolve*1.4-seed*0.46-rank*0.28);
  float radius = length(p);
  float extent = 0.8 + 0.2*entry;
  float rim = radius - extent;
  float mask = 1.0 - smoothstep(-0.02,0.014,rim);
  float edge = 0.5*alive - hexRadius(cell);
  float border = 1.0 - smoothstep(-0.01,0.055,edge);
  float localPx = px*(4.0+2.8*lens);
  float plated = smoothstep(0.015,0.015+localPx,edge);
  float seam = stroke(edge-0.022,0.017,localPx);
  float facet = smoothstep(0.08,0.42,cell.y-0.45*cell.x);
  float sweep = bloom(p.y-0.55*p.x-1.2*sin(t*1.6),0.21);
  float tracer = smoothstep(0.76,0.99, seed+0.15*sweep);
  float inset = stroke(edge-0.098,0.012,localPx)*tracer;
  float corner = smoothstep(0.47,0.573,length(cell)) * alive;
  float charge = (wave + punch*bloom(dist,0.44))*energy;
  float edgeLight = smoothstep(0.48,1.04,radius);
  float topLight = clamp01(0.5 + 0.55*p.y - 0.45*p.x);
  float angle = atan(p.y,p.x+0.00001);
  float arc = 0.6 + 0.4*cos(6.0*angle-t);
  float scale = alive*mask;
  float assembly = (1.0-alive)*alive*4.0;
  float run = smoothstep(0.42,0.86,sin(t*2.4-7.8*rank+seed*3.5));
  float flux = 0.17 + 0.33*seed + 0.27*edgeLight + 0.18*sweep + 1.2*charge + 0.28*run;
  float gleam = (0.35+0.65*topLight)*facet + 0.64*sweep;
  vec3 glow = mix(tintDeep(),uColor,0.12);
  vec3 ink = mix(vec3(0.02,0.055,0.15),glow,0.19);

  // Smoked blue glass behind a hairline frame, beveled only on lit faces.
  float alpha = scale*(0.14+0.25*edgeLight+0.19*seed+0.16*plated);
  vec3 rgb = ink*alpha + glow*scale*(0.11*gleam + 0.17*edgeLight*seed + 0.49*charge);
  rgb += uColor*scale*(0.15*border*flux + 0.36*plated*gleam*flux + 0.08*tracer);
  rgb += mix(uColor,vec3(1.0),0.21)*scale*flux*(seam + 0.60*inset + 0.82*corner);
  float pulse = run*(0.20+0.80*seed)*scale;
  rgb += glow*pulse*(0.38*plated + 0.52*bloom(edge-0.02,0.088));
  rgb += uColor*pulse*0.72*stroke(edge-0.11,0.015,localPx);
  rgb += uColor*mask*assembly*0.60;
  rgb += glow*scale*bloom(front,0.023)*energy*(1.0-smoothstep(0.2,0.95,age))*0.55;
  rgb += mix(uColor,vec3(1.0),0.5)*scale*star(ray,0.45)*punch*3.0*energy;

  // Double containment ring with a moving interference band and six indexing lights.
  float lock = entry * (1.0-dissolve);
  float dial = abs(fract(angle*6.0/turn-t*0.13+0.5)-0.5);
  float ticks = abs(fract(angle*144.0/turn-t*0.64)-0.5);
  float line = stroke(rim,0.007,px) + 0.48*stroke(rim+0.038,0.003,px);
  line += (1.0-smoothstep(0.12,0.16,dial))*stroke(rim-0.028,0.006,px);
  line += 0.43*smoothstep(0.19,0.32,ticks)*stroke(rim-0.021,0.010,px);
  float shine = (0.5+0.5*arc) * lock;
  rgb += glow * (0.33*bloom(rim,0.092)+0.52*bloom(rim,0.023))*shine;
  rgb += mix(uColor,vec3(1.0),0.45) * line * shine;
  rgb += uColor * star(vec2(rim-0.029,dial),0.15) * lock;
  // Three interlocking bands float just outside the shell.
  float rotor = abs(fract(angle*3.0/turn+t*0.088+0.5)-0.5);
  float rail = stroke(rim-0.092,0.0045,px) * (1.0-smoothstep(0.31,0.36,rotor));
  float track = stroke(rim-0.072,0.009,px) * smoothstep(0.134,0.14,rotor)
              * (1.0-smoothstep(0.292,0.299,rotor));
  float edgeMark = abs(rim-0.082) + 2.56*dial;
  rail += 0.83*stroke(edgeMark-0.06,0.008,px);
  float tracerHead = length(vec2(rim-0.072,2.2*rotor-0.642));
  rgb += lock*(uColor*rail + glow*track + uColor*bloom(tracerHead,0.043));

  // The emitter follows the silhouette of the crystal set in the palm.
  vec2 gem = abs(p);
  float bevel = gem.y+1.65*gem.x;
  float crest = stroke(bevel-0.092,0.009,px);
  crest += 0.39*stroke(bevel-0.154,0.005,px);
  crest += 0.62*(1.0-smoothstep(0.048,0.063,bevel));
  rgb += lock*(mix(uColor,vec3(1.0),0.58)*crest + uColor*star(p,0.24) + glow*bloom(radius,0.094));
  rgb += glow * (0.26*heat*bloom(radius-t*3.3,0.082) + 0.1*bloom(radius,0.52)*lock);
  alpha += lock*(0.39*(rail+track)+0.37*bloom(rim,0.049));
  gl_FragColor = vec4(rgb * mix(1.0,0.81,uSoft),clamp01(alpha))*(1.0-smoothstep(1.24,1.54,radius));
}
