// A polar kaleidoscope lets one wedge describe an entire rotating seal.
// Tangent and radius are expressed in the same units as the spell's radius.
vec2 foldSeal(float radius, float angle, float sectors) {
  float a = (fract(angle*sectors/turn+0.5)-0.5) * (turn/sectors);
  return radius * vec2(cos(a), sin(a));
}

// Each character is assembled from a spine, two asymmetric branches and an
// optional diacritic. The repeated phrase is fixed as the ring rotates.
float scriptBand(float radius, float angle, float pixel) {
  float letter = angle*36.0/turn;
  vec2 q = vec2((fract(letter+0.5)-0.5)*0.153, radius-0.882);
  float n = mod(floor(letter+0.5),12.0);
  float signX = 2.0*step(5.5,n)-1.0;
  float signY = 2.0*step(1.0,mod(n,3.0))-1.0;
  float tip = step(1.0,mod(n,2.0));
  q *= vec2(signX,signY);
  q.x += q.y*0.19;
  float d = segment(q,vec2(-0.005,-0.047), vec2(-0.005,0.047));
  d = min(d,segment(q,vec2(-0.005,tip*0.047),vec2(0.032,0.020)));
  d = min(d,segment(q,vec2(-0.005,-0.025),vec2(-0.034,0.028*signX)));
  if (n < 4.0) {
    d = min(d, segment(q,vec2(0.032,0.020),vec2(-0.005,-0.012)));
    d = min(d, length(q-vec2(-0.036,-0.035))-0.003);
  } else if (n < 8.0) {
    d = min(d,segment(q,vec2(-0.034,0.028*signX), vec2(-0.034,0.042)));
    d = min(d,segment(q,vec2(0.016,-0.03), vec2(0.032,0.020)));
  } else {
    d = min(d,abs(length(q-vec2(-0.024,-0.014))-0.022));
    d = min(d,segment(q,vec2(0.011,-0.032), vec2(0.032,-0.011)));
  }
  return stroke(d,0.0058,pixel);
}

void main() {
  float t = uTime;
  float fire = smoothstep(0.0,0.23,uRelease);
  float heat = 1.0-smoothstep(0.13,0.96,uRelease);
  float strength = mix(1.0,0.40,uSoft);
  float open = smoothstep(0.0,0.52,t);
  float rise = 0.82 + open*0.18 + 0.14*fire;
  vec2 p = (vUv-0.5)/(0.32*rise);
  float r = length(p);
  float px = fwidth(p.x);
  if (r*rise>1.54) discard;
  float a = atan(p.y,p.x+0.00001);
  float count = clamp(uLayers,1.0,3.0);
  float ramp = smoothstep(0.11,0.66,t);
  float level2 = smoothstep(1.0,2.0,count)*smoothstep(0.22,0.84,t);
  float level3 = smoothstep(2.0,3.0,count)*smoothstep(0.32,1.05,t);
  float spinUp = 0.38*(1.0-open) + 0.54*fire;
  float wheels = a + t*0.22 - spinUp;
  float compass = a - t*0.15 + spinUp;

  // Border, calligraphy, and the graduated, counter-rotating track.
  vec2 minute = foldSeal(r,wheels,144.0);
  vec2 hour = foldSeal(r,wheels,12.0);
  float dial = stroke(r-0.958,0.008,px) + 0.73*stroke(r-0.804,0.0045,px);
  dial += 0.81*stroke(r-1.014,0.0033,px);
  float ticks = 1.0-smoothstep(0.012,0.018,abs(r-0.986));
  dial += 0.62*ticks*stroke(minute.y,0.004,px);
  float cap = abs(hour.x-0.984) + 0.63*abs(hour.y);
  dial += 0.83*(1.0-smoothstep(0.023,0.023+px,cap));
  float text = 0.0;
  if (r >= 0.81 && r <= 0.95) {
    text = scriptBand(r,compass-0.18*t,px);
  }
  float written = smoothstep(-0.12,0.0, t*2.5-0.36-fract(wheels/turn));
  dial += 0.90 * text * written;
  float corona = bloom(r-0.965,0.036)+0.46*bloom(r-0.817,0.033);
  float ring = 1.0-smoothstep(0.059,0.078,abs(r-0.881));

  // A star bound with mirrored circular arcs and eight small moon gates.
  vec2 v = foldSeal(r,compass,8.0);
  vec2 m = abs(v);
  float starD = segment(m,vec2(0.762,0.0),vec2(0.353,0.1462));
  float petals = abs(length(m-vec2(0.434,-0.315))-0.450);
  float coin = length(v-vec2(0.663,0.0));
  float strands = stroke(starD,0.005,px);
  strands += 0.69*stroke(petals,0.003,px);
  strands += 0.86*stroke(coin-0.098,0.005,px);
  strands *= smoothstep(0.077,0.091,coin);
  float shard = abs(v.x-0.663)+1.57*m.y;
  strands += stroke(shard-0.064,0.006,px);
  strands += 0.96*(1.0-smoothstep(0.026,0.026+px,shard));
  strands += 0.74*stroke(r-0.335,0.004,px);
  strands += 0.78*stroke(r-0.296,0.0028,px);
  float geometry = ramp * strands;
  float gleam = ramp*(0.48*bloom(starD,0.022)+0.43*bloom(coin,0.065));

  // A compass needle at each cardinal point. The second seal adds four more
  // blades, a cycle of outer dots and a second layer of rotating ink.
  vec2 q = abs(foldSeal(r,a-0.045*t,4.0));
  float spike = abs(q.x-1.078)+2.53*q.y;
  float needle = stroke(spike-0.154,0.007,px);
  needle += 1.0-smoothstep(0.085,0.10,spike);
  needle += 0.76*stroke(segment(q,vec2(1.067,0.0),vec2(1.40,0.0)),0.004,px);
  vec2 beads = foldSeal(r,wheels,48.0);
  float bead = length(beads-vec2(1.13,0.0));
  vec2 spoke = abs(foldSeal(r,compass,8.0));
  float arrow = abs(spoke.x-1.096)+1.35*spoke.y;
  float enhance = stroke(r-1.09,0.0032,px)*(1.0-smoothstep(0.19,0.38,spoke.y));
  enhance += 0.78*stroke(arrow-0.102,0.0059,px);
  enhance += 0.82*(1.0-smoothstep(0.010,0.010+px,bead));
  enhance += 0.66*stroke(r-0.54,0.0037,px);

  // Center remains translucent so a finger can trace through the circle.
  vec2 axis = abs(foldSeal(r,wheels+0.34*t,4.0));
  float jewel = segment(axis,vec2(0.27,0.0),vec2(0.046,0.046));
  float eye = stroke(jewel,0.006,px) + stroke(r-0.042,0.006,px);
  vec2 cut = abs(foldSeal(r,wheels,8.0));
  float lace = segment(cut,vec2(0.555,0.0),vec2(0.24,0.0994));
  float lattice = stroke(lace,0.0052,px)+0.65*stroke(r-0.196,0.0035,px);
  lattice += 0.63*stroke(r-0.457,0.0026,px);

  float glare = star(p,0.41) + 0.77*star(q-vec2(1.072,0.0),0.25);
  glare += 0.58*star(v-vec2(0.663,0.0),0.19);
  float comet = length(p - vec2(cos(t*1.4),sin(t*1.4))*0.958);
  float light = 0.78+0.16*sin(4.0*compass) + 0.31*bloom(comet,0.33);
  float lines = dial + geometry + ramp*(needle+eye) + enhance*level2 + lattice*level3;
  float fireRing = bloom(r-1.93*uRelease,0.056) * fire * heat;
  float spark = (0.56*glare + 1.19*bloom(comet,0.058))*ramp;
  float aura = 0.38*corona + 0.49*gleam + 0.38*bloom(r,0.23);
  aura += 0.13*bloom(r-0.915,0.19) + 0.09*ring;
  vec3 gold = mix(uColor,tintDeep(),0.27);
  vec3 hot = mix(uColor,vec3(1.0),0.57);
  vec3 ember = tintDeep()*tintDeep();
  vec3 rgb = ember*aura*1.22 + gold*lines*light;
  rgb += gold * (0.28*bloom(jewel,0.021) + 0.21*bloom(coin-0.098,0.024))*ramp;
  rgb += hot*text*written*0.23 + hot*bloom(r-0.955,0.012)*0.41;
  rgb += gold*(0.49*bloom(length(q-vec2(1.076,0.0)),0.078)+0.16*bloom(r-1.09,0.029)*level2)*ramp;
  rgb += hot*(spark*(0.68+0.32*strength)+fireRing*strength);
  rgb += gold*strength*fire*(0.51*bloom(r,0.24)+0.24*bloom(comet,0.25))*count;
  float alpha = 0.27*(1.0-smoothstep(0.88,1.03,r)) + 0.32*ring;
  alpha += 0.53*clamp01(lines) + 0.26*bloom(r-0.98,0.046);
  gl_FragColor = vec4(rgb * mix(1.0,0.83,uSoft),clamp01(alpha)) * heat * smoothstep(0.0,0.19,t)
                 * (1.0-smoothstep(1.28,1.54,r*rise));
}
