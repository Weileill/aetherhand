varying vec2 vUv;
uniform sampler2D uSky, uVoid, uGlove, uCamera;
uniform vec2 uView;
uniform vec4 uHand, uCrop, uLandscape;
uniform float uLive, uMirror, uHandAlpha, uTime, uSoft;
uniform vec4 uLines[3]; // center in CSS pixels and unit normal
uniform vec3 uAges, uForces;
uniform vec4 uPulse; // x, y, normalized age, strength
uniform vec3 uTint;

vec2 upright(vec2 p) { return vec2(p.x,1.-p.y); }
vec2 inRect(vec2 pixel, vec4 rect) { return (pixel-rect.xy)/rect.zw; }

void main(){
  vec2 uv = upright(vUv);
  vec2 px = uv*uView;
  float shortEdge = min(uView.x,uView.y);
  vec2 p = px;
  vec3 light = vec3(0.);
  float gap = 0.;
  vec2 prism = vec2(0.);
  float shadow = 0.;
  // Transform the lookup through previous glass slices, newest first.
  for (int i=0; i<3; ++i) {
    float age = uAges[i];
    if (age>=1.6) continue;
    vec2 n = uLines[i].zw;
    vec2 t = vec2(n.y,-n.x);
    vec2 q = p-uLines[i].xy;
    float x = dot(q,t);
    float y = dot(q,n);
    float reveal = smoothstep(-.15,.01,age - abs(x)*.00022);
    float open = (1.-exp(-10.*max(0.,age-.085))) * (1.-smoothstep(1.13,1.49,age));
    float rebound = sin(max(age-1.41,0.)*19.)*(1.-smoothstep(1.46,1.6,age));
    float force = uForces[i];
    float width = shortEdge*(.033+.046*force)*open*(1.+.125*sin(age*9.));
    float slant = clamp(x/shortEdge,-1.,1.);
    float d = abs(y) - width*(1.+slant*.27);
    float life = reveal*(1.-smoothstep(1.42,1.6,age));
    float flash = (1.-smoothstep(.065,.3,age))+.46*rebound;
    float hot = 1.-smoothstep(.3,1.9+flash*2.,abs(d));
    float hairline = 1.-smoothstep(0.,.95,abs(d-5.-.004*x));
    vec3 blue = mix(vec3(.34,.29,1.),vec3(.18,.84,1.),step(0.,y));
    light += life * (vec3(1.,.98,1.)*hot + blue*hairline*.61 +
      blue * (.82*exp(-abs(d)*.115)+(.21+.37*flash)*exp(-abs(d)*.024)));
    shadow += smoothstep(0.,4.,d) * exp(-max(0.,d)*.023)*open;
    prism += sign(y)*n*(.7+2.*flash)*life*exp(-abs(d)*.042);
    gap = max(gap, (1.-smoothstep(-1.,1.,d))*smoothstep(.0,.03,open));
    p -= sign(y)*(n*(width-5.*rebound)+t*width*.61);
  }

  if (uPulse.z<1.) {
    vec2 delta=(p-uPulse.xy)/shortEdge;
    float d=length(delta);
    float radius=1.-pow(1.-uPulse.z,2.);
    float band=(d-radius)*25.;
    float amp=uPulse.w*(1.-uPulse.z)*exp(-abs(band));
    p+=amp*delta/(.02+d)*shortEdge*.036;
    light+=uTint*amp*.48;
  }

  vec3 bg;
  if (uLive > .5) {
    vec2 cp=inRect(p,uCrop);
    cp.x=mix(cp.x,1.-cp.x,uMirror);
    bg=texture2D(uCamera,upright(cp)).rgb;
    bg.r=texture2D(uCamera,upright(cp+prism/uCrop.zw)).r;
    bg.b=texture2D(uCamera,upright(cp-prism/uCrop.zw)).b;
  } else {
    vec2 coord=inRect(p,uLandscape);
    bg=texture2D(uSky,upright(coord)).rgb;
    float horizon=smoothstep(.63,1.,uv.y);
    bg*=1.-.58*horizon;
    bg*=1.-.30*(1.-smoothstep(0.,.34,uv.y));
    if (uHandAlpha>.001) {
      vec2 g=inRect(p,uHand);
      if (min(g.x,g.y)>0. && max(g.x,g.y)<1.) {
        vec4 glove=texture2D(uGlove,upright(g));
        float rim=.09+.05*sin(uTime*5.);
        glove.rgb*=(1.-rim)+vec3(.1,.78,1.)*rim;
        bg=mix(bg,glove.rgb,uHandAlpha*glove.a*(1.-smoothstep(.77,1.,g.y)));
      }
    }
  }

  if(gap>0.){
    vec2 z=vec2(.5)+(px-uView*.5)/max(uView.x,1.78*uView.y)*vec2(.87,1.55);
    z+=vec2(sin(.15*uTime),cos(.21*uTime))*.05;
    vec3 nebula=texture2D(uVoid,upright(z)).rgb;
    bg=mix(bg,nebula,gap);
  }
  bg*=1.-clamp(shadow*.36,0.,.6);
  gl_FragColor=vec4(bg+light*mix(1.,.55,uSoft),1.);
}
