// Decorative footer on every page: slow marbled bands that fold but never
// blend, dissolving upward into the page background. Adapted from the "Shear"
// light study. Colours come from the --shear-* tokens in src/index.css.
// No WebGL2 or no JS: no footer, nothing else changes.
//
// Hovering or focusing a [data-excite="<mood>"] element changes how the water
// moves, and lifts the footer into view if it is further down the page.

const SPEED = 0.36; // 1 = the original study. Lower is slower.
const FRAME_MS = 50; // ~20fps is plenty for motion this slow
const EXCITED_FRAME_MS = 12; // every frame at 60Hz
const MAX_FRAME_COST = 8; // ms of GPU time
const TOKENS = ['soft', 'signature', 'deep', 'counter'];

// energy: how far it wakes up (fuller, choppier, higher up the window)
// breakers: size of the breakers rolling downstream
// stir: winds up the resting curl
// left, right: spin of two eddies under the element, + is clockwise. Opposite
//   spins push the water up between them (- +) or pull it down (+ -).
// current: speed downstream, in double footer heights a second
const MOODS = {
  //          energy breakers stir left right current
  calm:          [0, 0, 0, 0, 0, 0],
  schedule:      [1, 1, 0, 0, 0, 0.75],
  blog:          [0.6, 0, 0, 0, 0, 1.1],
  'coffee-chat': [0.5, 0, 1, 0, 0, 0.3],
  contact:       [0.5, 0, 0, -1, 1, 0.4],
  github:        [0.5, 0, 0, 1, 1, 0.45],
  x:             [0.5, 0, 0, 1, -1, 0.45],
  linkedin:      [0.5, 0, 0, -1, -1, 0.45],
  rss:           [0.5, 0.5, 0, 0, 0, 0.5],
};

const VERT = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(p,0,1);}`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 R;   // canvas size in CSS px
uniform float D;  // device px per CSS px
uniform float T;
uniform float F;  // how far the excited current has flowed
uniform float X;  // centre of the excited element
uniform float M[5]; // energy, breakers, stir, left, right: see MOODS
uniform vec3 C[4];
out vec4 o;

float hs(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 h2(vec2 p){float n=hs(p);return vec2(n,hs(p+n*7.3+1.7));}
float gn(vec2 p){
  vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
  #define G(a) dot(h2(i+a)*2.-1.,f-a)
  return mix(mix(G(vec2(0,0)),G(vec2(1,0)),u.x),mix(G(vec2(0,1)),G(vec2(1,1)),u.x),u.y)*1.5;
}
const float GAP=1.; // between breakers
const vec2 SQUASH=vec2(1.,1.55); // curls are wider than tall
// Wind the water around c, tightest at the centre.
vec2 curl(vec2 q,vec2 c,float turn,float tight){
  vec2 d=(q-c)*SQUASH;
  float a=turn*exp(-dot(d,d)*tight),cs=cos(a),sn=sin(a);
  return c+mat2(cs,sn,-sn,cs)*d/SQUASH;
}
// One eddy. It grows out of the water and shrinks back into it, so it never
// visibly unwinds.
vec2 eddy(vec2 q,vec2 c,float turn,float tight,float size){
  float z=abs(size);
  return z<.01?q:curl(q,c,sign(size)*turn*smoothstep(0.,.35,z),tight/(z*z));
}
float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*gn(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}

// One band colour, premultiplied. The first and last stop are clear, so the page
// itself is one of the bands. Uneven stops: green leads, the counter is a vein.
vec4 band(float x){
  x=fract(x);
  vec4 c[7]=vec4[7](vec4(0),vec4(C[0],1)*.75,vec4(C[1],1)*.8,vec4(C[2],1)*.8,vec4(C[0],1)*.75,vec4(C[3],1)*.7,vec4(0));
  float e[7]=float[7](0.,.24,.44,.62,.74,.89,1.);
  int i=0;
  for(int n=1;n<6;n++)if(x>=e[n])i=n;
  return mix(c[i],c[i+1],smoothstep(.62,1.,(x-e[i])/(e[i+1]-e[i]))*.33);
}

// Band edges are hard steps, so average each one over the pixel's footprint.
vec4 ramp(float x){
  float w=fwidth(x)*1.3;
  vec4 k=vec4(0);
  for(int n=0;n<8;n++)k+=band(x+w*(float(n)-3.5)/8.);
  return k/8.;
}

void main(){
  vec2 px=gl_FragCoord.xy/D;
  float h=px.y/R.y;                          // 0 at the bottom, 1 at the top
  float u=R.y*2.;                            // scale follows height: wide screens show more, not bigger
  vec2 q=(px-.5*R)/u;

  // Excited: breakers of mixed sizes carried by the current, then a pair of
  // eddies under the element, then a little chop.
  float y0=q.y,E=M[0];
  if(E>0.){
    float run=F*.75,cell=floor((q.x-run)/GAP);
    for(float n=-1.;n<2.;n++){
      vec2 k=h2(vec2(cell+n,3.));
      vec2 c=vec2((cell+n+.5+.5*(k.x-.5))*GAP+run,-.2+.22*k.y);
      q=eddy(q,c,3.2+3.2*k.x,mix(9.,32.,k.y),M[1]);
    }
    q=eddy(q,vec2(X-.18,-.12),4.,36.,M[3])+eddy(q,vec2(X+.18,-.12),4.,36.,M[4])-q;
    q+=E*.03*vec2(gn(q*5.-vec2(F*6.,0.)),.6*gn(q*vec2(4.,7.)-vec2(F*5.,9.)));
  }
  float lift=(q.y-y0)*2.;

  // One slow curl, right of centre.
  vec2 c=vec2(min(.26*R.x,330.)/u,-.04);
  float r=length((q-c)*SQUASH);
  q=curl(q,c,3.4*(1.+.12*sin(T*.5))+3.2*M[2],16./(1.+1.4*M[2]));

  // Neighbouring latitudes slide past each other. The slide swings back and
  // forth instead of growing with T, or it would stretch into hairlines.
  float j=sin(q.y*9.)+.4*sin(q.y*21.+1.);
  float x=q.x-F+T*.012+.42*sin(T*.05+.6)*j;

  float w1=fb(vec2(x*1.8,q.y*4.5)+4.);
  float w2=fb(vec2(x*2.6+w1*2.2-F*.9,q.y*8.+w1*3.)-7.); // finer streaks run ahead
  float s=q.y*1.15+.27*(w1*.75+w2*.8)+.12*exp(-r*r*20.);
  vec4 k=ramp(s*1.25+.345);
  float grain=fb(vec2(x*5.+w2*4.,q.y*24.+w1*10.))*.06+(hs(gl_FragCoord.xy)-.5)*.012;
  k.rgb=clamp(k.rgb+grain*k.a,0.,k.a);

  // Dissolve upward into the page.
  k*=1.-smoothstep(.36+.2*E,.86+.1*E,h+lift+.34*(w1+w2));
  o=k*(1.-smoothstep(.8,1.,h));
}`;

function mount() {
  const canvas = document.createElement('canvas');
  canvas.className = 'shear';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  document.body.append(canvas); // holds its space, clear until the first draw

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  let uniforms, size = [0, 0], t = 9, last = 0, raf = 0, visible = true;
  let scale = 1, quality = 1, fast = false;
  let mood = MOODS.calm, state = MOODS.calm, flow = 0, target = 0, at = 0;

  // Compiling can take half a second on a first visit. The browser does it in
  // the background, as long as nothing asks for the result before it is done.
  function setup() {
    uniforms = null;
    const program = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    const ready = () => {
      if (gl.isContextLost()) return;
      if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return void setTimeout(ready, 30);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return canvas.remove();
      gl.useProgram(program);
      uniforms = Object.fromEntries(['R', 'D', 'T', 'F', 'X', 'M', 'C'].map(n => [n, gl.getUniformLocation(program, n)]));
      readColors();
      resize();
      calibrate();
      canvas.classList.add('shear-on');
      play();
    };
    ready();
  }

  // Time a real frame (readPixels waits for the GPU). Too slow: halve the
  // resolution. Still too slow, e.g. software rendering: hold a still frame.
  function calibrate() {
    const cost = () => {
      const start = performance.now();
      draw();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      return performance.now() - start;
    };
    cost(); // the first draw also pays for the driver's own setup
    fast = Math.min(cost(), cost()) < MAX_FRAME_COST;
    if (!fast && quality === 1) {
      quality = 0.5;
      resize();
      calibrate();
      if (!fast) { quality = 1; resize(); } // a single frame can afford full resolution
    }
  }

  // Resolve the tokens through `color`, since light-dark() only computes to a
  // real value on an actual property.
  function readColors() {
    const rgb = TOKENS.flatMap(name => {
      canvas.style.color = `var(--shear-${name})`;
      return getComputedStyle(canvas).color.match(/[\d.]+/g).slice(0, 3).map(v => v / 255);
    });
    canvas.style.color = '';
    gl.uniform3fv(uniforms.C, rgb);
  }

  function resize() {
    size = [canvas.clientWidth, canvas.clientHeight];
    scale = Math.max(devicePixelRatio || 1, 2) * quality; // native density, 2x minimum
    canvas.width = Math.round(size[0] * scale);
    canvas.height = Math.round(size[1] * scale);
    draw();
  }

  function draw() {
    if (!uniforms || gl.isContextLost()) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.R, size[0], size[1]);
    gl.uniform1f(uniforms.D, scale);
    gl.uniform1f(uniforms.T, t);
    gl.uniform1f(uniforms.F, flow);
    gl.uniform1f(uniforms.X, at / (size[1] * 2));
    gl.uniform1fv(uniforms.M, state.slice(0, 5));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const lively = () => mood !== MOODS.calm || state !== MOODS.calm;

  function frame(now) {
    raf = 0;
    if (now - last >= (lively() ? EXCITED_FRAME_MS : FRAME_MS)) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt * SPEED;
      if (lively()) react(dt);
      draw();
    }
    play();
  }

  // Ease towards the current mood: quick to wake, slower to settle.
  function react(dt) {
    const calming = mood === MOODS.calm;
    const ease = 1 - Math.exp(-dt * (calming ? 1.6 : 4));
    state = state.map((v, i) => v + (mood[i] - v) * ease);
    if (calming && state.every(v => Math.abs(v) < 0.005)) state = MOODS.calm;
    flow += dt * state[5];
    // The eddies follow the pointer from link to link, unless they are only starting.
    at = Math.abs(state[3]) + Math.abs(state[4]) < 0.15 ? target : at + (target - at) * ease;

    canvas.classList.toggle('shear-up', state !== MOODS.calm);
    const below = document.documentElement.scrollHeight - scrollY - innerHeight;
    const hidden = Math.min(Math.max(below, 0), size[1]);
    canvas.style.transform = hidden && state !== MOODS.calm ? `translateY(${hidden * (1 - state[0])}px)` : '';
  }

  function excite(el) {
    const source = el?.closest?.('[data-excite]');
    mood = (source && MOODS[source.dataset.excite]) || MOODS.calm;
    if (source) {
      const box = source.getBoundingClientRect();
      target = box.left + box.width / 2 - size[0] / 2;
    }
    play();
  }

  function play() {
    if (!raf && fast && (visible || lively()) && !still.matches) raf = requestAnimationFrame(frame);
  }

  function start() {
    setup();
    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(entries => {
      visible = entries[entries.length - 1].isIntersecting;
      play();
    }).observe(canvas);
    document.addEventListener('pointerover', e => excite(e.target));
    document.addEventListener('pointerout', e => excite(e.relatedTarget));
    document.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) excite(e.target); });
    document.addEventListener('focusout', e => excite(e.relatedTarget));
    still.addEventListener('change', play);
    dark.addEventListener('change', () => { if (uniforms) { readColors(); draw(); } });
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', setup);
  }

  // The page comes first: compiling also ties up the GPU, which would hold back
  // the text and stutter its entrance animation. So wait for load, two frames
  // for React to render, then any animation still running.
  const begin = () => requestAnimationFrame(() => requestAnimationFrame(async () => {
    await Promise.allSettled(document.getAnimations().map(a => a.finished));
    start();
  }));
  if (document.readyState === 'complete') begin();
  else addEventListener('load', begin, { once: true });
}

mount();
