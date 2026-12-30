varying vec2 vUv;
uniform float uTime;
uniform float uPower;
uniform float uRelease;
uniform float uLayers;
uniform float uSoft;
uniform vec3 uColor;
uniform vec2 uImpact;
uniform float uHitAge;

const float turn = 6.28318530718;
float clamp01(float x) { return clamp(x, 0.0, 1.0); }
mat2 spin(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 d = b-a;
  return length((p-a) - d*clamp01(dot(p-a,d)/dot(d,d)));
}

// Filter strokes in local units so the filigree survives small phone displays.
float stroke(float d, float halfWidth, float pixel) {
  float w = max(halfWidth, pixel * 0.56);
  return min(1.0, halfWidth/w) * (1.0 - smoothstep(w-pixel*0.6, w+pixel*0.6, abs(d)));
}

float bloom(float d, float radius) {
  float q = d/radius;
  return 1.0/(1.0+q*q);
}

float star(vec2 d, float size) {
  vec2 a = abs(d)/size;
  return exp2(-length(a)*5.0) + 0.55*exp2(-min(a.x,a.y)*32.0-dot(a,a)*1.8);
}

vec3 tintDeep() {
  vec3 c = uColor*uColor;
  return c*c;
}
