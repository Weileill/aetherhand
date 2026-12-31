uniform sampler2D field;
uniform float clock;
varying vec3 world;
varying float relief;
varying vec2 terrain;
void main(){
  // Rough glacial facets, illuminated almost horizontally by the disc.
  vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
  if(normal.y<0.)normal=-normal;
  vec2 crack=texture2D(field,terrain*2.4).rg;
  vec2 grit=texture2D(field,terrain*7.).rg;
  normal.xz+=(crack-.5)*.92+(grit-.5)*.54;
  normal=normalize(normal);
  vec3 eye=normalize(vec3(0.,1.22,0.)-world);
  vec3 sun=normalize(vec3(-.08,.34,1.));
  float scatter=max(0.,dot(sun,normal));
  float channel=exp(-abs(world.x/world.z)*6.1);
  float frost=smoothstep(.32,.80,.33*relief+.33*crack.r+.34*grit.g);
  float spec=pow(max(0.,dot(normal,normalize(sun+eye))),14.);
  float facing=pow(1.-max(0.,dot(normal,eye)),3.);
  float fog=1.-exp(-world.z*.07);
  float grain=texture2D(field,terrain*16.).r;
  vec3 color=vec3(.008,.015,.049)+vec3(.08,.18,.37)*frost*(.19+scatter*1.61);
  color+=vec3(.11,.37,.74)*(channel*.93+.29)*scatter*scatter*(.32+frost);
  color+=vec3(.54,.86,1.)*spec*(.18+channel*.89)*(.32+frost);
  color+=vec3(.14,.28,.58)*facing*frost*.55;
  color*=(.11+1.11*grain)*(.12+.85*smoothstep(1.,6.,world.z))*(.7+.5*channel);
  color+=vec3(.003,.006,.021);
  vec3 haze=vec3(.051,.124,.24)+vec3(.18,.38,.54)*channel;
  color=mix(color,haze,fog*fog);
  color+=vec3(.055,.115,.16)*smoothstep(16.,65.,world.z);
  gl_FragColor=vec4(color,1.);
}
