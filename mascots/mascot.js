/* mellow mascot: expression sheet.
   Body = flat drawing of the CloudAlign outline (centre + four corner puffs).
   The puffs act as paws. Face kit = eyes (dot, happy, closed, sleepy, line), tiny mouth, peach cheeks. */
(function () {
  var C = { plum: '#4D4184', soft: '#837BA9', cheek: '#FFA38B', night: '#241C52' };
  var LOBES = { tl: [46, 44], tr: [154, 44], bl: [46, 96], br: [154, 96] };

  function shapes(p) {
    var L = p.lobes || {};
    var s = '<rect x="26" y="22" width="148" height="96" rx="30"/>';
    Object.keys(LOBES).forEach(function (k) {
      var c = LOBES[k], o = L[k] || [0, 0, 0];
      s += '<ellipse cx="' + c[0] + '" cy="' + c[1] + '" rx="34" ry="31" transform="translate(' + o[0] + ' ' + o[1] + ') rotate(' + o[2] + ' ' + c[0] + ' ' + c[1] + ')"/>';
    });
    return s;
  }
  function bodyShapes(p, stroke) {
    var s = shapes(p);
    return stroke
      ? (function (c, w) { return '<g fill="' + c + '" stroke="' + c + '" stroke-width="' + w + '" stroke-linejoin="round">'; })(BIG || p.hard ? C.plum : '#8A80BE', BIG ? 14 : p.hard ? 6 : 4.4) + s + '</g>'
      : '<g fill="url(#pwBody)">' + s + '</g>';
  }

  var BIG = 0;
  var LN = 'fill="none" stroke="#4D4184" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"', LN2 = LN.replace('3.4', '2.6');
  function eye(x, y, kind) {
    switch (kind) {
      case 'dot': return '<circle cx="' + x + '" cy="' + y + '" r="' + (BIG ? 10 : 5.4) + '" fill="' + C.plum + '"/>' + (BIG ? '' : '<circle cx="' + (x + 1.8) + '" cy="' + (y - 1.8) + '" r="1.7" fill="#fff"/>');
      case 'happy': return '<path d="M' + (x - 7) + ' ' + (y + 2) + 'Q' + x + ' ' + (y - 7) + ' ' + (x + 7) + ' ' + (y + 2) + '" class="ln"/>';
      case 'closed': return '<path d="M' + (x - 7) + ' ' + (y - 1) + 'Q' + x + ' ' + (y + 6) + ' ' + (x + 7) + ' ' + (y - 1) + '" class="ln"/>';
      case 'sleepy': return '<path d="M' + (x - 7) + ' ' + y + 'H' + (x + 7) + '" class="ln"/><path d="M' + (x - 5) + ' ' + y + 'A5 5 0 0 0 ' + (x + 5) + ' ' + y + 'Z" fill="' + C.plum + '"/>';
      case 'line': return '<path d="M' + (x - 6) + ' ' + y + 'H' + (x + 6) + '" class="ln"/>';
    }
    return '';
  }

  function mouth(kind) {
    var x = 100, y = 79;
    switch (kind) {
      case 'smile': return '<path d="M' + (x - 6) + ' ' + y + 'Q' + x + ' ' + (y + 5) + ' ' + (x + 6) + ' ' + y + '" class="ln thin"/>';
      case 'o': return '<ellipse cx="' + x + '" cy="' + (y + 2) + '" rx="3.6" ry="4.6" fill="' + C.plum + '"/>';
      case 'grin': return '<path d="M' + (x - 9) + ' ' + y + 'Q' + x + ' ' + (y + 14) + ' ' + (x + 9) + ' ' + y + 'Z" fill="' + C.plum + '"/>';
      case 'flat': return '<path d="M' + (x - 4) + ' ' + (y + 1) + 'H' + (x + 4) + '" class="ln thin"/>';
    }
    return '';
  }

  function prop(kind, night) {
    switch (kind) {
      case 'halo': return '<circle cx="100" cy="70" r="92" fill="url(#pwHalo)"/>';
      case 'sound': return '<g class="ln thin" opacity=".75"><path d="M190 58q8 12 0 24"/><path d="M198 50q14 20 0 40"/><path d="M10 58q-8 12 0 24"/><path d="M2 50q-14 20 0 40"/></g>';
      case 'sparkle': return '<g fill="' + C.cheek + '"><path d="M188 22l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/><path d="M14 30l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/></g>';
      case 'gift': return '<g transform="translate(146 96) scale(1.3)"><rect x="0" y="6" width="30" height="24" rx="4" fill="' + C.cheek + '"/><rect x="-2" y="2" width="34" height="8" rx="3" fill="#FFCEC2"/><rect x="13" y="2" width="5" height="28" fill="' + C.plum + '" opacity=".55"/><path d="M15 2c-8-10-16-2-8 0M16 2c8-10 16-2 8 0" class="ln thin"/></g>';
      case 'heart': return '<path d="M100 8c-4-8-16-5-14 4 1 6 14 13 14 13s13-7 14-13c2-9-10-12-14-4z" fill="' + C.cheek + '"/>';
    }
    return '';
  }


  /* volume: soft shading inside the outline, a highlight on each puff, and the two pinch creases */
  var UID = 0;
  function volume(p) {
    var id = 'pwc' + (++UID), L = p.lobes || {}, hi = '';
    Object.keys(LOBES).forEach(function (k) {
      var c = LOBES[k], o = L[k] || [0, 0, 0], top = k[0] === 't';
      hi += '<ellipse cx="' + (c[0] - 6) + '" cy="' + (c[1] - (top ? 14 : 8)) + '" rx="' + (top ? 17 : 13) + '" ry="' + (top ? 10 : 7) + '" fill="#fff" opacity="' + (top ? .95 : .6) + '" transform="translate(' + o[0] + ' ' + o[1] + ') rotate(' + o[2] + ' ' + c[0] + ' ' + c[1] + ')"/>';
    });
    return '<clipPath id="' + id + '">' + shapes(p) + '</clipPath><g clip-path="url(#' + id + ')">' +
      '<ellipse cx="100" cy="134" rx="98" ry="30" fill="#C9C1EC" opacity=".55" filter="url(#pwBlur8)"/>' +
      '<g filter="url(#pwBlur3)">' + hi + '</g>' +
      '<g fill="none" stroke="#CFC7EC" stroke-width="2.4" stroke-linecap="round" filter="url(#pwBlur1)"><path d="M86 23Q100 33 114 23"/><path d="M86 118Q100 108 114 118"/><path d="M27 64Q34 70 27 76" opacity=".45"/><path d="M173 64Q166 70 173 76" opacity=".45"/></g></g>';
  }

  /* scene elements: behind the pillow, or in front of it */
  function back(kind) {
    switch (kind) {
      case 'glow': return '<circle cx="100" cy="72" r="100" fill="url(#pwGlow)"/>';
      case 'flaps': return '<g fill="#EFE3D8" stroke="#8A80BE" stroke-width="3" stroke-linejoin="round"><path d="M10 98L-16 70L36 66L44 98Z"/><path d="M190 98L216 70L164 66L156 98Z"/></g>';
      case 'waves': return '<g fill="none" stroke="#A79BE2" stroke-width="2"><ellipse cx="100" cy="72" rx="118" ry="76" opacity=".35"/><ellipse cx="100" cy="72" rx="140" ry="94" opacity=".2"/><ellipse cx="100" cy="72" rx="162" ry="112" opacity=".1"/></g>';
      case 'window': return '<g fill="#FFFFFF"><path d="M120 -60H190L90 200H20Z" opacity=".35"/><path d="M205 -60H240L140 200H105Z" opacity=".25"/></g>';
    }
    return '';
  }
  function front(kind) {
    switch (kind) {
      case 'box': return '<rect x="6" y="96" width="188" height="70" rx="8" fill="#F6ECE3" stroke="#8A80BE" stroke-width="3"/><path d="M6 110H194" stroke="#E2D2C4" stroke-width="2"/><rect x="88" y="120" width="24" height="5" rx="2.5" fill="#C0C2E7"/>';
      case 'folded': return '<rect x="22" y="110" width="156" height="17" rx="8.5" fill="#4D4184" stroke="#6E62AE" stroke-width="2"/><rect x="28" y="124" width="144" height="17" rx="8.5" fill="#5A4E99" stroke="#6E62AE" stroke-width="2"/><path d="M34 118.5H166M40 132.5H160" stroke="#8A80BE" stroke-width="1.6" stroke-dasharray="4 5"/>';
      case 'loft': return '<g fill="none" stroke="#FFA38B" stroke-width="2.4" stroke-linecap="round" opacity=".7"><path d="M60 136q10-6 20 0"/><path d="M90 140q10-6 20 0"/><path d="M120 136q10-6 20 0"/></g>';
    }
    return '';
  }

  function blanket(y, night) {
    var f = night ? '#4D4184' : '#C0C2E7', st = night ? '#6E62AE' : '#A9ACDA';
    return '<path d="M-140 ' + y + 'Q-20 ' + (y + 8) + ' -20 ' + y + 'Q50 ' + (y - 8) + ' 100 ' + y + 'T220 ' + y + 'T340 ' + y + 'V280H-140Z" fill="' + f + '"/>' +
      '<path d="M-140 ' + (y + 12) + 'Q-20 ' + (y + 20) + ' -20 ' + (y + 12) + 'Q50 ' + (y + 4) + ' 100 ' + (y + 12) + 'T220 ' + (y + 12) + 'T340 ' + (y + 12) + '" fill="none" stroke="' + st + '" stroke-width="2" stroke-dasharray="5 6"/>';
  }

  function draw(p, big) {
    BIG = big ? 1 : 0;
    var b = p.body || {}, sx = b.sx || 1, sy = b.sy || 1, rot = b.rot || 0, dy = b.dy || 0, sc = b.s || 1;
    var look = p.look || [0, 0];
    var tf = 'translate(100 ' + (128 + dy) + ') rotate(' + rot + ') scale(' + (sx * sc) + ' ' + (sy * sc) + ') translate(-100 -128)';
    var face = eye(84 + look[0], 64 + look[1], p.eyes) + eye(116 + look[0], 64 + look[1], p.eyes) + mouth(p.mouth);
    if (big) face = eye(80, 62, 'dot') + eye(120, 62, 'dot');
    else if (p.cheeks) face = '<ellipse cx="70" cy="77" rx="9" ry="5.5" fill="' + C.cheek + '" filter="url(#pwBlur1)" opacity=".6"/><ellipse cx="130" cy="77" rx="9" ry="5.5" fill="' + C.cheek + '" filter="url(#pwBlur1)" opacity=".6"/>' + face;
    return ('<svg viewBox="-24 -20 248 172" role="img" aria-label="' + p.name + '">' +
      (p.prop === 'halo' ? prop('halo') : '') + back(p.back) +
      (p.front === 'box' ? '' : '<ellipse cx="100" cy="' + (p.lift ? 140 : 134) + '" rx="' + (p.lift ? 52 : 70) + '" ry="7" fill="' + (p.night ? '#000' : '#4D4184') + '" filter="url(#pwBlur3)" opacity="' + (p.night ? .35 : .14) + '"/>') +
      '<g opacity="' + (p.dim || 1) + '"><g transform="' + tf + '">' + (p.night && !big ? '<g fill="#A79BE2" filter="url(#pwBlur8)" opacity=".55">' + shapes(p) + '</g>' : '') + bodyShapes(p, true) + bodyShapes(p) + (big ? '' : volume(p)) + face + '</g>' +
      (p.prop && p.prop !== 'halo' ? prop(p.prop, p.night) : '') +
      (p.blanket ? blanket(p.blanket, p.night) : '') + front(p.front) + '</g></svg>').replace(/class="ln thin"/g, LN2).replace(/class="ln"/g, LN);
  }

  var POSES = [
    { n: 1, name: 'Hello', where: 'Welcome', how: 'Open eyes and a smile. One puff lifts to wave.',
      eyes: 'dot', mouth: 'smile', cheeks: 1, back: 'glow', lobes: { tr: [18, -24, 38] } },
    { n: 2, name: "It's me", where: 'Order found', how: 'Peeks out of its own mellow box with happy eyes. Your pillow says hi.',
      eyes: 'happy', mouth: 'smile', cheeks: 1, back: 'flaps', front: 'box', lobes: { tl: [10, 6, -14], tr: [-10, 6, 14] }, body: { dy: -6 } },
    { n: 3, name: 'Curious', where: 'Not an owner yet', how: 'A small head tilt and open eyes. Friendly, never a sales pitch.',
      eyes: 'dot', mouth: 'none', look: [4, -2], body: { rot: -9 } },
    { n: 4, name: 'Getting sleepy', where: 'Tonight', how: 'Half-closed eyes and a soft smile. The blanket waits, folded at its feet.',
      eyes: 'sleepy', mouth: 'smile', cheeks: 1, night: 1, front: 'folded', body: { sy: .93, dy: -10 }, lobes: { tl: [0, 4, 0], tr: [0, 4, 0] } },
    { n: 5, name: 'Yawn', where: 'Pull up the blanket', how: 'A yawn as the blanket comes up. Wind-down starts.',
      eyes: 'closed', mouth: 'o', cheeks: 1, night: 1, blanket: 100, hard: 1 },
    { n: 6, name: 'Breathing', where: 'Breathe', how: 'Small and dim inside the halo. The halo leads; the pillow only rests.',
      eyes: 'closed', mouth: 'none', night: 1, prop: 'halo', dim: .7, hard: 1, body: { s: .78, dy: -14 } },
    { n: 7, name: 'Listening', where: 'Sound playing', how: 'Closed eyes, content. Soft sound rings move out around it.',
      eyes: 'closed', mouth: 'smile', cheeks: 1, night: 1, back: 'waves' },
    { n: 8, name: 'Asleep', where: 'Sleep screen', how: 'Tucked in up to the eyes. Dim, and it stays still.',
      eyes: 'line', mouth: 'none', night: 1, blanket: 76, dim: .6 },
    { n: 9, name: 'Still asleep', where: '3 am, back to sleep', how: 'Almost invisible. It never wakes you.',
      eyes: 'line', mouth: 'none', night: 2, blanket: 76, dim: .22 },
    { n: 10, name: 'Good morning', where: 'Morning', how: 'A big stretch in warm window light. Both top puffs reach up.',
      eyes: 'dot', mouth: 'smile', cheeks: 1, warm: 1, back: 'window', lobes: { tl: [-8, -14, -18], tr: [8, -14, 18] }, body: { sy: 1.05 } },
    { n: 11, name: 'Freshly fluffed', where: 'Care tip', how: 'Lifted on a little loft, puffed up and proud, like a pillow you just fluffed.',
      eyes: 'happy', mouth: 'smile', cheeks: 1, prop: 'sparkle', front: 'loft', lift: 1, body: { sx: 1.05, sy: 1.08, dy: -12 }, lobes: { tl: [-4, -4, 0], tr: [4, -4, 0], bl: [-4, 2, 0], br: [4, 2, 0] } },
    { n: 12, name: 'A gift', where: 'Night 7 reward', how: 'A big grin, with your $20 tucked under one puff.',
      eyes: 'happy', mouth: 'grin', cheeks: 1, prop: 'gift', lobes: { br: [6, -12, 18] } }
  ];


  /* shared gradients and filters, added once per page */
  if (!document.getElementById('pwBody')) {
    var d = document.createElement('div');
    d.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
      '<linearGradient id="pwBody" gradientUnits="userSpaceOnUse" x1="0" y1="10" x2="0" y2="130"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="#FBF7F4"/><stop offset="1" stop-color="#E4E0F5"/></linearGradient>' +
      '<filter id="pwBlur1" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter><filter id="pwBlur3" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.5"/></filter><filter id="pwBlur8" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8"/></filter>' +
      '<radialGradient id="pwGlow"><stop offset="0" stop-color="#FFCEC2" stop-opacity=".9"/><stop offset=".6" stop-color="#FFE3DA" stop-opacity=".45"/><stop offset="1" stop-color="#FFE3DA" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="pwHalo"><stop offset="0" stop-color="#FFCEC2" stop-opacity=".55"/><stop offset=".55" stop-color="#A79BE2" stop-opacity=".25"/><stop offset="1" stop-color="#A79BE2" stop-opacity="0"/></radialGradient>' +
      '</defs></svg>';
    (document.body || document.documentElement).appendChild(d.firstChild);
  }
  window.MellowMascot = { draw: draw, POSES: POSES };

  var sheet = document.getElementById('pwSheet');
  if (sheet) sheet.innerHTML = POSES.map(function (p) {
    var bg = p.night === 2 ? 'pw-n2' : p.night ? 'pw-n' : p.warm ? 'pw-w' : '';
    return '<figure class="pw-card"><div class="pw-art ' + bg + '">' + draw(p) + '</div><figcaption><span class="pw-num">' + p.n + ' · ' + p.where + '</span><b>' + p.name + '</b><span>' + p.how + '</span></figcaption></figure>';
  }).join('');

  var sizes = document.getElementById('pwSizes');
  if (sizes) sizes.innerHTML = [160, 56, 24].map(function (s) {
    return '<div class="pw-size"><div style="width:' + s + 'px">' + draw(s < 60 ? { name: 'Icon', eyes: 'dot' } : POSES[0], s < 60) + '</div><span>' + s + ' px' + (s < 60 ? ', icon version' : '') + '</span></div>';
  }).join('') + '<div class="pw-size pw-size-n"><div style="width:56px">' + draw({ name: 'Icon', eyes: 'dot', night: 1 }, 1) + '</div><span>56 px, night</span></div>';
})();

/* ---------- MellowPillow: one real pillow photo + one stitched face kit + a blanket layer ----------
   Every emotion uses the SAME pillow image. Only the face (vector stitches) and the blanket change.
   This is also the layer plan for the app: pillow.png, blanket.png, face as vectors (Rive). */
(function () {
  var BASE = (document.currentScript && document.currentScript.src || '').replace(/mascot\.js.*$/, '') || 'mascots/';
  var PLUM = '#4D4184', BLUSH = '#FFA38B';
  // Face geometry in an 800 x 800 box that matches pillow.png exactly.
  var EY = 438, EL = 328, ER = 474, MX = 401, MY = 468;
  function eye(kind, x) {
    if (kind === 'dot') return '<circle cx="' + x + '" cy="' + EY + '" r="11.5" fill="' + PLUM + '"/>';
    if (kind === 'closed') return '<path d="M' + (x - 25) + ' ' + (EY - 5) + 'q25 20 50 0"/>';
    if (kind === 'happy') return '<path d="M' + (x - 21) + ' ' + (EY + 9) + 'q21 -28 42 0"/>';
    if (kind === 'heavy') return '<path d="M' + (x - 26) + ' ' + EY + 'h52"/><path d="M' + (x - 16) + ' ' + (EY + 1) + 'q16 8 32 0" opacity=".55"/>';
    return '';
  }
  function mouth(kind) {
    if (kind === 'smile') return '<path d="M' + (MX - 16) + ' ' + MY + 'q16 13 32 0"/>';
    if (kind === 'tiny') return '<path d="M' + (MX - 8) + ' ' + MY + 'q8 6 16 0"/>';
    if (kind === 'yawn') return '<ellipse cx="' + MX + '" cy="' + (MY + 4) + '" rx="9" ry="12" fill="#3A2F6B"/>';
    if (kind === 'open') return '<ellipse cx="' + MX + '" cy="' + (MY + 2) + '" rx="5" ry="6" fill="#3A2F6B"/>';
    if (kind === 'grin') return '<path d="M' + (MX - 17) + ' ' + (MY - 2) + 'q17 7 34 0q-3 19 -17 19q-14 0 -17 -19z" fill="#3A2F6B" stroke="#3A2F6B" stroke-width="3"/><ellipse cx="' + MX + '" cy="' + (MY + 12) + '" rx="7" ry="3.6" fill="#F2A196" stroke="none"/>';
    return '';
  }
  var FACES = {
    awake:   { eyes: 'dot',    mouth: 'smile', blush: 1 },
    blink:   { eyes: 'closed', mouth: 'smile', blush: 1 },
    drowsy:  { eyes: 'heavy',  mouth: 'tiny',  blush: .8 },
    yawn:    { eyes: 'happy',  mouth: 'yawn',  blush: .9 },
    breathe: { eyes: 'closed', mouth: '',      blush: .7 },
    asleep:  { eyes: 'closed', mouth: 'open',  blush: .6 },
    morning: { eyes: 'happy',  mouth: 'grin',  blush: 1 }
  };
  function faceImg(k) { return BASE + 'img/knit/face/web/' + k + '.png?v=1'; }
  function face(k) {
    if (!FACES[k]) k = 'awake'; return '<img alt="" src="' + faceImg(k) + '">';
    var f = FACES[k] || FACES.awake;
    return '<svg viewBox="0 0 800 800" aria-hidden="true">' +
      '<defs><filter id="mpSoft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2"/></filter></defs><g class="mp-blush" filter="url(#mpSoft)" opacity="' + (.6 * f.blush) + '"><circle cx="' + (EL - 44) + '" cy="' + (EY + 34) + '" r="16" fill="' + BLUSH + '"/><circle cx="' + (ER + 44) + '" cy="' + (EY + 34) + '" r="16" fill="' + BLUSH + '"/></g>' +
      '<g class="mp-thread" fill="none" stroke="' + PLUM + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">' +
      eye(f.eyes, EL) + eye(f.eyes, ER) + mouth(f.mouth) + '</g></svg>';
  }
  var CSS = '' +
    '.mp{position:relative;width:100%;aspect-ratio:1;transform-origin:50% 64%}' +
    '.mp>*{position:absolute;inset:0;width:100%;height:100%}' +
    '.mp-glow{background:radial-gradient(closest-side,rgba(255,206,194,.0),rgba(255,206,194,0));transition:background 1.2s}' +
    '.mp-art{filter:drop-shadow(0 16px 16px rgba(36,28,82,.28));transition:filter 1.2s}.mp-art>*{position:absolute;inset:0;width:100%;height:100%}.mp-pillow{object-fit:contain}' +
    '.mp-face img,.mp-face svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.mp-face img{opacity:0;transition:opacity .35s}.mp-face img.on{opacity:1}.mp-face img.blink{transition:opacity .06s}' +
    
    
    '.mp-face .mp-thread path,.mp-face .mp-thread circle{stroke-dasharray:none}' +
    '.mp-blanket{object-fit:contain;transform:translateY(40%);opacity:0;transition:transform 1.4s cubic-bezier(.22,1,.36,1),opacity .6s}' +
    '.mp[data-k=yawn] .mp-blanket{transform:translateY(9%);opacity:1}' +
    '.mp[data-k=asleep] .mp-blanket{transform:translateY(6.5%);opacity:1}' +
    '.mp[data-k=drowsy] .mp-art{filter:drop-shadow(0 16px 16px rgba(36,28,82,.3)) brightness(.95) sepia(.08)}' +
    '.mp[data-k=yawn] .mp-art{filter:drop-shadow(0 16px 16px rgba(0,0,0,.3)) brightness(.9) sepia(.12)}' +
    '.mp[data-k=breathe] .mp-art{filter:drop-shadow(0 0 30px rgba(255,206,194,.55)) brightness(.95) sepia(.18)}' +
    '.mp[data-k=breathe] .mp-glow{background:radial-gradient(closest-side,rgba(255,206,194,.45),rgba(227,227,255,.12) 70%,rgba(227,227,255,0))}' +
    '.mp[data-k=asleep] .mp-art{filter:drop-shadow(0 0 18px rgba(227,227,255,.25)) brightness(.86) sepia(.1) hue-rotate(-8deg)}.mp[data-k=asleep] .mp-blanket{filter:brightness(.8)}' +
    '.mp[data-k=asleep] .mp-face{opacity:.75}' +
    '.mp[data-k=morning] .mp-art{filter:drop-shadow(0 16px 16px rgba(36,28,82,.22)) brightness(1.04)}' +
    '.mp.anim[data-k=awake]{animation:mpFloat 3.6s ease-in-out infinite}' +
    '.mp.anim[data-k=drowsy]{animation:mpNod 6s ease-in-out infinite}' +
    '.mp.anim[data-k=yawn]{animation:mpYawn 5.5s ease-in-out infinite}' +
    '.mp.anim[data-k=breathe]{animation:mpBreath 8s ease-in-out infinite}' +
    '.mp.anim[data-k=asleep]{animation:mpSleep 6s ease-in-out infinite}' +
    '.mp.anim[data-k=morning]{animation:mpHop 2.6s ease-in-out 1 both}' +
    '@keyframes mpFloat{50%{transform:translateY(-1.2%)}}' +
    '@keyframes mpNod{0%,100%{transform:translateY(1%) rotate(-1deg)}40%{transform:translateY(2%) rotate(-3.5deg)}70%{transform:translateY(1.2%) rotate(-1.5deg)}}' +
    '@keyframes mpYawn{0%,35%,100%{transform:scale(1)}55%{transform:translateY(-.6%) scale(.98,1.05)}80%{transform:scale(1.01,.99)}}' +
    '@keyframes mpBreath{0%,100%{transform:scale(.97)}50%{transform:scale(1.05)}}' +
    '@keyframes mpSleep{0%,100%{transform:scale(1)}50%{transform:scale(1.02)}}' +
    '@keyframes mpHop{25%{transform:scale(1.04,.95)}45%{transform:translateY(-3.2%) scale(.97,1.04)}65%{transform:scale(1.03,.97)}80%,100%{transform:none}}' +
    '@media (prefers-reduced-motion:reduce){.mp.anim{animation:none!important}.mp-blanket{transition:none}}';
  function css() { if (document.getElementById('mpStyle')) return; var s = document.createElement('style'); s.id = 'mpStyle'; s.textContent = CSS; document.head.appendChild(s); }
  // Build one layered pillow inside el. Returns { set(state), el }.
  function build(el, opt) {
    css(); opt = opt || {};
    var root = document.createElement('div'); root.className = 'mp' + (opt.still ? '' : ' anim');
    root.innerHTML = '<div class="mp-glow"></div><div class="mp-art"><img class="mp-pillow" alt="" src="' + BASE + 'img/knit/pillow-800.png?v=1">' +
      '<div class="mp-face"></div></div><img class="mp-blanket" alt="" src="' + BASE + 'img/knit/blanket-800.png?v=3">';
    el.appendChild(root);
    var faceEl = root.querySelector('.mp-face'), cur = '', blinkT = 0, IM = {};
    Object.keys(FACES).forEach(function (k) { var im = document.createElement('img'); im.alt = ''; im.src = faceImg(k); IM[k] = im; faceEl.appendChild(im); });
    function blink() {
      clearTimeout(blinkT); if (opt.still) return;
      blinkT = setTimeout(function () {
        if (cur !== 'awake') return;
        IM.blink.classList.add('on', 'blink'); IM.awake.classList.add('blink'); IM.awake.classList.remove('on');
        setTimeout(function () { if (cur === 'awake') { IM.awake.classList.add('on'); IM.blink.classList.remove('on'); } setTimeout(function () { IM.blink.classList.remove('blink'); IM.awake.classList.remove('blink'); }, 120); blink(); }, 150);
      }, 2200 + Math.random() * 2200);
    }
    function set(k) {
      if (k === cur) return; cur = k; root.dataset.k = k;
      Object.keys(IM).forEach(function (n) { IM[n].classList.toggle('on', n === k); });
      root.style.animation = 'none'; void root.offsetWidth; root.style.animation = '';
      blink();
    }
    set(opt.state || 'awake');
    return { set: set, el: root };
  }
  window.MellowPillow = { build: build, face: face, FACES: FACES };
})();

/* ---------- MellowCloud: one fluffy cloud + one felted face kit + a drifting sky ----------
   Brand feedback (2 Dec): no product as a character. The character is a soft cotton cloud.
   Every emotion uses the SAME cloud image (img/cloud/web/cloud.png); only the face layer changes.
   MellowCloud.sky(el) adds small faceless clouds that drift slowly behind a screen. */
(function () {
  var BASE = (document.currentScript && document.currentScript.src || '').replace(/mascot\.js.*$/, '') || 'mascots/';
  var V = '?v=c12', STATES = ['awake', 'blink', 'drowsy', 'yawn', 'breathe', 'asleep', 'morning', 'wired'];
  function src(k) { return BASE + 'img/cloud/web/' + k + '.png' + V; }
  var CSS = '' +
    '.mc{position:relative;width:100%;aspect-ratio:1;transform-origin:50% 60%}' +
    '.mc>*{position:absolute;inset:0;width:100%;height:100%}' +
    '.mc-glow{border-radius:50%;background:radial-gradient(closest-side,rgba(255,206,194,0),rgba(255,206,194,0));transition:background 1.4s}' +
    '.mc-art{filter:drop-shadow(0 18px 22px rgba(77,65,132,.22));transition:filter 1.4s}.mc-art img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}' +
    '.mc-face img{opacity:0;transition:opacity .4s}.mc-face img.on{opacity:1}.mc-face img.blink{transition:opacity .06s}' +
    '.mc[data-k=drowsy] .mc-art{filter:drop-shadow(0 18px 22px rgba(77,65,132,.26)) brightness(.96) saturate(.95)}' +
    '.mc[data-k=yawn] .mc-art{filter:drop-shadow(0 16px 26px rgba(20,14,50,.35)) brightness(.9) hue-rotate(-6deg)}' +
    '.mc[data-k=breathe] .mc-art{filter:drop-shadow(0 0 34px rgba(255,206,194,.5)) brightness(.92)}' +
    '.mc[data-k=breathe] .mc-glow{background:radial-gradient(closest-side,rgba(255,206,194,.42),rgba(227,227,255,.12) 70%,rgba(227,227,255,0))}' +
    '.mc[data-k=asleep] .mc-art{filter:drop-shadow(0 0 22px rgba(227,227,255,.22)) brightness(.8) saturate(.85) hue-rotate(-10deg)}' +
    '.mc[data-k=asleep] .mc-face{opacity:.8}' +
    '.mc[data-k=morning] .mc-art{filter:drop-shadow(0 18px 22px rgba(255,163,139,.3)) brightness(1.04)}' +
    '.mc.anim[data-k=wired]{animation:mcWired 2.4s ease-in-out infinite}@keyframes mcWired{0%,100%{transform:translateX(0)}20%{transform:translateX(-.6%)}40%{transform:translateX(.6%)}60%{transform:translateX(-.3%)}}' +
    '.mc[data-k=morning] .mc-glow{background:radial-gradient(closest-side,rgba(255,206,194,.35),rgba(255,206,194,0))}' +
    '.mc.anim[data-k=awake]{animation:mcFloat 5s ease-in-out infinite}' +
    '.mc.anim[data-k=drowsy]{animation:mcDrift 7s ease-in-out infinite}' +
    '.mc.anim[data-k=yawn]{animation:mcYawn 5.5s ease-in-out infinite}' +
    '.mc.anim[data-k=breathe]{animation:mcBreath 8s ease-in-out infinite}' +
    '.mc.anim[data-k=asleep]{animation:mcSleep 7s ease-in-out infinite}' +
    '.mc.anim[data-k=morning]{animation:mcHop 2.6s ease-in-out 1 both}' +
    '@keyframes mcFloat{0%,100%{transform:translate(0,0)}35%{transform:translate(.8%,-1.6%)}70%{transform:translate(-.6%,-.6%)}}' +
    '@keyframes mcDrift{0%,100%{transform:translate(0,.6%) rotate(-.5deg)}50%{transform:translate(1.4%,1.6%) rotate(-2deg)}}' +
    '@keyframes mcYawn{0%,35%,100%{transform:scale(1)}55%{transform:translateY(-.8%) scale(.97,1.06)}80%{transform:scale(1.02,.98)}}' +
    '@keyframes mcBreath{0%,100%{transform:scale(.96)}50%{transform:scale(1.06)}}' +
    '@keyframes mcSleep{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(.8%) scale(1.02,.99)}}' +
    '@keyframes mcHop{25%{transform:scale(1.05,.94)}45%{transform:translateY(-3.5%) scale(.96,1.05)}65%{transform:scale(1.03,.97)}80%,100%{transform:none}}' +
    '.mc-sky{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:0}' +
    '.mc-sky img{position:absolute;left:0;width:var(--w);opacity:var(--o);filter:blur(var(--b));animation:mcSky var(--t) linear infinite;animation-delay:var(--d)}' +
    '@keyframes mcSky{from{transform:translateX(-120%)}to{transform:translateX(var(--to))}}' +
    '@media (prefers-reduced-motion:reduce){.mc.anim,.mc-sky img{animation:none!important}}';
  function css() { if (document.getElementById('mcStyle')) return; var s = document.createElement('style'); s.id = 'mcStyle'; s.textContent = CSS; document.head.appendChild(s); }
  function build(el, opt) {
    css(); opt = opt || {};
    var root = document.createElement('div'); root.className = 'mc' + (opt.still ? '' : ' anim');
    root.innerHTML = '<div class="mc-glow"></div><div class="mc-art"><img alt="" src="' + src('cloud') + '"><div class="mc-face"></div></div>';
    el.appendChild(root);
    var faceEl = root.querySelector('.mc-face'), cur = '', blinkT = 0, IM = {};
    STATES.forEach(function (k) { var im = document.createElement('img'); im.alt = ''; im.src = src(k); IM[k] = im; faceEl.appendChild(im); });
    function blink() {
      clearTimeout(blinkT); if (opt.still) return;
      blinkT = setTimeout(function () {
        if (cur !== 'awake') return;
        IM.blink.classList.add('on', 'blink'); IM.awake.classList.add('blink'); IM.awake.classList.remove('on');
        setTimeout(function () { if (cur === 'awake') { IM.awake.classList.add('on'); IM.blink.classList.remove('on'); } setTimeout(function () { IM.blink.classList.remove('blink'); IM.awake.classList.remove('blink'); }, 120); blink(); }, 150);
      }, 2400 + Math.random() * 2400);
    }
    function set(k) {
      if (STATES.indexOf(k) < 0) k = 'awake';
      if (k === cur) return; cur = k; root.dataset.k = k;
      Object.keys(IM).forEach(function (n) { IM[n].classList.toggle('on', n === k); });
      root.style.animation = 'none'; void root.offsetWidth; root.style.animation = '';
      blink();
    }
    set(opt.state || 'awake');
    return { set: set, el: root };
  }
  // A few small faceless clouds drifting slowly left to right behind the content.
  function sky(el, opt) {
    css(); opt = opt || {};
    var s = document.createElement('div'); s.className = 'mc-sky'; s.setAttribute('aria-hidden', 'true');
    var C = opt.clouds || [
      { top: '6%', w: '34%', o: .5, b: '1px', t: '70s', d: '-20s' },
      { top: '22%', w: '20%', o: .35, b: '2px', t: '95s', d: '-60s' },
      { top: '48%', w: '26%', o: .28, b: '3px', t: '120s', d: '-35s' },
      { top: '70%', w: '16%', o: .3, b: '2px', t: '85s', d: '-75s' }
    ];
    s.innerHTML = C.map(function (c) { return '<img alt="" src="' + src('cloud') + '" style="top:' + c.top + ';--w:' + c.w + ';--o:' + c.o + ';--b:' + c.b + ';--t:' + c.t + ';--d:' + c.d + ';--to:' + (100 / parseFloat(c.w) * 100 + 20) + '%">'; }).join('');
    el.insertBefore(s, el.firstChild);
    return s;
  }
  window.MellowCloud = { build: build, sky: sky, STATES: STATES };
})();
