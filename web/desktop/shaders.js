// Fondos GLSL (WebGL1) incluidos. Cada uno define `vec3 shade(vec2 uv, float t)` con uv en [0,1]
// (x ya corregido por la proporción: uv.x va de 0 a aspect). Uniformes: uC1/uC2/uC3 (colores), uAudio (graves, medios, agudos).
// También se aceptan shaders de Shadertoy (mainImage) importados como archivo .glsl.
window.P6D.shaders = (() => {
  const HEAD = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec3 iResolution; uniform float iTime; uniform vec3 uAudio; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform vec4 iMouse;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a*noise(p); p = p*2.03 + 7.1; a *= .5; } return s; }
`;
  const MAIN = `
void main(){
  vec2 uv = gl_FragCoord.xy / iResolution.y;
  gl_FragColor = vec4(shade(uv, iTime), 1.);
}`;
  const S = (id, name, body, colors) => ({ id, name, colors, src: HEAD + body + MAIN });
  const list = [
    S("aurora", "Aurora", `
vec3 shade(vec2 uv, float t){
  vec3 col = mix(uC3*.25, uC3*.05, uv.y);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float y = .55 + fi*.07 + .1*sin(uv.x*2.2 + t*.25 + fi*1.7) + .06*fbm(vec2(uv.x*2. + fi*5., t*.12));
    float band = exp(-pow((uv.y - y)*5.5, 2.));
    float rays = .6 + .4*fbm(vec2(uv.x*14. + fi*3., t*.3));
    col += mix(uC1, uC2, fi/3.) * band * rays * (.55 + uAudio.x*.5);
  }
  float st = step(.9965, hash(floor(uv*vec2(260.,260.)))) * (.5 + .5*sin(t*2.+uv.x*50.));
  return col + st*.6*smoothstep(.45,.9,uv.y);
}`, ["#3dffb0", "#7a5cff", "#06122a"]),
    S("plasma", "Plasma", `
vec3 shade(vec2 uv, float t){
  vec2 p = uv*3.2;
  float v = sin(p.x + t*.6) + sin(p.y*1.3 - t*.5) + sin((p.x + p.y)*.8 + t*.4) + sin(length(p - vec2(2.,1.5))*1.6 - t*.7);
  v = v*.25 + .5 + uAudio.x*.1;
  return mix(mix(uC3, uC1, smoothstep(.0,.5,v)), uC2, smoothstep(.45,1.,v));
}`, ["#ff3d81", "#ffd23d", "#2a0a5e"]),
    S("nebula", "Nebulosa", `
vec3 shade(vec2 uv, float t){
  vec2 p = uv*2.2 + vec2(t*.02, 0.);
  float a = fbm(p + fbm(p*1.7 - t*.03)*1.6);
  float b = fbm(p*1.3 + 9. + t*.02);
  vec3 col = mix(uC3*.2, uC1, smoothstep(.3,.8,a)) + uC2*smoothstep(.5,.95,b)*.8;
  float s = hash(floor(uv*320.));
  float star = step(.9985, s) * (.6 + .4*sin(t*3.+s*60.));
  return col*(.8 + uAudio.y*.5) + star;
}`, ["#7a3dff", "#ff5fa8", "#050818"]),
    S("ocean", "Olas", `
vec3 shade(vec2 uv, float t){
  vec3 col = mix(uC3, uC3*.2, uv.y);
  for (int i = 0; i < 7; i++) {
    float fi = 6. - float(i);
    float y = .18 + fi*.095 + .045*sin(uv.x*(3.+fi*.7) + t*(.5+fi*.1) + fi) + uAudio.x*.02;
    float m = smoothstep(y, y - .004, uv.y);
    col = mix(col, mix(uC1, uC2, fi/6.)*(.35 + fi*.1), m*.85);
  }
  return col;
}`, ["#2fd0ff", "#5a7bff", "#04152a"]),
    S("tunnel", "Túnel", `
vec3 shade(vec2 uv, float t){
  vec2 c = uv - vec2(iResolution.x/iResolution.y*.5, .5);
  float r = length(c), a = atan(c.y, c.x);
  float z = .25/(r + .02) + t*.6;
  float v = sin(a*6. + z*5.) * .5 + .5;
  float rings = smoothstep(.45,.5, fract(z*1.2));
  vec3 col = mix(uC3, uC1, v)*(1. + uAudio.x) + uC2*rings*.6;
  return col * smoothstep(.02,.5,r);
}`, ["#ff4dd8", "#4de1ff", "#10062a"]),
    S("lava", "Lámpara de lava", `
vec3 shade(vec2 uv, float t){
  float asp = iResolution.x/iResolution.y;
  float f = 0.;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    vec2 c = vec2(asp*(.5 + .42*sin(t*.23*(1.+fi*.31) + fi*2.1)), .5 + .38*sin(t*.31*(1.+fi*.17) + fi*1.3));
    float r = .15 + .05*sin(fi*3.1) + uAudio.x*.04;
    f += r*r / (dot(uv - c, uv - c) + .0005);
  }
  vec3 bg = mix(uC3, uC3*.4, uv.y);
  vec3 blob = mix(uC1, uC2, smoothstep(1.,3.,f));
  return mix(bg, blob, smoothstep(.9, 1.15, f)) + blob*.12*smoothstep(.2,1.,f);
}`, ["#ff6a3d", "#ffd23d", "#2a0a14"]),
    S("synth", "Retro-rejilla", `
vec3 shade(vec2 uv, float t){
  float asp = iResolution.x/iResolution.y;
  vec2 c = vec2(uv.x - asp*.5, uv.y - .42);
  vec3 sky = mix(uC3, uC1*.7, smoothstep(.45, 1., uv.y));
  float sun = smoothstep(.2, .19, length(vec2(c.x, c.y - .18)));
  float stripes = step(.5, fract((c.y - .18)*18. + t*.1)) + step(c.y, .18) * 0.;
  vec3 col = sky + uC2*sun*mix(1., stripes, smoothstep(.25,-.1,c.y - .18))*.9;
  if (c.y < 0.) {
    float d = 1./(-c.y + .001);
    vec2 g = vec2(c.x*d*.35, d*.35 + t*.6);
    vec2 w = abs(fract(g) - .5);
    float line = smoothstep(.47, .5, max(w.x, w.y)) ;
    col = mix(uC3*.5, uC1*(.6 + uAudio.x), line * smoothstep(0., -.35, c.y)) + uC3*.1;
  }
  return col;
}`, ["#ff3dd0", "#ffb03d", "#0a0620"]),
  ];
  const byId = Object.fromEntries(list.map(s => [s.id, s]));
  // Shadertoy → shader propio (WebGL1: sin funciones nuevas de ES 3.0).
  const wrapToy = code => HEAD.replace(/float hash[\s\S]*$/, "") + code +
    `\nvoid main(){ vec4 c = vec4(0.,0.,0.,1.); mainImage(c, gl_FragCoord.xy); gl_FragColor = vec4(c.rgb, 1.); }`;
  return { list, byId, wrapToy, HEAD };
})();
