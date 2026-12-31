varying vec2 v;
uniform sampler2D field, scene, guide, cameraFrame;
uniform vec2 size, origin, texel;
uniform vec4 crop;
uniform float clock, progress, hand, mirror, soft;

vec4 tap(vec2 p,vec3 rgb){
  vec4 g=texture2D(guide,p);
  vec3 delta=g.rgb-rgb;
  vec2 chroma=delta.rb-delta.g;
  float diff=dot(delta,delta)+2.*dot(chroma,chroma);
  float w=1./(.003+diff);
  return vec4(g.a*w,w,g.a,1.);
}
void main(){
  vec3 col;
  float alpha=1.;
  if(progress>=.999){
    col=texture2D(scene,v).rgb;
  }else{
    vec2 ratio=size/min(size.x,size.y);
    vec2 direction=(v-origin)*ratio;
    float r=length(direction);
    float reach=length(max(origin,1.-origin)*ratio)+.23;
    float a=atan(direction.y,direction.x);
    vec2 grain=texture2D(field,direction*.47-clock*.035).rg;
    vec2 grit=texture2D(field,direction*1.91+grain*.15).rg;
    float frontier=progress*(reach+.24)-.22-r;
    float dist=frontier+.26*(grain.x-.5)+.20*(grit.x-.5);
    float intensity=1.-smoothstep(.82,1.,progress);
    vec2 warp=direction*exp(-abs(frontier)*6.)*.19*intensity;
    col=texture2D(scene,v+warp).rgb;
    float flash=exp(-abs(dist)*13.)*intensity;
    float edge=exp(-abs(dist)*80.)*intensity;
    float swirl=sin(75.*a+sin(41.*a+clock*1.4)*5.)*.5+.5;
    swirl=mix(.1,swirl,smoothstep(.1,.39,r));
    vec3 energy=vec3(.32,.75,1.)*(flash+edge)+vec3(.81,.94,1.)*edge;
    energy+=vec3(.14,.29,.57)*(.13+.72*swirl)*intensity*exp(-abs(frontier)*4.);
    col+=energy*(1.-soft);
    alpha=mix(max(smoothstep(-.033,.045,dist),min(1.,flash*1.65)),progress,soft);
  }
  // Reconstruct the hand from the frame used for these landmarks. Guide
  // the lower-resolution silhouette with the original camera's RGB edges.
  if(hand>.0){
    vec2 p=(vec2(v.x,1.-v.y)*size-crop.xy)/crop.zw;
    if(mirror>.5)p.x=1.-p.x;
    vec4 estimates=texture2D(guide,p);
    if(estimates.a>.002){
      vec3 raw=texture2D(cameraFrame,p).rgb;
      vec4 sum=tap(p+vec2(texel.x,0.),raw)+tap(p-vec2(texel.x,0.),raw)+
               tap(p+vec2(0.,texel.y),raw)+tap(p-vec2(0.,texel.y),raw)+tap(p,raw);
      float prop=sum.x/sum.y;
      float m=smoothstep(.24,.74,prop);
      float rim=4.*m*(1.-m)+.22*(1.-smoothstep(.5,1.,sum.z*.2));
      raw*=mix(vec3(1.),vec3(.94,.97,1.),progress);
      raw+=vec3(.09,.26,.41)*rim;
      col=mix(col,raw,m*hand);
    }
  }
  gl_FragColor=vec4(col,alpha);
}
