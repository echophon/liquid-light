// Controls, pointers, keyboard, adaptive quality and the frame loop. main.js picks the engine, then calls LL.boot.
window.LL = window.LL || {};
LL.boot = (E) => {
  const $ = (id) => document.getElementById(id), KEY = 'liquid-light-v2.1';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const saved = load(), set = { ...LL.DEFAULTS, ...(calm ? { speaker: 0, energy: .1, spinTop: 0, spinMiddle: 0, spinBottom: 0 } : {}), ...saved };
  // Saves from before each dish had its own liquids and lens: the one value goes to every dish.
  for (const k of Object.keys(LL.PER_DISH)) if (k in saved) { for (const sd of LL.SIDES) if (!(k + sd in saved)) set[k + sd] = saved[k]; delete set[k]; }
  for (const k of ['spinTop', 'spinMiddle', 'spinBottom']) set[k] = Math.max(-2, Math.min(2, +set[k] || 0));   // older saves went to 33 rpm
  const pose = { tool: 'dye', dye: 'blue', dish: 'top' };
  let noteTimer, saveTimer;
  const note = (t, stuck) => { const n = $('note'); n.textContent = t; n.classList.toggle('stuck', !!stuck); n.classList.add('on'); clearTimeout(noteTimer); if (!stuck) noteTimer = setTimeout(() => n.classList.remove('on'), 1800); };
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch {} }, 300); };

  const stage = $('stage'); let S;
  const small = Math.min(screen.width, screen.height) < 600 || matchMedia('(pointer: coarse)').matches;
  const gpu = E.gpu || '';
  // Compute shaders make the top tier cheap enough to try first; automatic detail steps down if it can't hold 60.
  const fast = E.kind === 'webgpu' || /Apple M\d+ (Pro|Max|Ultra)|RTX|RX [6-9]\d{3}/.test(gpu);
  const tierOf = () => { const i = E.TIERS.findIndex((t) => t.name === set.detail); return i >= 0 ? i : small ? 3 : fast ? 0 : 1; };
  E.start(tierOf()); S = LL.createShow(E, set); S.freshPlate();
  for (let i = 0; i < 45; i++) { S.update(1 / 60); E.step(1 / 60, S.time, S.physics); }   // open on a plate already in motion

  /* ---------- tray ---------- */
  const TOOLS = [
    ['oil', 'Oil', '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M9 14a3 3 0 0 0 3 3"/>'],
    ['dye', 'Dye', '<path d="M14 4l6 6-2 2-1-1-8 8-4 1 1-4 8-8-1-1z"/>'],
    ['alcohol', 'Alcohol', '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>'],
    ['water', 'Water', '<path d="M3 8c3-3 6 3 9 0s6 3 9 0M3 14c3-3 6 3 9 0s6 3 9 0M3 20c3-3 6 3 9 0s6 3 9 0"/>'],
    ['mist', 'Mist', '<path d="M9 9h5v12H7V12z"/><path d="M9 9V6h4l3 2h-2v1"/><path d="M19 5h.01M21 8h.01M19 11h.01M22 11h.01"/>'],
    ['spatter', 'Spatter', '<circle cx="8" cy="9" r="4"/><circle cx="17" cy="6" r="2"/><circle cx="17" cy="15" r="3"/><circle cx="8" cy="19" r="1.5"/>'],
    ['squeeze', 'Squeeze', '<path d="M3 9c5 4 13 4 18 0M3 15c5-4 13-4 18 0M12 2v5M12 22v-5M10 5l2 2 2-2M10 19l2-2 2 2"/>'],
    ['stir', 'Stir', '<path d="M20 12a8 8 0 1 1-4-7M16 12a4 4 0 1 1-2-3.500"/><path d="M13 2l3 3-3 3"/>'],
  ];
  const css = (t) => `rgb(${t.map((v) => Math.round(255 * Math.pow(v, 1 / 2.2)))})`;
  $('tools').innerHTML = TOOLS.map(([id, n, p], i) => `<button role="radio" data-tool="${id}" title="${n} (${i + 1})"><svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>${n}</button>`).join('');
  $('dyes').innerHTML = LL.DYES.map((d) => `<button role="radio" data-dye="${d.id}" aria-label="${d.name}" title="${d.name}"><svg viewBox="0 0 30 54" aria-hidden="true"><path class="cap" d="M13 0h4l2 12h-8z" fill="#8d837a"/><rect class="cap" x="8" y="12" width="14" height="6" rx="1" fill="#8d837a"/><path d="M8 19h14c0 4 6 5 6 10v21a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V29c0-5 6-6 6-10z" fill="${css(d.t)}"/><path d="M6 31v17" stroke="#fff" stroke-opacity=".55" stroke-width="2.500" stroke-linecap="round"/></svg></button>`).join('');
  let shownLayers = 0;
  const USES_DYE = ['dye', 'spatter'];   // the oil and water are clear: all the colour is in the dye
  const syncTray = () => {
    // Only the dishes on the lamp can be picked; with one there is nothing to pick.
    if (!E.dishes.includes(E[pose.dish])) pose.dish = 'top';
    for (const b of $('dish').querySelectorAll('button')) b.hidden = !E.dishes.includes(E[b.dataset.dish]);
    $('dish').hidden = E.dishes.length < 2; shownLayers = E.dishes.length;
    for (const [box, key] of [['tools', 'tool'], ['dyes', 'dye'], ['dish', 'dish']]) for (const b of $(box).querySelectorAll('button')) { const on = b.dataset[key] === pose[key]; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
    $('dyes').classList.toggle('off', !USES_DYE.includes(pose.tool));
    onDish();
  };
  let onDish = () => {};   // the control panel follows the dish you are working on
  for (const [box, key] of [['tools', 'tool'], ['dyes', 'dye'], ['dish', 'dish']]) {
    $(box).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; pose[key] = b.dataset[key]; if (key === 'dye' && !USES_DYE.includes(pose.tool)) pose.tool = 'dye'; syncTray(); });
    $(box).addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...$(box).querySelectorAll('button')], b = l[(l.indexOf(document.activeElement) + d + l.length) % l.length]; b.focus(); b.click(); });
  }
  syncTray();

  /* ---------- control panel ---------- */
  const pct = (v) => `${Math.round(v * 100)}%`, rpm = (v) => Math.abs(v) < .025 ? 'Still' : `${(+v).toFixed(2)} rpm`, sag = (v) => v < .02 ? 'Flat' : pct(v);
  // [key, label, min, max, step, format]. The Dish rows belong to the dish picked in the tabs (the one your tools reach).
  const GROUPS = [
    ['Show', [['energy', 'Autopilot', 0, 1, .01, pct], ['size', 'Pour size', .05, 1, .01, pct], ['speaker', 'Speaker', 0, 1, .01, (v) => v < .01 ? 'Off' : pct(v)],
      ['offset', 'Speaker delay', -150, 150, 5, (v) => +v === 0 ? 'In sync' : `${v > 0 ? '+' : ''}${v} ms`], ['layers', 'Dishes', 1, 3, 1, (v) => ['One', 'Two', 'Three'][v - 1]]]],
    ['Light', [['brightness', 'Lamp', .4, 1.8, .01, pct], ['tablet', 'LED tablet', 0, 1, .01, pct], ['feedback', 'Camera feedback', 0, 1, .01, pct],
      ['zoom', 'Zoom', .9, 4, .01, (v) => `${(+v).toFixed(2)}×`], ['grain', 'Film grain', 0, 1, .01, pct]]],
    ['Dish', [['spin', 'Turntable', -2, 2, .05, rpm], ['curve', 'Glass curve', 0, 1, .01, sag], ['heat', 'Lamp heat', 0, 1, .01, pct], ['tension', 'Surface tension', 0, 1, .01, pct],
      ['thick', 'Thickness', 0, 1, .01, pct], ['oilThick', 'Oil thickness', 0, 1, .01, pct], ['dye', 'Dye strength', .2, 1.8, .01, pct], ['lens', 'Oil refraction', 0, 4, .01, pct]], true],
  ];
  const ROWS = GROUPS.flatMap(([, rows, own]) => rows.map((r) => [...r, !!own]));
  const NAMES = { Top: 'Upper', Middle: 'Middle', Bottom: 'Lower' }, side = () => pose.dish[0].toUpperCase() + pose.dish.slice(1);
  const keyOf = (k, own) => own ? k + side() : k;
  $('sliders').innerHTML = GROUPS.map(([n, rows, own]) => `<section${own ? ' class="own"' : ''}><div class="head"><h2 id="h-${n}">${n}</h2>${own ? `<div id="sides" class="tabs" role="tablist" aria-labelledby="h-${n}">${LL.SIDES.map((sd) => `<button role="tab" data-side="${sd}">${NAMES[sd]}</button>`).join('')}</div>` : ''}</div>`
    + rows.map(([k, l, a, b, st]) => `<label for="s-${k}"><span>${l}</span><input id="s-${k}" type="range" min="${a}" max="${b}" step="${st}"><output id="o-${k}"></output></label>`).join('') + '</section>').join('');
  $('recipes').innerHTML = LL.RECIPES.map((r) => `<button data-r="${r.name}" aria-pressed="false">${r.name}</button>`).join('');
  $('detail').innerHTML = ['auto', ...E.TIERS.map((t) => t.name)].map((n) => `<option value="${n}">${n === 'auto' ? 'Automatic' : n}</option>`).join('');
  const sync = () => {
    for (const [k, l, a, b, , f, own] of ROWS) {
      const v = set[keyOf(k, own)], i = $('s-' + k); i.value = v; i.style.setProperty('--v', `${(v - a) / (b - a) * 100}%`); $('o-' + k).textContent = f(v);
      i.setAttribute('aria-valuetext', f(v)); if (own) i.setAttribute('aria-label', `${l}, ${NAMES[side()].toLowerCase()} dish`);
    }
    // One dish on the lamp: nothing to pick. Otherwise a tab for each dish on it.
    const tabs = $('sides'), many = E.dishes.length > 1; tabs.hidden = !many;
    for (const b of tabs.children) { b.hidden = !E.dishes.includes(E[b.dataset.side.toLowerCase()]); const on = b.dataset.side === side(); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    for (const b of $('recipes').children) b.setAttribute('aria-pressed', b.dataset.r === set.recipe);
    $('auto').setAttribute('aria-pressed', set.auto); $('detail').value = set.detail;
  };
  onDish = sync;
  for (const [k, , , , , , own] of ROWS) $('s-' + k).addEventListener('input', (e) => { set[keyOf(k, own)] = +e.target.value; sync(); save(); });
  $('sides').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; pose.dish = b.dataset.side.toLowerCase(); syncTray(); });
  $('sides').addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...$('sides').children].filter((b) => !b.hidden), b = l[(l.indexOf(document.activeElement) + d + l.length) % l.length]; b.focus(); b.click(); });
  $('recipes').addEventListener('click', (e) => { const r = e.target.dataset.r; if (!r) return; set.recipe = r; set.tablet = S.recipe().tablet; S.freshPlate(); sync(); save(); });
  $('detail').addEventListener('change', (e) => { set.detail = e.target.value; E.setTier(tierOf()); save(); });
  $('reset').addEventListener('click', () => { Object.assign(set, LL.DEFAULTS, { recipe: set.recipe, tablet: S.recipe().tablet }); E.setTier(tierOf()); sync(); save(); });
  const act = {
    auto() { set.auto = !set.auto; sync(); save(); note(set.auto ? 'Autopilot on' : 'Autopilot off: the dishes are yours'); },
    fresh() { S.freshPlate(); }, drain() { S.drain(); note(set.auto ? 'Draining, then the autopilot refills' : 'Draining'); },
    full() { const d = document; if (d.fullscreenElement) d.exitFullscreen(); else d.documentElement.requestFullscreen?.().catch(() => note('Full screen is blocked here')); },
    more() { const p = $('panel'); p.hidden = !p.hidden; $('more').setAttribute('aria-expanded', !p.hidden); },
  };
  for (const k in act) $(k).addEventListener('click', act[k]);
  $('full').hidden = !document.fullscreenEnabled;
  sync();
  // The panel stops just above the tray, however tall the tray grows (it wraps on narrow screens, and grows a dish picker).
  new ResizeObserver(([e]) => document.documentElement.style.setProperty('--foot', `${Math.ceil(e.target.getBoundingClientRect().height)}px`)).observe(document.querySelector('footer'));

  /* ---------- music ---------- */
  const heard = () => { $('mute').hidden = !S.music.src; $('track').hidden = !S.music.name; $('track').textContent = S.music.name ? `Listening to ${S.music.name}` : ''; };
  const play = (f) => S.music.file(f).then(heard, () => { S.music.stop(); heard(); note('That file would not play'); });
  $('song').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', (e) => { if (e.target.files[0]) play(e.target.files[0]); e.target.value = ''; });
  $('mute').addEventListener('click', () => { S.music.stop(); heard(); });
  const policy = document.permissionsPolicy || document.featurePolicy;
  if (navigator.mediaDevices?.getUserMedia && (policy ? policy.allowsFeature('microphone') : self === top)) $('mic').hidden = false;
  $('mic').addEventListener('click', () => S.music.mic().then(heard, () => note('The microphone was not allowed')));
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) play(f); });

  /* ---------- hands on the dishes ---------- */
  const at = (e) => { const r = stage.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const mouse = [.5, .5]; let hover = false;
  const begin = (id, tool, p) => S.user.set(id, { tool, dish: E[pose.dish], sx: p[0], sy: p[1], seed: Math.random() * 99, ink: LL.absorb(pose.dye, 1) });
  const move = (id, p) => { const u = S.user.get(id); if (u) { u.sx = p[0]; u.sy = p[1]; } };
  stage.addEventListener('pointerdown', (e) => { if (e.button > 0) return; stage.setPointerCapture(e.pointerId); begin(e.pointerId, pose.tool, at(e)); });
  stage.addEventListener('pointermove', (e) => { const p = at(e); mouse[0] = p[0]; mouse[1] = p[1]; hover = e.pointerType !== 'touch'; move(e.pointerId, p); move('key', p); ring(e); });
  stage.addEventListener('pointerleave', () => { hover = false; $('ring').style.opacity = 0; });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(n, (e) => S.letGo(e.pointerId));
  stage.addEventListener('wheel', (e) => { e.preventDefault(); set.zoom = Math.max(.9, Math.min(4, set.zoom * Math.exp(-e.deltaY * .0012))); sync(); save(); }, { passive: false });
  const ring = (e) => {
    const r = stage.getBoundingClientRect(), v = E.view(set.zoom), k = E[pose.dish].scale, s = $('ring').style;
    let x = e.clientX, y = e.clientY, d = (.012 + set.size * set.size * .085) * 2 * r.width / v[0] * k;
    if (pose.tool === 'squeeze') {   // the hand goes to the rim of the chosen glass, at the pointer's angle
      const qx = ((x - r.left) / r.width - .5) * v[0], qy = (.5 - (y - r.top) / r.height) * v[1], th = Math.atan2(qy, qx), R = LL.GLASS.reach * k / v[0] * r.width;
      x = r.left + r.width / 2 + Math.cos(th) * R; y = r.top + r.height / 2 - Math.sin(th) * R; d = 34;
    }
    s.width = s.height = `${d}px`; s.transform = `translate(${x - d / 2}px,${y - d / 2}px)`; s.opacity = hover ? .8 : 0;
  };

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase(), btn = e.target.tagName === 'BUTTON';
    if (k === ' ') { if (btn) return; e.preventDefault(); if (!e.repeat) begin('key', 'squeeze', mouse); return; }
    if (e.repeat && k !== '[' && k !== ']') return;
    if (k >= '1' && k <= String(TOOLS.length)) { pose.tool = TOOLS[k - 1][0]; syncTray(); note(TOOLS[k - 1][1]); }
    else if (k === 't') { const o = ['top', 'middle', 'bottom'].filter((n) => E.dishes.includes(E[n])); pose.dish = o[(o.indexOf(pose.dish) + 1) % o.length]; syncTray(); note({ top: 'Upper dish', middle: 'Middle dish', bottom: 'Lower dish' }[pose.dish]); }
    else if (k === '[' || k === ']') { set.size = Math.max(.05, Math.min(1, set.size + (k === ']' ? .05 : -.05))); sync(); save(); }
    else if (k === 'a') act.auto(); else if (k === 'n') act.fresh(); else if (k === 'c') act.drain(); else if (k === 'f') act.full();
    else if (k === 'p') { frozen = !frozen; note(frozen ? 'Frozen' : 'Running'); }
    else if (k === 'h') { hidden = !hidden; wake(); if (hidden) document.body.classList.add('away'); }
    else if (k === 'escape' && !$('panel').hidden) { act.more(); $('more').focus(); }
  });
  addEventListener('keyup', (e) => { if (e.key === ' ') S.letGo('key'); });
  addEventListener('blur', () => { for (const id of [...S.user.keys()]) S.letGo(id); });

  /* ---------- platter ---------- */
  const pl = $('platter'), px = pl.getContext('2d'); let grab = null;
  const ang = (e) => { const r = pl.getBoundingClientRect(); return Math.atan2(-(e.clientY - r.top - r.height / 2), e.clientX - r.left - r.width / 2); };
  pl.addEventListener('pointerdown', (e) => { pl.setPointerCapture(e.pointerId); const d = E[pose.dish]; grab = { d, a: ang(e), t: performance.now(), turned: 0 }; d.held = true; d.handOmega = 0; });
  pl.addEventListener('pointermove', (e) => { if (!grab) return; let a = ang(e) - grab.a; a -= Math.round(a / 6.28318) * 6.28318; grab.a = ang(e); grab.turned += a; });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) pl.addEventListener(n, () => { if (grab) { grab.d.held = false; grab = null; } });
  const drawPlatter = () => {
    const d = E[pose.dish], c = 72; px.clearRect(0, 0, 144, 144); px.save(); px.translate(c, c); px.rotate(-d.angle);
    px.fillStyle = '#2a2522'; px.beginPath(); px.arc(0, 0, 70, 0, 7); px.fill();
    px.strokeStyle = '#4a423d'; px.lineWidth = 2; for (const r of [60, 50, 40]) { px.beginPath(); px.arc(0, 0, r, 0, 7); px.stroke(); }
    px.fillStyle = '#b9aea0'; for (let i = 0; i < 36; i++) { px.rotate(Math.PI / 18); px.fillRect(64, -1.5, 4, 3); }
    px.fillStyle = '#ff5a3c'; px.beginPath(); px.arc(0, 0, 24, 0, 7); px.fill(); px.fillStyle = '#f3ecdf'; px.fillRect(8, -3, 14, 6); px.beginPath(); px.arc(0, 0, 4, 0, 7); px.fill(); px.restore();
  };

  /* ---------- tray hides itself so the projection is clean ---------- */
  let idle, hidden = false, frozen = false;
  const wake = () => { document.body.classList.toggle('away', hidden); clearTimeout(idle); if (!hidden) idle = setTimeout(() => { if ($('panel').hidden && !document.querySelector('.ui :focus-visible')) { document.body.classList.add('away'); $('ring').style.opacity = 0; } }, 5000); };
  for (const n of ['pointermove', 'pointerdown', 'keydown']) addEventListener(n, wake, { passive: true }); wake();
  new ResizeObserver(() => E.resize()).observe(stage);

  /* ---------- frame loop ---------- */
  let last = performance.now(), avg = 16.7, slowFor = 0, shown = 0, settle = 0, away = 0, failed = 0;
  addEventListener('visibilitychange', () => { away = performance.now(); });
  const tick = (now) => {
    requestAnimationFrame(tick);
    try { frameWork(now); failed = 0; } catch (err) {
      // Never let one bad frame stop the show; say so once if it keeps happening.
      LL.lastError = err; if (++failed === 30) { console.error(err); note('Something went wrong in the solver: ' + (err.message || err), true); }
    }
  };
  const frameWork = (now) => {
    const raw = now - last; last = now; const dt = Math.min(1 / 40, Math.max(1 / 240, raw / 1000));
    if (grab) { const w = Math.max(-25, Math.min(25, grab.turned / dt)); grab.turned = 0; grab.d.handOmega = grab.d.handOmega * .5 + w * .5; }
    if (!frozen) { S.update(dt); E.step(dt, S.time, S.physics); }
    if (E.dishes.length !== shownLayers) syncTray();
    E.render(S.time, S.optics()); drawPlatter();
    // Gaps from a hidden tab don't count, but a GPU that has fallen to a few frames a second must: that is when
    // lowering the detail matters most. Slowness is timed in seconds, so it is caught as fast at 4 fps as at 50.
    if (!document.hidden && now - away > 1000) {
      avg += (Math.min(raw, 250) - avg) * Math.min(1, raw / 330);
      if (++settle > 30 && set.detail === 'auto') {
        slowFor = avg > 19.5 ? slowFor + Math.min(raw, 250) / 1000 : 0;
        if (slowFor > (avg > 40 ? .6 : 1.2) && E.tier < E.TIERS.length - 1) { E.setTier(E.tier + 1); slowFor = 0; settle = 0; avg = 16.7; }
      }
    }
    if (now - shown > 500) { shown = now; if (!$('panel').hidden) $('fps').textContent = `${Math.round(1000 / avg)} frames a second, ${E.TIERS[E.tier].name.toLowerCase()} detail. ${gpu}`; }
  };
  requestAnimationFrame(tick);
  stage.addEventListener('webglcontextlost', (e) => { e.preventDefault(); note('The graphics card reset. Reload to relight the lamp.', true); });
  // A lost GPU device (driver reset, sleep, memory pressure): reload once with the same settings, which are saved.
  // If it happens twice inside a minute, come back on the WebGL engine instead.
  E.onLost = (info) => {
    if (info?.reason === 'destroyed') return;
    const t = Date.now(), lastLoss = +sessionStorage.getItem('ll-lost') || 0; sessionStorage.setItem('ll-lost', t);
    note('The graphics card reset. Relighting the lamp…', true);
    setTimeout(() => { if (t - lastLoss < 60000 && !location.search.includes('gl')) location.search = '?gl'; else location.reload(); }, 800);
  };

  const h = self.claude?.hot; h?.snapshot?.(() => ({ set })); h?.ready?.((d) => { if (d?.set) { const r = set.recipe; Object.assign(set, d.set); E.setTier(tierOf()); if (set.recipe !== r) S.freshPlate(); sync(); } });
  Object.assign(LL, { engine: E, show: S, settings: set, pose, stats: () => ({ fps: 1000 / avg, tier: E.TIERS[E.tier].name, gpu, engine: E.kind, top: E.top.coverage, middle: E.middle.coverage, bottom: E.bottom.coverage, exposure: E.exposure, luma: E.luma }) });
};
