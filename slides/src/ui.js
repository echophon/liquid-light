// Controls, pointers, keyboard, adaptive quality and the frame loop. main.js makes the engine, then calls LL.boot.
window.LL = window.LL || {};
LL.boot = (E) => {
  const $ = (id) => document.getElementById(id), KEY = 'liquid-slides-v5';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const set = { ...LL.DEFAULTS, ...(calm ? { autoPace: .15, heat: .4 } : {}), ...load() };
  if (!LL.KITS.some((k) => k.name === set.kit)) set.kit = LL.DEFAULTS.kit;
  if (!LL.SLIDE.mounts[set.mount]) set.mount = LL.DEFAULTS.mount;
  const pose = { tool: 'water', dye: 'blue', oil: 'yellow', alc: 'clear', raw: 'crimson', layer: 0 };   // the bottle for water, oil, alcohol and raw dye, and the layer a needle reaches
  const bottle = () => ({ oil: 'oil', alcohol: 'alc', dye: 'raw' })[pose.tool] || 'dye';
  let noteTimer, saveTimer, best = 0;   // best: the highest detail not yet found too slow
  const note = (t, stuck, ms = 1800) => { const n = $('note'); n.textContent = t; n.classList.toggle('stuck', !!stuck); n.classList.add('on'); clearTimeout(noteTimer); if (!stuck) noteTimer = setTimeout(() => n.classList.remove('on'), ms); };
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch {} }, 300); };

  const stage = $('stage');
  const small = Math.min(screen.width, screen.height) < 600 || matchMedia('(pointer: coarse)').matches;
  const tierOf = () => { const i = E.TIERS.findIndex((t) => t.name === set.detail); return i >= 0 ? i : small ? 3 : 1; };
  E.start(tierOf()); E.setWindow(LL.SLIDE.mounts[set.mount]);
  const S = LL.createShow(E, set); S.newSlide();
  if (set.auto) S.autoOn();

  /* ---------- tray ---------- */
  const TOOLS = [
    ['water', 'Water', '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>'],
    ['alcohol', 'Alcohol', '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" stroke-dasharray="3 2.2"/>'],
    ['dye', 'Dye', '<path d="M10 2h4v7l2 3v2h-8v-2l2-3z"/><path d="M12 17c1.4 1.7 2 2.7 2 3.6a2 2 0 0 1-4 0c0-.9.6-1.9 2-3.6z" fill="currentColor"/>'],
    ['oil', 'Oil', '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M9 15a3 3 0 0 0 3 3"/>'],
    ['air', 'Air', '<circle cx="9" cy="14" r="4"/><circle cx="16" cy="9" r="2.6"/><circle cx="16.5" cy="17" r="1.8"/>'],
    ['press', 'Press', '<path d="M12 3v9M9 9l3 3 3-3"/><path d="M3 16c4 3 14 3 18 0M3 20h18"/>'],
    ['heat', 'Heat', '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>'],
    ['cool', 'Cool', '<path d="M12 2v20M4 7l16 10M20 7L4 17"/><path d="M9 4l3 3 3-3M9 20l3-3 3 3"/>'],
  ];
  const css = (t) => `rgb(${t.map((v) => Math.round(255 * Math.pow(v, 1 / 2.2)))})`;
  $('tools').innerHTML = TOOLS.map(([id, n, p], i) => `<button role="radio" data-tool="${id}" aria-label="${n}" aria-keyshortcuts="${i + 1}"><svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg><span>${n}</span></button>`).join('');
  $('dyes').innerHTML = [...LL.DYES, { id: 'clear', name: 'Clear', t: [0, 0, 0] }].map((d) => `<button role="radio" data-dye="${d.id}" aria-label="${d.name}" title="${d.name}"${d.glow ? ` class="glow" style="--c:${css(d.t)}"` : ''}><svg viewBox="0 0 30 54" aria-hidden="true"><path class="cap" d="M13 0h4l2 12h-8z" fill="#8d837a"/><rect class="cap" x="8" y="12" width="14" height="6" rx="1" fill="#8d837a"/><path d="M8 19h14c0 4 6 5 6 10v21a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V29c0-5 6-6 6-10z" ${d.id === 'clear' ? 'fill="none" stroke="#8d837a" stroke-width="2"' : `fill="${css(d.t)}"`}/><path d="M6 31v17" stroke="#fff" stroke-opacity=".55" stroke-width="2.500" stroke-linecap="round"/></svg></button>`).join('');
  $('layer').innerHTML = [0, 1, 2].map((i) => `<button role="radio" data-layer="${i}" aria-label="Layer ${i + 1}">L${i + 1}</button>`).join('');
  const USES_DYE = ['water', 'alcohol', 'dye', 'oil'];
  const syncTray = () => {
    for (const [box, key] of [['tools', 'tool'], ['dyes', 'dye'], ['layer', 'layer']]) for (const b of $(box).querySelectorAll('button')) {
      const on = key === 'layer' ? +b.dataset.layer === pose.layer : b.dataset[key] === pose[key === 'dye' ? bottle() : key]; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1;
    }
    $('dyes').classList.toggle('off', !USES_DYE.includes(pose.tool));
    $('dyes').querySelector('[data-dye=clear]').title = { oil: 'Clear oil', alcohol: 'Clear alcohol', dye: 'No dye: plain water' }[pose.tool] || 'Clear water';
  };
  for (const [box, key] of [['tools', 'tool'], ['dyes', 'dye'], ['layer', 'layer']]) {
    $(box).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (key === 'dye') { if (!USES_DYE.includes(pose.tool)) pose.tool = 'water'; pose[bottle()] = b.dataset.dye; } else if (key === 'layer') pose.layer = +b.dataset.layer; else pose[key] = b.dataset[key]; syncTray(); });
    $(box).addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...$(box).querySelectorAll('button')].filter((b) => !b.disabled && !b.hidden), b = l[(l.indexOf(document.activeElement) + d + l.length) % l.length]; b.focus(); b.click(); });
  }
  syncTray();

  // The steps, and what to do next: they follow the slide.
  let shown = '';
  const syncSteps = () => {
    const s = S.slide, open = s.stage === 'open', n = E.dishes.length, h = E.heat, hot = s.projecting;
    const state = [s.stage, n, hot, set.auto].join();
    if (state !== shown) {
      shown = state;
      $('gel').disabled = $('sheet').disabled = !open || n >= LL.SLIDE.layers; $('cover').disabled = !open;
      $('lamp').textContent = hot ? 'Take out' : 'Project'; $('lamp').setAttribute('aria-pressed', hot);
      $('lamp').setAttribute('aria-label', hot ? 'Take the slide out of the projector' : 'Put the slide in the projector');
      $('layer').hidden = open || n < 2; for (const b of $('layer').children) b.hidden = +b.dataset.layer >= n;
      if (pose.layer >= n) { pose.layer = n - 1; syncTray(); }
    }
    const boiling = h.boil > .05, warm = h.max > .25;
    $('hint').textContent = set.auto ? (open ? (S.auto.phase === 'build' ? 'The autopilot is dropping liquid.' : 'Lay sheets or drop more as you like, then cover it: the autopilot projects it.') : hot ? 'The autopilot is playing the slide.' : s.stage === 'covering' ? 'The cover glass is settling: the drops spread.' : 'Out of the projector: the autopilot leaves it to you.')
      : open ? (n > 1 ? `Layer ${n}, on ${E.dishes[n - 1].sheet ? 'cellophane' : 'glass'}: drop more, lay another sheet, or cover it.` : 'Drop water, oil, alcohol or dye on the bare glass, then cover it.')
      : s.stage === 'covering' ? 'The cover glass is settling: the drops spread.'
      : !hot ? (warm ? 'Out of the projector, cooling.' : 'Project it: the lamp’s heat sets it moving.')
      : h.boil > .6 ? 'Boiling hard: the hot glass keeps it all on the move.' : boiling ? 'Boiling: steam bubbles push the colour around.' : warm ? 'Warming: the liquid loosens as it heats.' : 'In the projector. The lamp is warming it.';
  };
  const syncTherm = () => {
    const h = E.heat, c = S.degrees(h.max), w = Math.max(0, Math.min(1, h.max / 1.6));
    $('therm').firstElementChild.style.width = `${w * 100}%`; $('therm').setAttribute('aria-valuenow', c);
    $('thermtext').textContent = `${c} °C${h.boil > .05 ? ' · boiling' : ''}`;
  };

  /* ---------- control panel ---------- */
  const pct = (v) => `${Math.round(v * 100)}%`, secs = (v) => `${Math.round(v)} s`;
  // [key, label, min, max, step, format]
  const GROUPS = [
    ['Slide', [['heat', 'Lamp heat', 0, 1, .01, pct], ['lampOff', 'Lamp off centre', 0, 1, .01, (v) => v < .01 ? 'Centred' : pct(v)], ['spin', 'Turn', 0, 1, .01, (v) => v < .01 ? 'Still' : `${(v * LL.SLIDE.spin).toFixed(1)} rpm`], ['fan', 'Fan', 0, 1, .01, (v) => v < .01 ? 'Off' : pct(v)], ['gap', 'Gap', 0, 1, .01, pct], ['tension', 'Surface tension', 0, 1, .01, pct], ['finger', 'Fingering', 0, 1, .01, (v) => v < .01 ? 'Off' : pct(v)], ['oilThick', 'Oil thickness', 0, 1, .01, pct],
      ['dye', 'Dye strength', .2, 1.8, .01, pct], ['size', 'Drop size', .05, 1, .01, pct]]],
    ['Autopilot', [['autoPace', 'Pace', 0, 1, .01, pct], ['autoMusic', 'Follows music', 0, 1, .01, (v) => v < .01 ? 'Off' : pct(v)]]],
    ['Light', [['brightness', 'Lamp', .4, 1.8, .01, pct], ['focus', 'Focus', 0, 1, .01, (v) => v < .01 ? 'Sharp' : pct(v)], ['lens', 'Edges', 0, 2.5, .01, pct],
      ['zoom', 'Zoom', .8, 3, .01, (v) => `${(+v).toFixed(2)}×`], ['grain', 'Screen grain', 0, 1, .01, pct]]],
    ['Music', [['speaker', 'Speaker', 0, 2, .01, (v) => v < .01 ? 'Off' : pct(v)], ['offset', 'Speaker delay', -150, 150, 5, (v) => +v === 0 ? 'In sync' : `${v > 0 ? '+' : ''}${v} ms`]]],
  ];
  const ROWS = GROUPS.flatMap(([, rows]) => rows);
  const TABBED = GROUPS.map(([n]) => n); let group = 'Slide';
  $('sliders').innerHTML = `<div class="head"><div id="groups" class="tabs wide" role="tablist" aria-label="Controls">${TABBED.map((g) => `<button role="tab" id="tab-${g}" data-group="${g}" aria-controls="g-${g}">${g}</button>`).join('')}</div></div>`
    + GROUPS.map(([n, rows]) => `<section id="g-${n}" role="tabpanel" aria-labelledby="tab-${n}"><div class="head"><h2 class="tabbed">${n}</h2></div>`
      + (n === 'Autopilot' ? '<label for="kits" class="pick"><span>Kit</span><select id="kits"></select></label>' : '')
      + (n === 'Light' ? '<label for="mount" class="pick"><span>Mount</span><select id="mount"></select></label>' : '')
      + (n === 'Music' ? '<div id="media"><button id="song" aria-label="Play a track" aria-keyshortcuts="M">Track…</button><button id="mic" hidden aria-label="Play what the microphone hears">Mic</button><button id="mute" hidden>Stop</button></div><div id="vu" aria-hidden="true"><i id="vu-bass"></i><i id="vu-mid"></i><i id="vu-high"></i></div><p id="musinfo" aria-live="polite"></p>' : '')
      + rows.map(([k, l, a, b, st]) => `<label for="s-${k}"><span>${l}</span><input id="s-${k}" type="range" min="${a}" max="${b}" step="${st}"><output id="o-${k}"></output></label>`).join('')
      + '</section>').join('');
  $('kits').innerHTML = LL.KITS.map((k) => `<option value="${k.name}">${k.name}</option>`).join('');
  $('mount').innerHTML = Object.keys(LL.SLIDE.mounts).map((m) => `<option value="${m}">${{ '35 mm': '35 mm (3:2)', Square: 'Square', Glass: 'Bare glass' }[m]}</option>`).join('');
  $('detail').innerHTML = ['auto', ...E.TIERS.map((t) => t.name)].map((n) => `<option value="${n}">${n === 'auto' ? 'Automatic' : n}</option>`).join('');
  const sync = () => {
    for (const [k, , a, b, , f] of ROWS) { const v = set[k], i = $('s-' + k); i.value = v; i.style.setProperty('--v', `${(v - a) / (b - a) * 100}%`); $('o-' + k).textContent = f(v); i.setAttribute('aria-valuetext', f(v)); }
    for (const g of TABBED) { const on = g === group; $('g-' + g).hidden = !on; const b = $('tab-' + g); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    $('kits').value = set.kit; $('mount').value = set.mount; $('auto').setAttribute('aria-pressed', set.auto); $('detail').value = set.detail;
  };
  for (const [k] of ROWS) $('s-' + k).addEventListener('input', (e) => { set[k] = +e.target.value; sync(); save(); });
  $('groups').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { group = b.dataset.group; sync(); } });
  $('groups').addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); group = TABBED[(TABBED.indexOf(group) + d + TABBED.length) % TABBED.length]; sync(); $('tab-' + group).focus(); });
  $('kits').addEventListener('change', (e) => { set.kit = e.target.value; e.target.blur(); sync(); save(); });   // the slide stays: the next drops come from the new kit
  $('mount').addEventListener('change', (e) => { set.mount = e.target.value; e.target.blur(); sync(); save(); });
  $('detail').addEventListener('change', (e) => { set.detail = e.target.value; best = 0; E.setTier(tierOf()); save(); });
  $('reset').addEventListener('click', () => { Object.assign(set, LL.DEFAULTS, { kit: set.kit, auto: set.auto }); E.setTier(tierOf()); sync(); save(); });
  const act = {
    auto() { set.auto = !set.auto; if (set.auto) S.autoOn(); sync(); save(); },
    fresh() { S.newSlide(); if (set.auto) S.autoOn(); },
    gel() { if (!S.cellophane()) return; pose.layer = E.dishes.length - 1; syncTray(); },
    sheet() { if (!S.glass()) return; pose.layer = E.dishes.length - 1; syncTray(); },
    cover() { S.cover(); }, lamp() { S.project(); },
    full() { const d = document; if (d.fullscreenElement) d.exitFullscreen(); else d.documentElement.requestFullscreen?.().catch(() => note('Full screen is blocked here')); },
    more() { const p = $('panel'); p.hidden = !p.hidden; $('more').setAttribute('aria-expanded', !p.hidden); },
  };
  for (const k in act) $(k).addEventListener('click', act[k]);
  $('full').hidden = !document.fullscreenEnabled;
  // On a phone the bench already fills the lower third: the panel starts shut, so the slide shows.
  if (small && innerWidth < 700) act.more();
  sync();
  new ResizeObserver(([e]) => document.documentElement.style.setProperty('--foot', `${Math.ceil(e.target.getBoundingClientRect().height)}px`)).observe(document.querySelector('footer'));

  /* ---------- music ---------- */
  const M = S.music;
  const heard = () => {
    $('mute').hidden = !M.src; $('mute').setAttribute('aria-label', M.name ? `Stop ${M.name}` : 'Stop');
    $('musinfo').innerHTML = !M.src ? 'Silent: play a track, or drop an audio file on the slide' : set.speaker < .01 && set.autoMusic < .01 ? 'Playing, but the speaker and the autopilot aren’t listening'
      : `<b>${M.name.replace(/[<&]/g, (c) => c === '<' ? '&lt;' : '&amp;')}</b>${set.speaker < .01 ? ' · speaker off' : ''}`;
  };
  const play = (f) => M.file(f).then(heard, () => { M.stop(); heard(); note('That file would not play'); });
  const pickSong = () => $('file').click();
  $('song').addEventListener('click', pickSong);
  $('file').addEventListener('change', (e) => { if (e.target.files[0]) play(e.target.files[0]); e.target.value = ''; });
  $('mute').addEventListener('click', () => { M.stop(); heard(); });
  const policy = document.permissionsPolicy || document.featurePolicy;
  if (navigator.mediaDevices?.getUserMedia && (policy ? policy.allowsFeature('microphone') : self === top)) $('mic').hidden = false;
  $('mic').addEventListener('click', () => M.mic().then(heard, () => note('The microphone was not allowed')));
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && (f.type.startsWith('audio/') || f.type.startsWith('video/') || !f.type)) play(f); });
  for (const k of ['speaker', 'autoMusic']) $('s-' + k).addEventListener('input', heard);
  heard();

  /* ---------- hands on the slide ---------- */
  const at = (e) => { const r = stage.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const mouse = [.5, .5]; let hover = false;
  const begin = (id, tool, p) => S.user.set(id, { tool, sx: p[0], sy: p[1], layer: pose.layer, ink: tool === 'oil' ? LL.absorb(pose.oil, LL.OIL_DYE) : tool === 'dye' ? LL.raw(pose.raw) : LL.absorb(tool === 'alcohol' ? pose.alc : pose.dye, LL.WATER_DYE) });
  const move = (id, p) => { const u = S.user.get(id); if (u) { u.sx = p[0]; u.sy = p[1]; } };
  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return; stage.setPointerCapture(e.pointerId); begin(e.pointerId, pose.tool, at(e));
    if (pose.tool === 'press' && S.slide.stage === 'open') note('Cover the slide first: there is no glass to press');
  });
  stage.addEventListener('pointermove', (e) => { const p = at(e); mouse[0] = p[0]; mouse[1] = p[1]; hover = e.pointerType !== 'touch'; move(e.pointerId, p); move('key', p); ring(e); });
  stage.addEventListener('pointerleave', () => { hover = false; $('ring').style.opacity = 0; });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(n, (e) => S.letGo(e.pointerId));
  stage.addEventListener('wheel', (e) => { e.preventDefault(); set.zoom = Math.max(.8, Math.min(3, set.zoom * Math.exp(-e.deltaY * .0012))); sync(); save(); }, { passive: false });
  // The ring: how big a drop lands (or how wide the fingertip or the hot tip is).
  const ring = (e) => {
    const r = stage.getBoundingClientRect(), v = E.view(set.zoom), s = $('ring').style, [a, b] = LL.SLIDE.drop, sz = Math.min(1, set.size * 1.2);
    const rad = USES_DYE.includes(pose.tool) ? (a + (b - a) * sz) * (S.top().glass.open ? 1 : .7) * (pose.tool === 'dye' ? .4 : 1) : pose.tool === 'press' ? .03 + .05 * set.size : pose.tool === 'air' ? .012 + .02 * Math.min(1, set.size * 1.2) : .02 + .04 * set.size;
    const d = Math.max(8, rad * 2 * r.width / v[0]);
    s.width = s.height = `${d}px`; s.transform = `translate(${e.clientX - d / 2}px,${e.clientY - d / 2}px)`; s.opacity = hover ? .8 : 0;
  };

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase(), btn = e.target.tagName === 'BUTTON';
    if (k === ' ') { if (btn) return; e.preventDefault(); if (!e.repeat) begin('key', 'press', mouse); return; }
    if (e.repeat && k !== '[' && k !== ']') return;
    if (k >= '1' && k <= String(TOOLS.length)) { pose.tool = TOOLS[k - 1][0]; syncTray(); }
    else if (k === '[' || k === ']') { set.size = Math.max(.05, Math.min(1, set.size + (k === ']' ? .05 : -.05))); sync(); save(); }
    else if (k === 'a') act.auto(); else if (k === 'n') act.fresh(); else if (k === 'f') act.full();
    else if (k === 'g') act.gel(); else if (k === 's') act.sheet(); else if (k === 'c') act.cover(); else if (k === 'l') act.lamp();
    else if (k === 'p') printing = true;   // taken right after the next frame is drawn
    else if (k === 'r') record(); else if (k === 'm') pickSong();
    else if (k === 'h') { hidden = !hidden; wake(); if (hidden) document.body.classList.add('away'); }
    else if (k === 'escape' && !$('panel').hidden) { act.more(); $('more').focus(); }
  });
  addEventListener('keyup', (e) => { if (e.key === ' ') S.letGo('key'); });
  addEventListener('blur', () => { for (const id of [...S.user.keys()]) S.letGo(id); });

  /* ---------- tray hides itself so the projection is clean ---------- */
  let idle, hidden = false, printing = false;
  const wake = () => { document.body.classList.toggle('away', hidden); clearTimeout(idle); if (!hidden) idle = setTimeout(() => { if ($('panel').hidden && !document.querySelector('.ui :focus-visible')) { document.body.classList.add('away'); $('ring').style.opacity = 0; } }, 5000); };
  for (const n of ['pointermove', 'pointerdown', 'keydown']) addEventListener(n, wake, { passive: true }); wake();
  new ResizeObserver(() => E.resize()).observe(stage);

  /* ---------- a print, and a recording ---------- */
  // Taken in the same task as the frame is drawn: once shown, a WebGPU canvas's texture is gone.
  const named = (ext) => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `liquid-slides-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.${ext}`; };
  const download = (blob, name) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
  const print = () => stage.toBlob((blob) => blob ? download(blob, named('png')) : note('That print could not be saved'), 'image/png');
  // Each frame is copied, as it is drawn, into a canvas of the size the projection had when recording began, and sent
  // as one video frame. Where a browser can't make MP4 it makes WebM instead.
  const KINDS = ['video/mp4;codecs=avc1.640034', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  let rec = null;
  const syncRec = () => {
    const on = !!rec, s = on ? Math.floor((performance.now() - rec.t0) / 1000) : 0, time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('rec').setAttribute('aria-pressed', on); $('rec').textContent = on ? `● ${time}` : 'Record'; $('rec').setAttribute('aria-label', on ? `Recording, ${time}: stop and save it` : 'Record a video');
    $('recdot').hidden = !on; if (on) $('recdot').textContent = time;
  };
  const record = () => {
    if (rec) { rec.r.state !== 'inactive' && rec.r.stop(); return; }
    const kind = window.MediaRecorder && KINDS.find((k) => MediaRecorder.isTypeSupported(k));
    if (!kind) return note('This browser can’t record video');
    const c = document.createElement('canvas'), x = c.getContext('2d', { alpha: false });
    c.width = stage.width & ~1; c.height = stage.height & ~1; x.fillRect(0, 0, c.width, c.height);
    const video = c.captureStream(0), tracks = [...video.getVideoTracks()];
    if (S.music.src) try { tracks.push(...S.music.tap().getAudioTracks()); } catch (e) { console.warn('Recording without sound:', e); }
    let r; try { r = new MediaRecorder(new MediaStream(tracks), { mimeType: kind, videoBitsPerSecond: Math.round(Math.min(40e6, Math.max(8e6, c.width * c.height * 60 * .15))), audioBitsPerSecond: 192e3 }); }
    catch { S.music.untap(); tracks.forEach((t) => t.stop()); return note('The recording could not start'); }
    const chunks = [], mp4 = kind.startsWith('video/mp4');
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => { S.music.untap(); tracks.forEach((t) => t.stop()); rec = null; syncRec(); if (chunks.length) download(new Blob(chunks, { type: mp4 ? 'video/mp4' : 'video/webm' }), named(mp4 ? 'mp4' : 'webm')); else note('Nothing was recorded'); };
    r.start(1000);
    rec = { r, c, x, track: video.getVideoTracks()[0], t0: performance.now(), shown: 0 }; syncRec();
    if (!mp4) note('This browser records WebM, not MP4');
  };
  const film = () => {
    const { c, x } = rec, k = Math.min(c.width / stage.width, c.height / stage.height), w = stage.width * k, h = stage.height * k;
    if (w < c.width - 1 || h < c.height - 1) x.fillRect(0, 0, c.width, c.height);
    x.drawImage(stage, (c.width - w) / 2, (c.height - h) / 2, w, h); rec.track.requestFrame?.();
    if (performance.now() - rec.shown > 250) { rec.shown = performance.now(); syncRec(); }
  };
  $('rec').addEventListener('click', record);

  /* ---------- frame loop ---------- */
  let last = performance.now(), avg = 16.7, shownAt = 0, away = 0, failed = 0, quietUntil = performance.now() + 1000, slow = 0, good = 0, frames = [];
  addEventListener('visibilitychange', () => { away = performance.now(); });
  const tick = (now) => {
    requestAnimationFrame(tick);
    try { frameWork(now); failed = 0; } catch (err) {
      LL.lastError = err; if (++failed === 30) { console.error(err); note('Something went wrong in the solver: ' + (err.message || err), true); }
    }
  };
  // Automatic detail, judged on stretches of .6 s: far too slow drops several levels at once, then it climbs back one
  // at a time, never to a level that failed.
  const pace = (raw) => {
    frames.push(raw); const sum = frames.reduce((a, b) => a + b, 0); if (sum < 600 || frames.length < 4) return;
    const ms = (sum - Math.max(...frames)) / (frames.length - 1), lastTier = E.TIERS.length - 1; frames = [];
    const go = (i) => { E.setTier(i); quietUntil = performance.now() + 400; slow = good = 0; };
    slow = ms > 19.5 ? slow + 1 : 0; good = ms < 17.5 ? good + 1 : 0;
    if ((ms > 40 || slow > 1) && E.tier < lastTier) { best = E.tier + 1; go(Math.min(lastTier, E.tier + (ms > 120 ? lastTier : ms > 60 ? 3 : ms > 35 ? 2 : 1))); }
    else if (good > 6 && E.tier > best && !small) go(E.tier - 1);
  };
  const frameWork = (now) => {
    const raw = now - last; last = now; const dt = Math.min(1 / 40, Math.max(1 / 240, raw / 1000));
    S.update(dt); E.step(dt, S.time, S.physics, S.heat());
    E.render(S.time, S.optics()); if (printing) { printing = false; print(); } if (rec) film();
    if (!document.hidden && now - away > 1000) { avg += (Math.min(raw, 1000) - avg) * Math.min(1, raw / 330); if (set.detail === 'auto' && now > quietUntil) pace(raw); } else frames = [];
    syncSteps();
    if (!$('panel').hidden && group === 'Music') for (const k of ['bass', 'mid', 'high']) $('vu-' + k).style.setProperty('--v', `${Math.round(S.music.levels[k] * 100)}%`);
    if (now - shownAt > 250) { shownAt = now; syncTherm(); if (!$('panel').hidden) $('fps').textContent = `${Math.round(1000 / avg)} fps, ${E.TIERS[E.tier].name.toLowerCase()} detail`; }
  };
  requestAnimationFrame(tick);
  E.onLost = (info) => { if (info?.reason === 'destroyed') return; note('The graphics card reset. Relighting the lamp…', true); setTimeout(() => location.reload(), 800); };
  Object.assign(LL, { engine: E, show: S, settings: set, pose, stats: () => ({ fps: 1000 / avg, tier: E.TIERS[E.tier].name, gpu: E.gpu, heat: E.heat, layers: E.dishes.map((d) => d.coverage), exposure: E.exposure, luma: E.luma, stage: S.slide.stage }) });
};
