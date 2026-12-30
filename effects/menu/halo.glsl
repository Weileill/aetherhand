varying vec2 vUv;
uniform float uTime, uLevel;
const float TAU = 6.28318530718;

float ring(float r, float target, float width) {
  float d = (r-target)/width;
  return 1./(1.+d*d);
}

void main(){
  vec2 p = (vUv-.5)*2.;
  float raw = length(p);
  if(raw>1.) discard;
  float r = raw / (.78+.22*uLevel);
  float a = atan(p.y,p.x)/TAU;
  float t = uTime;
  // Graduations on two counter-rotating glass shells.
  float inner = a+t*.028;
  float outer = a-t*.018;
  float tick = abs(fract(inner*120.+.5)-.5);
  float major = step(.897,fract(inner*24.+.95));
  float f = ring(r,.647,.0016) + .4*ring(r,.74,.0013);
  f += (1.-smoothstep(.01,.07,tick))*step(.66,r)*step(r,.687+major*.028);
  f += .92*ring(r,.78,.004)*step(.41,fract(outer*8.));
  f += .77*ring(r,.61,.007)*step(.6,fract(inner*12.));
  float distanceToMark = abs(fract(outer*8.+.5)-.5);
  float diamond = distanceToMark*.61 + abs(r-.783);
  f += ring(diamond,.021,.003) + .45*ring(diamond,0.,.027);
  float pulse = pow(max(0.,cos(4.*TAU*outer)),14.);
  f += pulse*(ring(r,.74,.029)+ring(r,.738,.0025));
  float glow = ring(r,.66,.125)*.24 + pulse*.17*ring(r,.76,.09);
  vec3 c=vec3(.08,.56,.96)*glow+vec3(.27,.83,1.)*f;
  float beam = exp(-abs(p.x)*66.)*(1.-smoothstep(.46,.93,abs(p.y)));
  c+=vec3(.29,.87,1.)*beam*2.5*(1.-uLevel);
  gl_FragColor = vec4(c*uLevel*(1.-smoothstep(.83,1.,r)),1.);
}
