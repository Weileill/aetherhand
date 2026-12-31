// Display-referred colour in a private LDR target. Coordinates are measured
// in shadow radii so the lens remains circular in either phone orientation.
varying vec2 v;
uniform vec2 size;
uniform sampler2D field;
uniform float clock, approach, horizon, radius;

vec2 gas(vec2 q){ return texture2D(field,q).rg; }
float dust(vec2 q){return gas(q).x;}
float hash(vec2 p){
  vec3 v3=fract(p.xyx*vec3(.1031,.1030,.0973));
  v3+=dot(v3,v3.yzx+33.33);
  return fract((v3.x+v3.y)*v3.z);
}
float stars(vec2 p,float scale,float fill,float t){
  vec2 c=p*scale;
  vec2 i=floor(c);
  float n=hash(i);
  vec2 d=fract(c)-.2-.6*vec2(hash(i+12.),hash(i+87.));
  float r2=dot(d,d);
  float k=smoothstep(fill,1.,n);
  float flicker=.8+.2*sin(t+hash(i+3.)*48.);
  return k*flicker*(exp(-r2*mix(600.,145.,k))+ .19*exp(-r2*27.));
}

vec3 voidLight(vec2 p) {
  float r=max(length(p),.001);
  if(r<.974)return vec3(.002,.004,.010);
  vec2 n=p/r;
  float x=n.x,y=n.y;
  float time=clock*.075;
  // Deflect the far sky around the shadow, with a strong tangential
  // stretch at the Einstein ring and a slow rotation of the source.
  vec2 sky=n*(r-1.87/r);
  sky+=.075*vec2(sin(time),cos(time));
  vec2 warp=gas(sky*.099+vec2(.54,.23))-.5;
  vec2 f=sky*.062+warp*.22+vec2(.53,.91);
  vec2 clouds=gas(f+time*.006);
  float mist=pow(clamp((clouds.r-.19)*1.6,0.,1.),2.);
  float wisps=gas(f*2.25+warp*.10).g;
  float band=exp(-abs(p.y-.27*p.x+.06+(warp.x-.1)*2.)*.69);
  float scatter=(.33+mist*1.86)*(.49+.91*wisps)*band;
  vec3 col=vec3(.004,.009,.026)+vec3(.059,.161,.32)*scatter;
  col+=vec3(.068,.042,.13)*mist;
  col+=vec3(.19,.47,.77)*mist*mist*band;
  float sparks=stars(sky,24.,.83,clock*1.5)*.66+stars(sky,8.,.76,clock)*.55
             +stars(sky,3.8,.9,clock*.82)*.92;
  col+=vec3(.78,.88,1.)*sparks*(.71+scatter);
  // Project a thin rotating disc through the lens. Its far side appears
  // over the shadow, and a second compressed image passes underneath.
  float lens=r-1.10/r;
  vec2 disk=n*lens;
  float elevation=.106+.023*sin(time*.54)+.032*y;
  disk.y/=elevation;
  float ring=max(.01,length(disk));
  float a=atan(disk.y,disk.x);
  float theta=a+time*3.8/(.8+.047*ring*ring);
  vec2 rot=vec2(cos(theta),sin(theta));
  float eddy=dust(rot*.265+ring*.061+vec2(time*.16,0.))-.5;
  float strata=ring*(1.+eddy*.185);
  float swirl=dust(vec2(.27*rot.x+time*.14,strata*.126)+.09*rot.y);
  float streak=dust(vec2(rot.y*.37+time*.085,strata*.32+eddy*.26));
  float wave=.5+.5*cos(strata*25.+swirl*19.+rot.x*8.)*(1.-smoothstep(.03,.12,fwidth(strata)));
  float fine=dust(.19*rot+.09*vec2(-rot.y,rot.x)+vec2(-time*.18,strata*.43));
  float threads=.03+1.11*swirl+.73*streak+.095*wave;
  float hottest=exp(-abs(strata-2.26)*2.5);
  float diskGlow=smoothstep(.64,1.57,strata)*exp(-max(0.,strata-2.04)*.51);
  float body=(.31+hottest*.89+.19*streak)*diskGlow*threads*threads;
  float side=.82-.34*x;
  float blueShift=clamp(.58-.51*x+.32*y,0.,1.);
  vec3 blue=mix(vec3(.24,.49,.91),vec3(.27,.76,1.12),blueShift);
  vec3 hot=mix(vec3(.98,.81,.52),vec3(.76,.95,1.),blueShift);
  col+=blue*body*side;
  col+=hot*max(0.,(body-.49)*1.06);
  float filament=1.-smoothstep(.052,.25,abs(strata-1.82-.49*fine));
  col+=vec3(.89,.93,1.)*filament*(.27+.45*fine)*side;
  float glow=exp(-abs(r-1.25)*1.84);
  float corona=glow*(.64+1.07*eddy+swirl*.51);
  col+=vec3(.054,.26,.56)*corona;
  float roll=dust(n*.22+vec2(r*.18-time*.035,.54));
  float arc=r-1.033-.013*roll-.008*y;
  float width=max(.008,1.14/radius);
  float edge=exp(-abs(arc)/width)+.47*exp(-abs(arc)*21.);
  float glint=pow(max(0.,dot(n,normalize(vec2(.45,.9)))),6.)
           +pow(max(0.,dot(n,normalize(vec2(-.46,-.86)))),8.);
  col+=mix(vec3(.41,.79,1.),vec3(1.,.93,.69),glint)*edge*(.39+.43*roll+glint*.49);
  float inner=exp(-abs(r-1.115+.015*x)*61.);
  col+=vec3(.16,.46,.76)*inner*(.5+wave)*roll;
  col+=vec3(1.,.68,.20)*glint*exp(-abs(r-1.12-.26*roll)*12.)*(.64+1.74*eddy+swirl*.63);
  float flow=dust(n*.31+vec2(.14*r+time*.29,.14*r-time*.06));
  col+=vec3(.075,.26,.48)*exp(-abs(r-1.53)*1.7)*pow(flow*1.74,3.);
  col+=vec3(.084,.29,.45)*exp(-abs(p.y)*1.7)*pow(swirl+.11,2.)*glow;
  col+=vec3(.38,.63,.86)*exp(-abs(p.y)*19.)*exp(-abs(p.x)*.41);
  col+=vec3(.07,.25,.5)*exp(-abs(p.y)*3.)/(.65+r*.6);
  return mix(vec3(.002,.004,.010),col,smoothstep(.98,1.006,r));
}
void main(){
  vec2 p=(v-vec2(.5,horizon))*size/radius;
  float ang=.055+.017*sin(clock*.18);
  vec2 q=mat2(cos(ang),-sin(ang),sin(ang),cos(ang))*p;
  q*=1.+approach*.53;
  vec3 col=voidLight(q);
  float fogline=1.78+.052*smoothstep(.75,1.7,size.y/size.x)*size.y/radius;
  vec2 fog=gas(p*vec2(.09,.25)+clock*.004);
  float atmosphere=exp(-abs(p.y+fogline-.11-.26*(fog.r-.46))*2.64);
  col+=vec3(.15,.37,.62)*atmosphere*(.65+1.18*exp(-p.x*p.x*.84))*(.46+fog.g);
  col+=vec3(.08,.17,.26)*max(0.,fog.r-.43)*exp(-abs(p.y+fogline)*1.4);
  col*=1.-.26*smoothstep(.28,.74,length(v-.5));
  gl_FragColor=vec4(col/(1.+.25*col),1.);
}
