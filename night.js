(() => {
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wait = ms => new Promise(r => setTimeout(r, ms));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const stage = $('#stage');
const W = 390, H = 844;

/* ---------- fit the 390×844 stage to any window ---------- */
let scale = 1;
function fit() { scale = Math.min(innerWidth / W, innerHeight / H); stage.style.transform = `scale(${scale})`; }
addEventListener('resize', fit); fit();
if (window.parent !== window) stage.dataset.embed = '';

/* ---------- springs: response and damping ratio, velocity kept when retargeted ---------- */
class Spring {
  constructor(v, response = .5, damping = 1) { this.x = this.to = v; this.v = 0; this.set(response, damping); }
  set(response, damping = 1) { this.response = response; this.damping = damping; return this; }
  target(to, response, damping) { this.to = to; if (response) this.set(response, damping ?? this.damping); return this; }
  snap(v) { this.x = this.to = v; this.v = 0; return this; }
  step(dt) {
    const k = (2 * Math.PI / this.response) ** 2, c = 4 * Math.PI * this.damping / this.response;
    for (let i = 0; i < 4; i++) { const h = dt / 4; this.v += (-k * (this.x - this.to) - c * this.v) * h; this.x += this.v * h; }
    if (Math.abs(this.x - this.to) < 1e-4 && Math.abs(this.v) < 1e-3) { this.x = this.to; this.v = 0; }
  }
}
const S = {
  px: new Spring(195, .7), py: new Spring(640, .7), ps: new Spring(.5, .7), pa: new Spring(0, .5),
  inflate: new Spring(.35, .8),
  dent: new Spring(0, .14), dx: new Spring(0, .1), dy: new Spring(0, .1),
  cover: new Spring(H + 40, .7),
  night: new Spring(.12, .9),
  morn: new Spring(-1.2, .55),
  dim: new Spring(0, 1.6),
  dawn: new Spring(0, .9)
};
const springs = Object.values(S);

/* ---------- report the live values so the pitch page can show the work ---------- */
const send = m => { try { parent.postMessage({ mellow: 1, ...m }, '*'); } catch (e) {} };
let last = { name: 'press.loft', response: .9, damping: 1 };
const report = (name, sp) => { last = { name, response: sp.response, damping: sp.damping }; };

/* ---------- touch feedback ---------- */
// Vibrate where the browser allows it (Android). No hidden-switch trick on iPhone: it plays a click sound.
function haptic(ms = 8) {
  if (navigator.vibrate) navigator.vibrate(ms);
  send({ haptic: ms });
}

/* ---------- sound: everything is synthesised here, so no licensed audio ---------- */
const A = { on: false };
function audioInit() {
  if (A.ctx) { A.ctx.resume(); return; }
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  const ctx = A.ctx = new C(), n = ctx.sampleRate * 6, buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let l = 0; for (let i = 0; i < n; i++) { l = (l + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; } }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.start();
  const mk = f => { const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; const g = ctx.createGain(); g.gain.value = 0; src.connect(b); b.connect(g); g.connect(ctx.destination); return { b, g }; };
  A.air = mk(500); A.tide = mk(620);
  // The slow swell is what makes filtered noise read as water rather than hiss.
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = .09; lg.gain.value = 240; lfo.connect(lg); lg.connect(A.tide.b.frequency); lfo.start();
}
const setGain = (g, v, t = .3) => { if (A.ctx && A.on) g.gain.setTargetAtTime(v, A.ctx.currentTime, t); };
$('#todDemo').addEventListener('click', e => {
  const b = e.target.closest('[data-tod]'); if (!b) return; e.stopPropagation(); haptic(5); setTod(b.dataset.tod);
  // On a home screen, switch to the home for that hour. Elsewhere, repaint where you are.
  if (['evening', 'winddown', 'today'].includes(state)) return go(homeFor());
  if (THEMED.has(state)) go(state);
});
$('#sound').addEventListener('click', e => {
  e.stopPropagation(); A.on = !A.on; const b = e.currentTarget; b.setAttribute('aria-pressed', A.on); b.textContent = A.on ? 'Sound on' : 'Sound off';
  if (A.on) audioInit();
  else if (A.ctx) { A.air.g.gain.value = 0; A.tide.g.gain.value = 0; }
  if (A.on && state === 'sleep') setGain(A.tide.g, .3, 1.5);
});

/* ---------- pillow: the real product photo, deformed in a shader ---------- */
const canvas = $('#pillow');
const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
const IMG_ASPECT = 613 / 1000;
const FRAG = `precision highp float;
uniform sampler2D uTex; uniform float uI, uWire, uGround, uAspect, uNight; uniform vec3 uPress, uTint;
float gs(vec2 d, float r){ return exp(-dot(d,d)/(r*r)); }
vec2 sx(float i){ return vec2(mix(.74,.9,i), mix(.74,.9,i)*uAspect*mix(.88,1.06,i)); }
vec2 warp(vec2 p){
  // Fabric gets pulled towards the finger, which is what makes a flat photo read as soft.
  vec2 d=p-uPress.xy; float w=gs(d,.3)*uPress.z;
  vec2 q=p+d*w*.34;
  vec2 u=q/sx(uI);
  // Barrel the middle outwards as it fills with air.
  float r2=dot(u,u); u*=1.-(.06+.1*uI)*(1.-min(r2,1.));
  if(uWire>0.) u+=uWire*.03*vec2(sin(u.y*15.),sin(u.x*13.));
  return u;
}
vec4 tex(vec2 u){ vec2 t=vec2(u.x*.5+.5,.5-u.y*.5); if(t.x<0.||t.x>1.||t.y<0.||t.y>1.) return vec4(0.); return texture2D(uTex,t); }
void main(){
  vec2 p=(gl_FragCoord.xy/900.)*2.-1.;
  vec2 u=warp(p);
  vec4 c=tex(u);
  vec2 d=p-uPress.xy;
  // Light the dent from its own slope. The wall nearest the light falls into shade, the far rim catches it.
  vec2 L=normalize(vec2(-.5,.7));
  float shade=-dot(d,L)/.24*gs(d,.3)*uPress.z;
  vec3 col=c.rgb;
  col*=1.+min(shade,0.)*.42;
  col+=c.a*max(shade,0.)*.1;
  // Fuller means brighter on top, deflated means flatter.
  col*=mix(.97,1.02,clamp(uI,0.,1.));
  // The photo is nearly white, so deepen its tones to keep the lobes readable, more so at night.
  if(c.a>.001){ vec3 s=col/c.a; s=pow(max(s,vec3(0.)),vec3(mix(1.12,2.6,uNight))); col=s*c.a; }
  col*=uTint;
  // Soft contact shadow from the silhouette itself.
  float sh=0.;
  for(int i=0;i<12;i++){ float a=float(i)*.5236; vec2 o=vec2(cos(a),sin(a)); sh+=tex(warp(p+vec2(0.,.075)+.05*o)).a+tex(warp(p+vec2(0.,.095)+.11*o)).a; }
  sh=sh/24.*uGround*.3*(1.-c.a);
  gl_FragColor=vec4(col+vec3(.3,.25,.52)*sh,c.a+sh);
}`;
let uni = {}, texReady = false;
if (gl) {
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.bindAttribLocation(prog, 0, 'a'); gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  ['uTex', 'uI', 'uWire', 'uGround', 'uAspect', 'uNight', 'uPress', 'uTint'].forEach(n => uni[n] = gl.getUniformLocation(prog, n));
  gl.uniform1f(uni.uAspect, IMG_ASPECT);
  gl.uniform1i(uni.uTex, 0);
}
function loadPillow() {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => {
      if (gl) {
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        texReady = true;
      }
      res();
    };
    im.src = window.MELLOW_PILLOW;
  });
}
const lerp3 = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
function drawPillow(i, wire, nt, dent, dx, dy, ground = 1) {
  if (!gl || !texReady) return;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform1f(uni.uI, i); gl.uniform1f(uni.uWire, wire); gl.uniform1f(uni.uGround, ground);
  gl.uniform3f(uni.uPress, dx, dy, dent);
  // At night the white pillow takes on the room's colour instead of glowing.
  gl.uniform1f(uni.uNight, nt);
  gl.uniform3fv(uni.uTint, lerp3([1, .995, 1], [.86, .8, 1], nt));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/* ---------- pressing the pillow: quick sink, slow recovery, three quick presses fluffs it ---------- */
const wrap = $('#pillowWrap');
const toPillow = e => {
  const r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width - .5) * 2, -((e.clientY - r.top) / r.height - .5) * 2];
};
let pressing = false, presses = [], fluff = 0, holdT = null, held = false;
wrap.addEventListener('pointerdown', e => {
  if (state === 'breathe') return brDown(e);
  pressing = true; wrap.setPointerCapture(e.pointerId);
  const [x, y] = toPillow(e); S.dx.snap(x); S.dy.snap(y);
  S.dent.target(1, .13, 1); report('press.sink', S.dent); haptic(6);
  const now = performance.now(); presses = presses.filter(t => now - t < 900); presses.push(now);
  if (presses.length >= 3) { presses = []; fluff = 1; haptic(18); send({ fluffed: 1 }); }
});
wrap.addEventListener('pointermove', e => { if (pressing) { const [x, y] = toPillow(e); S.dx.target(x, .1); S.dy.target(y, .1); } });
// A press has no momentum, so it gets full damping.
const release = () => { if (!pressing) return; pressing = false; S.dent.target(0, tempo() > 1 ? 1.3 : .9, 1); report('press.loft', S.dent); };
wrap.addEventListener('pointerup', e => { if (state === 'breathe') return brUp(); release(); });
wrap.addEventListener('pointercancel', () => { clearTimeout(holdT); release(); });

/* ---------- the night's colour ---------- */
// Night stays plum rather than navy-black: that's the difference from the rest of the category.
// Day starts on the brand's Cream and Light Lavender; night is Plum, never navy.
const SKY = [[0, '#FBF7F4'], [.3, '#E3E3FF'], [.5, '#8678C6'], [.62, '#4D4184'], [.8, '#2F2662'], [1, '#241C52']];
const DAWN = ['#241C52', '#3A2E66', '#A9779B', '#FFD6C8', '#FFF0EA'];
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const ramp = (K, t) => { for (let i = 1; i < K.length; i++) if (t <= K[i][0]) { const a = rgb(K[i - 1][1]), b = rgb(K[i][1]), f = (t - K[i - 1][0]) / (K[i][0] - K[i - 1][0]); return a.map((v, k) => Math.round(lerp(v, b[k], f))); } return rgb(K.at(-1)[1]); };
const lum = c => { const f = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
function paintSky() {
  let c = ramp(SKY, clamp(S.night.x));
  const dawn = clamp(S.dawn.x);
  if (dawn > 0) { const K = DAWN.map((h, i) => [i / (DAWN.length - 1), h]); const d = ramp(K, dawn); c = c.map((v, i) => Math.round(lerp(v, d[i], clamp(dawn * 4)))); }
  // Blend across a band, so nothing flips in one frame during a drag.
  const m = clamp((.3 - lum(c)) / .14), mixC = (a, b) => a.map((v, i) => Math.round(lerp(v, b[i], m)));
  stage.style.setProperty('--sky', `rgb(${c})`); stage.style.setProperty('--halo', lerp(.34, .07, m).toFixed(3)); stage.style.setProperty('--ember', lerp(.05, .1, m).toFixed(3));
  // Brand guidelines: Midnight for text and Plum for headings by day, Cream for both at night.
  stage.style.setProperty('--ink', `rgb(${mixC([29, 37, 45], [240, 237, 254])})`);
  stage.style.setProperty('--hink', `rgb(${mixC([77, 65, 132], [251, 247, 244])})`);
  stage.style.setProperty('--card', `rgba(255,255,255,${lerp(.78, .08, m).toFixed(3)})`);
  stage.style.setProperty('--tabbg', m > .5 ? 'rgba(23,19,46,.72)' : 'rgba(255,255,255,.72)');
  stage.style.setProperty('--tabline', m > .5 ? 'rgba(255,255,255,.1)' : 'rgba(46,38,96,.12)');
  // Covers stay a step off the sky, and darken with it, so night never adds a bright surface.
  // The comforter photo is multiplied by this, so it dims with the room instead of glowing.
  const nightQ = c.map((v, i) => Math.round(lerp(v, [150, 138, 226][i], .42)));
  stage.style.setProperty('--cq', `rgb(${mixC([240, 237, 255], nightQ)})`);
}
const tempo = () => (S.night.x > .6 && S.dawn.x < .01 ? 1.6 : 1);

/* ---------- covers: drag them, throw them, interrupt them ---------- */
const COVER_LOW = 628, COVER_HIGH = 452;
const covers = $('#covers'); let cdrag = null;
covers.addEventListener('pointerdown', e => {
  if (state !== 'evening') return;
  covers.setPointerCapture(e.pointerId);
  cdrag = { y0: e.clientY / scale, c0: S.cover.x, ly: e.clientY / scale, lt: performance.now(), v: 0 };
  S.cover.v = 0; haptic(5); report('covers.drag', S.cover);
});
covers.addEventListener('pointermove', e => {
  if (!cdrag) return;
  const y = e.clientY / scale, now = performance.now(), dt = Math.max(.001, (now - cdrag.lt) / 1000);
  cdrag.v = lerp(cdrag.v, (y - cdrag.ly) / dt, .4); cdrag.ly = y; cdrag.lt = now;
  let c = cdrag.c0 + y - cdrag.y0;
  // Rubber band past either end, so the limit is felt rather than hit.
  if (c < COVER_HIGH) c = COVER_HIGH - (COVER_HIGH - c) * .35;
  if (c > COVER_LOW) c = COVER_LOW + (c - COVER_LOW) * .35;
  S.cover.snap(c);
  S.night.snap(lerp(.12, .74, clamp((COVER_LOW - c) / (COVER_LOW - COVER_HIGH))));
});
const coverEnd = () => {
  if (!cdrag) return;
  // A finger that paused before lifting isn't throwing anything.
  const v = performance.now() - cdrag.lt > 80 ? 0 : cdrag.v, moved = Math.abs(S.cover.x - cdrag.c0); cdrag = null;
  if (moved < 6) { S.cover.target(COVER_HIGH, .62, .8); audioIfOn(); go('winddown'); return; }
  // Decide from where the throw would land, not where the finger stopped.
  const proj = S.cover.x + v * .18, up = proj < (COVER_LOW + COVER_HIGH) / 2;
  S.cover.v = v; S.cover.target(up ? COVER_HIGH : COVER_LOW, .62, .8); report('covers.throw', S.cover);
  send({ velocity: Math.round(v) });
  if (up) go('winddown'); else S.night.target(.12, .6);
};
covers.addEventListener('pointerup', coverEnd); covers.addEventListener('pointercancel', coverEnd);

/* ---------- flow ---------- */
let state = 'open', flowRun = 0;

/* R1: two ways in. The door decides who the app already knows. */
const DOORS = {
  dtc: { owner: true, product: 'CloudAlign Pillow', img: 'pillow', meta: 'Ordered Oct 2 · mellowsleep.com', trial: 12 },
  new: { owner: false }
};
const DOORS0 = JSON.parse(JSON.stringify(DOORS));
const FLOWS = {
  dtc: ['welcome', 'signin', 'match', 'pick', 'habits', 'about', 'times', 'health', 'consent'],
  new: ['welcome', 'signin', 'match', 'order', 'pick', 'habits', 'about', 'times', 'health', 'consent']
};
const D = { hist: [], partner: true, door: 'dtc', owner: true, orderMode: null, claimed: false, name: 'Maya', wind: 22 * 60, wake: 7 * 60, pat: 'box', len: 5, tones: false, then: true, brDone: false, late: false, termsOk: false, remind: true, mcAfter: 30, health: 'watch', hlFrom: null, hlFresh: false, hlSnooze: false, jrTag: '', tod: 'evening' };
const OB = new Set(['welcome', 'signin', 'match', 'order', 'pick', 'habits', 'about', 'times', 'health', 'consent']);
const SHOPS = ['shop', 'product', 'cart', 'thanks', 'orders', 'odetail', 'link', 'search', 'reviews', 'morders'];
const NEWS = new Set([...OB, 'sounds', 'mymellow', 'settings', 'reminder', 'brset', 'checkin', 'today', 'summary', 'journal', 'hdata', 'mornote', ...SHOPS]);
const MAIN = new Set(['summary', 'journal', 'hdata', 'sounds', 'mymellow', 'settings', 'checkin', 'today', ...SHOPS]);
const THEMED = new Set(['summary', 'journal', 'hdata', 'today', 'sounds', 'mymellow', 'settings', 'checkin', ...SHOPS]);
const NIGHTISH = new Set(['winddown', 'brset', 'breathe', 'sleep', 'lapse', 'reminder']);
const startState = () => 'welcome';
const firstScr = () => $(`.scr[data-s=${startState()}]`);
const flow = () => FLOWS[D.door];
function nextOf(cur) {
  const f = flow(); let i = f.indexOf(cur);
  if (i < 0 && cur === 'order') i = f.indexOf('match');
  i++;
  // The email-code step only appears when the person says they ordered with a different email.
  while (f[i] === 'order' && !D.orderMode) i++;
  return f[i] || homeFor();
}
const fmt = m => { const h = Math.floor(m / 60) % 24, mm = String(m % 60).padStart(2, '0'); return `${h % 12 || 12}:${mm} ${h >= 12 ? 'pm' : 'am'}`; };
const fmtShort = m => fmt(m).replace(/ (am|pm)$/, '');
/* ---------- time of day ---------- */
// One theme for the whole app, set from the clock when the app opens. Shop, Sounds and You all follow it.
// The night story moves it on: wind-down makes it night, the morning screen makes it morning.
const TODS = ['morning', 'day', 'evening', 'night'];
// [night, dawn] for the sky: peach dawn, cream day, lavender dusk, plum night.
const TOD_SKY = { morning: [0, 1], day: [0, 0], evening: [.2, 0], night: [.74, 0] };
function todNow() {
  const d = new Date(), m = d.getHours() * 60 + d.getMinutes();
  if (m >= D.wind || m < 5 * 60) return 'night';
  if (m >= 17 * 60) return 'evening';
  return m >= 11 * 60 ? 'day' : 'morning';
}
function setTod(k) {
  D.tod = k; D.late = k === 'night';
  if (D.late) stage.dataset.night = ''; else delete stage.dataset.night;
  stage.dataset.tod = k;
  $$('#todDemo button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tod === k));
}
const todSky = (r = .8) => { const [n, d] = TOD_SKY[D.tod]; S.night.target(n, r); S.dawn.target(d, r); };
// Home opens on what fits the hour.
const homeFor = () => ({ morning: 'today', day: 'today', evening: 'evening', night: 'winddown' })[D.tod];
const todClock = () => ({ morning: '7:50', day: '1:24', evening: fmtShort(D.wind - 40), night: fmtShort(D.wind + 20) })[D.tod];
// Continue looks off until the terms are ticked, but a tap says why instead of doing nothing.
function csOk(on) { $('#csGo').setAttribute('aria-disabled', !on); $('#csErr').hidden = true; }
function setDoor(door) {
  if (!DOORS0[door]) door = 'dtc';
  DOORS[door] = { ...DOORS0[door] };
  D.door = door; Object.assign(D, { hist: [], owner: DOORS[door].owner, orderMode: null, claimed: false, brDone: false, late: false, termsOk: false, remind: true }); syncRemind(); if (D.tod) setTod(D.tod);
  if (D.owner) stage.dataset.owner = ''; else delete stage.dataset.owner;
  delete stage.dataset.claimed; delete stage.dataset.safeSeen;
  $$('.cs-r').forEach(b => b.setAttribute('aria-pressed', 'false')); csOk(false);
  fillOwner();
}
function fillOwner() {
  const d = DOORS[D.door];
  const img = d.img === 'comforter' ? 'assets/comforter-life.jpg' : window.MELLOW_PILLOW;
  $$('.prod-im,.oc-im,.mt-im').forEach(el => el.style.setProperty('--pimg', `url("${img}")`));
  $('.mt-im').classList.toggle('photo', d.img === 'comforter');
  $$('.sugg-im.pillow').forEach(el => el.style.setProperty('--pimg', `url("${window.MELLOW_PILLOW}")`));
  if (!d.owner) return;
  $('#mtProd').textContent = d.product; $('#mtMeta').textContent = d.meta;
  $('#mtTrial').textContent = d.trial ? `Night ${d.trial} of 30` : 'Care guide ready';
  const short = d.product.split(' ')[0];
  $('#mtU1').textContent = `Care tips for your ${short}`;
  $('#ownTitle').textContent = `Your ${short}`;
  $('#ownTx').textContent = d.trial ? `Night ${d.trial} of 30 · fluff it from the sides tonight` : d.img === 'comforter' ? 'Cool side up tonight, it\'s a warm one' : 'Fluff it from the sides tonight';
  $('#ciH').textContent = `How's your ${short} feeling?`;
}

const hide = () => pose(195, -300, .5, 0);
const POSE = {
  // Welcome pager: the cloud moves a little per slide. No pillow anywhere; slide 3 uses tags like slide 2.
  welcome: () => {
    const c = D.pgOrder[D.slide || 0], y = [320, 286, 292][c], s = [.66, .6, .6][c];
    // On arrival the cloud fades in where it belongs. It never rises up through the headline.
    if (S.pa.x < .1) { S.px.snap(195); S.py.snap(y); S.ps.snap(s); }
    pose(195, y, s, 1, .45); setTimeout(() => window.mellowCloudFace && window.mellowCloudFace(), 0);
  },
  pick: hide,
  evening: () => 'nudgeE' in stage.dataset ? pose(195, 566, .34, 1, .42) : pose(195, 538, .44, 1, .42),
  winddown: () => pose(195, 330, .82, 1, .6),
  breathe: () => pose(195, 320, .84, 1, .05),
  sleep: () => pose(195, 250, .5, 0, 0),
  lapse: () => pose(195, 250, .5, 0, 0),
  morning: hide, summary: hide, week: hide, bed: hide, open: hide
};
function pose(x, y, s, a, inf) { S.px.target(x); S.py.target(y); S.ps.target(s); S.pa.target(a); if (inf != null) S.inflate.target(inf, .9); }
// [title, why it exists, jobs (h = nightly habit, i = knows the owner, p = purchase moment), the number that proves it]
const NOTES = {
  open: ['Opening', "The logo's two bars step forward, become the pause control, then part like curtains. The brand is the first thing anyone sees.", 'h', 'Onboarding starts → completes'],
  welcome: ['Welcome pager', 'Three slides say what the app does, in plain words for people with no context: guided breathing and sleep sounds, learn your sleep, shop mellow for less. The order is an A/B test (Order switch): perks first may suit the first wave, who are mellow customers. No auto-advance: swipe, Next or a dot. Skip and Sign in go straight to sign-in. No pillow or product image on any slide. Free and no subscription is said on every slide, because 44% of customers named subscription fatigue.', 'hp', 'Get started tap rate · slide reached'],
  signin: ['Sign in first', 'Sign-in comes before any question, so the server matches the verified email to Shopify while they answer. The reasons are a plain list, not cards, so nothing looks tappable.', 'i', 'Sign-in completion'],
  match: ['Do we know you?', 'mellow.com customers are matched automatically and hear "Welcome back" in 10 seconds. Everyone else gets one question, and "No, or somewhere else" is a full answer. After 3 seconds they can carry on, after 10 the question shows, and the match finishes in the background. Offline and server errors never block onboarding (MEL-124).', 'i', 'Owner match rate, by ladder step'],
  order: ['A different email', 'For orders made with another email, Hide My Email included. A six-digit code proves it. Marketplace order numbers were removed from v1 (MEL-123). States to preview: found, wrong code, offline, server error.', 'i', 'Second emails linked'],
  pick: ['Sleep challenges', 'A list: tick a row and an optional "How often?" opens under it. Skipping is fine. Neck ache and getting too hot quietly decide which product we suggest later.', 'hp', 'Challenges chosen per person'],
  habits: ['Habits', 'Caffeine, a sleep supplement and who else sleeps in your bed. All optional. A partner in the bed decides whether the other side of the bed is a real opportunity.', 'hp', 'Shared-bed share of users'],
  about: ['A bit about you', 'The name comes filled in from sign-in. Age range and gender are one tap each, and gender has Prefer not to say. They let Sahha insights fit the person and give us personas, such as women 45 to 54.', 'i', 'Profile completion'],
  times: ['Bedtime and reminder', 'One screen: it explains wind-down, then wind-down and wake-up with big + and - buttons, and the reminder switch. The phone\'s own pop-up comes after a plain line that says to tap Allow. If they say no, home shows a gentle "reminder is off" card.', 'h', 'Reminder opt-in'],
  health: ['Health access', 'Health data comes through the Sahha SDK. The button calls enableSensors() with sleep, steps, heart_rate, respiratory_rate and HRV (heart_rate_variability_sdnn on iOS, heart_rate_variability_rmssd on Android). Pass the full set every time: on Android a new call replaces the old set. Never call it on its own. iOS never reports a denied read, so every answer, and Not now, moves on; the night and morning nudges and the You tab ask again. Heart rate, HRV and breathing rate need a watch; a phone alone gives sleep and steps. Android: Health Connect is built in from Android 14; Android 9 to 13 sees Get Health Connect first (Sahha status unavailable). Sleep needs Android 10, so Android 9 skips this step. Background reading is a manifest permission. If the status is disabled, the nudge opens Health Connect with openAppSettings().', 'h', 'Sensor status enabled, by platform'],
  consent: ['Consent', 'Only the terms are required. Continue without them says what is missing, next to the terms row. Usage data and marketing email are separate and off until turned on. Trust comes before email.', 'i', 'Email opt-in rate'],
  evening: ['Tonight, before bed', 'One sentence, one arc from now to wake-up, tonight\'s two steps, and the first week filling in. The cloud rests on the bed. Pull up the blanket, or tap it, and the room darkens into wind-down while the soundscape starts.', 'hp', 'Nights per week · day-7 retention'],
  winddown: ['Wind-down', 'Everything runs 1.6× slower and nothing may get brighter. No product content from here until morning.', 'h', 'Wind-down started from reminder'],
  brset: ['Breathing setup', 'Box or longer out-breath, 2, 5 or 10 minutes, optional tones. The safety note shows once.', 'h', 'Sessions started'],
  breathe: ['Breathe', 'The cloud is the guide: it fills on the in-breath and settles on the out-breath. Haptics carry it with eyes closed. Press to pause, hold to end.', 'h', 'Sessions finished'],
  sleep: ['Player', 'Play, skip 15 seconds, progress and a 30, 45 or 60 minute fade-out that keeps working when locked.', 'h', 'Minutes listened per night'],
  lapse: ['Fade-out', 'Sound and brightness fall along one curve, until the screen is off.', 'h', 'Sessions that reach fade-out'],
  reminder: ['Wind-down reminder', 'A local notification at the time they chose. Tapping it opens Tonight already in wind-down.', 'h', 'Reminder → session rate'],
  sounds: ['Sounds', 'The top survey ask, and free. "Back to sleep" comes first, for the 66% who wake in the night.', 'h', '3 am sessions'],
  mymellow: ['Your mellow', 'Top to bottom: what they sleep on, their trial, how to care for it, then two picks for the rest of the bed, each with one line saying why. Picks only show in daytime.', 'ip', 'Repeat orders from app users'],
  today: ['Tonight, in the morning', "The R1 home changes through the day. In the morning it says what happened last night in one sentence, from the app's own data, then what tonight looks like. Oura's 87% daily habit comes from a reason to open every morning. New users see their first week fill in, like collecting in Pokémon Sleep, with no streak to lose.", 'hp', 'Morning opens per week · day-7 retention'],
  checkin: ['Trial check-in, night 14', '"I love it" asks for a review and offers the other side. "Not for me" offers a swap before a return. Each answer keeps revenue that would otherwise walk.', 'p', 'Returns during trial · reviews'],
  settings: ['Settings and deletion', 'Every onboarding answer can be changed. Deletion says plainly what goes and what stays.', 'i', 'Deletions (keep low)'],
  morning: ['Morning check-in (R3)', 'Mood in one tap, then tags and a note if they want. Save shows the night; Skip to summary is always there. Open until that evening\'s wind-down, then the mood is fixed and only tags and the note can change.', 'h', 'Check-ins answered'],
  mornote: ['Morning prompt', 'A local notification, 30 minutes after wake-up by default. Settings changes it from 15 to 60 minutes. Nothing is sent between the wind-down reminder and this.', 'h', 'Prompt → check-in rate'],
  journal: ['Journal (R3)', 'Every check-in, newest first, filtered by one tag at a time. Tap an entry to edit its tags and note. The mood stays as it was that morning. A missed morning is not shown as a gap or a fail.', 'h', 'Check-ins per week · entries reopened'],
  hdata: ['Sleep data (MEL-125)', 'The permanent home for Apple Health and Health Connect. States: not connected, checking, watch, phone only, nothing yet. iOS never says a read was denied, so "nothing yet" explains where to look instead of blaming the person. Nudges after Not now: never the same night, then one in the morning or before bed, at most once a week and three times in total. This row stays forever.', 'h', 'Connected within 7 days'],
  summary: ['Summary (R3)', 'One plain sentence, three facts, their check-in, last night\'s tools, then one thing for tonight that matches the tag they picked. Use tonight changes the Tonight plan. Templates only, no generated text, no score. Phone only never shows wake-ups or stages.', 'h', 'Morning opens · suggestions used'],
  week: ['Trends (R4)', 'Last night drifts in as a square. A bigger square means more sleep. A missing night stays faint, never red.', 'h', 'Weekly opens'],
  bed: ['Shop (R2)', 'The full Shop: the bed dips under each thing you own.', 'p', 'App revenue'],
  shop: ['Shop home (MEL-43/44)', 'The fifth tab, behind the Shop flag. The hero and collections come from a Shopify metaobject, so a change in the admin shows without an app release. Product cards follow the website: photo, badge, rating, name, price and compare-at. Real photos only, no mascot.', 'p', 'Shop visits → product views'],
  product: ['Product page (MEL-45/46)', 'Gallery, rating, price with compare-at, one picker per option, three feature marks, then details, care and the 30-night trial. Care-guide cards open this page, not the website. When a campaign is on, the app price shows here (MEL-57).', 'p', 'Product view → add to sleep stack'],
  cart: ['Sleep stack and checkout (MEL-50/51/52)', "One-Click Upsell (Zipify) shows as one calm row: the website's offer (MarshMellow, $67.49) without its countdown timer. The cart survives an app restart. Checkout is Shopify's own sheet (Checkout Kit), already filled in with the verified email: guest checkout, no second login, no store credit in v1. Cancel returns here unchanged. A failed checkout keeps the stack. Same screen if the in-app browser fallback is chosen on 14 Dec.", 'p', 'Checkout started → completed'],
  thanks: ['Order confirmation (MEL-53)', 'Thanks by name, the order number and what was bought. The cart clears. A post-purchase offer slot for AfterSell sits here; in the app it starts a new sleep stack, because a one-click charge after Checkout Kit needs checking. When it arrives, it joins Your mellow with its care tips.', 'p', 'Second order within 60 days'],
  search: ['Search (MEL-48)', 'In v1: the catalogue has 77 products. Search by name or need (cooling, side sleeper, neck). Results update as you type, one product per row. Recent and suggested searches when empty. No results says so and offers Browse all products.', 'p', 'Searches that end in a product view'],
  reviews: ['Reviews (MEL-48)', 'In v1: mellowsleep.com uses Loox. Average, star count, a 5-to-1 distribution and recent reviews on the product page; See all opens the full list with filters. Real Loox data in this prototype.', 'p', 'Review views → add to sleep stack'],
  odetail: ['Order detail (MEL-54/75)', 'Status as three steps, Track package when shipped, the items and totals, the address, then Get help with this order: four plain reasons that open mellow\'s help pages.', 'p', 'Help contacts per order (keep low)'],
  link: ['Link another email (MEL-21/26)', 'For orders bought with a different email. One email field, then six boxes for the code with paste and autofill. Resend unlocks after 30 seconds. Wrong and expired codes use the copy patterns. A confirmed email with no orders says so plainly.', 'i', 'Second emails linked'],
  orders: ['Your orders (MEL-54/75)', 'Website and app orders, found by the verified email. Status as a word: Processing, Shipped, Delivered. Track package and Get help on each. A different email links with a one-time code (MEL-21). Amazon and TikTok orders say plainly that they can\'t be found yet.', 'pi', 'Orders linked per user']
};
let markT = null;
function markLoop(on) {
  clearTimeout(markT); const marks = $$('.wl-mark');
  if (!on || reduced) { marks.forEach(m => m.classList.toggle('paused', on && reduced)); return; }
  let paused = false;
  const tick = () => { paused = !paused; marks.forEach(m => m.classList.toggle('paused', paused)); markT = setTimeout(tick, paused ? 3200 : 2400); };
  markT = setTimeout(tick, 900);
}
function fillSteps(next) {
  // v4: the order-number and code screens count as step 2 for every door, so the total never changes.
  const f = flow().filter(x => x !== 'welcome' && x !== 'order');
  const i = f.indexOf(next === 'order' ? 'match' : next);
  const el = $(`.scr[data-s=${next}] .steps`); if (!el || i < 0) return;
  // Opened later from a nudge or You, the health screen is one page, not step 7 of 8.
  if (next === 'health' && D.hlFrom) { el.innerHTML = '<button class="ob-back" data-act="back" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M14.5 6 8.5 12l6 6"/></svg></button>'; return; }
  el.innerHTML = `<button class="ob-back" data-act="back" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M14.5 6 8.5 12l6 6"/></svg></button><span class="bar" role="progressbar" aria-valuemin="1" aria-valuemax="${f.length}" aria-valuenow="${i + 1}" aria-label="Step ${i + 1} of ${f.length}">${f.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</span><em>${i + 1} of ${f.length}</em>`;
}
let goingBack = false;
async function go(next) {
  const prev = state, run = ++flowRun; state = next;
  // Forward slides left, back slides right, like any native stack.
  const back = goingBack; goingBack = false;
  if (OB.has(next) && OB.has(prev) && !back && prev !== next) D.hist.push(prev);
  if (!OB.has(next)) D.hist = [];
  if (OB.has(prev)) $(`.scr[data-s=${prev}]`)?.classList.toggle('past', !back);
  $(`.scr[data-s=${next}]`)?.classList.remove('past');
  stage.dataset.s = next;
  $$('.scr').forEach(s => s.classList.toggle('act', NEWS.has(next) && s.dataset.s === next));
  stage.style.setProperty('--tempo', ['winddown', 'breathe', 'sleep', 'lapse', 'brset'].includes(next) ? 1.6 : 1);
  if (['evening', 'winddown'].includes(next)) stage.dataset.pressable = ''; else if (next !== 'breathe') delete stage.dataset.pressable;
  if (next === 'breathe') stage.dataset.pressable = '';
  // The story sets the hour: evening, then night from wind-down on, then morning.
  if (next === 'evening') setTod('evening');
  if (next === 'winddown' || NIGHTISH.has(next)) setTod('night');
  if (next === 'morning') setTod('morning');
  if (['today', 'summary', 'mornote'].includes(next) && !['morning', 'day'].includes(D.tod)) setTod('morning');
  syncChrome(next);
  send({ state: next, note: NOTES[next], door: D.door });
  (POSE[next] || hide)();
  S.dim.target(0, 1.2);
  const isDawn = ['morning', 'summary', 'week', 'bed'].includes(next);
  if (!isDawn && next !== 'lapse' && !THEMED.has(next)) S.dawn.snap(0);
  clearTimeout(holdT);
  $('#sysAlert').classList.remove('on'); $('#hlSheet').classList.remove('on'); $('#nameSheet').classList.remove('on'); $('#delSheet').classList.remove('on'); $('#prodSheet').classList.remove('on');
  if (next === 'checkin') { const sc = $('.scr[data-s=checkin]'); sc.classList.remove('answered'); $$('#ciOpts button').forEach(x => x.classList.remove('on')); $$('.ci-res').forEach(r => r.classList.remove('on')); }
  markLoop(next === 'welcome');

  if (next === 'open') { S.night.snap(0); S.cover.snap(H + 40); S.morn.snap(-1.2); playOpen(); }
  if (OB.has(next)) { S.night.target(0, .6); S.cover.target(H + 40); fillSteps(next); }
  if (THEMED.has(next)) { todSky(); S.cover.target(H + 40); }
  if (next === 'match') runMatch(run);
  if (next === 'order') { D.orderMode = 'email'; setOrderMode(); }
  if (next === 'times') syncRemind();
  if (next === 'health') setHealth(D.hl || 'ios');
  if (next === 'evening') syncNotifCard();
  if (next === 'mymellow' || next === 'settings') { fillYou(); fillSleepRows(); }
  $('#entSheet').classList.remove('on');
  if (next === 'journal') { D.jrTag = ''; drawJournal(); $('.scr[data-s=journal]').scrollTop = 0; }
  if (next === 'hdata') drawHealth();
  if (next === 'today') drawToday();
  if (next === 'morning') { drawCheckin(); D.hlFresh = false; }
  if (next === 'mornote') { S.night.target(0, .8); S.dawn.target(1, .8); S.cover.target(H + 40); $('#mlTime').textContent = fmtShort(D.wake + D.mcAfter); }
  if (next === 'evening' || next === 'today') drawNudges();
  if (next === 'sleep' && !['sleep', 'lapse'].includes(prev)) { D.playFrom = prev === 'breathe' || prev === 'brset' || prev === 'evening' ? 'winddown' : prev === 'sounds' ? 'sounds' : 'winddown'; }
  if (SHOPS.includes(next)) shopEnter(next, prev);
  if (next === 'today') { $('#tdH').textContent = D.tod === 'day' ? `Good afternoon, ${D.name}` : `Morning, ${D.name}`; $('#tdWind').textContent = `Wind down at ${fmt(D.wind)}`; $('#tdWeek').style.display = ''; $('#tdOwn').style.display = D.owner ? '' : 'none'; }
  if (next === 'reminder') { S.night.target(1, .8); S.cover.target(H + 40); $('#lkTime').textContent = fmtShort(D.wind); $('#lkTx').textContent = `Time to wind down, ${D.name}. Slow tide is ready, with ${D.len} minutes of breathing first.`; }
  if (next === 'brset') { S.night.target(.9, 1.2); S.cover.target(H + 60, 1); }
  if (next === 'evening') {
    todSky(1);
    if (OB.has(prev)) {
      // The cloud settles onto the bed, then the blanket rises to meet it.
      // Same end pose as POSE.evening, so the cloud never covers the card above it.
      S.px.snap(195); S.py.snap(506); S.ps.snap(.4); S.pa.snap(0);
      S.pa.target(1, .45); const n = 'nudgeE' in stage.dataset; S.py.target(n ? 566 : 538, .62, .86); S.ps.target(n ? .34 : .44, .7);
    }
    setTimeout(() => { if (state === 'evening') { S.cover.target(COVER_LOW, .75); haptic(6); } }, OB.has(prev) ? 300 : 0);
    setEvening(false);
  }
  if (next === 'winddown') {
    S.night.target(Math.max(S.night.x, .74), 1.1); S.cover.target(COVER_HIGH, .62, .8); setEvening(true);
    // The soundscape starts quietly as the covers come up.
    setGain(A.tide?.g, .14, 2.2);
    haptic(14);
  }
  if (next === 'breathe') { S.night.target(.95, 1.8); S.cover.target(H + 60, 1.1); startBreath(run); }
  if (next === 'sleep') { report('pose.settle', S.pa); S.pa.target(0, .42); S.inflate.target(0, .5); S.night.target(1, 1.4); S.cover.target(H + 60, 1); setGain(A.tide?.g, .3, 2); startSleep(); setGain(A.air?.g, 0, .8); }
  if (next === 'lapse') lapse(run);
  if (next !== 'morning' && next !== 'summary' && S.morn.to > -1) { S.morn.target(-1.2, .4); $('#morning').setAttribute('aria-hidden', 'true'); }
  if (next === 'morning') { S.morn.target(0, .4); S.dim.target(0, .8); $('#morning').setAttribute('aria-hidden', 'false'); setGain(A.tide?.g, 0, 1.2); }
  if (next === 'summary') { drawSummary(); $('.scr[data-s=summary]').scrollTop = 0; S.morn.target(-1.2, .4, 1); $('#morning').setAttribute('aria-hidden', 'true'); }
  if (next === 'week') { S.dawn.target(0, .9); S.night.target(.82, .9); $('.scr[data-s=week]').classList.remove('show-season'); playWeek(run); }
  if (next === 'bed') {
    S.night.target(0, .8); playBed(run);
    // Only claim what the person actually told us in onboarding.
    $('#whyCool').textContent = PT[HOT].level ? 'Because you said you run hot' : 'Our coolest comforter';
    $('#whyPeb').textContent = PT[NECK].level ? 'For the neck and shoulder ache you mentioned' : 'Soft support, wherever you relax';
  }
}
const TABS = { evening: 'evening', winddown: 'evening', today: 'evening', sounds: 'sounds', mymellow: 'mymellow', settings: 'mymellow', checkin: 'mymellow', journal: 'mymellow', hdata: 'mymellow', summary: 'evening', week: '', bed: '', shop: 'shop', product: 'shop', cart: 'shop', thanks: 'shop', orders: 'mymellow', odetail: 'mymellow', link: 'mymellow', search: 'shop', reviews: 'shop', morders: 'mymellow' };
function syncChrome(next) {
  // No product content from wind-down until morning: the Shop tab hides at night.
  const shopTab = $('#tabs [data-t=shop]'); if (shopTab) shopTab.style.display = D.late || ['winddown', 'brset'].includes(next) ? 'none' : '';
  if (next in TABS) stage.dataset.tabs = ''; else delete stage.dataset.tabs;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === TABS[next]));
  const late = fmtShort(D.wind);
  const tc = todClock(), times = { today: tc, evening: fmtShort(D.wind - 12), winddown: late, brset: late, breathe: late, sleep: late, reminder: '', lapse: '', morning: '7:30', summary: '7:31', week: '7:32', bed: '7:33', sounds: tc, mymellow: tc, settings: tc, checkin: tc, journal: tc, hdata: tc, mornote: '', ...Object.fromEntries(SHOPS.map(k => [k, tc])) };
  $('#stTime').textContent = times[next] ?? '9:41';
  $('#status').style.opacity = next === 'reminder' || next === 'mornote' ? 0 : '';
}
$$('#tabs button').forEach(b => b.addEventListener('click', () => {
  if (b.disabled) return; haptic(5);
  let to = b.dataset.t;
  if (to === 'evening') to = homeFor();
  go(to);
}));
function setEvening(after) {
  $('#evH').textContent = after ? `Time to wind down, ${D.name}` : `Good evening, ${D.name}`;
  // Wind-down: no time above the heading. The status bar already shows it.
  $('#evDate').textContent = after ? '' : 'Thursday, November 5'; $('#evDate').style.visibility = after ? 'hidden' : '';
  $('#epBr').textContent = `${D.pat === 'box' ? 'Box' : 'Longer out-breath'} · ${D.len} min`;
  $('#epSl').textContent = D.then ? `Fades at ${fmtShort(D.wind + D.len + 45)}` : 'Off tonight';
  $('#planTx').textContent = D.then ? `${D.len} min, then Slow tide` : `${D.len} min of breathing`;
  drawArc();
}
// One arc for the evening: from an hour and a half before wind-down to wake-up, with now on it.
function drawArc() {
  const start = D.wind - 180, now = D.wind - 12, span = (D.wake - start + 1440) % 1440;
  const t = m => ((m - start + 1440) % 1440) / span, P = v => [171 - 148 * Math.cos(Math.PI * v), 132 - 104 * Math.sin(Math.PI * v)];
  const arc = (a, b) => { const [x1, y1] = P(a), [x2, y2] = P(b); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A148 104 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
  const [nx, ny] = P(t(now)), [wx, wy] = P(t(D.wind)), [kx, ky] = P(1), m = (D.wake - D.wind + 1440) % 1440;
  $('#evArc').innerHTML = `<defs><linearGradient id="evG" x1="0" x2="1"><stop offset="0" stop-color="#4D4184"/><stop offset=".6" stop-color="#837BA9"/><stop offset="1" stop-color="#FFA38B"/></linearGradient></defs>
    <path d="${arc(0, 1)}" fill="none" stroke="#C0C2E7" stroke-width="3" stroke-dasharray="2 6" stroke-linecap="round"/>
    <path d="${arc(t(D.wind), 1)}" fill="none" stroke="url(#evG)" stroke-width="5" stroke-linecap="round"/>
    <circle cx="${nx}" cy="${ny}" r="7" fill="#fff" stroke="#4D4184" stroke-width="3"/>
    <text x="${nx + 2}" y="${ny + 24}" font-size="12" font-weight="600" fill="#5A5577" text-anchor="middle">Now</text>
    <circle cx="${wx}" cy="${wy}" r="6" fill="#4D4184"/>
    <text x="${wx - 2}" y="${wy - 14}" font-size="12" font-weight="600" fill="#4D4184" text-anchor="middle">${fmt(D.wind)}</text>
    <circle cx="${kx}" cy="${ky}" r="8" fill="#FFA38B"/><circle cx="${kx}" cy="${ky}" r="3" fill="#fff"/>
    <text x="${kx - 14}" y="${ky + 4}" font-size="12" font-weight="600" fill="#5A5577" text-anchor="end">${fmt(D.wake)}</text>
    <text x="171" y="104" font-size="26" font-weight="600" fill="#4D4184" text-anchor="middle" style="font-family:var(--disp);letter-spacing:-.5px">${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m</text>
    <text x="171" y="124" font-size="12" fill="#5A5577" text-anchor="middle">in bed tonight</text>`;
}
$('#planBtn').addEventListener('click', () => { audioIfOn(); haptic(10); go(D.brDone ? 'breathe' : 'brset'); });

/* ---------- R1 screens ---------- */
// The check never blocks: slow, offline and server error all offer a way on, and the match finishes in the background.
const MT_ERR = {
  offline: ['You\'re offline', 'Connect to the internet to look for your orders. Or carry on, and we\'ll look when you\'re back.'],
  server: ['We couldn\'t check your orders', 'Something went wrong on our side. Try again, or carry on and we\'ll keep looking.']
};
async function runMatch(run) {
  const sc = $('.scr[data-s=match]'), k = D.mt || 'auto'; sc.classList.remove('found', 'ask', 'err', 'slow'); sc.classList.add('checking');
  $('#mtChk').textContent = 'Looking for your mellow orders…';
  $('#mtKick').textContent = 'Signed in as maya.r@icloud.com';
  await wait(reduced ? 200 : 1300); if (run !== flowRun) return;
  if (k === 'slow') {
    await wait(reduced ? 200 : 1700); if (run !== flowRun) return;
    $('#mtChk').textContent = 'Still looking. You can carry on, and we\'ll finish this in the background.'; sc.classList.add('slow');
    await wait(7000); if (run !== flowRun) return;
    sc.classList.remove('checking', 'slow'); sc.classList.add('ask'); return;
  }
  sc.classList.remove('checking');
  if (MT_ERR[k]) { $('#mtErrH').textContent = MT_ERR[k][0]; $('#mtErrT').textContent = MT_ERR[k][1]; sc.classList.add('err'); haptic(20); return; }
  // Only a mellow.com order under the same verified email matches on its own.
  if (D.door === 'dtc' || (D.orderMode && D.matched)) {
    $('#mtH').textContent = `Welcome back, ${D.name}`;
    $('#mtSub').textContent = 'We found your order, so your care guide is ready.';
    sc.classList.add('found'); haptic(12);
  } else sc.classList.add('ask');
}
$('#mtDemo').addEventListener('click', e => {
  const b = e.target.closest('[data-mt]'); if (!b) return; e.stopPropagation(); haptic(5);
  const k = b.dataset.mt; $$('#mtDemo button').forEach(x => x.classList.toggle('on', x === b));
  if (k === 'found' || k === 'ask') { D.mt = 'auto'; setDoor(k === 'found' ? 'dtc' : 'new'); } else D.mt = k;
  go('match');
});
// Answers are kept on the phone from the first tap, so a lost network or a closed app never loses a step.
function setOffline(on) { D.offline = on; stage.toggleAttribute('data-offline', on); }
$('#obNetGo').addEventListener('click', () => { haptic(6); setOffline(false); D.mt = 'auto'; say('Back online. Your answers are saved.'); });
let sayT = 0;
function say(t) { const el = $('#sayBar'); el.textContent = t; el.classList.add('on'); clearTimeout(sayT); sayT = setTimeout(() => el.classList.remove('on'), 3200); }
function setOrderMode() {
  const sc = $('.scr[data-s=order]'); sc.classList.remove('ok', 'sent'); sc.classList.add('email'); orErr(null);
  $('#orGo').textContent = 'Send a code'; orCheck();
}
function orCheck() {
  const sc = $('.scr[data-s=order]');
  $('#orGo').disabled = !(sc.classList.contains('sent') || sc.classList.contains('ok') || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($('#orIn').value.trim()));
}
$('#orIn').addEventListener('input', orCheck);
const OR_ERR = {
  fail: ['That code doesn\'t match. Check the latest email from mellow.', 'Resend code', 'Skip for now'],
  expired: ['That code has expired. We\'ll send a new one.', 'Send new code', 'Skip for now'],
  many: ['Too many tries. Try again in 15 minutes.', 'Try again', 'Skip for now'],
  offline: ['You\'re offline. Connect to the internet, then try again.', 'Try again', 'Skip for now'],
  server: ['We couldn\'t check that just now. Try again, or add this email later in Settings.', 'Try again', 'Skip for now']
};
function orErr(k) {
  const el = $('#orErr'); el.hidden = !k; if (!k) return;
  const [t, a, b] = OR_ERR[k]; $('#orErrT').textContent = t; $('#orErrA').textContent = a; $('#orErrB').textContent = b;
}
// v4 sign-in states: loading on the tapped button, failed, cancelled (no message), offline.
const SI_ERR = {
  fail: 'Sign-in didn\'t complete. Try again, or use another account.',
  offline: 'You\'re offline. mellow needs a connection to sign you in.'
};
async function signIn(b) {
  const run = flowRun; $('#siErr').hidden = true;
  $$('.sso-b').forEach(x => x.disabled = true); b.classList.add('busy');
  await wait(reduced ? 150 : 800); if (run !== flowRun) return;
  $$('.sso-b').forEach(x => x.disabled = false); b.classList.remove('busy');
  const k = D.si || 'ok';
  if (k === 'cancel') return;                       // cancelled: stay, no message
  if (SI_ERR[k]) { $('#siErrT').textContent = SI_ERR[k]; $('#siErr').hidden = false; haptic(20); return; }
  go(nextOf('signin'));
}
async function findOrder() {
  const sc = $('.scr[data-s=order]'), btn = $('#orGo'), was = btn.textContent, sent = sc.classList.contains('sent');
  if (sc.classList.contains('ok')) return go(nextOf('order'));
  const bad = D.orState && D.orState !== 'ok' ? D.orState : null;
  // A wrong code can only happen once a code was sent. The network can fail at either step.
  if (!sent && bad !== 'offline' && bad !== 'server') { sc.classList.add('sent'); btn.textContent = 'Confirm'; haptic(8); return; }
  btn.textContent = sent ? 'Checking…' : 'Sending…'; const run = flowRun; orErr(null);
  await wait(reduced ? 150 : 1100); if (run !== flowRun) return;
  if (bad) { btn.textContent = was; haptic(20); return orErr(bad); }
  D.owner = true; stage.dataset.owner = '';
  const d = DOORS.dtc; DOORS[D.door] = { ...DOORS[D.door], owner: true, product: d.product, img: 'pillow', meta: 'Ordered Oct 2 · mellowsleep.com', trial: 12 };
  fillOwner();
  sc.classList.add('ok'); btn.textContent = 'Continue'; haptic(14);
}
// v4: notifications denied → no block; Tonight shows a "notifications are off" card in the first-week slot.
// The same card covers "reminder switched off" (times step) and "iOS prompt denied" (v4 copy).
function syncNotifCard() {
  const den = !!D.notifOff;
  $('#nfB').textContent = den ? 'Notifications are off for mellow' : 'Your bedtime reminder is off';
  $('#nfS').textContent = den ? 'Turn them on in Settings › mellow.' : 'Tap to turn it on';
  $('#nfE').textContent = den ? 'Open Settings' : 'Turn on';
}
/* Welcome pager (Terrel, 8 Dec): three slides. No auto-advance; swipe, Next or a dot. Only the art and text move. */
D.slide = 0;
// Mo's Loom (16 Dec): A/B the slide order, since mellow customers are the first wave. A = breathing, tracking, perks. B = perks first. D.pgOrder maps position to slide content.
D.pgOrder = [0, 1, 2];
$$('.pg-t').forEach((t, k) => t.dataset.c = k); $$('.pg-a').forEach((a, k) => a.dataset.c = k);
function setPgOrder(k) {
  D.pgOrder = k === 'b' ? [2, 0, 1] : [0, 1, 2];
  const byC = sel => $$(sel).sort((x, y) => +x.dataset.c - +y.dataset.c);
  const t = byC('.pg-t'), a = byC('.pg-a');
  D.pgOrder.forEach(c => { t[c].parentNode.appendChild(t[c]); a[c].parentNode.appendChild(a[c]); });
  $$('#pgDemo button').forEach(x => x.classList.toggle('on', x.dataset.pgo === k));
  setSlide.done = 0; setSlide(0);
}
function setSlide(i) {
  i = Math.max(0, Math.min(2, i)); if (i === D.slide && setSlide.done) return; setSlide.done = 1; D.slide = i;
  $$('.pg-t').forEach((t, k) => { t.classList.toggle('on', k === i); t.classList.toggle('past', k < i); });
  $$('.pg-a').forEach((a, k) => a.classList.toggle('on', k === i));
  $$('.pg-dots button').forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', k === i); });
  stage.dataset.slide = i;
  const last = i === 2; $('#pgGo').textContent = last ? 'Get started' : 'Next';
  $('.scr[data-s=welcome]').classList.toggle('last', last);
  if (state === 'welcome') { POSE.welcome(); if (window.mellowCloudFace) window.mellowCloudFace(); }
}
$$('.pg-dots button').forEach((b, k) => b.addEventListener('click', () => { haptic(5); setSlide(k); }));
$('#pgDemo').addEventListener('click', e => { const b = e.target.closest('[data-pgo]'); if (!b) return; e.stopPropagation(); haptic(5); setPgOrder(b.dataset.pgo); });
{ const o = new URLSearchParams(location.search).get('order'); if (o === 'b') setPgOrder('b'); }
// ?slide=1 or 2 opens the pager on that slide (for reviews and the share page).
{ const sl = new URLSearchParams(location.search).get('slide'); if (sl) setSlide(+sl); }
{ let sx = null, sy = 0;
  document.addEventListener('pointerdown', e => { if (state === 'welcome') { sx = e.clientX; sy = e.clientY; } });
  document.addEventListener('pointerup', e => {
    if (sx === null || state !== 'welcome') return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.3) { haptic(5); setSlide(D.slide + (dx < 0 ? 1 : -1)); }
  });
}
// Bed sharing: "Just me" clears the others, and any other answer clears "Just me".
$('#hbBed').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  setTimeout(() => {
    if (b.classList.contains('on')) $$('#hbBed button').forEach(x => { if (x !== b && (b.hasAttribute('data-solo') || x.hasAttribute('data-solo'))) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); } });
    D.partner = $$('#hbBed button').some(x => x.classList.contains('on') && x.textContent === 'A partner');
  });
});
/* Your bed: empty spots open a product sheet, in daytime only */
const SLOTS = {
  left: () => ({ h: 'CloudAlign Pillow', img: window.MELLOW_PILLOW, why: PT[NECK].level ? 'For the neck and shoulder ache you mentioned.' : 'A good place to start with mellow.' }),
  right: () => ({ h: 'CloudAlign Pillow', img: window.MELLOW_PILLOW, why: D.partner ? 'For whoever sleeps next to you. Same pillow, so both sides of the bed feel the same.' : 'A second one for the other side, or the guest room.' }),
  quilt: () => ({ h: 'CloudCool Cooling Comforter', img: 'assets/comforter-life.jpg', why: PT[HOT].level ? 'For the nights you said you run hot.' : 'A lighter layer for warm nights.' })
};
function openSlot(k) {
  if (D.late) return; // no selling after wind-down
  const p = SLOTS[k](); $('#psH').textContent = p.h; $('#psWhy').textContent = p.why;
  const im = $('#psIm'); im.style.setProperty('--pimg', `url("${p.img}")`); im.style.backgroundSize = k === 'quilt' ? 'cover' : '';
  $('#prodSheet').classList.add('on'); haptic(8);
}
// Picks open the native product page (MEL-46), not the website. No store credit in v1.
$$('.pk').forEach(el => el.addEventListener('click', () => { if (D.late) return; haptic(6); D.pid = el.dataset.slot === 'quilt' ? 'cloud-cold-comforter-white' : 'cloud-alignment-pillow'; go('product'); }));
$$('#ciOpts button').forEach(b => b.addEventListener('click', () => {
  haptic(8); const sc = $('.scr[data-s=checkin]'); sc.classList.add('answered');
  $$('#ciOpts button').forEach(x => x.classList.toggle('on', x === b));
  $$('.ci-res').forEach(r => r.classList.toggle('on', r.dataset.r === b.dataset.ci));
}));
$$('.stp button').forEach(b => b.addEventListener('click', () => {
  haptic(5); const k = b.dataset.t; D[k] = (D[k] + +b.dataset.d + 1440) % 1440;
  $('#tmWind').textContent = fmt(D.wind); $('#tmWake').textContent = fmt(D.wake); setArc(); syncRemind();
}));
// Times arc: a 14-hour window, 8 pm to 10 am. The moon and the sun are handles.
const TA = { cx: 171, cy: 150, rx: 146, ry: 120, from: 20 * 60, span: 14 * 60 };
const taT = m => ((m - TA.from + 1440) % 1440) / TA.span;
const taP = t => [TA.cx - TA.rx * Math.cos(Math.PI * t), TA.cy - TA.ry * Math.sin(Math.PI * t)];
function setArc() {
  const svg = $('#tmArc'); if (!svg) return;
  const path = (a, b) => { const [x1, y1] = taP(a), [x2, y2] = taP(b); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${TA.rx} ${TA.ry} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
  const tw = taT(D.wind), tk = taT(D.wake), [wx, wy] = taP(tw), [kx, ky] = taP(tk), m = (D.wake - D.wind + 1440) % 1440;
  // Three hour marks, evenly spaced, each with its am, and a short tick across the track.
  let ticks = '';
  [[4, '12 am'], [7, '3 am'], [10, '6 am']].forEach(([h, txt]) => {
    const t = h / 14, [x, y] = taP(t), ux = (x - TA.cx) / TA.rx, uy = (y - TA.cy) / TA.ry, n = Math.hypot(ux, uy);
    const [ax, ay] = [x - ux / n * 9, y - uy / n * 9], [bx, by] = [x - ux / n * 15, y - uy / n * 15], [lx, ly] = [x - ux / n * 30, y - uy / n * 30];
    ticks += `<line x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="#837BA9" stroke-width="1.5" stroke-linecap="round" opacity=".55"/>`;
    ticks += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" font-size="11" fill="#6B6890" text-anchor="middle">${txt}</text>`;
  });
  svg.innerHTML = `<defs><linearGradient id="taG" x1="0" x2="1"><stop offset="0" stop-color="#4D4184"/><stop offset=".6" stop-color="#837BA9"/><stop offset="1" stop-color="#FFA38B"/></linearGradient></defs>
    <path d="${path(0, 1)}" fill="none" stroke="#EFEFFF" stroke-width="12" stroke-linecap="round"/>
    ${ticks}
    <path d="${path(tw, tk)}" fill="none" stroke="url(#taG)" stroke-width="12" stroke-linecap="round"/>
    <text x="171" y="128" font-size="30" font-weight="600" fill="#4D4184" text-anchor="middle" style="font-family:var(--disp);letter-spacing:-.6px">${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m</text>
    <text x="171" y="148" font-size="12.5" fill="#5A5577" text-anchor="middle">in bed</text>
    <g class="ta-h" data-k="wind" role="slider" tabindex="0" aria-label="Wind down" aria-valuetext="${fmt(D.wind)}"><circle cx="${wx}" cy="${wy}" r="22" fill="transparent"/><circle cx="${wx}" cy="${wy}" r="15" fill="#4D4184" stroke="#fff" stroke-width="3"/><path d="M${wx + 4} ${wy + 3}a6.5 6.5 0 1 1-6.8-8.6 5 5 0 0 0 6.8 8.6Z" fill="#FBF7F4"/></g>
    <g class="ta-h" data-k="wake" role="slider" tabindex="0" aria-label="Wake up" aria-valuetext="${fmt(D.wake)}"><circle cx="${kx}" cy="${ky}" r="22" fill="transparent"/><circle cx="${kx}" cy="${ky}" r="15" fill="#FFA38B" stroke="#fff" stroke-width="3"/><circle cx="${kx}" cy="${ky}" r="5" fill="#FBF7F4"/></g>`;
}
{
  // Drag a handle along the arc; snaps to 15 minutes and keeps each time in a sensible range.
  const svg = $('#tmArc') || document.createElementNS('http://www.w3.org/2000/svg', 'svg'); let drag = null;
  const RANGE = { wind: [20 * 60, 25 * 60], wake: [28 * 60, 34 * 60] };
  const toMin = e => {
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const th = Math.atan2(Math.max(0, (TA.cy - p.y) / TA.ry), (TA.cx - p.x) / TA.rx), t = clamp(th / Math.PI);
    return TA.from + Math.round(t * TA.span / 15) * 15;
  };
  svg.addEventListener('pointerdown', e => { const g = e.target.closest('.ta-h'); if (!g) return; drag = g.dataset.k; svg.setPointerCapture(e.pointerId); haptic(6); });
  svg.addEventListener('pointermove', e => {
    if (!drag) return; const [lo, hi] = RANGE[drag]; const m = clamp(toMin(e), lo, hi) % 1440;
    if (m !== D[drag]) { D[drag] = m; haptic(3); $('#tmWind').textContent = fmt(D.wind); $('#tmWake').textContent = fmt(D.wake); setArc(); }
  });
  const end = () => { drag = null; };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  svg.addEventListener('keydown', e => { const g = e.target.closest('.ta-h'); if (!g) return; const d = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15 }[e.key]; if (!d) return; e.preventDefault(); D[g.dataset.k] = (D[g.dataset.k] + d + 1440) % 1440; $('#tmWind').textContent = fmt(D.wind); $('#tmWake').textContent = fmt(D.wake); setArc(); svg.querySelector(`[data-k=${g.dataset.k}]`).focus(); });
}
setArc();
// v4 step 5: name, age and gender are all required; nothing is preselected. "Prefer not to say" counts as an answer.
const abCheck = () => { const s = $('.scr[data-s=about]'); $('#abGo').disabled = !($('#tmName').value.trim() && s.querySelectorAll('.pills .on').length >= 2); };
$('#tmName').addEventListener('input', e => { setName(e.target.value, true); abCheck(); });
$('.scr[data-s=about]').addEventListener('click', e => { if (e.target.closest('.pills')) setTimeout(abCheck, 0); });
abCheck();
function setName(v, typing) {
  D.name = v.trim() || 'there';
  if (!typing) $('#tmName').value = D.name;
  $('#myKick').textContent = D.name; $('#stName').textContent = `${D.name} ›`; syncRemind();
  const ev = $('#evH'); if (ev) ev.textContent = ev.textContent.replace(/, [^,]*$/, `, ${D.name}`);
}
// Reminder: one switch on the times screen, the same switch in Settings, and a gentle card at home while it is off.
function syncRemind() {
  $('#tmRem').setAttribute('aria-pressed', D.remind); $('#stRem').setAttribute('aria-pressed', D.remind);
  $('#nfTx').textContent = D.remind ? `"Time to wind down, ${D.name}." One reminder a night, at ${fmt(D.wind)}. Never a sale.` : 'Off. You can turn it on later.';
  stage.toggleAttribute('data-remind-off', !D.remind);
}
const TRACKS = [
  ['Slow tide', 'Ambient', '60 min', '#4D4184,#A9779B'], ['Rain on the cabin roof', 'Ambient', '60 min', '#2F2662,#8678C6'],
  ['Forest after rain', 'Ambient', '60 min', '#3A2E66,#837BA9'], ['Ocean at night', 'Ambient', '60 min', '#241C52,#C0C2E7'],
  ['Brown noise', 'Noise', 'No end', '#5A4A6E,#C9A79A'], ['Pink noise', 'Noise', 'No end', '#A9779B,#FFCEC2'],
  ['Fan on low', 'Noise', 'No end', '#837BA9,#E3E3FF'], ['A slow body scan', 'Narrated', '12 min', '#4D4184,#FFA38B'],
  ['Counting waves', 'Narrated', '15 min', '#2F2662,#FFCEC2'], ['Back to sleep', 'Narrated', '8 min', '#241C52,#FFA38B']
];
function renderTracks(kind) {
  $('#sdList').innerHTML = TRACKS.filter(t => kind === 'All' || t[1] === kind).map(t => `<li><button data-track="${t[0]}"><span class="tile" style="--tile:linear-gradient(150deg,${t[3]})"></span><div><b>${t[0]}</b><span>${t[1]} · ${t[2]}</span></div></button></li>`).join('');
}
renderTracks('All');
$$('#sdChips button').forEach(b => b.addEventListener('click', () => { haptic(5); $$('#sdChips button').forEach(x => x.classList.toggle('on', x === b)); renderTracks(b.textContent); }));
function setTrack(name) {
  const t = TRACKS.find(x => x[0] === name) || TRACKS[0];
  $('.track h2').textContent = t[0]; $('.track p').textContent = `${t[1]} · Original`;
  $('.scr[data-s=sleep] .art').style.background = t[0] === 'Slow tide' ? '' : `linear-gradient(150deg,${t[3]})`;
}
function fillYou() {
  $('#myKick').textContent = D.name;
  const d = DOORS[D.door], ownsPillow = d.owner && d.img === 'pillow', ownsQuilt = d.owner && d.img === 'comforter';
  const pimg = `url("${window.MELLOW_PILLOW}")`, qimg = 'url("assets/comforter-life.jpg")';
  // What you sleep on: the product they own, plainly.
  $('#myOwned').style.display = $('#myOwnedH').style.display = d.owner ? '' : 'none';
  if (d.owner) {
    $('#owName').textContent = d.product; $('#owMeta').textContent = d.meta;
    $('#owIm').style.setProperty('--pimg', ownsQuilt ? qimg : pimg); $('#owIm').classList.toggle('photo', ownsQuilt);
  }
  // Picked for your bed: never what they already own, and one line saying why.
  $('#pk1Im').style.setProperty('--pimg', pimg); $('#pk2Im').style.setProperty('--pimg', qimg);
  $('#pk1').dataset.slot = ownsPillow ? 'right' : 'left';
  $('#pk1Why').textContent = ownsPillow ? (D.partner ? 'For their side of the bed' : 'For the other side of the bed') : PT[NECK].level ? 'For the neck ache you mentioned' : 'Where most people start';
  $('#pk2').style.display = ownsQuilt ? 'none' : '';
  $('#pk2Why').textContent = PT[HOT].level ? 'You said you run hot' : 'For warm nights';
  $('#myTrial').style.display = d.owner && d.trial ? '' : 'none';
  // The trial as a boxed streak: one square per night. A missed night stays empty and nothing resets.
  if (d.trial) $('#tlGrid').innerHTML = Array.from({ length: 30 }, (_, i) => {
    const n = i + 1, cls = [n < d.trial ? 'done' : '', n === d.trial ? 'now' : '', n === 14 ? 'ci' : '', n === 30 ? 'end' : ''].join(' ').trim();
    return `<i class="${cls}">${n === 14 || n === 30 || n === d.trial ? n : ''}</i>`;
  }).join('');
  $('#stCh').textContent = `${PT.filter(p => p.level).length || 'None'} chosen ›`;
  $('#stWind').textContent = `${fmt(D.wind)} ›`; $('#stWake').textContent = `${fmt(D.wake)} ›`;
  $('#stOrd').textContent = D.owner ? 'Linked ›' : 'Add an order ›';
}
// Storefront (R2, MEL-42 to 57). Real products and prices from mellowsleep.com. No store credit in v1.
// Real catalogue from mellowsleep.com: titles, ratings and review counts (13 Dec 2026). Every colour and size, with variant prices, compare-at, stock and the photo for each variant (17 Dec 2026).
const SHOP = [{"pre":"Dec 27","id":"cloud-alignment-pillow","t":"CloudAlign Pillow","c":"pillow","r":"4.9","n":"52,709","b":"Bestseller","why":"A patented ergonomic pillow with 6 sleep zones and dual-height support. Designed for side, back and stomach sleepers.","opts":[{"n":"Colour","v":["White","Gray","Baby Blue","Pink","Lavender","Sage Green","Navy","Midnight","Sunrise"]},{"n":"Loft","v":["Regular","High"]}],"vars":[{"o":["White","Regular"],"p":49.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/WhiteNS.webp?v=1781632290&width=720"},{"o":["White","High"],"p":55.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/WhiteNS.webp?v=1781632290&width=720"},{"o":["Gray","Regular"],"p":54.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/GrayNS.webp?v=1781632291&width=720"},{"o":["Gray","High"],"p":60.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/GrayNS.webp?v=1781632291&width=720"},{"o":["Baby Blue","Regular"],"p":54.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/BlueNS.webp?v=1781632290&width=720"},{"o":["Baby Blue","High"],"p":60.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/BlueNS.webp?v=1781632290&width=720"},{"o":["Pink","Regular"],"p":54.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/PinkNS.webp?v=1781632291&width=720"},{"o":["Pink","High"],"p":60.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/PinkNS.webp?v=1781632291&width=720"},{"o":["Lavender","Regular"],"p":54.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Gemini_Generated_Image_5p71yj5p71yj5p71.webp?v=1781632290&width=720"},{"o":["Lavender","High"],"p":60.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Gemini_Generated_Image_5p71yj5p71yj5p71.webp?v=1781632290&width=720"},{"o":["Sage Green","Regular"],"p":54.99,"w":100.0,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Sage.png?v=1785421368&width=720"},{"o":["Sage Green","High"],"p":60.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Sage.png?v=1785421368&width=720"},{"o":["Navy","Regular"],"p":54.99,"w":100.0,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Navy.png?v=1785421368&width=720"},{"o":["Navy","High"],"p":60.99,"w":100.0,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Navy.png?v=1785421368&width=720"},{"o":["Midnight","Regular"],"p":54.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Midnight.png?v=1785421367&width=720"},{"o":["Midnight","High"],"p":60.99,"w":100.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Midnight.png?v=1785421367&width=720"},{"o":["Sunrise","Regular"],"p":54.99,"w":100.0,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Sunrise.png?v=1785421368&width=720"},{"o":["Sunrise","High"],"p":60.99,"w":100.0,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Sunrise.png?v=1785421368&width=720"}],"p":49.99,"w":100.0,"from":true},{"id":"marshmellow-comforter","t":"MarshMellow Comforter","c":"bed","r":"4.9","n":"15,541","b":"","why":"A double-stuffed comforter for more volume and bounce, made with class A baby grade materials.","opts":[{"n":"Colour","v":["White","Gray","Baby Pink","Sand","Baby Blue","Nightfall","Midnight","Sage Green","Sunrise","Espresso","Burgundy","Olive Green"]},{"n":"Size","v":["Twin/TwinXL","Full/Queen","King/Cal King"]}],"vars":[{"o":["White","Twin/TwinXL"],"p":89.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-white-background-2026-10.png?v=1791315521&width=720"},{"o":["White","Full/Queen"],"p":102.99,"w":220.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-white-background-2026-10.png?v=1791315521&width=720"},{"o":["White","King/Cal King"],"p":107.99,"w":240.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-white-background-2026-10.png?v=1791315521&width=720"},{"o":["Gray","Twin/TwinXL"],"p":97.99,"w":220.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-gray-background-2026-10.png?v=1791315546&width=720"},{"o":["Gray","Full/Queen"],"p":104.99,"w":240.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-gray-background-2026-10.png?v=1791315546&width=720"},{"o":["Gray","King/Cal King"],"p":114.99,"w":260.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-gray-background-2026-10.png?v=1791315546&width=720"},{"o":["Baby Pink","Twin/TwinXL"],"p":97.99,"w":220.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-baby-pink-background-2026-10.png?v=1791315553&width=720"},{"o":["Baby Pink","Full/Queen"],"p":104.99,"w":240.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-baby-pink-background-2026-10.png?v=1791315553&width=720"},{"o":["Baby Pink","King/Cal King"],"p":114.99,"w":260.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-baby-pink-background-2026-10.png?v=1791315553&width=720"},{"o":["Sand","Twin/TwinXL"],"p":97.99,"w":220.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sand-background-2026-10.png?v=1791315536&width=720"},{"o":["Sand","Full/Queen"],"p":104.99,"w":240.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sand-background-2026-10.png?v=1791315536&width=720"},{"o":["Sand","King/Cal King"],"p":114.99,"w":260.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sand-background-2026-10.png?v=1791315536&width=720"},{"o":["Baby Blue","Twin/TwinXL"],"p":94.99,"w":220.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-baby-blue-background-2026-10.png?v=1791315562&width=720"},{"o":["Baby Blue","Full/Queen"],"p":104.99,"w":240.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-baby-blue-background-2026-10.png?v=1791315562&width=720"},{"o":["Baby Blue","King/Cal King"],"p":114.99,"w":260.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-baby-blue-background-2026-10.png?v=1791315562&width=720"},{"o":["Nightfall","Twin/TwinXL"],"p":104.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-nightfall-background-2026-10.png?v=1791315590&width=720"},{"o":["Nightfall","Full/Queen"],"p":114.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-nightfall-background-2026-10.png?v=1791315590&width=720"},{"o":["Nightfall","King/Cal King"],"p":124.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-nightfall-background-2026-10.png?v=1791315590&width=720"},{"o":["Midnight","Twin/TwinXL"],"p":104.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-midnight-background-2026-10.png?v=1791315600&width=720"},{"o":["Midnight","Full/Queen"],"p":114.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-midnight-background-2026-10.png?v=1791315600&width=720"},{"o":["Midnight","King/Cal King"],"p":124.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-midnight-background-2026-10.png?v=1791315600&width=720"},{"o":["Sage Green","Twin/TwinXL"],"p":104.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sage-green-background-2026-10.png?v=1791315608&width=720"},{"o":["Sage Green","Full/Queen"],"p":114.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sage-green-background-2026-10.png?v=1791315608&width=720"},{"o":["Sage Green","King/Cal King"],"p":124.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sage-green-background-2026-10.png?v=1791315608&width=720"},{"o":["Sunrise","Twin/TwinXL"],"p":104.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sunrise-background-2026-10.png?v=1791315615&width=720"},{"o":["Sunrise","Full/Queen"],"p":114.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sunrise-background-2026-10.png?v=1791315615&width=720"},{"o":["Sunrise","King/Cal King"],"p":124.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-sunrise-background-2026-10.png?v=1791315615&width=720"},{"o":["Espresso","Twin/TwinXL"],"p":104.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-espresso-background-2026-10.png?v=1791315622&width=720"},{"o":["Espresso","Full/Queen"],"p":114.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-espresso-background-2026-10.png?v=1791315622&width=720"},{"o":["Espresso","King/Cal King"],"p":124.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-comforter-espresso-background-2026-10.png?v=1791315622&width=720"},{"o":["Burgundy","Twin/TwinXL"],"p":104.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-burgundy-featured.png?v=1795029873&width=720"},{"o":["Burgundy","Full/Queen"],"p":114.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-burgundy-featured.png?v=1795029873&width=720"},{"o":["Burgundy","King/Cal King"],"p":124.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-burgundy-featured.png?v=1795029873&width=720"},{"o":["Olive Green","Twin/TwinXL"],"p":104.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-olive-green-featured.png?v=1795029873&width=720"},{"o":["Olive Green","Full/Queen"],"p":114.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-olive-green-featured.png?v=1795029873&width=720"},{"o":["Olive Green","King/Cal King"],"p":124.99,"w":200.0,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/marshmellow-olive-green-featured.png?v=1795029873&width=720"}],"p":89.99,"w":200.0,"from":true},{"id":"mellow-puff-pillow","t":"Puff Pillow","c":"pillow","r":"4.9","n":"6,617","b":"","why":"Quilted puff-grid design, cooling to the touch, with a cloud-like fill that never goes flat.","opts":[{"n":"Colour","v":["White","Baby Blue","Gray","Baby Pink","Lavender","Sage Green","Sunrise","Espresso","Burgundy","Midnight","Olive Green"]},{"n":"Size","v":["Standard","King/Cal King"]}],"vars":[{"o":["White","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/HeroPuff_1.webp?v=1781553209&width=720"},{"o":["White","King/Cal King"],"p":49.99,"w":74.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/HeroPuff_1.webp?v=1781553209&width=720"},{"o":["Baby Blue","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Baby_blue.jpg?v=1787173000&width=720"},{"o":["Baby Blue","King/Cal King"],"p":49.99,"w":74.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Baby_blue.jpg?v=1787173000&width=720"},{"o":["Gray","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Gray.jpg?v=1787171476&width=720"},{"o":["Gray","King/Cal King"],"p":49.99,"w":74.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Gray.jpg?v=1787171476&width=720"},{"o":["Baby Pink","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Pink.jpg?v=1795198279&width=720"},{"o":["Baby Pink","King/Cal King"],"p":49.99,"w":74.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Pink.jpg?v=1795198279&width=720"},{"o":["Lavender","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Lavendar.jpg?v=1795198279&width=720"},{"o":["Lavender","King/Cal King"],"p":49.99,"w":74.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Lavendar.jpg?v=1795198279&width=720"},{"o":["Sage Green","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Sage_Green_dfc48335-cd49-4e01-a409-71062acf7220.jpg?v=1787171540&width=720"},{"o":["Sage Green","King/Cal King"],"p":49.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Sage_Green_dfc48335-cd49-4e01-a409-71062acf7220.jpg?v=1787171540&width=720"},{"o":["Sunrise","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Sunrise.jpg?v=1787172395&width=720"},{"o":["Sunrise","King/Cal King"],"p":49.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Puff_Hero_Sunrise.jpg?v=1787172395&width=720"},{"o":["Espresso","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/puff-fall-espresso-01.jpg?v=1795198280&width=720"},{"o":["Espresso","King/Cal King"],"p":49.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/puff-fall-espresso-01.jpg?v=1795198280&width=720"},{"o":["Burgundy","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/puff-fall-burgundy-01.jpg?v=1795198251&width=720"},{"o":["Burgundy","King/Cal King"],"p":49.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/puff-fall-burgundy-01.jpg?v=1795198251&width=720"},{"o":["Midnight","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/puff-fall-midnight-01.jpg?v=1795198279&width=720"},{"o":["Midnight","King/Cal King"],"p":49.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/puff-fall-midnight-01.jpg?v=1795198279&width=720"},{"o":["Olive Green","Standard"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/puff-fall-olive-green-01.jpg?v=1795198280&width=720"},{"o":["Olive Green","King/Cal King"],"p":49.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/puff-fall-olive-green-01.jpg?v=1795198280&width=720"}],"p":44.99,"w":69.99,"from":true},{"camp":1,"id":"cloud-cold-comforter-white","t":"CloudCool Cooling Comforter","c":"bed","r":"4.9","n":"3,462","b":"","why":"Dual-sided: cool to the touch with a silk-smooth finish on one side, breathable cloud-soft knit on the other.","opts":[{"n":"Colour","v":["White","Gray","Lavender","Ivory","Navy","Sand","Pink","Nightfall","Midnight","Sunrise","Dawn","Pear","Sage Green"]},{"n":"Size","v":["Twin/Twin XL","Full/Queen","King/Cal King"]}],"vars":[{"o":["White","Twin/Twin XL"],"p":44.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_57_21_AM_8b230ada-a630-4cce-beef-fb4e47badced.png?v=1781712741&width=720"},{"o":["White","Full/Queen"],"p":49.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_57_21_AM_8b230ada-a630-4cce-beef-fb4e47badced.png?v=1781712741&width=720"},{"o":["White","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_57_21_AM_8b230ada-a630-4cce-beef-fb4e47badced.png?v=1781712741&width=720"},{"o":["Gray","Twin/Twin XL"],"p":44.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/cooling-comforter-gray.jpg?v=1781713673&width=720"},{"o":["Gray","Full/Queen"],"p":49.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/cooling-comforter-gray.jpg?v=1781713673&width=720"},{"o":["Gray","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/cooling-comforter-gray.jpg?v=1781713673&width=720"},{"o":["Lavender","Twin/Twin XL"],"p":44.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/IMG_1410.png?v=1781839693&width=720"},{"o":["Lavender","Full/Queen"],"p":49.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/IMG_1410.png?v=1781839693&width=720"},{"o":["Lavender","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/IMG_1410.png?v=1781839693&width=720"},{"o":["Ivory","Twin/Twin XL"],"p":44.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_57_21_AM_8b230ada-a630-4cce-beef-fb4e47badced.png?v=1781712741&width=720"},{"o":["Ivory","Full/Queen"],"p":49.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_57_21_AM_8b230ada-a630-4cce-beef-fb4e47badced.png?v=1781712741&width=720"},{"o":["Ivory","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_57_21_AM_8b230ada-a630-4cce-beef-fb4e47badced.png?v=1781712741&width=720"},{"o":["Navy","Twin/Twin XL"],"p":79.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_52_19_AM.png?v=1781713006&width=720"},{"o":["Navy","Full/Queen"],"p":89.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_52_19_AM.png?v=1781713006&width=720"},{"o":["Navy","King/Cal King"],"p":99.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_52_19_AM.png?v=1781713006&width=720"},{"o":["Sand","Twin/Twin XL"],"p":79.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_56_19_AM.png?v=1781712958&width=720"},{"o":["Sand","Full/Queen"],"p":89.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_56_19_AM.png?v=1781712958&width=720"},{"o":["Sand","King/Cal King"],"p":99.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_56_19_AM.png?v=1781712958&width=720"},{"o":["Pink","Twin/Twin XL"],"p":79.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_46_44_AM.png?v=1781713145&width=720"},{"o":["Pink","Full/Queen"],"p":89.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_46_44_AM.png?v=1781713145&width=720"},{"o":["Pink","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ChatGPT_Image_Jun_17_2026_10_46_44_AM.png?v=1781713145&width=720"},{"o":["Nightfall","Twin/Twin XL"],"p":79.99,"w":119.99,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Twilight_-_Flat.png?v=1784047040&width=720"},{"o":["Nightfall","Full/Queen"],"p":89.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Twilight_-_Flat.png?v=1784047040&width=720"},{"o":["Nightfall","King/Cal King"],"p":99.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Twilight_-_Flat.png?v=1784047040&width=720"},{"o":["Midnight","Twin/Twin XL"],"p":79.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Midnight_-_Flat.png?v=1784047591&width=720"},{"o":["Midnight","Full/Queen"],"p":89.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Midnight_-_Flat.png?v=1784047591&width=720"},{"o":["Midnight","King/Cal King"],"p":99.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Midnight_-_Flat.png?v=1784047591&width=720"},{"o":["Sunrise","Twin/Twin XL"],"p":79.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Sunrise_-_Flat.png?v=1784047649&width=720"},{"o":["Sunrise","Full/Queen"],"p":49.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Sunrise_-_Flat.png?v=1784047649&width=720"},{"o":["Sunrise","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Sunrise_-_Flat.png?v=1784047649&width=720"},{"o":["Dawn","Twin/Twin XL"],"p":44.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Dawn_-_Flat.png?v=1784047835&width=720"},{"o":["Dawn","Full/Queen"],"p":49.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Dawn_-_Flat.png?v=1784047835&width=720"},{"o":["Dawn","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Dawn_-_Flat.png?v=1784047835&width=720"},{"o":["Pear","Twin/Twin XL"],"p":44.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/PearColorCC.png?v=1784305955&width=720"},{"o":["Pear","Full/Queen"],"p":49.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/PearColorCC.png?v=1784305955&width=720"},{"o":["Pear","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/PearColorCC.png?v=1784305955&width=720"},{"o":["Sage Green","Twin/Twin XL"],"p":79.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/SageGreen_-_Flat.png?v=1784048049&width=720"},{"o":["Sage Green","Full/Queen"],"p":89.99,"w":134.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/SageGreen_-_Flat.png?v=1784048049&width=720"},{"o":["Sage Green","King/Cal King"],"p":54.99,"w":149.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/SageGreen_-_Flat.png?v=1784048049&width=720"}],"p":44.99,"w":119.99,"from":true},{"camp":1,"id":"cloudcool-cooling-sheet-set","t":"CloudCool Cooling Sheet Set","c":"bed","r":"4.9","n":"819","b":"","why":"Cooling sheets in the CloudCool range.","opts":[{"n":"Colour","v":["White","Gray","Navy","Sand","Ivory","Pink","Midnight","Sage Green","Lavender"]},{"n":"Size","v":["Twin XL","Full","Queen","King","Cal King"]}],"vars":[{"o":["White","Twin XL"],"p":82.99,"w":106.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets6.png?v=1785517098&width=720"},{"o":["White","Full"],"p":91.99,"w":119.99,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets6.png?v=1785517098&width=720"},{"o":["White","Queen"],"p":103.99,"w":135.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets6.png?v=1785517098&width=720"},{"o":["White","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets6.png?v=1785517098&width=720"},{"o":["White","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets6.png?v=1785517098&width=720"},{"o":["Gray","Twin XL"],"p":82.99,"w":106.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets2.png?v=1785519234&width=720"},{"o":["Gray","Full"],"p":91.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets2.png?v=1785519234&width=720"},{"o":["Gray","Queen"],"p":103.99,"w":135.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets2.png?v=1785519234&width=720"},{"o":["Gray","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets2.png?v=1785519234&width=720"},{"o":["Gray","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets2.png?v=1785519234&width=720"},{"o":["Navy","Twin XL"],"p":82.99,"w":106.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets5.png?v=1785519430&width=720"},{"o":["Navy","Full"],"p":91.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets5.png?v=1785519430&width=720"},{"o":["Navy","Queen"],"p":103.99,"w":135.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets5.png?v=1785519430&width=720"},{"o":["Navy","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets5.png?v=1785519430&width=720"},{"o":["Navy","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets5.png?v=1785519430&width=720"},{"o":["Sand","Twin XL"],"p":82.99,"w":106.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/SetSand.png?v=1785522013&width=720"},{"o":["Sand","Full"],"p":91.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/SetSand.png?v=1785522013&width=720"},{"o":["Sand","Queen"],"p":103.99,"w":135.99,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/SetSand.png?v=1785522013&width=720"},{"o":["Sand","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/SetSand.png?v=1785522013&width=720"},{"o":["Sand","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/SetSand.png?v=1785522013&width=720"},{"o":["Ivory","Twin XL"],"p":82.99,"w":106.99,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets3.png?v=1785519674&width=720"},{"o":["Ivory","Full"],"p":91.99,"w":119.99,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets3.png?v=1785519674&width=720"},{"o":["Ivory","Queen"],"p":103.99,"w":135.99,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets3.png?v=1785519674&width=720"},{"o":["Ivory","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets3.png?v=1785519674&width=720"},{"o":["Ivory","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.coolingsheetsets3.png?v=1785519674&width=720"},{"o":["Pink","Twin XL"],"p":82.99,"w":106.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet.png?v=1785519757&width=720"},{"o":["Pink","Full"],"p":91.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet.png?v=1785519757&width=720"},{"o":["Pink","Queen"],"p":103.99,"w":135.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet.png?v=1785519757&width=720"},{"o":["Pink","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet.png?v=1785519757&width=720"},{"o":["Pink","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet.png?v=1785519757&width=720"},{"o":["Midnight","Twin XL"],"p":82.99,"w":106.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_1_80cf3d6f-1062-4ac5-8bc2-197d8da1ea04.png?v=1785520020&width=720"},{"o":["Midnight","Full"],"p":91.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_1_80cf3d6f-1062-4ac5-8bc2-197d8da1ea04.png?v=1785520020&width=720"},{"o":["Midnight","Queen"],"p":103.99,"w":135.99,"a":false,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_1_80cf3d6f-1062-4ac5-8bc2-197d8da1ea04.png?v=1785520020&width=720"},{"o":["Midnight","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_1_80cf3d6f-1062-4ac5-8bc2-197d8da1ea04.png?v=1785520020&width=720"},{"o":["Midnight","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_1_80cf3d6f-1062-4ac5-8bc2-197d8da1ea04.png?v=1785520020&width=720"},{"o":["Sage Green","Twin XL"],"p":82.99,"w":106.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d2aa7f6a-2094-4b9e-9d62-873990a23f18.png?v=1785520180&width=720"},{"o":["Sage Green","Full"],"p":91.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d2aa7f6a-2094-4b9e-9d62-873990a23f18.png?v=1785520180&width=720"},{"o":["Sage Green","Queen"],"p":103.99,"w":135.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d2aa7f6a-2094-4b9e-9d62-873990a23f18.png?v=1785520180&width=720"},{"o":["Sage Green","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d2aa7f6a-2094-4b9e-9d62-873990a23f18.png?v=1785520180&width=720"},{"o":["Sage Green","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d2aa7f6a-2094-4b9e-9d62-873990a23f18.png?v=1785520180&width=720"},{"o":["Lavender","Twin XL"],"p":82.99,"w":106.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d30a521c-5724-47aa-b757-5453ddbb3e49.png?v=1785520256&width=720"},{"o":["Lavender","Full"],"p":91.99,"w":119.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d30a521c-5724-47aa-b757-5453ddbb3e49.png?v=1785520256&width=720"},{"o":["Lavender","Queen"],"p":103.99,"w":135.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d30a521c-5724-47aa-b757-5453ddbb3e49.png?v=1785520256&width=720"},{"o":["Lavender","King"],"p":116.99,"w":151.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d30a521c-5724-47aa-b757-5453ddbb3e49.png?v=1785520256&width=720"},{"o":["Lavender","Cal King"],"p":117.99,"w":153.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/Mellow.CoolingSheetSet_d30a521c-5724-47aa-b757-5453ddbb3e49.png?v=1785520256&width=720"}],"p":82.99,"w":106.99,"from":true},{"id":"ploof-pillow","t":"Ploof Pillow","c":"pillow","r":"4.9","n":"3,415","b":"","why":"An extra-fluffy sink with dual-layer fill that stays plush and never goes flat.","opts":[{"n":"Colour","v":["White","Gray","Pink","Lavender","Baby Blue","Sage Green","Sunrise","Espresso","Burgundy","Midnight","Olive Green"]},{"n":"Size","v":["Standard","King/Cal King"]}],"vars":[{"o":["White","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/H2A3729.jpg?v=1777607166&width=720"},{"o":["White","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/H2A3729.jpg?v=1777607166&width=720"},{"o":["Gray","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ploof-pdp-gray.webp?v=1778863221&width=720"},{"o":["Gray","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ploof-pdp-gray.webp?v=1778863221&width=720"},{"o":["Pink","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ploof-pdp-pink.png?v=1778878245&width=720"},{"o":["Pink","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ploof-pdp-pink.png?v=1778878245&width=720"},{"o":["Lavender","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ploof-pdp-lavender_23535e78-d3bc-4f3f-a8e8-148182bcb83c.png?v=1778878285&width=720"},{"o":["Lavender","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ploof-pdp-lavender_23535e78-d3bc-4f3f-a8e8-148182bcb83c.png?v=1778878285&width=720"},{"o":["Baby Blue","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ploof-pdp-babyblue_1ca575ef-120b-44a8-933b-dced70d13b2e.png?v=1778878321&width=720"},{"o":["Baby Blue","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ploof-pdp-babyblue_1ca575ef-120b-44a8-933b-dced70d13b2e.png?v=1778878321&width=720"},{"o":["Sage Green","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.ploof3.png?v=1787167879&width=720"},{"o":["Sage Green","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.ploof3.png?v=1787167879&width=720"},{"o":["Sunrise","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.ploof.4_7beb4c77-4637-43c4-b1eb-03a434b11047.png?v=1787167893&width=720"},{"o":["Sunrise","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.ploof.4_7beb4c77-4637-43c4-b1eb-03a434b11047.png?v=1787167893&width=720"},{"o":["Espresso","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/MellowPloofPillowEspresso.png?v=1795222616&width=720"},{"o":["Espresso","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/MellowPloofPillowEspresso.png?v=1795222616&width=720"},{"o":["Burgundy","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/MellowPloofPillowBurgundy_ca0c73bb-5dba-4d3b-bcc5-61a58735a685.png?v=1795222328&width=720"},{"o":["Burgundy","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/MellowPloofPillowBurgundy_ca0c73bb-5dba-4d3b-bcc5-61a58735a685.png?v=1795222328&width=720"},{"o":["Midnight","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/MellowPloofPillowMidnight.png?v=1795222517&width=720"},{"o":["Midnight","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/MellowPloofPillowMidnight.png?v=1795222517&width=720"},{"o":["Olive Green","Standard"],"p":34.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/MellowPloofPillowOlive_708d5bc0-3259-4741-90af-c31de085b1bd.png?v=1795222328&width=720"},{"o":["Olive Green","King/Cal King"],"p":39.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/MellowPloofPillowOlive_708d5bc0-3259-4741-90af-c31de085b1bd.png?v=1795222328&width=720"}],"p":34.99,"w":59.99,"from":true},{"id":"pebble-pillow","t":"Pebble Pillow","c":"pillow","r":"4.9","n":"443","b":"","why":"A pillow that hugs you back. Made for sleeping, reading, lounging and travel.","opts":[{"n":"Colour","v":["Baby Blue","Baby Pink","Sage Green","Gray","Sand","Espresso"]}],"vars":[{"o":["Baby Blue"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.pebble19.png?v=1788900186&width=720"},{"o":["Baby Pink"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.pebble1.png?v=1788900231&width=720"},{"o":["Sage Green"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.pebble20_cd9d6cc8-1dc0-44d9-804d-f982ad0489e4.png?v=1788900243&width=720"},{"o":["Gray"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.pebble21_4eab86c4-c1f6-4e5f-82fa-8bca2e657dd6.png?v=1788900244&width=720"},{"o":["Sand"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.pebble23_f5e9ff19-15ea-45db-bd11-1e4e795e277b.png?v=1788900243&width=720"},{"o":["Espresso"],"p":44.99,"w":69.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/mellow.pebble22_21cfb8a5-7f28-466b-adb2-0f1dd51a79de.png?v=1788900243&width=720"}],"p":44.99,"w":69.99,"from":false},{"id":"adjustable-weighted-eye-mask","t":"Adjustable Weighted Eye Mask","c":"aid","r":"4.8","n":"108","b":"","why":"An adjustable weighted eye mask that blocks out light.","opts":[{"n":"Colour","v":["Blue","Lavender","Pink","Sage Green","Gray","Black"]}],"vars":[{"o":["Blue"],"p":29.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ADJUSTABLEEYEMASK-BLUE-1.png?v=1782453249&width=720"},{"o":["Lavender"],"p":19.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ADJUSTABLEEYEMASK-PURPLE-1.png?v=1782453250&width=720"},{"o":["Pink"],"p":19.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ADJUSTABLEEYEMASK-PINK-1.png?v=1782453249&width=720"},{"o":["Sage Green"],"p":19.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ADJUSTABLEEYEMASK-SAGE-1.png?v=1782453238&width=720"},{"o":["Gray"],"p":19.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ADJUSTABLEEYEMASK-GREY-1.png?v=1782453249&width=720"},{"o":["Black"],"p":29.99,"w":59.99,"a":true,"im":"https://cdn.shopify.com/s/files/1/0751/4351/2317/files/ADJUSTABLEEYEMASK-BLACK-1.png?v=1782453237&width=720"}],"p":19.99,"w":59.99,"from":true}];
const money = v => '$' + v.toFixed(2);
const VIDEO = { 'adjustable-weighted-eye-mask': 'https://mellowsleep.com/cdn/shop/videos/c/vp/b84971e0e47c45169a5260c2b0a4842b/b84971e0e47c45169a5260c2b0a4842b.HD-720p-4.5Mbps-92805527.mp4?v=0' };
const CARD = {"cloud-alignment-pillow": "Supports alignment, relieves neck and shoulder pressure.", "marshmellow-comforter": "A double-stuffed comforter for more volume and bounce.", "mellow-puff-pillow": "Quilted design, cooling to the touch, and a cloud-like fill.", "cloud-cold-comforter-white": "Designed to regulate temperature and wick away heat.", "cloudcool-cooling-sheet-set": "Buttery-soft cooling fibers that pull heat away from your body.", "ploof-pillow": "Delivers cloud-like softness with breathable comfort.", "pebble-pillow": "The pillow that hugs you back.", "adjustable-weighted-eye-mask": "Adjustable and weighted, for a darker, calmer rest."};
const PDP = {"marshmellow-comforter": {"feat_h": "Wrap yourself in a MarshMellow for all-night bliss", "feat": [["Double-Stuffed Fill", "Twice-filled for extra volume and bounce. Each stitch keeps the fill evenly distributed for lasting loft."], ["Lightweight Yet Full", "Heat-adaptive vegan fibers adjust to your body's natural temperature."], ["Machine Washable", "Fully washable, no extra covers or dry cleaning required."]], "faq": [["What makes the MarshMellow Comforter different from other comforters?", "It is double-stuffed with heat-adaptive vegan fibers and wrapped in a baby-soft feel fabric, engineered to stay fluffy and balanced year-round."], ["Do I need a duvet cover?", "You can use one if you prefer, but it is not necessary. It is fully machine washable."], ["Will the filling shift or clump over time?", "Box-stitch construction locks the filling in place, even after repeated washing."], ["Can I return it if I don't love it?", "Every comforter comes with a 30-night risk-free trial."]], "set": ["cloud-cold-comforter-white", "cloud-alignment-pillow", "cloudcool-cooling-sheet-set"]}, "mellow-puff-pillow": {"feat_h": "What makes it so soft?", "feat": [["Puff-Grid Airflow Design", "Each quilted square creates its own air pocket, so the pillow stays breathable and evenly cushioned."], ["Dual-Layer Cloud Fill", "A plush top layer to sink into, and a denser base that bounces back every morning."], ["Cooling Ice-Silk Surface", "Smooth, cool to the touch, and breathable all night."]], "faq": [["Will it ever go flat?", "No. It rebounds and holds its loft night after night."], ["Does it sleep hot?", "No. The outer fabric is cooling to the touch and breathable all night."], ["Is it machine washable?", "Yes. Cold water, tumble dry low."], ["Is it okay for sensitive skin?", "Yes. Hypoallergenic, skin-friendly materials."]], "set": ["x-temperature-control-dual-layer-comforter", "cloud-alignment-pillow", "cloud-cold-comforter-white"]}, "cloud-cold-comforter-white": {"feat_h": "Effortless cooling. All-night comfort.", "feat": [["Dual-Sided Cooling", "Flip between silky Arctic Silk for maximum chill or soft, breathable CloudKnit."], ["Lightweight Yet Full", "Airy, breathable fill that feels plush without the heavy heat."], ["Sustainable Fill", "Eco-friendly fibers, biodegradable and responsibly sourced."]], "faq": [["Will this comforter keep me at the right temperature?", "Choose Arctic Silk for an instant cool feel or CloudKnit for soft, breathable cool. Airflow through the fill helps heat escape."], ["How is this different from other cooling comforters?", "Two cooling faces, a built-in shell (no duvet cover), machine-washable construction and a sustainable fill."], ["Is it actually cool-to-the-touch or just breathable?", "Arctic Silk feels cool on contact; CloudKnit feels t-shirt-soft cool. Flip to the side you prefer."], ["Lightweight means thin. Will it still feel full?", "It is light on heat and full on loft."]], "set": ["marshmellow-comforter", "x-cloud-throw-blanket", "x-mellowsoft-cloud-slides"]}, "cloudcool-cooling-sheet-set": {"feat_h": "Cooler sleep starts here.", "feat": [["Cool The Moment You Climb In", "Premium fibers pull away body heat and help regulate your sleep temperature until morning."], ["Silky Soft, Night After Night", "Smooth, with a buttery-soft feel that gets better with time."], ["Always Smooth. Never Slipping.", "Gentle stretch hugs your mattress for a clean, tailored look that stays in place."]], "faq": [["Are these actually cooling?", "Breathable CloudCool fibers pull heat away from your body while releasing moisture."], ["Will the fitted sheet stay in place?", "Adaptive stretch construction hugs your mattress to prevent slipping and loose corners."], ["Do they wrinkle easily?", "No. The smooth stretch fabric stays flat and wrinkle-free."], ["Are they good for hot sleepers?", "Yes. They were made with hot sleepers in mind."]], "set": ["marshmellow-comforter", "cloud-alignment-pillow", "x-cooling-dream-set"]}, "ploof-pillow": {"feat_h": "The pillow that feels like drifting into a soft, airy dream", "feat": [["Dual-Layer Cloud Fill", "A plush top layer and a resilient base, so it bounces back every morning."], ["Pinch Pleat Craftsmanship", "Independent chambers lock the filling in place, so it does not shift or clump."], ["Soft as a Cloud", "Soft, airy top meets a supportive base, for every sleep position."]], "faq": [["Will it ever go flat?", "No. It rebounds and holds its loft night after night."], ["Does it sleep hot?", "No. The outer fabric is cooling to the touch and breathable all night."], ["Can I wash it?", "Yes. Cold water, tumble dry low."], ["Is it okay for sensitive skin?", "Yes. Hypoallergenic, skin-friendly materials."]], "set": ["cloud-alignment-pillow", "marshmellow-comforter", "x-mellow-hotel-pillow"]}, "pebble-pillow": {"feat_h": "Your new favorite place to land", "feat": [["Made to be squished", "Soft and squishy on purpose, so it molds to you when you hug it or lean on it."], ["Everywhere you relax", "On the bed, the couch, at your desk, or anywhere you naturally relax."], ["Washable cover", "The removable cover is machine washable."]], "faq": [["Is this just a decorative pillow?", "Not even close. Pebble is made to be squished, hugged and leaned on."], ["Will it flatten over time?", "It is filled with double-layer microfiber made to stay soft. Give it a quick fluff and it is ready again."], ["Can I wash it?", "Yes. The removable cover is machine washable."]], "set": ["x-cloud-throw-blanket", "x-mellowsoft-cloud-slides", "marshmellow-comforter"]}, "adjustable-weighted-eye-mask": {"feat_h": "Designed around the way you sleep", "feat": [["Adjustable Comfort That Stays Put", "A self-fastening closure sets the fit exactly how you like it. No tight straps, no tangled hair."], ["Gentle Weighted Pressure", "240g of evenly distributed glass beads apply soft pressure around your eyes and forehead."], ["Total Darkness", "The oversized wraparound design blocks up to 99% of light."]], "faq": [["Is it comfortable for side sleepers?", "Yes. The flexible wraparound design and adjustable closure stay in place as you move."], ["Will it pull my hair or leave pressure marks?", "No. A soft self-fastening closure adjusts without tugging your hair."], ["Can I wash my eye mask?", "Yes. Gentle cycle, cold water, then air dry or tumble dry low."]], "set": ["cloud-alignment-pillow", "marshmellow-comforter", "x-cooling-dream-set"]}, "cloud-alignment-pillow": {"feat_h": "One pillow. Three zones.", "feat": [["Side Sleeper Zone", "Side wings relieve pressure on your shoulder and keep your neck elevated at the right angle."], ["Lift Side (SwitchFit™)", "Deeper support and lift, for side sleepers or anyone who needs extra neck height."], ["Soft Side (SwitchFit™)", "Softer and lower, for back and stomach sleepers or a more relaxed head position."]], "how": "The pillow has a high side and a low side. Flip it to match your body and sleep position. No fluffing, no stacking.", "faq": [["How does the dual-height system work?", "Each side of the pillow is a different height, one higher and one lower. Flip the pillow to find the support level that feels best for your neck and sleep position."], ["Is this pillow good for side, back, and stomach sleepers?", "Yes. CloudAlign is designed for all sleep styles. Its ergonomic shape adapts to side, back, and stomach sleepers."], ["Will it flatten over time?", "No. CloudAlign is made with shape-retaining materials that keep their support even after frequent washing."], ["Is it safe for sensitive skin?", "The OEKO-TEX® certified cover is hypoallergenic, breathable, and gentle on skin."]], "set": [["cs-adapt", "Adapt Pillow", "4.9", "435", 24.99, 59.99], ["cs-flex", "Flex Pillow", "4.9", "279", 29.99, 74.99], ["cs-halo", "Halo Pillow", "4.9", "953", 69.99, 89.99]]}};
const BAG = '<svg class="bag-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 8h13l1 12h-15l1-12Z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>';
SHOP.push(...[{"id": "x-the-complete-bed-bundle", "t": "The Complete Bed Bundle", "c": "bundle", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 206.95, "w": 559.97, "a": true}], "p": 206.95, "w": 559.97, "from": false}, {"id": "x-4-cloudalign-4-cases-for-the-price-of-2", "t": "4 CloudAlign + 4 Pillowcases for the Price of 2", "c": "bundle", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 139.99, "w": 519.96, "a": true}], "p": 139.99, "w": 519.96, "from": false}, {"id": "x-side-sleeper-set", "t": "Side-Sleeper Set", "c": "bundle", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 109.99, "w": 334.97, "a": true}], "p": 109.99, "w": 334.97, "from": false}, {"id": "x-cozy-night-in", "t": "Cozy Night In", "c": "bundle", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 59.99, "w": 159.97, "a": true}], "p": 59.99, "w": 159.97, "from": false}, {"id": "x-holiday-guest-room", "t": "Holiday Guest Room", "c": "bundle", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 79.99, "w": 224.97, "a": true}], "p": 79.99, "w": 224.97, "from": false}, {"id": "x-marshmellow-comforter-2-cloudalign-pillows", "t": "MarshMellow Comforter + 2 CloudAlign Pillows", "c": "bundle", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 164.99, "w": 184.97, "a": true}], "p": 164.99, "w": 184.97, "from": false}, {"id": "x-cloud-throw-blanket", "t": "Cloud Throw Blanket", "c": "xs", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 34.99, "w": 89.99, "a": true}], "p": 34.99, "w": 89.99, "from": true}, {"id": "x-mellowsoft-cloud-slides", "t": "Dream Slides", "c": "xs", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 39.99, "w": 59.99, "a": true}], "p": 39.99, "w": 59.99, "from": false}, {"id": "x-mellow-hotel-pillow", "t": "Waterproof & Stain-Resistant Hotel Pillow", "c": "xs", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 24.99, "w": 44.99, "a": true}], "p": 24.99, "w": 44.99, "from": true}, {"id": "x-temperature-control-dual-layer-comforter", "t": "Temperature Controlling Comforter", "c": "xs", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 69.99, "w": 179.99, "a": true}], "p": 69.99, "w": 179.99, "from": true}, {"id": "x-cooling-dream-set", "t": "Cooling Dream Set", "c": "xs", "r": "", "n": "", "b": "", "why": "", "opts": [], "vars": [{"o": [], "p": 39.99, "w": 59.99, "a": true}], "p": 39.99, "w": 59.99, "from": false}]);
const vOf = (p, o) => p.vars.find(v => v.o.every((x, i) => x === o[i])) || p.vars[0];
const firstAvail = p => (p.vars.find(v => v.a) || p.vars[0]).o.slice();
const pim = (p, k) => `assets/shop/${p.id}${k ? '-' + k : ''}.jpg`;
D.cart = []; D.pid = SHOP[0].id; D.cat = 'all'; D.campOn = false;
function shopGrid() {
  const list = SHOP.filter(p => D.cat === 'all' ? !['bundle', 'xs'].includes(p.c) : p.c === D.cat);
  $('#shGrid').innerHTML = list.map(p => `<div class="pc-w"><button class="pc" data-pid="${p.id}"><span class="pc-im" style="background-image:url(${pim(p)})">${p.b ? `<em>${p.b}</em>` : ''}</span>${p.r ? `<span class="pc-r"><i>★</i>${p.r} <s>(${p.n})</s></span>` : ''}<b>${p.t}</b><span class="pc-why">${CARD[p.id] || ''}</span><span class="pc-p">${p.from ? 'From ' : ''}${money(p.p)} ${p.w > p.p ? `<s>${money(p.w)}</s>` : ''} <em class="pc-off">${Math.round((1 - p.p / p.w) * 100)}% OFF</em></span></button><button class="pc-add" data-qa="${p.id}" ${firstAvail(p) && vOf(p, firstAvail(p)).a ? '' : 'disabled'}>Add to sleep stack${BAG}</button></div>`).join('');
}
function bagCount() { const n = D.cart.reduce((a, l) => a + l.q, 0); $$('#bagN, .bagN2').forEach(e => { e.textContent = n; e.classList.toggle('on', n > 0); }); }
// Swatch colours for the store's colour names. The photo shows the real fabric; the dot only helps find it.
const SWATCH = { 'White': '#FFFFFF', 'Ivory': '#F6F0E1', 'Sand': '#E3D3BC', 'Gray': '#B9B9BE', 'Black': '#2A2A2E', 'Baby Blue': '#BCD8F0', 'Blue': '#7FA6D6', 'Navy': '#2D3A63', 'Midnight': '#1F2340', 'Nightfall': '#3D3560', 'Lavender': '#CFC4EC', 'Baby Pink': '#F6CFD8', 'Pink': '#F1B5C4', 'Dawn': '#F3C9B4', 'Sunrise': '#F7B98B', 'Pear': '#D9DC9A', 'Sage Green': '#B5C7AE', 'Olive Green': '#7D8456', 'Espresso': '#5A4336', 'Burgundy': '#7A2E3B' };
const isColour = g => /^colou?r$/i.test(g.n);
function showProduct(id) {
  const p = SHOP.find(x => x.id === id) || SHOP[0]; D.pid = p.id; D.sel = firstAvail(p);
  const gal = p.id === 'cloud-alignment-pillow' ? [1, 2, 3].map(k => pim(p, k)) : [pim(p)];
  $('#pdGal').innerHTML = gal.map(s => `<span style="background-image:url(${s})"></span>`).join(''); $('#pdGal').scrollLeft = 0;
  $('#pdDots').innerHTML = gal.length > 1 ? gal.map((_, k) => `<i class="${k ? '' : 'on'}"></i>`).join('') : '';
  $('#pdBadge').textContent = p.b || ''; $('#pdBadge').style.display = p.b ? '' : 'none';
  $('.pd-rate').style.display = p.r ? '' : 'none'; $('#pdRv').style.display = REVIEWS[p.id] ? '' : 'none';
  if (VIDEO[p.id]) $('#pdGal').insertAdjacentHTML('beforeend', `<span class="pd-vid"><video src="${VIDEO[p.id]}" muted playsinline loop preload="metadata" controls></video></span>`), $('#pdDots').innerHTML = [...$$('#pdGal > span')].map((_, k) => `<i class="${k ? '' : 'on'}"></i>`).join('');
  $('#pdH').textContent = p.t; $('#pdRate').textContent = p.r; $('#pdRev').textContent = `${p.n} reviews`; $('#pdWhy').textContent = p.why;
  // Colour is a row of swatches with the chosen name above it, like the website. Other options stay as chips.
  $('#pdOptW').innerHTML = p.opts.map((g, gi) => isColour(g)
    ? `<p class="pd-opt-h">${g.n} <span class="pd-cn" id="pdCn"></span></p><div class="pd-opts pd-sw" data-g="${gi}" role="group" aria-label="${g.n}">${g.v.map(v => `<button style="--c:${SWATCH[v] || '#ddd'}" aria-label="${v}"><span class="vh">${v}</span></button>`).join('')}</div>`
    : `<p class="pd-opt-h">${g.n}</p><div class="pd-opts" data-g="${gi}" role="group" aria-label="${g.n}">${g.v.map(v => `<button>${v}</button>`).join('')}</div>`).join('');
  $('.pd-add').classList.remove('added'); $('.pd-add').dataset.act = 'addCart'; delete $('.pd-add').dataset.go;
  const X = PDP[p.id];
  $('#pdX').innerHTML = X ? `<p class="sec-h">${X.feat_h}</p><div class="fx">${X.feat.map(f => `<div class="fx-i"><b>${f[0]}</b><span>${f[1]}</span></div>`).join('')}</div>${X.how ? `<p class="fx-how"><b>How it works</b>${X.how}</p>` : ''}` : '';
  $('#pdFaq').innerHTML = X ? `<p class="sec-h">Frequently asked questions</p>${X.faq.map(q => `<details class="pd-sec"><summary>${q[0]}</summary><p>${q[1]}</p></details>`).join('')}` : '';
  const csCard = s => { if (Array.isArray(s)) return `<div class="cs"><span class="pc-im" style="background-image:url(assets/shop/${s[0]}.jpg)"></span><span class="pc-r"><i>★</i>${s[2]} <s>(${s[3]})</s></span><b>${s[1]}</b><span class="pc-p">${money(s[4])} <s>${money(s[5])}</s></span></div>`;
    const q = SHOP.find(x => x.id === s); if (!q) return ''; return `<button class="cs" data-cs="${q.id}"><span class="pc-im" style="background-image:url(${pim(q)})"></span>${q.r ? `<span class="pc-r"><i>★</i>${q.r} <s>(${q.n})</s></span>` : ''}<b>${q.t}</b><span class="pc-p">${money(q.p)} ${q.w > q.p ? `<s>${money(q.w)}</s>` : ''}</span></button>`; };
  $('#pdSet').innerHTML = X ? `<p class="sec-h">Complete your set</p><div class="cs-row">${X.set.map(csCard).join('')}</div>` : '';
  D.kb = null; D.pq = 1; $('#pdQn').textContent = 1; syncVariant(); fillReviews(p); fillBundles(p);
}
function stickySync() { const p = SHOP.find(x => x.id === D.pid), v = vOf(p, D.sel), K = KACHING[p.id], bar = K && K.bars[D.kb ?? K.sel];
  $('#pdStP').textContent = money(bar ? barPrice(p, D.kb ?? K.sel, D.units).p : v.p); $('#pdStV').textContent = bar ? bar.t : D.sel.join(' · '); $('.pd-st-b').disabled = !v.a; $('.pd-st-b').innerHTML = (v.a ? (p.pre ? 'Pre-order' : 'Add to sleep stack') : 'Sold out') + BAG; }
function syncVariant() {
  const p = SHOP.find(x => x.id === D.pid), v = vOf(p, D.sel);
  $$('#pdOptW .pd-opts').forEach(g => { const gi = +g.dataset.g; $$('button', g).forEach(b => {
    b.classList.toggle('on', b.textContent === D.sel[gi]);
    const o = D.sel.slice(); o[gi] = b.textContent; b.classList.toggle('so', !vOf(p, o).a);
  }); });
  const ci = p.opts.findIndex(isColour); if (ci >= 0 && $('#pdCn')) $('#pdCn').textContent = D.sel[ci];
  // The first photo follows the chosen colour.
  const g0 = $('#pdGal > span'); if (g0 && v.im) g0.style.backgroundImage = `url(${v.im})`;
  $('#pdPrice').textContent = money(v.p); $('#pdWas').textContent = money(v.w); $('#pdSave').textContent = `Save ${money(v.w - v.p)}`;
  $('#pdCamp').style.display = D.campOn && p.camp ? '' : 'none'; $('#pdApp').textContent = money(v.p * .85);
  setTimeout(stickySync, 0); $('.pd-add').disabled = !v.a; $('.pd-add').innerHTML = !v.a ? 'Sold out' : (p.pre ? `Pre-order · Ships ${p.pre}` : 'Add to sleep stack') + BAG; $('#pdSo').classList.toggle('on', !v.a);
}
function addCart() {
  const p = SHOP.find(x => x.id === D.pid), vv = vOf(p, D.sel), v = D.sel.join(' · ');
  const K = KACHING[p.id], bar = K && K.bars[D.kb ?? K.sel];
  if (bar) {
    const bi = D.kb ?? K.sel, x = barPrice(p, bi, D.units), rq = ((KRULE[p.id] || [])[bi] || {}).q || 0;
    const uv = rq > 1 && D.units && D.units.length === rq ? unitsLabel(D.units) : v;
    const one = bar.q === 1 && /^1 /.test(bar.t), name = one ? v : `${bar.t} · ${uv}`;
    const n = D.pq || 1, l = D.cart.find(y => y.id === p.id && y.v === name); if (l) l.q = Math.min(l.q + n, 5); else D.cart.push({ id: p.id, v: name, q: n, p: x.p });
    const add = bar.a, chk = (D.kbAdd || {})[p.id + (D.kb ?? K.sel)] ?? (add && add.on);
    if (add && chk && add.p) D.cart.push({ id: p.id, v: 'Add-on', q: D.pq || 1, p: add.p, im: ADD_IM[p.id], name: add.t.replace(/^\+\s*|^Add\s+/, '').replace(/!$/, '') });
  } else { const n = D.pq || 1, l = D.cart.find(x => x.id === p.id && x.v === v); if (l) l.q = Math.min(l.q + n, 5); else D.cart.push({ id: p.id, v, q: n, p: vv.p }); }
  bagCount(); const b = $('.pd-add'); b.innerHTML = 'Added · See your sleep stack' + BAG; b.classList.add('added'); b.dataset.act = ''; b.dataset.go = 'cart';
  setTimeout(() => { if (state !== 'product') return; b.innerHTML = 'Add to sleep stack' + BAG; b.classList.remove('added'); b.dataset.act = 'addCart'; delete b.dataset.go; }, 2600);
}
const lp = l => l.p ?? SHOP.find(p => p.id === l.id).p;
function cartTotal() { return D.cart.reduce((a, l) => a + (l.so ? 0 : lp(l) * l.q), 0); }
function cartDue() { return D.cart.reduce((a, l) => { const p = SHOP.find(x => x.id === l.id); return a + lp(l) * l.q * (D.campOn && p.camp ? .85 : 1); }, 0); }
function lineHTML(l, edit) {
  const p = SHOP.find(x => x.id === l.id);
  if (edit && l.so) return `<li class="cl so"><span class="cl-im" style="background-image:url(${pim(p)})"></span><div class="cl-t"><b>${l.name || p.t}</b><span>${l.v}</span><span class="cl-so">Sold out</span></div><button class="cl-rm" data-rm="${l.id}" data-v="${l.v}">Remove</button></li>`;
  return `<li class="cl"><span class="cl-im${l.name ? ' addon' : ''}" style="background-image:url(${l.im || pim(p)})"></span><div class="cl-t"><b>${l.name || p.t}</b><span>${l.v}</span>${edit ? `<div class="qs" data-id="${l.id}" data-v="${l.v}"><button data-q="-1" aria-label="${l.q === 1 ? 'Remove' : 'One less'}">${l.q === 1 ? '<svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12"/></svg>' : '−'}</button><em>${l.q}</em><button data-q="1" aria-label="One more" ${l.q >= 5 ? 'disabled' : ''}>+</button></div>${l.q >= 5 ? '<span class="cl-cap">Only 5 per order</span>' : ''}` : `<span>Qty ${l.q}</span>`}</div><b class="cl-p">${money(lp(l) * l.q)}</b></li>`;
}
function renderCart() {
  const has = D.cart.length > 0;
  $('#ctLines').innerHTML = D.cart.map(l => lineHTML(l, true)).join('');
  $('#ctEmpty').style.display = has ? 'none' : ''; $('#ctFoot').style.display = has ? '' : 'none';
  const disc = D.cart.reduce((a, l) => { const p = SHOP.find(x => x.id === l.id); return a + (D.campOn && p.camp ? lp(l) * l.q * .15 : 0); }, 0);
  $('#ctDisc').style.display = disc ? '' : 'none'; $('#ctDiscV').textContent = '−' + money(disc);
  $('#ctTotal').textContent = money(cartTotal() - disc); bagCount();
  const sub = cartTotal() - disc, need = 200 - sub; $('#ctGift').style.display = has ? '' : 'none'; $('#ctGiftT').textContent = need > 0 ? `${money(need)} away from a free Holiday Dream Box` : 'Your free Holiday Dream Box is added at checkout'; $('#ctGiftB').style.width = Math.min(100, sub / 2) + '%';
  $('#ctOcu').style.display = has && D.cart.some(l => l.id === 'cloud-alignment-pillow') && !D.cart.some(l => l.id === 'marshmellow-comforter') ? '' : 'none';
  const sold = D.cart.some(l => l.so); $('#ctSold').classList.toggle('on', sold); $('#ctPrice').classList.toggle('on', !sold && D.cart.some(l => l.was) && !D.priceSeen);
  $('.ct-go').disabled = sold; $('#ctDemo').style.display = has ? '' : 'none';
}
// Cart edge cases (MEL-50, MEL-116). The stack is kept across app restarts, so stock and prices can change while it waits.
function ctState(st) {
  D.cart.forEach(l => { delete l.so; if (l.was) { l.p = l.was; delete l.was; } }); D.priceSeen = false;
  if (st && !D.cart.length) D.cart.push({ id: 'cloud-alignment-pillow', v: 'White · Regular', q: 1, p: 49.99 }, { id: 'cloudcool-cooling-sheet-set', v: 'White · Queen', q: 1, p: 82.99 });
  const l = D.cart[D.cart.length - 1];
  if (st === 'sold') l.so = true;
  if (st === 'price') { l.was = lp(l); l.p = +(l.was + 5).toFixed(2); }
  $$('#ctDemo button').forEach(b => b.classList.toggle('on', b.dataset.ct === (st || ''))); renderCart();
}
// Health access has three versions: iPhone, Android with Health Connect, and Android without it.
const HL = {
  ios: ['Connect Apple Health and mellow can read your sleep from your iPhone or watch. No watch? Your phone works too.', 'Connect Apple Health'],
  android: ['Connect Health Connect and mellow can read your sleep from your phone or watch. No watch? Your phone works too.', 'Connect Health Connect'],
  get: [null, 'Get Health Connect']
};
function setHealth(k) {
  D.hl = k; const sc = $('.scr[data-s=health]'); sc.dataset.hl = k; const t = HL[k];
  if (t[0]) $('#hlSub').textContent = t[0];
  $('#hlGo').textContent = t[1];
  $$('#hlDemo button').forEach(b => b.classList.toggle('on', b.dataset.hl === k));
}
$('#siDemo').addEventListener('click', e => { const b = e.target.closest('[data-si]'); if (!b) return; e.stopPropagation(); haptic(5); D.si = b.dataset.si; $('#siErr').hidden = true; $$('#siDemo button').forEach(x => x.classList.toggle('on', x === b)); });
$('#orDemo').addEventListener('click', e => { const b = e.target.closest('[data-or]'); if (!b) return; e.stopPropagation(); haptic(5); D.orState = b.dataset.or; orErr(null); $$('#orDemo button').forEach(x => x.classList.toggle('on', x === b)); });
$('#hlDemo').addEventListener('click', e => { const b = e.target.closest('[data-hl]'); if (b) { haptic(5); setHealth(b.dataset.hl); } });
$('#ctDemo').addEventListener('click', e => { const b = e.target.closest('[data-ct]'); if (b) { haptic(5); ctState(b.dataset.ct); } });
let lastRemoved = null, toastT = null;
function startCheckout() {
  $('#ctFail').classList.remove('on'); $('.ct-go').classList.add('busy');
  $('#ckTotal').textContent = money(cartDue()); $('#ck').classList.remove('web'); $('[data-act=ckPath]').textContent = 'Show the in-app browser version';
  setTimeout(() => { if (state === 'cart') $('#ck').classList.add('on'); }, 700);
}
function placeOrder() {
  $('#ck').classList.remove('on'); $('.ct-go').classList.remove('busy');
  D.lastOrder = { no: '#MS' + (10480 + D.cart.length * 7), lines: D.cart.map(l => ({ ...l })), total: cartDue() };
  D.cart = []; bagCount(); go('thanks');
}
function undoRemove() { if (!lastRemoved) return; D.cart.splice(lastRemoved.i, 0, lastRemoved.l); lastRemoved = null; $('#ctToast').classList.remove('on'); renderCart(); }
// Thank-you (MEL-51, MEL-53). Right after paying, the order is placed, not on its way. A payment can still be confirming (PayPal Pay Later, buy now pay later, a bank check).
function thState(st) { D.thState = st; $('#thH').textContent = st === 'pending' ? `Thanks, ${D.name}. We're confirming your payment and will email you.` : `Thanks, ${D.name}. Your order is placed.`; $$('[data-th]').forEach(b => b.classList.toggle('on', b.dataset.th === st)); }
$('.scr[data-s=thanks]').addEventListener('click', e => { const b = e.target.closest('[data-th]'); if (b) { haptic(5); thState(b.dataset.th); } });
function renderOrders() {
  const rows = [];
  if (D.lastOrder) rows.push({ d: 'Today', items: D.lastOrder.lines.map(l => SHOP.find(p => p.id === l.id).t).join(', '), tot: D.lastOrder.total, s: 'Processing', src: 'app', img: D.lastOrder.lines[0].id });
  if (D.extraOrder) rows.push({ d: 'Aug 14', items: 'Ploof Pillow', tot: 34.99, s: 'Delivered', src: '', img: 'ploof-pillow' });
  rows.push({ d: 'Nov 18', items: 'CloudCool Cooling Sheet Set', tot: 82.99, s: 'Shipped', src: '', img: 'cloudcool-cooling-sheet-set' });
  rows.push({ d: 'Oct 2', items: 'CloudAlign Pillow', tot: 49.99, s: 'Delivered', src: '', img: 'cloud-alignment-pillow' });
  rows.push({ d: 'Sep 9', items: 'Puff Pillow', tot: 44.99, s: 'Refunded', src: '', img: 'mellow-puff-pillow' });
  // Other statuses from real mellowsleep.com orders: partly shipped (~11%), cancelled (~2%), payment pending (rare), carriers that never report delivery, and orders split into parcels.
  if (D.odState === 'more') rows.splice(0, rows.length,
    { d: 'Dec 12', items: 'Puff Pillow', tot: 44.99, s: 'Payment pending', src: '', img: 'mellow-puff-pillow', k: 'pending' },
    { d: 'Dec 2', items: 'CloudAlign Pillow, MarshMellow Comforter', tot: 139.98, s: 'Partly shipped', src: '', img: 'cloud-alignment-pillow', k: 'part' },
    { d: 'Dec 1', items: 'CloudCool Cooling Sheet Set, Ploof Pillow', tot: 117.98, s: 'Shipped', src: '', img: 'cloudcool-cooling-sheet-set', k: 'parcels' },
    { d: 'Nov 28', items: 'Pebble Pillow', tot: 29.99, s: 'Shipped', src: '', img: 'pebble-pillow', k: 'notrack' },
    { d: 'Nov 12', items: 'Ploof Pillow', tot: 34.99, s: 'Cancelled', src: '', img: 'ploof-pillow', k: 'cancel' });
  D.odRows = rows; const empty = D.odState === 'empty' || D.odState === 'hidden';
  $('#odEmpty').innerHTML = empty ? (D.odState === 'hidden' ? stateHTML('bag', 'No orders yet', "You signed in with a hidden Apple email, so we can't see your mellowsleep.com orders. Add the email you bought with.", '') : stateHTML('bag', 'No orders yet', 'Your orders show up here.', 'Browse the Shop', 'shop')) : '';
  if (empty) { $('#odList').innerHTML = ''; return; }
  $('#odList').innerHTML = rows.map((r, i) => `<li class="od" data-od-i="${i}"><span class="cl-im" style="background-image:url(assets/shop/${r.img}.jpg)"></span><div class="od-t"><b>${r.items}</b><span>${r.d} · ${money(r.tot)}</span><div class="od-a"><em class="pill ${r.s.toLowerCase().replace(/ /g, '-')}">${r.s}</em>${/shipped/i.test(r.s) ? '<u>Track package</u>' : ''}<u>Get help</u></div></div></li>`).join('');
}
function shopEnter(next, prev) {
  if (next === 'shop') shopState(D.shState || '');
  $('#web').classList.remove('on');
  if (next === 'odetail') renderDetail();
  if (next === 'search' && !['search', 'product', 'reviews', 'cart'].includes(prev)) { D.srFrom = prev; $('#srIn').value = ''; runSearch(''); setTimeout(() => $('#srIn').focus(), 350); }
  if (next === 'reviews') { const p = SHOP.find(x => x.id === D.pid); fillReviews(p); $$('#rvChips button').forEach((x, i) => x.classList.toggle('on', !i)); }
  if (next === 'link' && prev !== 'link') D.lkFrom = prev === 'morders' ? 'morders' : 'orders';
  if (next === 'morders') renderMo();
  if (next === 'link' && prev !== 'link') { lkStep('email'); $('#lkEmail').value = ''; $('#lkSend').disabled = true; $('#lkIn').value = ''; lkFill(''); $('#lkMsg').textContent = ''; $('#lkCode').classList.remove('err'); }
  if (next === 'product') setTimeout(() => window.__pdSticky && window.__pdSticky(), 600);
  if (next === 'product') { if (!['product', 'cart', 'reviews'].includes(prev)) D.pdFrom = prev; if (prev !== 'reviews') showProduct(D.pid); }
  if (prev === 'cart' && next !== 'cart' && D.cart.some(l => l.was)) D.priceSeen = true;
  if (next === 'cart') { if (prev !== 'cart' && SHOPS.includes(prev) && prev !== 'thanks') D.cartFrom = prev; $('#ck').classList.remove('on'); $('.ct-go').classList.remove('busy'); $('#ctFail').classList.remove('on'); $('#ctEmail').textContent = $('#ckEmail').textContent; renderCart(); }
  if (next === 'thanks') { const o = D.lastOrder || { no: '#MS10482', lines: [{ id: SHOP[0].id, v: 'White · Regular', q: 1, p: 49.99 }] }; thState(D.thState || ''); $('#thNo').textContent = o.no; $('#thLines').innerHTML = o.lines.map(l => lineHTML(l, false)).join(''); }
  if (next === 'orders') renderOrders();
  bagCount();
}
{ const sc = $('.scr[data-s=product]'), st = () => { const b = $('.pd-add').getBoundingClientRect(), r = sc.getBoundingClientRect(); $('#pdSticky').classList.toggle('on', b.bottom < r.top + 70 || b.top > r.bottom - 90); };
  sc.addEventListener('scroll', st, { passive: true }); window.__pdSticky = st; }
$('#pdSet').addEventListener('click', e => { const b = e.target.closest('[data-cs]'); if (!b) return; haptic(6); D.pid = b.dataset.cs; showProduct(D.pid); $('.scr[data-s=product]').scrollTop = 0; setTimeout(() => window.__pdSticky && window.__pdSticky(), 300); });
$('#pdQty').addEventListener('click', e => { const b = e.target.closest('[data-pq]'); if (!b) return; haptic(5); D.pq = Math.max(1, Math.min(5, (D.pq || 1) + +b.dataset.pq)); $('#pdQn').textContent = D.pq; $$('#pdQty button')[0].disabled = D.pq <= 1; $$('#pdQty button')[1].disabled = D.pq >= 5; });
$('#shGrid').addEventListener('click', e => {
  const qa = e.target.closest('[data-qa]'); if (qa) { e.stopPropagation(); haptic(8); const p = SHOP.find(x => x.id === qa.dataset.qa), o = firstAvail(p), vv = vOf(p, o), v = o.join(' · ');
    const l = D.cart.find(x => x.id === p.id && x.v === v); if (l) l.q = Math.min(l.q + 1, 5); else D.cart.push({ id: p.id, v, q: 1, p: vv.p }); bagCount();
    qa.classList.add('added'); qa.innerHTML = 'Added' + BAG; setTimeout(() => { qa.classList.remove('added'); qa.innerHTML = 'Add to sleep stack' + BAG; }, 1600); return; } const b = e.target.closest('[data-pid]'); if (!b) return; haptic(6); D.pid = b.dataset.pid; go('product'); });
$$('.sh-hero, .sh-pick').forEach(b => b.addEventListener('click', () => { haptic(6); D.pid = b.dataset.pid; go('product'); }));
$('#shChips').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; haptic(5); D.cat = b.dataset.c; $$('#shChips button').forEach(x => x.classList.toggle('on', x === b)); shopGrid(); });
$('#pdOptW').addEventListener('click', e => { const b = e.target.closest('.pd-opts button'); if (!b) return; haptic(5); D.sel[+b.parentNode.dataset.g] = b.textContent; syncVariant(); fillBundles(SHOP.find(x => x.id === D.pid)); });
$('#pdGal').addEventListener('scroll', () => { const g = $('#pdGal'), k = Math.round(g.scrollLeft / g.clientWidth); $$('#pdDots i').forEach((d, i) => d.classList.toggle('on', i === k)); });
$('#ctLines').addEventListener('click', e => {
  const rm = e.target.closest('[data-rm]'); if (rm) { haptic(6); D.cart = D.cart.filter(l => !(l.id === rm.dataset.rm && l.v === rm.dataset.v)); $$('#ctDemo button').forEach(x => x.classList.toggle('on', !x.dataset.ct)); renderCart(); return; }
  const b = e.target.closest('[data-q]'); if (!b) return; haptic(6);
  const q = b.closest('.qs'), i = D.cart.findIndex(l => l.id === q.dataset.id && l.v === q.dataset.v), l = D.cart[i];
  l.q += +b.dataset.q;
  if (l.q < 1) { lastRemoved = { i, l: { ...l, q: 1 } }; D.cart.splice(i, 1); $('#ctToastT').textContent = `Removed ${SHOP.find(p => p.id === l.id).t}`; $('#ctToast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('#ctToast').classList.remove('on'), 4000); }
  renderCart();
});
// Shared states (MEL-47): loading, empty, error, offline. Copy from the design system's copy patterns.
const ICON = {
  bag: '<path d="M5.5 8h13l1 12h-15l1-12Z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18Z"/><path d="m4 4 16 16"/>',
  wifi: '<path d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/><path d="m3 3 18 18"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>'
};
function stateHTML(ic, t, line, btn, go) {
  return `<div class="st"><span class="st-ic"><svg viewBox="0 0 24 24">${ICON[ic]}</svg></span><b>${t}</b><span>${line}</span>${btn ? `<button class="ct-shop" ${go ? `data-go="${go}"` : 'data-act="shRetry"'}>${btn}</button>` : ''}</div>`;
}
function shopState(st) {
  D.shState = st; $$('#shDemo button').forEach(b => b.classList.toggle('on', b.dataset.st === st));
  D.campOn = st === 'campaign'; $('.sh-camp').style.display = D.campOn ? '' : 'none'; if (st === 'campaign') st = '';
  const grid = $('#shGrid'), box = $('#shState');
  $('.scr[data-s=shop]').dataset.st = st || '';
  if (st === 'loading') { grid.innerHTML = Array.from({ length: 4 }, () => '<div class="pc sk"><span class="pc-im"></span><i></i><i class="w"></i><i class="s"></i></div>').join(''); box.innerHTML = ''; return; }
  if (st === 'empty') { grid.innerHTML = ''; box.innerHTML = stateHTML('search', 'Nothing in Sleep aids yet', 'Try another category. New things show up here first.', ''); return; }
  if (st === 'error') { grid.innerHTML = ''; box.innerHTML = stateHTML('cloud', "The Shop didn't load", 'Try again in a moment. Your sleep stack is saved.', 'Try again'); return; }
  if (st === 'offline') { grid.innerHTML = ''; box.innerHTML = stateHTML('wifi', "You're offline", 'The Shop needs a connection.', 'Try again'); return; }
  box.innerHTML = ''; shopGrid();
}
$('#shDemo').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (!b) return; haptic(5); shopState(b.dataset.st); });
// Returns, refunds, tracking and support stay on the Shopify store. The app opens them in the in-app browser with the order filled in where the page allows it.
const WEB = {
  return: ['returns.mellowsleep.com', o => `<h3>Returns Center</h3><div class="wf"><span>Order number</span><b>${o.no}</b></div><div class="wf"><span>Email</span><b>maya.r@icloud.com</b></div><p class="fine">Verify by postal code or phone number</p><button class="ck-pay">Find your order</button><p class="fine">The app fills in the order number and email if the returns portal accepts them in the link. Engineering to check.</p>`],
  track: ['tracking.mellowsleep.com', o => `<h3>Track your order</h3><div class="wf"><span>Order</span><b>${o.no}</b></div><p class="fine">Opens mellow's tracking page for this order.</p>`],
  support: ['mellowsleep.com/pages/support', o => `<h3>Contact us</h3><p class="fine">mellow's support page, with order ${o.no} in the message.</p>`],
  warranty: ['mellowsleep.com/pages/mellow-lifetime-warranty', o => `<h3>Lifetime warranty</h3><p class="fine">mellow's warranty page.</p>`],
  policy: ['mellowsleep.com/pages/mellow-return-policy', o => `<h3>Return policy</h3><p class="fine">mellow's return policy page.</p>`]
};
stage.addEventListener('click', e => {
  const b = e.target.closest('[data-web]'); if (!b) return; haptic(6); const k = b.dataset.web, o = { no: state === 'odetail' ? $('#odH').textContent.replace('Order ', '') : 'your order number' };
  $('#webUrl').textContent = WEB[k][0]; $('#webBody').innerHTML = WEB[k][1](o); $('#web').classList.add('on');
});
$('.scr[data-s=orders]').addEventListener('click', e => {
  const b = e.target.closest('[data-od]'); if (b) { haptic(5); D.odState = b.dataset.od; $$('[data-od]').forEach(x => x.classList.toggle('on', x === b)); renderOrders(); return; }
  const r = e.target.closest('[data-od-i]'); if (r) { haptic(6); D.odI = +r.dataset.odI; go('odetail'); }
});
// Order detail (MEL-54, MEL-75)
function renderDetail() {
  const r = (D.odRows || [])[D.odI ?? 0] || { d: 'Nov 18', items: 'CloudCool Cooling Sheet Set', tot: 82.99, s: 'Shipped', src: '', img: 'cloudcool-cooling-sheet-set' };
  const no = r.src === 'app' && D.lastOrder ? D.lastOrder.no : { part: '#MS10544', parcels: '#MS10531', notrack: '#MS10497', pending: '#MS10602', cancel: '#MS10426' }[r.k] || (r.d === 'Oct 2' ? '#MS10211' : r.d === 'Sep 9' ? '#MS10102' : '#MS10388');
  $('#odH').textContent = `Order ${no}`; $('#odSub').textContent = `Ordered ${r.d}`;
  // Parcels per order (Shopify fulfillments). Only FedEx, UPS, USPS and OnTrac report delivery and an expected date.
  const PARCELS = {
    part: [['FedEx', 'Delivered Dec 5', 'CloudAlign Pillow'], ['', 'Not shipped yet', 'MarshMellow Comforter']],
    parcels: [['FedEx', 'Delivered Dec 4', 'CloudCool Cooling Sheet Set'], ['Amazon Logistics', 'Shipped Dec 3', 'Ploof Pillow']]
  }[r.k] || [];
  const noTrack = r.k === 'notrack';
  const ship = r.k === 'part' ? '1 of 2 parcels · Dec 3' : r.k === 'parcels' ? 'Dec 2 · 2 parcels' : noTrack ? 'Nov 30 · Amazon Logistics' : r.s === 'Processing' || r.s === 'Payment pending' ? 'Not yet' : (r.d === 'Today' ? '' : r.d === 'Oct 2' ? 'Oct 3 · UPS' : 'Nov 19 · UPS');
  const dlv = r.s === 'Delivered' ? 'Oct 6' : noTrack ? 'Check with the carrier' : r.k === 'parcels' ? '1 of 2 parcels delivered' : r.k === 'part' || r.d === 'Today' || r.s === 'Payment pending' ? 'Date shows when it ships' : 'Expected Nov 22';
  const steps = [['Ordered', r.s === 'Payment pending' ? 'Dec 12 · Confirming payment' : r.d], ['Shipped', ship], ['Delivered', dlv]];
  const done = { Processing: 1, 'Payment pending': 1, 'Partly shipped': 2, Shipped: 2, Delivered: 3, Refunded: 3 }[r.s];
  const can = r.s === 'Cancelled';
  $('#odTrack').style.display = can ? 'none' : '';
  $('#odTrack').innerHTML = steps.map((x, i) => `<li class="${i < done ? 'done' : ''}"><b>${x[0]}</b><span>${x[1]}</span></li>`).join('');
  $('#odCancel').style.display = can ? '' : 'none'; $('#odCancelT').textContent = 'Cancelled Nov 12. You weren\'t charged.';
  $('#odTrackB').style.display = /shipped/i.test(r.s) && !PARCELS.length ? '' : 'none';
  $('#odParcels').innerHTML = PARCELS.map((p, i) => `<li><div><b>Parcel ${i + 1}${p[0] ? ' · ' + p[0] : ''}</b><span>${p[2]}</span></div><em>${p[1]}</em>${p[0] ? '<u data-web="track">Track</u>' : ''}</li>`).join('');
  $('#odRefund').style.display = r.s === 'Refunded' ? '' : 'none';
  $('.help').style.display = r.s === 'Refunded' ? 'none' : '';
  const MULTI = { part: [['cloud-alignment-pillow', 'White · Regular', 49.99], ['marshmellow-comforter', 'White · Full/Queen', 89.99]], parcels: [['cloudcool-cooling-sheet-set', 'White · Queen', 82.99], ['ploof-pillow', 'White · Standard', 34.99]] }[r.k];
  const lines = r.src === 'app' && D.lastOrder ? D.lastOrder.lines : MULTI ? MULTI.map(m => ({ id: m[0], v: m[1], q: 1, p: m[2] })) : [{ id: r.img, v: r.img.includes('sheet') ? 'White · Twin XL' : 'White · Regular', q: 1, p: r.tot }];
  $('#odLines').innerHTML = lines.map(l => lineHTML(l, false)).join('');
  const tax = can ? 0 : r.tot * .0825; $('#odSubT').textContent = money(r.tot); $('#odTax').textContent = money(tax); $('#odTot').textContent = money(r.tot + tax);
}
// Settings → mellow orders (MEL-21, MEL-22): the emails whose orders show in Your orders.
function renderMo() {
  if (!D.moEmails) D.moEmails = ['maya.reyes@gmail.com'];
  if (D.extraOrder && D.lkAdded && !D.moEmails.includes(D.lkAdded)) D.moEmails.push(D.lkAdded);
  $('#moList').innerHTML = `<button class="mo-r"><span><b>maya.r@icloud.com</b><small>Signed-in email</small></span></button>` + D.moEmails.map(m => `<button class="mo-r"><span><b>${m}</b><small>Added with a code</small></span><em class="mo-rm" data-mo-rm="${m}">Remove</em></button>`).join('') + '<button data-go="link">Add another email<em>›</em></button>';
}
$('#moList').addEventListener('click', e => { const b = e.target.closest('[data-mo-rm]'); if (!b) return; e.stopPropagation(); haptic(6); D.moEmails = D.moEmails.filter(m => m !== b.dataset.moRm); renderMo(); });
// Order linking with a one-time code (MEL-21, MEL-26). Codes are a demo: 481902 right, 000000 expired, 222222 no orders, 999999 too many tries, 333333 linked to another account.
let lkT = null;
function lkStep(s) { $$('.lk-step').forEach(x => x.classList.toggle('on', x.dataset.step === s)); D.lk = s; }
function lkTimer() {
  clearInterval(lkT); let n = 30; const b = $('#lkResend'); b.disabled = true; b.textContent = 'Resend code in 0:30';
  lkT = setInterval(() => { n--; if (n <= 0) { clearInterval(lkT); b.disabled = false; b.textContent = 'Resend code'; return; } b.textContent = `Resend code in 0:${String(n).padStart(2, '0')}`; }, 1000);
}
function lkFill(v) { $$('#lkCode i').forEach((c, i) => { c.textContent = v[i] || ''; c.classList.toggle('act', i === v.length); }); }
function lkCheck(v) {
  lkFill(v); const box = $('#lkCode'), msg = $('#lkMsg'); box.classList.remove('err'); msg.className = 'lk-msg';
  if (v.length < 6) { msg.textContent = ''; return; }
  msg.innerHTML = '<span class="spin"></span>'; msg.classList.add('busy');
  setTimeout(() => {
    msg.classList.remove('busy');
    $('#lkHelp').style.display = 'none'; $('#lkDoneGo').style.display = '';
    if (v === '333333') {
      $('#lkDoneH').textContent = 'This email is already linked to another mellow account';
      $('#lkDoneS').textContent = "If that's not right, contact us.";
      $('#lkFound').innerHTML = ''; $('.lk-step[data-step=done] .th-mark').style.display = 'none';
      $('#lkHelp').style.display = ''; $('#lkDoneGo').style.display = 'none'; lkStep('done'); return;
    }
    if (v === '481902' || v === '222222') {
      const found = v === '481902'; const em = $('#lkTo').textContent;
      $('#lkDoneH').textContent = found ? 'We found 1 order' : 'No orders on that email';
      $('#lkDoneS').textContent = found ? `On ${em}. It's in Your orders now, with its care tips.` : `${em} is confirmed, but it has no mellow orders. If you bought on Amazon or TikTok Shop, we can't find those yet.`;
      $('#lkFound').innerHTML = found ? lineHTML({ id: 'ploof-pillow', v: 'White · Standard · Ordered Aug 14', q: 1, p: 34.99 }, false) : '';
      $('.lk-step[data-step=done] .th-mark').style.display = found ? '' : 'none';
      if (found) { D.extraOrder = true; D.lkAdded = em; } lkStep('done'); return;
    }
    box.classList.add('err'); msg.classList.add('err');
    if (v === '999999') { msg.textContent = 'Too many tries. Try again in 15 minutes.'; clearInterval(lkT); $('#lkResend').disabled = true; $('#lkResend').textContent = 'Resend code'; }
    else if (v === '000000') { msg.textContent = "That code has expired. We'll send a new one."; $('#lkResend').disabled = false; $('#lkResend').textContent = 'Send new code'; clearInterval(lkT); }
    else msg.textContent = "That code doesn't match. Check the latest email from mellow.";
  }, 700);
}
$('#lkEmail').addEventListener('input', e => { const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.target.value.trim()); $('#lkSend').disabled = !ok; $('#lkEmailErr').classList.remove('on'); });
$('#lkIn').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); lkCheck(e.target.value); });
$('#lkCode').addEventListener('click', () => $('#lkIn').focus());

// Reviews (MEL-48): real Loox data from mellowsleep.com, fetched 13 Dec 2026. Star counts and the 6 most recent reviews.
const REVIEWS = {"cloud-alignment-pillow":{"dist":{"5":48671,"4":3765,"3":63,"2":66,"1":145},"revs":[{"n":"Stephanie K.","t":"I just purchased another! This is such an amazing pillow."},{"n":"Emma C.","t":"It stays cool all night and gives great support for the neck. Super comfortable and just the right height for me. I loved it so much I got another one for my mom!"},{"n":"Jessica L.","t":"Absolutely love it! It’s big, super soft, and honestly way better than the cervical pillow I was originally planning to get. It still supports my neck, but feels much gentler and looks so much nicer too. Total upgrade!"},{"n":"Emily P.","t":"I love this! I use it all around my home. I sleep on it, and sometimes I even use it as a back cushion on sofa. Just love it!"},{"n":"Brooke S.","t":"Honestly this is better than I expected. I kept seeing all the videos everyone saying they love it so I had to try it. I’ve purchased 4 in total and can’t wait to gift them this year! If you haven’t tried the comforter I highly recommend that as well."},{"n":"Chloe N.","t":"When I say I’ve bought so many pillows, this is what I mean….. And this cloud pillow turned out to be the best, yet it’s the cheapest of them all, I didn’t even believe it when I placed the order, but after a few nights’ sleep, it’s just perfect. I’d recommend it to anyone I know."}]},"marshmellow-comforter":{"dist":{"5":14427,"4":1053,"3":17,"2":14,"1":30},"revs":[{"n":"Carissa U.","t":"Super soft and comfy!!! Just as expected. I'm having trouble keeping my kids out of my bed though lol!"},{"n":"Zainab E.","t":"I love this comforter, and I’m so glad I decided to get it. It is super comfortable and soft. If your afraid that it will be too hot, don’t be. I never got overheated under the comforter, it’s super cooling and so cozy. I’m so happy with my purchase. My family members love it, they decided to get their own."},{"n":"Chris G.","t":"Fluffiest blanket EVER!!!!"},{"n":"Kara K.","t":"A little piece of heaven, minus the commitment of dying!!! If you’ve ever wondered what it feels like to sleep wrapped in a cloud, this comforter is for you. It’s ridiculously soft, fluffy, and quite possibly the best decision I’ve made as an adult. My only complaint is that I now have an unhealthy attachment to my bed"},{"n":"Skylar R.","t":"10/10"},{"n":"Imani L.","t":"Everyone Loves It, Including The Cats! It’s So Fluffy!!"}]},"mellow-puff-pillow":{"dist":{"5":6002,"4":566,"3":14,"2":13,"1":22},"revs":[{"n":"Carla S.","t":"I do love the pillow but my cat stole it. She loves it to"},{"n":"Maria S.","t":"Amazing pillows definitely I’m going to buy for all the rooms in my house"},{"n":"Carla Z.","t":"I absolutely love this pillow. I normally buy the down alternative pillows because they tend to be softer and not too thick and low profile that doesn't hurt my neck. This one is perfect. It's really soft with the Puff on the top layer but still has support underneath. I definitely recommend this pillow!! I haven't wok"},{"n":"Trudy G.","t":"Best night sleep I've had in years. Love my pillow with silk pillowcase. My head just melts and sleeps soundly keeps head cool since I'm in my hot sweat time of life Thank you Mellow"},{"n":"Diane M.","t":"My experience was wonderful. Your customer service support was excellent. My comforter, pillows and pillow cases are so soft. In my mind it’s exactly how a cloud would feel."},{"n":"Wesley","t":"I love this pillow so much, it’s so soft and the cooling ability is so perfect"}]},"cloud-cold-comforter-white":{"dist":{"5":3213,"4":225,"1":11},"revs":[{"n":"Vicky P.","t":"I’m in love! I can’t sleep without it now Thank you!"},{"n":"Pam B.","t":"I took it on vacation with us lol my husband thought I was crazy but I love it!"},{"n":"Meagan G.","t":"It is such good quality I would have paid $200+ for this!"},{"n":"Haley P.","t":"My partner used to sweat in his sleep no matter how cool we kept the room, this blanket has almost completely stopped it. 10/10 might get another one in a different color too"},{"n":"Michelle P.","t":"Love the cooling comforter, regular comforter and the pillows!!! I bought two more blankets for my sons!"},{"n":"Valerie K.","t":"Get it you won’t regret!!"}]},"cloudcool-cooling-sheet-set":{"dist":{"5":768,"4":51},"revs":[{"n":"Zainab E.","t":"I love these sheets, I never feel overheated under my covers and keeps me feeling cool and comfortable all night."},{"n":"Dann C.","t":"This comforter is seriously the softest and lightest weight of any I have ever owned! We are obsessed! We love it so much that we are getting 2 more for our kids. Everyone that feels it asks for the info to get one too!"},{"n":"Carlos R.","t":"LOVE THE SHEETS! I do wish we could do 1 review for our whole order if we bundle purchase. I almost reviewed the shipping protect. 🤣 I'm not sure why that purchase is a part of the review process. Yet, I love the baby pink set, and the sheets! I mean the price and quality can't be beat! I do hope they'll fix the slidin"},{"n":"Ramona D.","t":"I love the sheets! And they really do stay cool. I sleep hot and these are the best. I would kick my old sheets off during the night because I would feel so Uncomfortable. I don’t do that with these. I’m Ordering another set for my guest bedroom. Thank you!"},{"n":"Allean P.","t":"I absolutely love ❤️ our comforter and pillow. Although, I would love for the pillowcase to actually fit the pillow. Also, less slippery on the top sheet, it causes my comforter to slide. The IS COMFORTER SUPER! WE SLEEP 💤 LIKE THERE IS A TOP CLOUD ⛅️ ON US! Great fabric and softness! Thank you very much for our smooth"},{"n":"Wayne M.","t":"We love our sheets, comforter and pillows. The only reason I gave 4 stars instead of 5 is because they are REALLY slippery. Which I put up with because we really like them."}]},"ploof-pillow":{"dist":{"5":3062,"4":334,"1":10},"revs":[{"n":"Bridget C.","t":"Just love the Cush!"},{"n":"Kerry R.","t":"Very happy! Also got the cooling pillow cases, and together they make very comfortable pillows! Not very firm, but keep their shape enough, and very soft!"},{"n":"Stanley J.","t":"These pillows are the best!"},{"n":"Jane R.","t":"In all my 73 years these are the best pillows I’ve ever slept on. I haven’t woken up with a sore neck since I got them!"},{"n":"Vin &amp;.","t":"I just unboxed this one and haven’t had a chance to try it out. I will do an update after tonight. I hope they are better than the cloud pillow."},{"n":"Elizabeth A.","t":"Glad I got two instead of one of these pillows! Huge life savers!"}]},"pebble-pillow":{"dist":{"5":401,"4":42},"revs":[{"n":"Susanne M.","t":"I spilt something in my pillow but it didn’t come out in the washer! I’m very upset it was just a drink of juice. It should’ve come out, nooe"},{"n":"Elysse H.","t":"Love super soft and comfortable, everyone’s getting one for Christmas"},{"n":"Kelli M.","t":"Perfect pillow, nice an soft."},{"n":"Danielle W.","t":"Even my puppy loves it! We actually fight over it every night, it’s funny😉"},{"n":"Sherie P.","t":"Softest, squishiest, best hug pillow ever. Will definitely be ordering more for gifts :-)"},{"n":"Holly B.","t":"We love our Pebble Pillows!"}]},"adjustable-weighted-eye-mask":{"dist":{"5":86,"4":22},"revs":[{"n":"Gretchen M.","t":"Best sleep ever!"},{"n":"Michele M.","t":"Love my mask, wear it every night. I got the wrap around adjustable mask. Comfortable and soft. One side is cooling silky soft and the other side is warm and fuzzy soft . Don’t feel complete now without it on. Definitely a keeper."},{"n":"Angela S.","t":"I absolutely love this weighted sleep mask, as it has two sides for comfort: one for cooling, one for heating. Because I'm a hot sleeper, I need the cooling side. I love the weighted feel around my eyes - very comfortable and soothing! I sleep better with it."},{"n":"Susan A.","t":"Absolutely love my bedding and eye mask! Will definitely order in the future!"},{"n":"Noel L.","t":"You guys were so close!! Nearly all of my suggestions for improvement to the originals mask (secured sections for the beads, adjustable self-adhering fabric strap, and more colors) were done, but sadly the only thing that’s making me return the adjustable one is that the bead sections now extend to go over the ears? It"},{"n":"Linda N.","t":"ok"}]}};
function distHTML(d) {
  const tot = [1, 2, 3, 4, 5].reduce((a, s) => a + (d[s] || 0), 0) || 1;
  return [5, 4, 3, 2, 1].map(s => `<div class="rd"><span>${s}</span><i><b style="width:${Math.max((d[s] || 0) / tot * 100, (d[s] ? 1 : 0)).toFixed(1)}%"></b></i><em>${(d[s] || 0).toLocaleString('en-US')}</em></div>`).join('');
}
const revHTML = r => `<li class="rv-i"><b>${r.n}</b><p>${r.t}</p></li>`;
function fillReviews(p) {
  const R = REVIEWS[p.id] || { dist: {}, revs: [] };
  ['', '2'].forEach(k => { $('#rvAvg' + k).textContent = p.r; $('#rvN' + k).textContent = `${p.n} reviews`; $('#rvDist' + k).innerHTML = distHTML(R.dist); });
  $('#rvList').innerHTML = R.revs.slice(0, 3).map(revHTML).join('');
  $('#rvList2').innerHTML = R.revs.map(revHTML).join(''); $('#rvSub').textContent = p.t;
}
// Search (MEL-48): by name or need. Needs come from each product's own description on mellowsleep.com.
const NEEDS = { 'cloud-alignment-pillow': 'pillow neck side sleeper back sleeper stomach sleeper support ergonomic', 'marshmellow-comforter': 'comforter soft fluffy bed blanket', 'mellow-puff-pillow': 'pillow soft cooling cool', 'cloud-cold-comforter-white': 'comforter cooling cool hot sleeper bed blanket', 'cloudcool-cooling-sheet-set': 'sheets cooling cool bed', 'ploof-pillow': 'pillow soft fluffy', 'pebble-pillow': 'pillow reading lounging travel soft', 'adjustable-weighted-eye-mask': 'eye mask sleep aid light' };
D.recent = ['cooling', 'CloudAlign'];
let srT = null;
function runSearch(q) {
  q = q.trim(); const has = q.length > 0;
  $('#srIdle').style.display = has ? 'none' : ''; $('.sr-x').style.visibility = has ? '' : 'hidden';
  if (!has) { $('#srList').innerHTML = ''; $('#srCount').textContent = ''; $('#srEmpty').innerHTML = ''; $('#srRecent').innerHTML = D.recent.map(r => `<button data-q="${r}">${r}</button>`).join(''); return; }
  const words = q.toLowerCase().split(/\s+/);
  const hits = SHOP.filter(p => { const hay = (p.t + ' ' + (NEEDS[p.id] || '')).toLowerCase(); return words.every(w => hay.includes(w)); });
  $('#srCount').textContent = hits.length ? `${hits.length} ${hits.length === 1 ? 'product' : 'products'}` : '';
  $('#srList').innerHTML = hits.map(p => `<li><button class="sr-row" data-pid="${p.id}"><span class="cl-im" style="background-image:url(${pim(p)})"></span><span class="sr-t"><b>${p.t}</b><span><i>★</i>${p.r} (${p.n}) · ${p.from ? 'From ' : ''}${money(p.p)}</span></span><em aria-hidden="true">›</em></button></li>`).join('');
  $('#srEmpty').innerHTML = hits.length ? '' : stateHTML('search', `Nothing matches '${q}'`, 'Try another word, like cooling or pillow.', 'Browse all products', 'shop');
}
$('#srIn').addEventListener('input', e => { clearTimeout(srT); srT = setTimeout(() => runSearch(e.target.value), 300); });
$('.scr[data-s=search]').addEventListener('click', e => {
  const c = e.target.closest('[data-q]'); if (c) { haptic(5); $('#srIn').value = c.dataset.q; runSearch(c.dataset.q); return; }
  const r = e.target.closest('[data-pid]'); if (r) { haptic(6); const q = $('#srIn').value.trim(); if (q && !D.recent.includes(q)) D.recent = [q, ...D.recent].slice(0, 4); D.pid = r.dataset.pid; go('product'); }
});
$('#rvChips').addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (!b) return; haptic(5); $$('#rvChips button').forEach(x => x.classList.toggle('on', x === b));
  const R = REVIEWS[D.pid] || { revs: [] }; const f = b.dataset.f;
  $('#rvList2').innerHTML = f === 'all' || f === '5' ? R.revs.map(revHTML).join('') : stateHTML('search', f === 'photo' ? 'Photos load from Loox' : 'Lower ratings load from Loox', 'This prototype holds the 6 most recent reviews only.', '');
});

// Kaching bundles, exactly as rendered on mellowsleep.com product pages (13 Dec 2026): order, pre-selected card, badges, savings, prices and add-ons.
const KACHING = {"cloud-alignment-pillow":{"guide":"Size Guide: Under 5'7 Tall = Regular · Above 5'7 Tall = High","sel":0,"bars":[{"t":"2 Pillow Bundle","b":"MOST POPULAR","s":"You save $110.01 (55% off)","p":89.99,"w":200.0,"q":2,"a":{"t":"+2 Cooling Pillowcases at $19.99!","p":19.99,"w":39.98,"on":true}},{"t":"Family Bundle 4 Pillows","b":"BEST VALUE","s":"You save $248.01 (62% off)","p":151.99,"w":400.0,"q":4,"a":{"t":"+4 Cooling Pillowcases For Only $29.99!","p":29.99,"w":79.96,"on":true}},{"t":"1 Pillow","b":"","s":"You save $50.01 (50% off)","p":49.99,"w":100.0,"q":1,"a":{"t":"+1 Cooling Pillowcase (Protect & Cool)","p":9.99,"w":19.99,"on":true}}]},"marshmellow-comforter":{"sel":1,"bars":[{"t":"1 MarshMellow Comforter","b":"","s":"You save $110.01 (55% off)","p":89.99,"w":200.0,"q":1,"a":{"t":"+2 CloudAlign™ Pillow","p":69.99,"w":200.0,"on":true}},{"t":"2 MarshMellow Comforters","b":"BEST VALUE","s":"You save $256.01 (64% off)","p":143.99,"w":400.0,"q":2,"a":{"t":"+4 CloudAlign™ Pillows","p":149.99,"w":400.0,"on":true}},{"t":"Comforter + Sheet Set","b":"MOST POPULAR","s":"You save $157.01 (51% off)","p":149.98,"w":306.99,"q":1,"a":{"t":"+2 CloudAlign™ Pillows","p":79.99,"w":200.0,"on":true}}]},"mellow-puff-pillow":{"sel":0,"bars":[{"t":"1 Pillow","b":"","s":"You save $25.00 (36% off)","p":44.99,"w":69.99,"q":1,"a":{"t":"+2 Cooling Pillowcases","p":9.99,"w":54.99,"on":true}},{"t":"2 Puff Pillows","b":"MOST POPULAR","s":"You save $59.99 (43% off)","p":79.99,"w":139.98,"q":2,"a":{"t":"+2 Cooling Pillowcases (Protect & Cool)","p":9.99,"w":54.99,"on":true}},{"t":"4 Pillows","b":"BEST VALUE","s":"You save $149.97 (54% off)","p":129.99,"w":279.96,"q":4,"a":{"t":"+4 Cooling Pillowcases (Protect & Cool)","p":19.99,"w":109.98,"on":true}}]},"cloud-cold-comforter-white":{"sel":2,"bars":[{"t":"1 Comforter","b":"","s":"You save $75.00 (63% off)","p":44.99,"w":119.99,"q":1,"a":null},{"t":"Holiday Guest Room · Twin","b":"","s":"You save $139.98 (67% off)","p":69.99,"w":209.97,"q":1,"a":null},{"t":"Holiday Guest Room · Full/Queen","b":"MOST POPULAR","s":"You save $144.98 (64% off)","p":79.99,"w":224.97,"q":1,"a":null,"inc":"CloudCool Cooling Comforter + 2 Waterproof & Stain-Resistant Hotel Pillows"},{"t":"Holiday Guest Room · King","b":"","s":"You save $164.98 (65% off)","p":89.99,"w":254.97,"q":1,"a":null}]},"cloudcool-cooling-sheet-set":{"sel":1,"bars":[{"t":"Just the Sheet Set","b":"","s":"You save $24.00 (22% off)","p":82.99,"w":106.99,"q":1,"a":{"t":"+2x Cooling Pillowcases $19.99","p":19.99,"w":109.98,"on":true}},{"t":"Cooling Sheet + Duvet Set","b":"MOST POPULAR","s":"You save $41.99 (22% off)","p":144.99,"w":186.98,"q":1,"a":{"t":"+2 Cooling Pillowcases $19.99","p":19.99,"w":109.98,"on":true}},{"t":"2 Sheet Sets","b":"BEST VALUE","s":"You save $64.58 (30% off)","p":149.4,"w":213.98,"q":2,"a":{"t":"+2 Cooling Pillowcases $19.99","p":19.99,"w":109.98,"on":true}}]},"ploof-pillow":{"sel":1,"bars":[{"t":"1 Pillow","b":"","s":"You save $25.00 (42% off)","p":34.99,"w":59.99,"q":1,"a":{"t":"+2 Cooling Pillowcases","p":9.99,"w":54.99,"on":true}},{"t":"2 Ploof Pillows","b":"MOST POPULAR","s":"You save $54.99 (46% off)","p":64.99,"w":119.98,"q":2,"a":{"t":"+2 Cooling Pillowcases (Protect & Cool)","p":9.99,"w":54.99,"on":true}},{"t":"4 Pillows","b":"BEST VALUE","s":"You save $139.97 (58% off)","p":99.99,"w":239.96,"q":4,"a":{"t":"+4 Cooling Pillowcases (Protect & Cool)","p":19.99,"w":109.98,"on":true}}]},"pebble-pillow":{"sel":1,"bars":[{"t":"1 Pebble Pillow","b":"","s":"You save $25.00 (36% off)","p":44.99,"w":69.99,"q":1,"a":{"t":"Add 1 Cloud Throw Blanket","p":34.99,"w":89.99,"on":true}},{"t":"2 Pebble Pillows","b":"MOST POPULAR","s":"You save $59.99 (43% off)","p":79.99,"w":139.98,"q":2,"a":{"t":"Add 1 Cloud Throw Blanket","p":34.99,"w":89.99,"on":false}},{"t":"4 Pebble Pillows","b":"BEST VALUE","s":"You save $144.97 (52% off)","p":134.99,"w":279.96,"q":4,"a":{"t":"Add 2 Cloud Throw Blankets","p":69.98,"w":179.98,"on":true}}]},"adjustable-weighted-eye-mask":{"sel":1,"bars":[{"t":"1 Mask","b":"","s":"You save $40.00 (67% off)","p":19.99,"w":59.99,"q":1,"a":null},{"t":"2 Masks","b":"MOST POPULAR","s":"You save $89.99 (75% off)","p":29.99,"w":119.98,"q":2,"a":null}]}};
// Kaching deal rules from each product page (20 Dec 2026). amt = dollars off each unit, pct = percent off,
// xp/xw = the second product in a bundle at its fixed price, fix = a set price that does not change with options.
const KRULE = {
  'cloud-alignment-pillow': [{ q: 2, dt: 'amt', dv: 5 }, { q: 4, dt: 'pct', dv: 24 }, { q: 1 }],
  'marshmellow-comforter': [{ q: 1 }, { q: 2, dt: 'pct', dv: 20 }, { q: 1, xp: 59.99, xw: 106.99 }],
  'mellow-puff-pillow': [{ q: 1 }, { q: 2, dt: 'amt', dv: 5 }, { q: 4, dt: 'amt', dv: 12.5 }],
  'cloud-cold-comforter-white': [{ q: 1 }, { fix: 1 }, { fix: 1 }, { fix: 1 }],
  'cloudcool-cooling-sheet-set': [{ q: 1 }, { fix: 1 }, { q: 2, dt: 'pct', dv: 10 }],
  'ploof-pillow': [{ q: 1 }, { q: 2, dt: 'amt', dv: 2.5 }, { q: 4, dt: 'amt', dv: 10 }],
  'pebble-pillow': [{ q: 1 }, { q: 2, dt: 'amt', dv: 5 }, { q: 4, dt: 'amt', dv: 11.3 }],
  'adjustable-weighted-eye-mask': [{ q: 1 }, { fix: 1 }]
};
// Add-on photos where the app has one; other add-ons keep the product's photo.
const ADD_IM = { 'marshmellow-comforter': 'assets/shop/cloud-alignment-pillow.jpg', 'pebble-pillow': 'assets/shop/x-cloud-throw-blanket.jpg' };
// The store rounds a deal up to the next .99 (170.21 → 170.99).
const r99 = x => Math.ceil(x - .99 - 1e-9) + .99;
const unitP = (r, v) => r.dt === 'amt' ? v.p - r.dv : r.dt === 'pct' ? v.p * (1 - r.dv / 100) : v.p;
// Price of deal bar i for these units (one option list per unit). Defaults to the chosen options for every unit.
function barPrice(p, i, units) {
  const b = KACHING[p.id].bars[i], r = (KRULE[p.id] || [])[i];
  if (!r || r.fix) return { p: b.p, w: b.w };
  const us = units && units.length === r.q ? units : Array.from({ length: r.q }, () => D.sel), vs = us.map(o => vOf(p, o));
  const raw = vs.reduce((a, v) => a + unitP(r, v), 0) + (r.xp || 0);
  // Round to .99 only where the store does for this deal: check the rule against the stored lowest price.
  const lo = p.vars.reduce((a, v) => v.p < a.p ? v : a), rounds = r.dt && Math.abs(r99(r.q * unitP(r, lo) + (r.xp || 0)) - b.p) < .005;
  return { p: Math.round((rounds ? r99(raw) : raw) * 100) / 100, w: Math.round((vs.reduce((a, v) => a + v.w, 0) + (r.xw || 0)) * 100) / 100 };
}
const saveTxt = (x, b) => x.w > x.p ? `You save ${money(x.w - x.p)} (${Math.round((x.w - x.p) / x.w * 100)}% off)` : b.s;
// Each unit in a multi-pack has its own colour and size, like the website. A new main option or deal resets them.
function ensureUnits(p, q) {
  const key = `${p.id}|${D.kb}|${D.sel.join()}`;
  if (D.unitKey !== key || !D.units || D.units.length !== q) { D.unitKey = key; D.units = Array.from({ length: q }, () => D.sel.slice()); }
}
const unitsLabel = us => us.every(u => u.join() === us[0].join()) ? us[0].join(' · ') : us.map(u => u.join(' · ')).join(', ');
function fillBundles(p) {
  const K = KACHING[p.id]; $('#pdKb').style.display = K ? '' : 'none'; if (!K) return;
  if (D.kb == null || !K.bars[D.kb]) D.kb = K.sel;
  $('#kbGuide').textContent = (K.guide || '').replace(' · ', '\n'); $('#kbGuide').style.display = K.guide ? '' : 'none';
  D.kbAdd = D.kbAdd || {};
  const rq = ((KRULE[p.id] || [])[D.kb] || {}).q || 0; ensureUnits(p, rq);
  $('#kbList').innerHTML = K.bars.map((b, i) => {
    const on = i === D.kb, add = b.a, chk = D.kbAdd[p.id + i] ?? (add && add.on), x = barPrice(p, i, on ? D.units : null);
    const units = on && rq > 1 && p.opts.length ? `<div class="kb-u"><span>${p.opts.map(g => g.n === 'Colour' ? 'Color' : g.n === 'Loft' ? 'Size' : g.n).join(', ')}</span>${D.units.map((u, k) => `<div class="kb-ur"><em>#${k + 1}</em>${p.opts.map((g, gi) => `<select class="kb-sel" data-u="${k}" data-g="${gi}" aria-label="${g.n} for item ${k + 1}">${g.v.map(val => { const o = u.slice(); o[gi] = val; const ok = vOf(p, o).a; return `<option${val === u[gi] ? ' selected' : ''}${ok ? '' : ' disabled'}>${val}${ok ? '' : ' (sold out)'}</option>`; }).join('')}</select>`).join('')}</div>`).join('')}</div>` : '';
    return `<div class="kb-c${on ? ' on' : ''}" data-kb="${i}" role="radio" aria-checked="${on}" tabindex="0">${b.b ? `<span class="kb-tag">${b.b}</span>` : ''}
      <div class="kb-h"><i></i><div class="kb-t"><b>${b.t}</b><span>${saveTxt(x, b)}</span></div><div class="kb-pr"><b>${money(x.p)}</b><s>${money(x.w)}</s></div></div>
      ${b.inc ? `<p class="kb-inc">${b.inc}</p>` : ''}${units}
      ${add ? `<label class="kb-a" data-add="${i}"><input type="checkbox" ${chk ? 'checked' : ''}><span>${add.t}</span>${add.p ? `<span class="kb-ap"><b>${money(add.p)}</b><s>${money(add.w)}</s></span>` : ''}</label>` : ''}</div>`;
  }).join('');
}
$('#kbList').addEventListener('click', () => setTimeout(stickySync, 0));
$('#kbList').addEventListener('click', e => {
  const p = SHOP.find(x => x.id === D.pid);
  const a = e.target.closest('[data-add]'); if (a) { if (e.target.tagName === 'INPUT') { D.kbAdd[p.id + a.dataset.add] = e.target.checked; } return; }
  if (e.target.closest('.kb-u')) return;
  const c = e.target.closest('[data-kb]'); if (!c) return; haptic(5); D.kb = +c.dataset.kb; fillBundles(p);
});
$('#kbList').addEventListener('change', e => {
  const sl = e.target.closest('select.kb-sel'); if (!sl) return; haptic(5);
  D.units[+sl.dataset.u][+sl.dataset.g] = sl.value; fillBundles(SHOP.find(x => x.id === D.pid)); stickySync();
});

if (D.cart.length === 0) D.cart.push({ id: 'cloud-alignment-pillow', v: 'White · Regular', q: 1, p: 49.99 }, { id: 'cloudcool-cooling-sheet-set', v: 'White · Twin XL', q: 1, p: 82.99 });

// One listener for every R1 control: data-go moves to a screen, data-act runs an action.
stage.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { haptic(6); if (g.dataset.go === 'winddown') S.night.snap(Math.max(S.night.x, .74)); go(g.dataset.go); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  const act = a.dataset.act; haptic(6);
  if (act === 'next') return go(nextOf(state));
  if (act === 'pgNext') return D.slide < 2 ? setSlide(D.slide + 1) : go(nextOf(state));
  if (act === 'pgSkip' || act === 'pgSignin') return go(nextOf(state));
  if (act === 'windNow') { S.night.snap(Math.max(S.night.x, .3)); return go('winddown'); }
  if (act === 'back' && state === 'health' && D.hlFrom) { const f = D.hlFrom; D.hlFrom = null; return go(f); }
  if (act === 'back') { const p = D.hist.pop(); if (p) { goingBack = true; return go(p); } return; }
  if (act === 'sso') return signIn(a);
  if (act === 'siRetry') { $('#siErr').hidden = true; return; }
  if (act === 'orRetry') { orErr(null); $('#orIn').focus(); return; }
  if (act === 'orSkip') { orErr(null); return go(nextOf('order')); }
  if (act === 'pol') { $('#polH').textContent = a.dataset.pol === 'terms' ? 'Terms' : 'Privacy policy'; $('#pol').hidden = false; return; }
  if (act === 'polClose') { $('#pol').hidden = true; return; }
  if (act === 'otherEmail') { D.orderMode = 'email'; return go('order'); }
  if (act === 'buySite') { D.orderMode = 'email'; return go('order'); }
  if (act === 'mtRetry') { D.mt = 'auto'; $$('#mtDemo button').forEach(x => x.classList.toggle('on', x.dataset.mt === (D.door === 'dtc' ? 'found' : 'ask'))); return go('match'); }
  if (act === 'mtSkip') { if (D.mt === 'offline') setOffline(true); else say('We\'ll keep looking and let you know in You.'); D.orderMode = null; return go(nextOf('order')); }
  if (act === 'buyNone') { D.orderMode = null; return go(nextOf('order')); }
  if (act === 'findOrder') return findOrder();
  if (act === 'csTerms' || act === 'cs') { const on = a.getAttribute('aria-pressed') !== 'true'; a.setAttribute('aria-pressed', on); if (act === 'csTerms') csOk(on); return; }
  if (act === 'csGo') { if ($('[data-act=csTerms]').getAttribute('aria-pressed') !== 'true') { $('#csErr').hidden = false; haptic(20); return; } return go(nextOf('consent')); }
  if (act === 'remTog' || act === 'remSet') { D.remind = !D.remind; syncRemind(); return; }
  // Health access: the button opens the system sheet. Either answer moves on, because iOS never says if reading was denied.
  if (act === 'hlGo') { haptic(8); if (D.hl === 'get') { $('#hlGo').textContent = 'Opening the Play Store…'; setTimeout(() => { if (state === 'health') setHealth('android'); }, 900); return; } $('.scr[data-s=health]').scrollTop = 0; $('#hlSheet').classList.add('on'); return; }
  if (act === 'hlDone') { $('#hlSheet').classList.remove('on'); hlAnswer('ok' in a.dataset); return setTimeout(hlNext, 260); }
  if (act === 'hlNot') { hlAnswer(null); return hlNext(); }
  if (act === 'timesGo') { if (D.remind) { $('#sysAlert').classList.add('on'); return; } return go(nextOf(state)); }
  if (act === 'notifYes') { D.remind = true; D.notifOff = false; syncRemind(); return go(nextOf(state)); }
  if (act === 'notifNo') { D.remind = false; D.notifOff = true; syncRemind(); return go(nextOf(state)); }
  if (act === 'notifOn') { D.remind = true; D.notifOff = false; syncRemind(); syncNotifCard(); return; }
  if (act === 'hlOpen') { D.hlFrom = state; return go('health'); }
  if (act === 'hlSnooze') { D.hlSnooze = true; drawNudges(); say('We\'ll ask again in a week. It\'s always in You.'); return; }
  if (act === 'hlCheckAgain') { setHealthState('checking'); return; }
  if (act === 'hlSys') { say('Opens Apple Health on the phone.'); return; }
  if (act === 'mnNote') return openEntry(TODAY, true);
  if (act === 'enClose') return closeEntry();
  if (act === 'enSave') return saveEntry();
  if (act === 'jrOpen') return openEntry(ENT.find(x => String(x.id) === a.dataset.id));
  if (act === 'jrClear') { D.jrTag = ''; return drawJournal(); }
  if (act === 'more') { const on = a.getAttribute('aria-expanded') !== 'true'; a.setAttribute('aria-expanded', on); a.firstChild.textContent = on ? 'See less' : 'See more'; $('#sumMore').hidden = !on; return; }
  if (act === 'useTip') return useTip();
  if (act === 'mcAfter') { D.mcAfter = D.mcAfter >= 60 ? 15 : D.mcAfter + 15; $('#stMc').textContent = `${D.mcAfter} min after wake-up ›`; return; }
  if (act === 'editName') { $('#nmIn').value = D.name; $('#nameSheet').classList.add('on'); return; }
  if (act === 'closeName') { $('#nameSheet').classList.remove('on'); return; }
  if (act === 'saveName') { setName($('#nmIn').value); $('#nameSheet').classList.remove('on'); return; }
  if (act === 'openSlot') { D.pid = a.dataset.slot === 'quilt' ? 'cloud-cold-comforter-white' : 'cloud-alignment-pillow'; return go('product'); }
  if (act === 'closeSheet') { $('#prodSheet').classList.remove('on'); return; }
  if (act === 'b2s') { setTrack('Back to sleep'); return go('sleep'); }
  if (act === 'justSound') { setTrack('Slow tide'); return go('sleep'); }
  if (act === 'tog') { a.setAttribute('aria-pressed', a.getAttribute('aria-pressed') !== 'true'); return; }
  if (act === 'askDelete') { $('#delSheet').classList.add('on'); return; }
  if (act === 'cancelDelete') { $('#delSheet').classList.remove('on'); return; }
  if (act === 'doDelete') { $('#delSheet').classList.remove('on'); setDoor(D.door); return go('open'); }
  if (act === 'closePlayer') return go(D.playFrom || 'sounds');
  if (act === 'endBr') { BR.on = false; return go('winddown'); }
  if (act === 'addCart') return addCart();
  if (act === 'cartBack') return go(D.cartFrom || 'shop');
  if (act === 'srBack') return go(D.srFrom && D.srFrom !== 'search' ? D.srFrom : 'shop');
  if (act === 'srClear') { $('#srIn').value = ''; runSearch(''); $('#srIn').focus(); return; }
  if (act === 'toReviews') { const sc = $('.scr[data-s=product]'); sc.scrollTop += $('#pdRv').getBoundingClientRect().top - sc.getBoundingClientRect().top - 70; return; }
  if (act === 'ocuAdd') { D.cart.push({ id: 'marshmellow-comforter', v: 'White · Twin/TwinXL', q: 1, p: 67.49 }); renderCart(); return; }
  if (act === 'psAdd') { D.cart = [{ id: 'mellow-puff-pillow', v: 'White · Standard', q: 1, p: 44.99 }]; return go('cart'); }
  if (act === 'webDone') { $('#web').classList.remove('on'); return; }
  if (act === 'stickyAdd') { $('.pd-add').click(); return; }
  if (act === 'pdBack') return go(D.pdFrom && D.pdFrom !== 'thanks' ? D.pdFrom : 'shop');
  if (act === 'checkout') return startCheckout();
  if (act === 'ckCancel') { $('#ck').classList.remove('on'); $('.ct-go').classList.remove('busy'); return; }
  if (act === 'ckFail') { $('#ck').classList.remove('on'); $('.ct-go').classList.remove('busy'); $('#ctFail').classList.add('on'); return; }
  if (act === 'ckPay') return placeOrder();
  if (act === 'undoRemove') return undoRemove();
  if (act === 'shRetry') { shopState('loading'); setTimeout(() => { if (state === 'shop') shopState(''); }, 900); return; }
  if (act === 'ckPath') { $('#ck').classList.toggle('web'); a.textContent = $('#ck').classList.contains('web') ? 'Show the Checkout Kit version' : 'Show the in-app browser version'; return; }
  if (act === 'linkBack') { if (D.lk === 'code') return lkStep('email'); return go(D.lkFrom || 'orders'); }
  if (act === 'lkSend') { $('#lkTo').textContent = $('#lkEmail').value.trim(); $('#lkIn').value = ''; lkFill(''); $('#lkMsg').textContent = ''; $('#lkCode').classList.remove('err'); lkStep('code'); lkTimer(); return; }
  if (act === 'lkResend') { $('#lkIn').value = ''; lkFill(''); $('#lkCode').classList.remove('err'); $('#lkMsg').className = 'lk-msg'; $('#lkMsg').textContent = 'New code sent.'; lkTimer(); return; }
  if (act === 'lkTry') { $('#lkIn').value = a.dataset.v; lkCheck(a.dataset.v); return; }
  if (act === 'startBr') { D.brDone = true; stage.dataset.safeSeen = ''; setEvening(true); return go('breathe'); }
});
$('#sdList').addEventListener('click', e => { const b = e.target.closest('[data-track]'); if (!b) return; haptic(8); setTrack(b.dataset.track); go('sleep'); });
$$('.bs-seg').forEach(g => $$('button', g).forEach(b => b.addEventListener('click', () => {
  haptic(5); $$('button', g).forEach(x => x.classList.toggle('on', x === b));
  if (g.dataset.k === 'pat') D.pat = b.dataset.v; else D.len = +b.dataset.v;
})));
$$('.bs-tog').forEach(b => b.addEventListener('click', () => { haptic(5); const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); D[b.dataset.k] = on; }));
$$('.seg button').forEach(b => b.addEventListener('click', () => { haptic(5); $$('.seg button').forEach(x => x.classList.toggle('on', x === b)); $('.times span:last-child').textContent = `-${b.textContent}:00`; }));
const audioIfOn = () => { if (A.on) audioInit(); };

/* opening: wordmark, bars step forward into pause, then the camera flies through the dark bar */
function bezier(x1, y1, x2, y2) {
  return t => {
    let u = t;
    for (let i = 0; i < 6; i++) { const x = 3 * (1 - u) ** 2 * u * x1 + 3 * (1 - u) * u * u * x2 + u ** 3 - t, d = 3 * (1 - u) ** 2 * x1 + 6 * (1 - u) * u * (x2 - x1) + 3 * u * u * (1 - x2); if (Math.abs(d) < 1e-5) break; u = clamp(u - x / d); }
    return 3 * (1 - u) ** 2 * u * y1 + 3 * (1 - u) * u * u * y2 + u ** 3;
  };
}
const EASE_OUT = bezier(.16, 1, .3, 1), EASE_ZOOM = bezier(.76, 0, .2, 1);
const LOGO = { a: [184.8, 12.1], b: [197.6, 10.8], y: 398.6, h: 46.8 };
const PAUSE = { a: [150, 36], b: [204, 36], y: 360, h: 124, r: 10 };
const OT = { in: 450, hold: 900, morph: 1500, rest: 1820, zoom: 2620 };
let openToken = 0;
const setRect = (el, x, y, w, h, r) => { el.setAttribute('x', x); el.setAttribute('y', y); el.setAttribute('width', w); el.setAttribute('height', h); el.setAttribute('rx', r); };
function drawOpen(ms) {
  const inP = EASE_OUT(clamp(ms / OT.in)), m = EASE_OUT(clamp((ms - OT.hold) / (OT.morph - OT.hold))), zRaw = clamp((ms - OT.rest) / (OT.zoom - OT.rest)), z = EASE_ZOOM(zRaw);
  const me = $('.op-me'), ow = $('.op-ow');
  const wordOp = inP * (1 - clamp((ms - OT.hold) / 240));
  me.style.opacity = ow.style.opacity = wordOp;
  me.style.transform = `translateX(${-16 * m}px) scale(${lerp(.985, 1, inP)})`;
  ow.style.transform = `translateX(${16 * m}px) scale(${lerp(.985, 1, inP)})`;
  const ax = lerp(LOGO.a[0], PAUSE.a[0], m), aw = lerp(LOGO.a[1], PAUSE.a[1], m), bx = lerp(LOGO.b[0], PAUSE.b[0], m), bw = lerp(LOGO.b[1], PAUSE.b[1], m), y = lerp(LOGO.y, PAUSE.y, m), hh = lerp(LOGO.h, PAUSE.h, m), r = lerp(2, PAUSE.r, m);
  // Scale about the dark bar, moving its centre to the screen's centre, so the gap slides off rather than filling the view.
  const S = lerp(1, 30, z), cx = ax + aw / 2, cy = y + hh / 2, tx = lerp(cx, 195, z);
  const X = v => tx + (v - cx) * S, Y = v => cy + (v - cy) * S;
  const aEl = $('#opBarA'), bEl = $('#opBarB'), hole = $('#opHole');
  setRect(hole, z > 0 ? X(ax) : -9, z > 0 ? Y(y) : -9, z > 0 ? aw * S : 1, z > 0 ? hh * S : 1, r * S);
  setRect(aEl, X(ax), Y(y), aw * S, hh * S, r * S);
  setRect(bEl, X(bx), Y(y), bw * S, hh * S, r * S);
  aEl.style.opacity = inP * (1 - clamp(zRaw / .18));
  bEl.style.opacity = inP;
  // The app starts slightly large behind the window, and settles as we arrive.
  const pick = firstScr();
  if (zRaw > 0) pick.style.transform = `scale(${lerp(1.09, 1, z)})`;
}
function playOpen() {
  const o = $('#open'), me = ++openToken;
  if (reduced) { o.style.display = 'none'; go(startState()); return; }
  o.style.display = ''; stage.dataset.opening = '';
  const t0 = performance.now(); let tickA = false, shown = false;
  (function f(now) {
    if (me !== openToken) return;
    const ms = now - t0;
    drawOpen(ms);
    if (!tickA && ms > OT.morph - 200) { tickA = true; haptic(8); }
    if (!shown && ms > OT.rest) { shown = true; go(startState()); stage.dataset.opening = ''; }
    // Status bar stays light until the window has passed over it.
    if (shown && ms > OT.rest + 380) delete stage.dataset.opening;
    if (ms >= OT.zoom) { o.style.display = 'none'; delete stage.dataset.opening; firstScr().style.transform = ''; haptic(12); return; }
    requestAnimationFrame(f);
  })(t0);
}
function cancelOpen() { openToken++; $('#open').style.display = 'none'; delete stage.dataset.opening; $$('.scr').forEach(x => x.style.transform = ''); }

/* pick: a list. Ticking a row opens an optional "How often?" choice under it. */
const CH = ['Falling asleep', 'Waking in the night', 'Waking too early', 'A racing mind', 'Getting too hot', 'Going to bed too late', 'Waking up groggy', 'Neck and shoulder ache'];
const HOT = 4, NECK = 7;
const patches = CH.map((name, i) => {
  const r = document.createElement('div'); r.className = 'ck-r';
  r.innerHTML = '<button class="ck-h" aria-pressed="false"><span>' + name + '</span><i class="ck-b" aria-hidden="true"></i></button><div class="ck-f"><p>How often? (optional)</p><div class="pills" data-one role="radiogroup" aria-label="How often"><button>Now and then</button><button>Some nights</button><button>Most nights</button></div></div>';
  $('#patches').appendChild(r);
  const o = { el: r, i, level: 0, s: new Spring(1, .5, 1), x: new Spring(0, .5, 1), y: new Spring(0, .5, 1) };
  springs.push(o.s, o.x, o.y);
  $('.ck-h', r).addEventListener('click', () => {
    haptic(6); o.level = o.level ? 0 : 1; r.classList.toggle('on', o.level > 0); $('.ck-h', r).setAttribute('aria-pressed', o.level > 0);
    // Unticking clears the frequency.
    if (!o.level) $$('.pills button', r).forEach(x => { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); });
    $('#pickGo').textContent = PT.some(x => x.level) ? 'Continue' : 'Skip for now';
  });
  return o;
});
const PT = patches;
$('#pickGo').addEventListener('click', () => { haptic(8); go(nextOf('pick')); });

/* breathing */
const PATTERNS = {
  box: [['Breathe in', 4, 'in'], ['Hold', 4, 'top'], ['Breathe out', 4, 'out'], ['Hold', 4, 'low']],
  ext: [['Breathe in', 4, 'in'], ['Breathe out', 6, 'out']]
};
let PATS = PATTERNS.box;
const BR = { on: false, t: 0, ph: 0, paused: false };
const sine = t => .5 - .5 * Math.cos(Math.PI * t);
function startBreath() {
  last = { name: 'breath.sine', response: 4, damping: 1 };
  PATS = PATTERNS[D.pat] || PATTERNS.box;
  $('#brKind').textContent = `${D.pat === 'box' ? 'Box breathing' : 'Longer out-breath'} · ${D.len} min`;
  BR.on = true; BR.t = 0; BR.ph = 0; BR.paused = false;
  $('#brCycle').innerHTML = PATS.map(() => '<i></i>').join('');
  $('#brHint').textContent = 'Press to pause, hold to end';
  BR.from = S.inflate.x;
  brPhase();
}
function setWord(w) {
  const el = $('#brWord'); el.style.opacity = 0;
  clearTimeout(setWord.t); setWord.t = setTimeout(() => { el.textContent = w; el.style.opacity = 1; }, 160);
}
function brPhase() {
  const [w, , k] = PATS[BR.ph]; setWord(w);
  $$('#brCycle i').forEach((d, i) => d.classList.toggle('on', i <= BR.ph));
  haptic(k === 'in' ? 12 : k === 'out' ? 8 : 4);
  send({ phase: k });
  if (k === 'out') setGain(A.tide?.g, .24, 2.5); // the soundscape rises under the last breath
  if (A.air) setGain(A.air.g, k === 'in' ? .18 : k === 'out' ? .1 : .015, k === 'in' ? 1.4 : k === 'out' ? 1.8 : .5);
}
function brTick(dt) {
  if (!BR.on || BR.paused) return;
  BR.t += dt;
  const [, d, k] = PATS[BR.ph], t = clamp(BR.t / d), drift = .012 * Math.sin(BR.t * 2.2);
  S.inflate.snap(k === 'in' ? lerp(BR.ph === 0 ? BR.from : 0, 1, sine(t)) : k === 'out' ? 1 - sine(t) : k === 'top' ? 1 + drift : Math.max(0, drift));
  if (BR.t >= d) {
    BR.t = 0; BR.ph++;
    if (BR.ph >= PATS.length) { if (params.get('loop')) { BR.ph = 0; BR.from = 0; brPhase(); return; } BR.on = false; go(D.then ? 'sleep' : 'winddown'); return; }
    brPhase();
  }
}
let brPressed = false;
function brDown(e) {
  wrap.setPointerCapture(e.pointerId); held = false;
  const [x, y] = toPillow(e); S.dx.snap(x); S.dy.snap(y); S.dent.target(.55, .14); haptic(6);
  setTimeout(() => { if (holdT && state === 'breathe' && !held && brPressed) S.dent.target(1, .6); }, 180);
  brPressed = true;
  holdT = setTimeout(() => { if (state !== 'breathe') return; held = true; S.dent.target(0, 1); BR.on = false; haptic(20); go('winddown'); }, 900);
}
function brUp() {
  brPressed = false; clearTimeout(holdT); S.dent.target(0, 1.2); if (held) return;
  BR.paused = !BR.paused; setWord(BR.paused ? 'Paused' : PATS[BR.ph][0]);
}
// The whole screen is the control now: press to pause, hold to end. Nothing to aim for in the dark.
{
  const scr = $('.scr[data-s=breathe]'); let t = null, heldEnd = false;
  scr.addEventListener('pointerdown', e => { if (e.target.closest('button') || state !== 'breathe') return; heldEnd = false; haptic(6);
    t = setTimeout(() => { heldEnd = true; BR.on = false; haptic(20); go('winddown'); }, 900); });
  scr.addEventListener('pointerup', e => { if (e.target.closest('button') || state !== 'breathe') return; clearTimeout(t); if (heldEnd) return;
    BR.paused = !BR.paused; setWord(BR.paused ? 'Paused' : PATS[BR.ph][0]); });
  scr.addEventListener('pointercancel', () => clearTimeout(t));
}
$('#brSkip').addEventListener('click', () => { BR.on = false; go('sleep'); });

/* sleep */
const SL = { t: 0, on: false };
function startSleep() { SL.on = true; SL.t = 0; }
$('#slPP').addEventListener('click', e => {
  const b = e.currentTarget, pl = b.classList.contains('pp-play'); b.classList.toggle('pp-play', !pl); b.classList.toggle('pp-pause', pl); haptic(8); SL.on = pl;
  setGain(A.tide?.g, pl ? .3 : 0, .6);
});
$('#slSkip').addEventListener('click', () => go('lapse'));

/* time passing */
async function lapse(run) {
  const clk = $('#lapseClock'), t0 = performance.now(), dur = 5200;
  S.dim.target(.9, 1.2);
  setGain(A.tide?.g, 0, 1.4);
  return new Promise(res => {
    (function f() {
      if (run !== flowRun) return res();
      const p = clamp((performance.now() - t0) / dur);
      const m = Math.round(lerp(23 * 60 + 40, 31 * 60, p)) % 1440;
      clk.textContent = `${(Math.floor(m / 60) % 12) || 12}:${String(m % 60).padStart(2, '0')} ${m >= 720 ? 'pm' : 'am'}`;
      if (p > .72) { const d = clamp((p - .72) / .28); S.dawn.snap(d); S.dim.snap(lerp(.9, 0, d)); }
      if (p < 1) requestAnimationFrame(f); else { go('morning'); res(); }
    })();
  });
}

/* morning */
const MOOD = [['Rested', 1, 0, 1, 1], ['Fine', .4, 0, 1, .86], ['Foggy', .4, 0, .4, .86], ['Wired', 0, 1, 1, .74]];
function buildMoods() {
  MOOD.forEach(([n, i, w, op, sz]) => {
    drawPillow(i, w, 0, 0, 0, 0, .8);
    const src = gl && texReady ? canvas.toDataURL() : '';
    const b = document.createElement('button'); b.className = 'md';
    b.innerHTML = `<span class="md-im"><img alt="" src="${src}" style="opacity:${op};transform:scale(${sz})"></span>${n}`;
    b.dataset.m = n; b.addEventListener('click', () => { haptic(10); TODAY.mood = n; drawCheckin(); });
    $('#moods').appendChild(b);
  });
}
const mn = $('#morning');
// No drag-to-dismiss: the sheet leaves only when someone taps Save or Skip.
$('#mnSkip').addEventListener('click', () => { haptic(6); go('summary'); });
// Single-choice pills (onboarding) and multi-choice tags (morning). Tapping a tag also shows Save.
stage.addEventListener('click', e => {
  const b = e.target.closest('.pills button'); if (!b) return; haptic(6);
  const g = b.parentElement;
  if (g.hasAttribute('data-one')) $$('button', g).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
  else { b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); }
  if (g.id === 'mnTags') { TODAY.tags = onTags('#mnTags'); drawCheckin(); }
});
$('#mnSave').addEventListener('click', () => { haptic(14); TODAY.saved = true; go('summary'); });

/* ---------- journal, summary and sleep data ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const MOODF = { Rested: 'morning', Fine: 'awake', Foggy: 'drowsy', Wired: 'wired' };
const faceImg = m => `<span class="jf" aria-hidden="true"><img alt="" src="mascots/img/cloud/web/cloud.png?v=c12"><img alt="" src="mascots/img/cloud/web/${MOODF[m]}.png?v=c12"></span>`;
const TODAY = { id: 't', d: 'Fri, Nov 6', mood: '', tags: [], note: '', saved: false };
// Sample mornings. Oct 31 and Nov 2 were missed, and the list simply skips them.
const ENT = [TODAY,
  { id: 1, d: 'Thu, Nov 5', mood: 'Fine', tags: ['Screen time'], note: 'Watched one more episode. Fell asleep fine after the breathing.' },
  { id: 2, d: 'Wed, Nov 4', mood: 'Foggy', tags: ['Screen time', 'Racing mind', 'Woke in the night'], note: 'Kept thinking about the Monday review. Up around 3, Back to sleep helped.' },
  { id: 3, d: 'Tue, Nov 3', mood: 'Rested', tags: [], note: 'Longer out-breath, 10 minutes. Best sleep in a while.' },
  { id: 4, d: 'Sun, Nov 1', mood: 'Wired', tags: ['Caffeine or a drink', 'Racing mind'], note: '' },
  { id: 5, d: 'Fri, Oct 30', mood: 'Rested', tags: ['Room temperature'], note: 'Window open. Cooler room.' },
  { id: 6, d: 'Thu, Oct 29', mood: 'Foggy', tags: ['Restless partner', 'Woke in the night'], note: '' }
];
const ENT0 = JSON.parse(JSON.stringify(ENT));
const onTags = sel => $$(sel + ' button').filter(b => b.classList.contains('on')).map(b => b.textContent);
const setTags = (sel, t) => $$(sel + ' button').forEach(b => { const on = t.includes(b.textContent); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
function resetToday() { Object.assign(TODAY, { mood: '', tags: [], note: '', saved: false }); D.tipOn = false; ENT0.slice(1).forEach((e, i) => Object.assign(ENT[i + 1], JSON.parse(JSON.stringify(e)))); }
// The check-in stays open until that evening's wind-down.
const ciOpen = () => D.tod !== 'night';
const logged = () => ENT.filter(e => e !== TODAY || e.saved);

function drawCheckin() {
  $$('.md').forEach(b => { const on = b.dataset.m === TODAY.mood; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  setTags('#mnTags', TODAY.tags);
  $('#mnNoteT').textContent = TODAY.note || 'Add a note'; $('#mnNote').classList.toggle('has', !!TODAY.note);
  $('#mnSave').classList.toggle('show', !!TODAY.mood);
  $('#mnHint').textContent = TODAY.mood ? '' : TODAY.tags.length || TODAY.note ? 'Choose how you slept to save this' : 'One tap to check in';
}
function drawToday() {
  const el = $('#tdCheck');
  el.innerHTML = TODAY.saved
    ? `<button class="ck-done" data-act="jrOpen" data-id="t">${faceImg(TODAY.mood)}<span><b>You woke up ${TODAY.mood.toLowerCase()}</b><em>${TODAY.tags.length ? TODAY.tags.join(' · ') : 'In your journal'}</em></span><i>Edit</i></button>`
    : `<b class="ckin-h">How did you sleep?</b><div class="ck-m">${Object.keys(MOODF).map(m => `<button data-ck="${m}">${faceImg(m)}${m}</button>`).join('')}</div>`;
}
$('#tdCheck').addEventListener('click', e => { const b = e.target.closest('[data-ck]'); if (!b) return; haptic(10); TODAY.mood = b.dataset.ck; go('morning'); });

let editing = null, noteOnly = false, editMood = '';
function openEntry(e, only) {
  if (!e) return; editing = e; noteOnly = !!only; editMood = e.mood;
  const s = $('#entSheet'); s.classList.toggle('only-note', noteOnly);
  $('#enH').textContent = noteOnly ? 'Add a note' : e.d; $('#enTx').value = e.note; setTags('#enTags', e.tags); drawEnMood();
  $('.sheet-box', s).scrollTop = 0; s.classList.add('on'); s.setAttribute('aria-hidden', 'false');
}
function drawEnMood() {
  $('#enMood').innerHTML = editing === TODAY && ciOpen()
    ? `<div class="ck-m">${Object.keys(MOODF).map(m => `<button data-em="${m}" class="${m === editMood ? 'on' : ''}" aria-pressed="${m === editMood}">${faceImg(m)}${m}</button>`).join('')}</div>`
    : `<div class="en-fixed">${faceImg(editing.mood)}<span><b>${editing.mood}</b><em>Your mood stays as it was that morning.</em></span></div>`;
}
$('#enMood').addEventListener('click', e => { const b = e.target.closest('[data-em]'); if (!b) return; haptic(8); editMood = b.dataset.em; drawEnMood(); });
$('#enPr').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; haptic(5); const t = $('#enTx'); t.value = (t.value.trim() ? t.value.trim() + '\n' : '') + b.textContent; t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
$('#entSheet').addEventListener('click', e => { if (e.target.id === 'entSheet') closeEntry(); });
function closeEntry() { const s = $('#entSheet'); s.classList.remove('on'); s.setAttribute('aria-hidden', 'true'); $('#enTx').blur(); }
function saveEntry() {
  // A quick prompt with nothing typed after it is not a note.
  const v = $('#enTx').value.split('\n').filter(l => !/^(On my mind:|What helped:|I woke up because)\s*$/.test(l)).join('\n').trim();
  editing.note = v; if (!noteOnly) { editing.tags = onTags('#enTags'); editing.mood = editMood; }
  haptic(12); closeEntry();
  if (state === 'morning') drawCheckin(); if (state === 'journal') drawJournal(); if (state === 'today') drawToday(); if (state === 'summary') drawSummary();
}

function drawJournal() {
  const none = D.jr === 'none', list = none ? [] : logged(), used = [...new Set(list.flatMap(e => e.tags))];
  const chips = D.jrTag && !used.includes(D.jrTag) ? [...used, D.jrTag] : used, show = D.jrTag ? list.filter(e => e.tags.includes(D.jrTag)) : list;
  const open = !TODAY.saved && ciOpen() ? `<button class="jr-now" data-go="morning"><span><b>How did you sleep?</b><em>One tap to check in.</em></span><i>Check in</i></button>` : '';
  const empty = (b, s, btn) => `<div class="jr-empty">${faceImg('Fine')}<b>${b}</b><p>${s}</p>${btn || ''}</div>`;
  $('#jrBody').innerHTML = open + (!list.length ? empty('Your journal starts with a check-in', "Each morning's mood and notes collect here.")
    : `<div class="jr-chips" role="group" aria-label="Filter by tag"><button class="${D.jrTag ? '' : 'on'}" data-tag="" aria-pressed="${!D.jrTag}">All</button>${chips.map(t => `<button class="${t === D.jrTag ? 'on' : ''}" data-tag="${t}" aria-pressed="${t === D.jrTag}">${t}</button>`).join('')}</div>`
    + (show.length ? `<ul class="jr-list">${show.map(e => `<li><button data-act="jrOpen" data-id="${e.id}" aria-label="${e.d}, ${e.mood}. Edit">${faceImg(e.mood)}<span class="jr-t"><span class="jr-d"><b>${e.d}</b><em>${e.mood}</em></span>${e.tags.length ? `<span class="jr-g">${e.tags.slice(0, 3).map(t => `<i>${t}</i>`).join('')}${e.tags.length > 3 ? `<i>+${e.tags.length - 3}</i>` : ''}</span>` : ''}${e.note ? `<span class="jr-n">${esc(e.note)}</span>` : ''}</span></button></li>`).join('')}</ul>`
      : empty(`No entries tagged ${D.jrTag}`, 'Try another tag or clear the filter.', '<button class="jr-clear" data-act="jrClear">Clear filter</button>')));
}
$('#jrBody').addEventListener('click', e => { const b = e.target.closest('[data-tag]'); if (!b) return; haptic(5); const x = $('.jr-chips').scrollLeft; D.jrTag = b.dataset.tag; drawJournal(); $('.jr-chips').scrollLeft = x; });
$('#jrDemo').addEventListener('click', e => { const b = e.target.closest('[data-jr]'); if (!b) return; haptic(5); D.jr = b.dataset.jr; D.jrTag = ''; $$('#jrDemo button').forEach(x => x.classList.toggle('on', x === b)); drawJournal(); });

// One suggestion for tonight, from a fixed list keyed to the tag (MEL-89). Only the ones the app can do get a button.
const TIPS = {
  'Racing mind': ['Try a longer out-breath', 'Five minutes, before the sound starts.', () => { D.pat = 'ext'; D.len = 5; }],
  Stress: ['Give breathing 10 minutes', 'A little more time to settle before bed.', () => { D.len = 10; }],
  'Screen time': ['Wind down 15 minutes earlier', 'A head start on putting the phone down.', () => { D.wind -= 15; }],
  'Restless partner': ['Try a steady sound tonight', 'Noise can cover small movements beside you.', 'sounds'],
  'Woke in the night': ['Keep Back to sleep close', 'One tap if you wake, and the screen stays dark.', 'sounds'],
  'Caffeine or a drink': ['Make the last cup a little earlier', 'See if tomorrow feels any different.'],
  'Room temperature': ['Set the room before you wind down', 'Open a window or turn the heat down a little.'],
  'Hot flush': ['Keep a light layer in reach', 'So you can change covers without getting up.'],
  _: ['Same again tonight', 'Breathe, then Slow tide, like last night.'],
  _low: ['Take tonight a little slower', 'Ten minutes of breathing before Slow tide.', () => { D.len = 10; }]
};
const tipNow = () => TIPS[TODAY.saved && TODAY.tags.find(t => TIPS[t])] || (TODAY.saved && ['Foggy', 'Wired'].includes(TODAY.mood) ? TIPS._low : TIPS._);
function useTip() {
  const t = tipNow(); if (t[2] === 'sounds') return go('sounds');
  if (!D.tipOn) { t[2](); D.tipOn = true; $$('.bs-seg button').forEach(b => b.classList.toggle('on', b.dataset.v === (b.parentElement.dataset.k === 'pat' ? D.pat : String(D.len)))); haptic(12); drawSummary(true); }
}
let syncT = 0;
const fact = (t, v, s) => `<div><dt>${t}</dt><dd>${v}</dd><span>${s || '&nbsp;'}</span></div>`;
const hm = (a, b) => `${a}<small>h</small> ${b}<small>m</small>`, at = (a, b) => `${a}<small> ${b}</small>`;
function drawSummary(keep) {
  clearTimeout(syncT);
  const st = D.sm || ({ phone: 'phone', no: 'missing', empty: 'missing', checking: 'sync' })[D.health] || 'watch';
  $$('#sumDemo button').forEach(b => b.classList.toggle('on', b.dataset.sm === (st === 'late' ? 'sync' : st)));
  const wasOpen = keep && $('#sumMore') && !$('#sumMore').hidden;
  const mood = TODAY.saved
    ? `<button class="sm-you" data-act="jrOpen" data-id="t">${faceImg(TODAY.mood)}<span><b>You woke up ${TODAY.mood.toLowerCase()}</b><em>${TODAY.tags.join(' · ') || (TODAY.note ? esc(TODAY.note) : 'Add tags or a note')}</em></span><i>Edit</i></button>`
    : `<button class="sm-you" data-go="morning"><span><b>How did you sleep?</b><em>One tap to check in.</em></span><i>Check in</i></button>`;
  const t = tipNow(), tip = `<div class="sm-tip"><span>For tonight</span><b>${t[0]}</b><p>${t[1]}</p>${t[2] ? `<button data-act="useTip"${D.tipOn ? ' disabled' : ''}>${t[2] === 'sounds' ? 'Open Sounds' : D.tipOn ? 'Set for tonight' : 'Use tonight'}</button>` : ''}</div>`;
  const tools = `<h2 class="h-sub">Last night's tools</h2><ul class="tools"><li><b>Box breathing</b><span>5 min</span></li><li><b>Slow tide</b><span>45 min</span></li></ul>`;
  const li = a => `<ul class="tools">${a.map(([k, v]) => `<li><b>${k}</b><span>${v}</span></li>`).join('')}</ul>`;
  const watch = st === 'watch' || st === 'late' || st === 'learn', learn = st === 'learn';
  const more = `<button class="sm-more" data-act="more" aria-expanded="${!!wasOpen}"><span>${wasOpen ? 'See less' : 'See more'}</span></button><div id="sumMore"${wasOpen ? '' : ' hidden'}>
    ${watch ? '<h2 class="h-sub">Sleep stages</h2><div class="hyp" id="hyp"></div>' : ''}
    <h2 class="h-sub">Key moments</h2>${li([['Wound down', '10:02 pm'], ['Fell asleep', '10:31 pm'], ...(watch ? [['Woke for 8 min', '1:06 am']] : []), [watch ? 'Woke, used Back to sleep' : 'Used Back to sleep', '3:12 am'], ['Woke up', '6:05 am']])}
    ${watch && !learn ? `<h2 class="h-sub">Body signals</h2>${li([['Heart rate', '58 bpm · your usual'], ['HRV', '42 ms · your usual'], ['Breathing rate', '14 a minute · your usual']])}` : ''}
    ${st === 'phone' ? '<p class="fine">A watch adds wake-ups, sleep stages and body signals.</p>' : ''}
    <button class="link" data-go="week">See your week ›</button></div>`;
  const F = {
    watch: () => fact('Asleep', hm(7, 12), 'usually 7h 05m') + fact('Fell asleep', at('10:31', 'pm'), 'usually 10:43') + fact('Wake-ups', 2, 'usually 3'),
    learn: () => fact('Asleep', hm(7, 12)) + fact('Fell asleep', at('10:31', 'pm')) + fact('Wake-ups', 2),
    phone: () => fact('Asleep', hm(7, 12), 'usually 7h 05m') + fact('Fell asleep', at('10:31', 'pm'), 'usually 10:43') + fact('Woke up', at('6:05', 'am'), 'usually 6:10'),
    partial: () => fact('Asleep', hm(4, 33), 'until 3:12 am') + fact('Fell asleep', at('10:31', 'pm'), 'usually 10:43') + fact('Wake-ups', 1, 'until 3:12 am')
  };
  F.late = F.watch;
  const lead = { watch: 'You fell asleep earlier than your usual.', late: 'You fell asleep earlier than your usual.', learn: 'You slept 7h 12m, with two wake-ups.', phone: 'You fell asleep earlier than your usual.', partial: 'Part of last night came through.' }[st];
  const h1 = s => `<h1 class="stmt">${s}</h1>`, out = $('#sumBody');
  if (F[st]) {
    out.innerHTML = h1(lead) + (st === 'late' ? '<p class="sm-note">Updated just now. Your watch finished syncing.</p>' : st === 'partial' ? '<p class="sm-note">Recording stopped at 3:12 am, so this is only the first part.</p>' : learn ? '<p class="sm-note">Learning your baseline: 3 of 7 nights. Then you\'ll see how each night compares.</p>' : '')
      + `<dl class="stats">${F[st]()}</dl>` + mood + tools + (st === 'partial' ? '' : more) + tip;
    buildHyp();
  } else if (st === 'sync') {
    out.innerHTML = h1('Your night is on its way') + '<p class="sm-note"><span class="spin" aria-hidden="true"></span>Syncing with Apple Health. It can take a few minutes after you wake.</p>' + mood + tools;
    syncT = setTimeout(() => { if (state === 'summary' && (D.sm === 'sync' || D.health === 'checking')) { D.sm = 'late'; drawSummary(); } }, 6000);
  } else if (st === 'missing') {
    out.innerHTML = h1('No sleep data for last night') + `<p class="sm-note">That's fine. Your check-in still counts.</p>` + mood + tools
      + `<button class="sm-you" data-go="hdata"><span><b>${D.health === 'no' ? 'Connect Apple Health' : 'Check your sleep data'}</b><em>See when you fell asleep and woke.</em></span><i>Open</i></button>` + tip;
  } else out.innerHTML = h1('Your first morning is tomorrow') + '<p class="sm-note">Sleep with mellow tonight and check in when you wake.</p><button class="sm-more solid" data-go="evening">See tonight</button>';
}
$('#sumDemo').addEventListener('click', e => { const b = e.target.closest('[data-sm]'); if (!b) return; haptic(5); D.sm = b.dataset.sm; drawSummary(); $('.scr[data-s=summary]').scrollTop = 0; });

/* Sleep data (MEL-125) */
const HD_ROW = { no: 'Not connected', checking: 'Checking…', watch: 'Apple Watch', phone: 'iPhone only', empty: 'Nothing yet' };
function setHealthState(k) {
  D.health = k; D.sm = null; clearTimeout(D.hlT); fillSleepRows(); drawNudges(); if (state === 'hdata') drawHealth();
  if (k === 'checking') D.hlT = setTimeout(() => { if (D.health === 'checking') setHealthState('watch'); }, 3200);
}
function hlAnswer(ok) {
  if (ok === null) { D.hlFresh = !D.hlFrom; if (D.hlFrom) D.hlSnooze = true; return setHealthState('no'); }
  // Android reports a refusal. iOS never does, so it reads as "nothing yet".
  if (ok && D.hlFrom) say('Connected. Checking for a watch.');
  setHealthState(ok ? 'checking' : D.hl === 'android' ? 'no' : 'empty'); if (!ok) D.hlFresh = !D.hlFrom;
}
function hlNext() { const f = D.hlFrom; D.hlFrom = null; go(f || nextOf('health')); }
function fillSleepRows() {
  const n = D.jr === 'none' ? 0 : logged().length;
  $('#yoJr').textContent = (n ? `${n} mornings` : 'No entries yet') + ' ›'; $('#yoHd').textContent = $('#stHd').textContent = HD_ROW[D.health] + ' ›';
}
function drawNudges() {
  const off = !['no', 'empty'].includes(D.health) || D.hlSnooze, e = D.health === 'empty';
  const card = (b, s) => `<b>${b}</b><p>${s}</p><div><button class="go" ${e ? 'data-go="hdata"' : 'data-act="hlOpen"'}>${e ? 'Check' : 'Connect'}</button><button data-act="hlSnooze">Not now</button></div>`;
  $('#nudgeT').innerHTML = e ? card('No sleep data yet', 'Check that mellow can read Sleep in Apple Health.') : card('See how last night went', 'Connect Apple Health to see when you fell asleep and woke.');
  $('#nudgeE').innerHTML = e ? card('No sleep data yet', 'Check that mellow can read Sleep in Apple Health.') : card('See tonight in the morning', 'Connect Apple Health before you sleep.');
  // One card at a time before bed: the reminder card comes first. Never on the night they said Not now.
  const evOff = off || D.hlFresh || !D.remind;
  $('#nudgeT').hidden = off; $('#nudgeE').hidden = evOff; stage.toggleAttribute('data-nudge-e', !evOff);
  if (state === 'evening') POSE.evening();
}
function drawHealth() {
  const k = D.health; $$('#hdDemo button').forEach(b => b.classList.toggle('on', b.dataset.hd === k));
  const row = (n, on, s) => `<li class="${on ? 'on' : ''}"><b>${n}</b><span>${s}</span></li>`;
  const list = w => `<ul class="hd-l">${row('Sleep', 1, 'When you fell asleep and woke')}${row('Steps', 1, 'How active your day was')}${row('Heart rate and HRV', w, w ? 'Overnight' : 'Needs a watch')}${row('Breathing rate', w, w ? 'Overnight' : 'Needs a watch')}</ul>`;
  const top = (b, s, spin) => `<div class="hd-top">${spin ? '<span class="spin" aria-hidden="true"></span>' : `<i class="hd-dot ${k}"></i>`}<div><b>${b}</b><span>${s}</span></div></div>`;
  $('#hdBody').innerHTML = {
    no: top('Not connected', 'Your check-ins and sounds still work.') + '<p class="sub">Connect Apple Health and each morning shows when you fell asleep and woke. No watch? Your phone works too.</p><button class="sm-more solid" data-act="hlOpen">Connect Apple Health</button>',
    checking: top('Checking for a watch', 'This takes a few seconds.', 1),
    watch: top('Apple Watch', 'Last synced today, 6:20 am') + '<p class="sec-h">What mellow reads</p>' + list(1) + '<button class="link" data-act="hlSys">Change this in Apple Health ›</button>',
    phone: top('iPhone only', 'Last synced today, 6:20 am') + '<p class="sec-h">What mellow reads</p>' + list(0) + '<p class="fine">Have a watch? Wear it to bed and it shows up here on its own.</p><button class="link" data-act="hlCheckAgain">Check for a watch</button>',
    empty: top('Nothing yet', 'No sleep data has arrived.') + '<p class="sub">New to sleep tracking? Your first night shows up tomorrow. If not, open Apple Health, go to Sharing, then Apps, then mellow, and turn on Sleep.</p><button class="sm-more solid" data-act="hlSys">Open Apple Health</button><button class="link hd-c" data-act="hlCheckAgain">Check again</button>'
  }[k];
}
$('#hdDemo').addEventListener('click', e => { const b = e.target.closest('[data-hd]'); if (!b) return; haptic(5); D.hlSnooze = D.hlFresh = false; setHealthState(b.dataset.hd); });

/* week */
// It's Friday morning, so last night was Thursday and matches the summary. The weekend hasn't happened.
const NIGHTS = [['M', 6.7], ['T', 7.1], ['W', 0], ['T', 7.2], ['F', -1], ['S', -1], ['S', -1]];
const FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const nights = NIGHTS.map(([d, h], i) => {
  const b = document.createElement('button'); b.className = 'nt' + (h === 0 ? ' off' : h < 0 ? ' fut' : '');
  if (h < 0) b.disabled = true;
  b.setAttribute('aria-label', h > 0 ? `${FULL[i]}, ${h} hours` : h === 0 ? `${FULL[i]}, not recorded` : `${FULL[i]}, still to come`);
  b.innerHTML = `<span></span><em>${d}</em>`; $('#wk').appendChild(b);
  const lf = h > 0 ? lerp(.62, 1, clamp((h - 6) / 1.3)) : 1;
  const o = { el: b, inner: $('span', b), s: new Spring(lf, .6, 1), y: new Spring(0, .6, 1), lf, h, i };
  springs.push(o.s, o.y);
  if (h >= 0) {
    b.addEventListener('pointerdown', () => { o.s.target(lf * .92, .12); haptic(5); });
    b.addEventListener('pointerup', () => o.s.target(lf, .9));
    b.addEventListener('click', () => {
      $$('.nt').forEach(x => x.classList.toggle('sel', x === b));
      const hm = `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}m`;
      $('#wkNote').textContent = h ? `${FULL[i]}: ${hm} asleep. A bigger square means more sleep.` : `${FULL[i]}: not recorded. That's fine.`;
    });
  }
  return o;
});
async function playWeek(run) {
  const newest = nights[3];
  nights.forEach(n => { n.s.snap(n.lf); n.y.snap(0); n.el.classList.remove('sel'); });
  newest.s.snap(0); newest.y.snap(-260);
  $('#wkH').textContent = 'Last night drifted in'; $('#wkKick').textContent = 'This week';
  $('#wkSeason').textContent = 'See the season';
  $('#wkNote').textContent = ' ';
  await wait(reduced ? 80 : 650); if (run !== flowRun) return;
  newest.s.target(newest.lf, .75, 1); newest.y.target(0, .72, .86);
  await wait(540); if (run !== flowRun) return;
  haptic(12); newest.el.classList.add('sel');
  // The quilt takes the weight: nearer patches dip more and recover later.
  nights.slice(0, 3).forEach(n => {
    const d = Math.abs(n.i - 3), a = Math.max(0, 1 - d / 4);
    n.y.target(a * 7, .16); n.s.target(n.lf * (1 - a * .06), .16);
    setTimeout(() => { n.y.target(0, 1); n.s.target(n.lf, 1); }, 90 + d * 50);
  });
}
const seasonEl = $('#season');
const MONTHS = { 0: 'Aug', 1: 'Sep', 5: 'Oct', 10: 'Nov' };
let seasonN = 0;
for (let w = 0; w < 13; w++) {
  const lab = document.createElement('b'); lab.textContent = MONTHS[w] || ''; seasonEl.appendChild(lab);
  for (let dn = 0; dn < 7; dn++) {
    const c = document.createElement('i'), x = Math.abs((Math.sin((w * 7 + dn) * 12.9898) * 43758.5453) % 1), fut = w === 12 && dn > 3;
    if (fut) c.className = 'fut';
    else if (x < .07) c.className = 'off';
    else { c.style.setProperty('--o', (.42 + x * .58).toFixed(2)); seasonN++; }
    if (w === 8 && dn === 3) c.className = 'best';
    c.style.setProperty('--d', ((12 - w) * 28 + dn * 6) + 'ms');
    seasonEl.appendChild(c);
  }
}
$('#wkSeason').addEventListener('click', e => {
  const sc = $('.scr[data-s=week]'), on = sc.classList.toggle('show-season'); haptic(8);
  e.currentTarget.textContent = on ? 'Back to this week' : 'See the season';
  $('#wkKick').textContent = on ? 'This season. Best night in coral.' : 'This week';
  $('#wkH').textContent = on ? `${seasonN} nights in your sky` : 'Last night drifted in';
});

/* bed */
const ITEMS = [{ src: 'pillow', w: 190, x: 8, y: 46, r: -5 }, { src: 'assets/puff-cut.png', w: 196, x: 186, y: 22, r: 4 }];
const items = ITEMS.map(it => {
  const d = document.createElement('div'); d.className = 'it'; d.style.left = it.x + 'px'; d.style.top = it.y + 'px'; d.style.width = it.w + 'px';
  d.innerHTML = `<img alt="" src="${it.src === 'pillow' ? window.MELLOW_PILLOW : it.src}">`;
  $('#bedStack').appendChild(d);
  const o = { el: d, y: new Spring(-700, .75, .78), a: new Spring(0, .25), it }; springs.push(o.y, o.a); return o;
});
const bedDip = new Spring(1, .7, 1); springs.push(bedDip);
async function playBed(run) {
  items.forEach(o => { o.y.snap(-700); o.a.snap(0); });
  await wait(450);
  for (const o of items) {
    if (run !== flowRun) return;
    o.a.target(1); o.y.target(0, .72, .78);
    await wait(reduced ? 60 : 450);
    bedDip.target(.9, .13); haptic(12);
    await wait(120); bedDip.target(1, .9);
    await wait(280);
  }
}
$('#bedGo').addEventListener('click', () => { haptic(8); PT.forEach(n => { n.level = 0; n.el.classList.remove('on'); $$('.dots i', n.el).forEach(d => d.classList.remove('f')); n.s.target(1); n.el.setAttribute('aria-pressed', 'false'); }); $('#pickGo').textContent = 'Skip for now'; $('#pickHint').textContent = '\u00a0'; resetToday(); $$('.md, #mnTags button').forEach(x => x.classList.remove('on')); $('#mnSave').classList.remove('show'); $('#mnHint').textContent = 'Choose how you feel'; setDoor(D.door); go('open'); });

/* ---------- pitch page can jump between chapters ---------- */
addEventListener('message', e => {
  // Opened on its own, the prototype's reports reach this window too. Ignore our own messages.
  if (e.data && e.data.mellow) return;
  if (e.data && e.data.sound != null) { A.on = e.data.sound; if (A.on) audioInit(); else if (A.ctx) { A.air.g.gain.value = 0; A.tide.g.gain.value = 0; } if (A.on && state === 'sleep') setGain(A.tide.g, .3, 1.5); return; }
  if (e.data && e.data.door) { setDoor(e.data.door); if (!e.data.goto) { cancelOpen(); go('open'); return; } }
  if (!e.data || !e.data.goto) return;
  cancelOpen();
  BR.on = false;
  if (['winddown', 'breathe', 'sleep'].includes(e.data.goto)) S.night.snap(.74);
  if (['morning', 'summary'].includes(e.data.goto)) { S.dawn.snap(1); S.night.snap(1); }
  if (e.data.goto === 'evening') S.dawn.snap(0);
  if (e.data.goto === 'winddown') S.cover.snap(COVER_HIGH);
  if (e.data.goto === 'sleep') setTrack('Slow tide');
  go(e.data.goto);
});
const params = new URLSearchParams(location.search);

const glowEl = $('#glow');
/* ---------- frame ---------- */
let lastT = performance.now(), statT = 0, T = 0;
function frame(now) {
  // A frame's timestamp can predate the last reading, and a negative step would blow up the springs.
  const dt = clamp((now - lastT) / 1000, 0, .05); lastT = now; T += dt;
  brTick(dt);
  springs.forEach(s => s.step(dt));
  if (fluff > 0) { fluff = Math.max(0, fluff - dt * .9); }
  paintSky();
  const inflate = clamp(S.inflate.x, -.05, 1.1) + (fluff > 0 ? .34 * Math.sin(fluff * Math.PI) : 0);
  if (S.pa.x > .005 && S.py.x > -200) {
    drawPillow(inflate, 0, clamp(S.night.x * 1.25), clamp(S.dent.x, 0, 1.1), S.dx.x, S.dy.x, 1);
  }
  wrap.style.transform = `translate(${S.px.x}px,${S.py.x}px) scale(${S.ps.x})`;
  wrap.style.opacity = clamp(S.pa.x);
  covers.style.transform = `translateY(${S.cover.x}px)`;
  // The morning sheet never slides. It fades in and out in place.
  { const o = clamp(1 + S.morn.x / .8); mn.style.transform = 'none'; mn.style.opacity = o; mn.style.visibility = o < .02 ? 'hidden' : 'visible'; }
  $('#dim').style.opacity = clamp(S.dim.x);
  glowEl.style.setProperty('--b', clamp(S.inflate.x, -.05, 1.1).toFixed(3));
  patches.forEach(p => p.el.style.transform = `translate(${p.x.x.toFixed(2)}px,${p.y.x.toFixed(2)}px) scale(${p.s.x.toFixed(4)})`);
  // Cloud mode: each night is a cloud that grows evenly, so it never squashes.
  nights.forEach(n => n.inner.style.transform = `translateY(${n.y.x.toFixed(2)}px) ${stage.dataset.mascot === 'cloud' ? 'scale' : 'scaleY'}(${Math.max(0, n.s.x).toFixed(4)})`);
  items.forEach(o => { o.el.style.transform = `translateY(${o.y.x.toFixed(1)}px) rotate(${o.it.r}deg)`; o.el.style.opacity = clamp(o.a.x); });
  $('#bed').style.transform = `scaleY(${bedDip.x.toFixed(4)})`;
  if (SL.on && state === 'sleep') { SL.t += dt; $('#slBar').style.width = Math.min(100, 2 + SL.t * 1.4) + '%'; const s = Math.floor(SL.t); $('#slEl').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  if ((statT += dt) > .1) { statT = 0; send({ live: { ...last, x: +(last.name.startsWith('covers') ? S.cover.x : S.dent.x).toFixed(2), v: +(last.name.startsWith('covers') ? S.cover.v : S.dent.v).toFixed(1), tempo: tempo(), night: +S.night.x.toFixed(2) } }); }
  requestAnimationFrame(frame);
}
function buildHyp() {
  const el = $('#hyp'); if (!el || el.childElementCount) return;
  // Sample night in the proposed stage colours. Lanes make it readable as a night, not a barcode.
  const K = { a: [0, '#E8866C'], r: [1, '#A99BE6'], l: [2, '#7B6CCB'], d: [3, '#4C4184'] };
  // Adds up to the summary: 10:31 pm to 6:05 am, 22 minutes awake across two wake-ups, 7h 12m asleep.
  const SEG = [['l', 20], ['d', 55], ['l', 30], ['r', 15], ['l', 35], ['a', 8], ['d', 45], ['l', 28], ['r', 25], ['l', 20], ['a', 14], ['l', 30], ['r', 30], ['l', 25], ['d', 14], ['l', 30], ['r', 30]];
  const tot = SEG.reduce((a, s) => a + s[1], 0), W = 342, L = 46, lane = 26, svg = [];
  ['Awake', 'REM', 'Light', 'Deep'].forEach((n, i) => svg.push(`<text x="0" y="${i * lane + 13}" font-size="12" fill="currentColor" opacity=".7">${n}</text><rect x="${L}" y="${i * lane + 18}" width="${W - L}" height=".5" fill="currentColor" opacity=".14"/>`));
  let x = L, prev = null;
  SEG.forEach(([k, m]) => {
    const w = m / tot * (W - L), [ln, col] = K[k], y = ln * lane;
    if (prev !== null) { const a = Math.min(prev, ln), b = Math.max(prev, ln); svg.push(`<rect x="${(x - .6).toFixed(1)}" y="${a * lane + 8}" width="1.2" height="${(b - a) * lane}" fill="${col}" opacity=".45"/>`); }
    svg.push(`<rect x="${x.toFixed(1)}" y="${y + 1}" width="${Math.max(w, 2).toFixed(1)}" height="15" rx="3" fill="${col}"/>`);
    x += w; prev = ln;
  });
  ['10:31 pm', '2:18 am', '6:05 am'].forEach((t, i) => svg.push(`<text x="${i === 0 ? L : i === 1 ? (L + W) / 2 : W}" y="122" font-size="12" text-anchor="${i === 0 ? 'start' : i === 1 ? 'middle' : 'end'}" fill="currentColor" opacity=".7">${t}</text>`));
  el.innerHTML = `<svg viewBox="0 0 ${W} 126" width="100%" role="img" aria-label="Sleep stages from 10:31 pm to 6:05 am">${svg.join('')}</svg>`;
}
if (!gl) { wrap.style.display = 'none'; send({ noGL: 1 }); }
requestAnimationFrame(frame);
loadPillow().then(() => { buildMoods(); });
addEventListener('pointerdown', () => { if (A.on) audioInit(); }, true);
if (params.get('loop')) { S.night.snap(.95); S.pa.snap(1); S.px.snap(195); S.py.snap(320); S.ps.snap(.84); S.cover.snap(H + 60); $('#open').style.display = 'none'; }
setDoor(params.get('door') || 'dtc');
setTod(TODS.includes(params.get('tod')) ? params.get('tod') : todNow());
if (HD_ROW[params.get('health')]) D.health = params.get('health');
fillSleepRows(); drawNudges();
// ?resume=about shows someone who closed the app halfway: same step, same answers.
if (OB.has(params.get('resume'))) { $('#open').style.display = 'none'; setTimeout(() => { go(params.get('resume')); say('Picked up where you left off.'); }, 60); }
if (params.get('at')) $('#open').style.display = 'none';
if (!params.get('resume')) go(params.get('at') || 'open');
window.__mellow = { go, S, drawOpen, cancelOpen, get state() { return state; } };

/* ---------- ?mascot=1: the pillow as a character ---------- */
// Pose numbers follow the expression sheet on the plan page. The app supplies the scene (covers, halo), so the drawing keeps only the pillow.
/* ---------- ?mascot=real: the realistic pillow character (one photo + stitched face + blanket layers) ---------- */
// The same pillow image is used in every state. Only the face and the blanket change, as they would in the Rive file.
const MASCOT = params.get('mascot') || 'cloud';
if (MASCOT === 'cloud' && window.MellowCloud) {
  // Brand feedback, 2 Dec: no product as a character. A fluffy cloud carries the night; products stay products.
  const FOR = { welcome: 'awake', update: 'awake', signin: 'awake', match: 'awake', evening: 'drowsy', winddown: 'yawn', brset: 'yawn', breathe: 'breathe', sleep: 'asleep', lapse: 'drowsy', morning: 'morning', summary: 'morning', week: 'morning', today: 'morning', bed: 'morning' };
  stage.dataset.mascot = 'cloud';
  const pal = document.createElement('div'); pal.id = 'mzCloud'; wrap.appendChild(pal);
  const C = MellowCloud.build(pal, { state: FOR[state] || 'awake' });
  // Friendly clouds drift slowly behind every screen; they fade out after wind-down.
  MellowCloud.sky($('#sky'));
  // On the welcome pager the face follows the slide: breathing, waking up, then awake.
  const PGFACE = ['breathe', 'morning', 'awake'];
  const paint = () => C.set(stage.dataset.s === 'welcome' ? PGFACE[D.pgOrder[D.slide || 0]] : FOR[state] || 'awake');
  window.mellowCloudFace = paint;
  // Morning moods are cloud faces too: Rested, Fine, Foggy, Wired.
  const MOODFACE = { Rested: 'morning', Fine: 'awake', Foggy: 'drowsy', Wired: 'wired' };
  const moodClouds = () => $$('#moods .md').forEach(b => { const im = $('.md-im', b), n = b.textContent.trim(); if (!im || im.dataset.cloud) return; im.dataset.cloud = 1; im.innerHTML = ''; MellowCloud.build(im, { state: MOODFACE[n] || 'awake', still: 1 }); });
  moodClouds(); new MutationObserver(moodClouds).observe($('#moods'), { childList: true });
  // The trial check-in answers are cloud faces too. 'Not for me' stays calm, never sad.
  { const hc = $('#hlCloud'); if (hc) MellowCloud.build(hc, { state: 'awake', still: 1 }); }
  [['love', 'morning'], ['adjust', 'awake'], ['no', 'blink']].forEach(([k, f]) => { const el = $(`.ci-face.${k}`); if (el) { el.innerHTML = ''; MellowCloud.build(el, { state: f, still: 1 }); } });
  new MutationObserver(paint).observe(stage, { attributes: true, attributeFilter: ['data-s'] });
} else if (MASCOT === 'real' && window.MellowPillow) {
  const FOR = { welcome: 'awake', update: 'awake', signin: 'awake', match: 'awake', evening: 'drowsy', winddown: 'yawn', brset: 'yawn', breathe: 'breathe', sleep: 'asleep', lapse: 'drowsy', morning: 'morning', summary: 'morning', week: 'morning', today: 'morning', bed: 'morning' };
  stage.dataset.mascot = 'real';
  const pal = document.createElement('div'); pal.id = 'mzReal'; wrap.appendChild(pal);
  const P = MellowPillow.build(pal, { state: FOR[state] || 'awake' });
  const paint = () => P.set(FOR[state] || 'awake');
  new MutationObserver(paint).observe(stage, { attributes: true, attributeFilter: ['data-s'] });
  // Small places (owner card, order found) use a still, awake.
  const hero = $('.mt-im'); if (hero && !hero.classList.contains('photo')) { hero.innerHTML = ''; MellowPillow.build(hero, { state: 'awake', still: 1 }); }
  $$('.oc-im').forEach(el => { el.innerHTML = ''; MellowPillow.build(el, { state: 'awake', still: 1 }); });
} else if (MASCOT !== 'pillow' && window.MellowMascot) {
  const M = window.MellowMascot;
  const pose = (n, extra) => { const p = Object.assign({}, M.POSES[n - 1], extra || {}); delete p.back; delete p.front; delete p.blanket; if (p.prop === 'halo') delete p.prop; return p; };
  const FOR = { welcome: 1, update: 1, evening: 4, winddown: 5, breathe: 6, sleep: 8, lapse: 9, summary: 10, week: 10, today: 10, bed: 10 };
  const DARK = new Set(['winddown', 'breathe', 'sleep', 'lapse']);
  stage.dataset.mascot = '';
  const pal = document.createElement('div'); pal.id = 'mzPal'; wrap.appendChild(pal);
  let shown = '';
  const paint = () => {
    const n = FOR[state] || 4, dark = DARK.has(state), key = n + '' + dark;
    if (key === shown) return; shown = key;
    pal.innerHTML = M.draw(pose(n, { night: dark ? 1 : 0, dim: n === 9 ? .35 : n === 8 ? .75 : 1 }));
  };
  paint(); new MutationObserver(paint).observe(stage, { attributes: true, attributeFilter: ['data-s'] });
  const hero = $('.mt-im'); if (!hero.classList.contains('photo')) hero.innerHTML = M.draw(Object.assign({}, M.POSES[1]));
  $$('.oc-im').forEach(el => { el.innerHTML = M.draw(pose(11, { prop: null })); });
}
})();
