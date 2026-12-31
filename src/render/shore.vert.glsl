uniform sampler2D field;
uniform vec2 size;
uniform float clock,approach,horizon,radius;
varying vec3 world;
varying float relief;
varying vec2 terrain;
void main(){
  // A receding grid puts the most vertices near the eye. Project from a
  // moving camera at eye level so near ridges slide past the distant ones.
  float z=1.03*exp(uv.y*4.45);
  float x=(uv.x-.5)*z*size.x/size.y;
  vec2 g=vec2(x+.16*sin(clock*.165),z+clock*.047-approach*.52);
  terrain=g*.122+vec2(.53,.12);
  float level=max(0.,log2(z*.99));
  vec2 rock=textureLod(field,terrain,level).rg;
  vec2 detail=textureLod(field,terrain*.38,max(0.,level-1.4)).rg;
  float mountain=smoothstep(3.,19.,z);
  float valley=smoothstep(.0,.47,abs(x)/z);
  relief=.55*rock.x+.45*rock.y;
  float h=(relief-.52)*(.24+valley*.44)+.14*detail.r;
  h+=mountain*(detail.r-.44)*z*(.038+.085*valley);
  float sky=horizon-1.78*radius/size.y-.052*smoothstep(.75,1.7,size.y/size.x);
  world=vec3(x,h,z);
  vec2 projected=vec2(uv.x,sky+(h-1.22)/z);
  gl_Position=vec4((projected*2.-1.)*z,z-.5,z);
}
