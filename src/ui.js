// Controls, pointers, keyboard, adaptive quality and the frame loop. main.js picks the engine, then calls LL.boot.
window.LL = window.LL || {};
LL.boot = (E) => {
  const $ = (id) => document.getElementById(id), KEY = 'liquid-light-v2.1';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const saved = load(), set = { ...LL.DEFAULTS, ...(calm ? { speaker: 0, autoPaceTop: .1, autoPaceMiddle: .05, autoPaceBottom: .05, spinTop: 0, spinMiddle: 0, spinBottom: 0 } : {}), ...saved };
  // Saves from before each dish had its own liquids and lens: the one value goes to every dish.
  for (const k of Object.keys(LL.PER_DISH)) if (k in saved) { for (const sd of LL.SIDES) if (!(k + sd in saved)) set[k + sd] = saved[k]; delete set[k]; }
  // Saves from before each dish had its own autopilot: the one pace goes to every dish (it used to run .25 even at 0).
  if ('energy' in saved) { for (const sd of LL.SIDES) if (!('autoPace' + sd in saved)) set['autoPace' + sd] = Math.min(1, (.25 + 1.7 * saved.energy) / 2.5) * (sd === 'Top' ? 1 : .67); delete set.energy; }
  for (const k of ['spinTop', 'spinMiddle', 'spinBottom']) set[k] = Math.max(-2, Math.min(2, +set[k] || 0));   // older saves went to 33 rpm
  // Saves from before the show opened blank: start them the new way once, then keep whatever is chosen.
  if (Object.keys(saved).length && !saved.scene) Object.assign(set, { layers: 1, auto: false });
  if (!LL.RECIPES.some((r) => r.name === set.recipe)) set.recipe = LL.DEFAULTS.recipe;   // a kit since taken out
  const pose = { tool: 'dye', dye: 'blue', oil: 'clear', dish: 'top' };   // the bottle for water (dye), and the one for the oil
  const bottle = () => pose.tool === 'oil' ? 'oil' : 'dye';
  let noteTimer, saveTimer, best = 0;   // best: the highest detail not yet found too slow
  const note = (t, stuck, ms = 1800) => { const n = $('note'); n.textContent = t; n.classList.toggle('stuck', !!stuck); n.classList.add('on'); clearTimeout(noteTimer); if (!stuck) noteTimer = setTimeout(() => n.classList.remove('on'), ms); };
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch {} }, 300); };

  const stage = $('stage'); let S;
  const small = Math.min(screen.width, screen.height) < 600 || matchMedia('(pointer: coarse)').matches;
  const gpu = E.gpu || '';
  // No graphics card in use: the processor draws every pixel, so start at the bottom and say why.
  const software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu);
  // Compute shaders make the top tier cheap enough to try first; automatic detail steps down if it can't hold 60.
  const fast = E.kind === 'webgpu' || /Apple M\d+ (Pro|Max|Ultra)|RTX|RX [6-9]\d{3}/.test(gpu);
  const tierOf = () => { const i = E.TIERS.findIndex((t) => t.name === set.detail); return i >= 0 ? i : software ? E.TIERS.length - 1 : small ? 3 : fast ? 0 : 1; };
  E.start(tierOf()); S = LL.createShow(E, set); S.freshPlate(0);   // open on a blank plate: clear water over the lamp
  if (software) note('Your browser isn’t using the graphics card, so this will run slowly. Turn on hardware acceleration in its settings, then restart it.', false, 15000);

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
    ['tilt', 'Tilt', '<path d="M3 8l18 7"/><path d="M3 8c0 5 4 9 9 10M21 15c-2 3-5 4-9 3"/><path d="M19 4v6M16.500 7.500L19 10l2.500-2.500"/>'],
  ];
  const css = (t) => `rgb(${t.map((v) => Math.round(255 * Math.pow(v, 1 / 2.2)))})`;
  $('tools').innerHTML = TOOLS.map(([id, n, p], i) => `<button role="radio" data-tool="${id}" aria-label="${n}" aria-keyshortcuts="${i + 1}"><svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg><span>${n}</span></button>`).join('');
  // Each dye in its bottle; then clear oil, which only the Oil tool can pour.
  $('dyes').innerHTML = [...LL.DYES, { id: 'clear', name: 'Clear oil', t: [0, 0, 0] }].map((d) => `<button role="radio" data-dye="${d.id}" aria-label="${d.name}" title="${d.name}${d.glow ? ': glows under the Blacklight' : ''}"${d.glow ? ` class="glow" style="--c:${css(d.t)}"` : ''}><svg viewBox="0 0 30 54" aria-hidden="true"><path class="cap" d="M13 0h4l2 12h-8z" fill="#8d837a"/><rect class="cap" x="8" y="12" width="14" height="6" rx="1" fill="#8d837a"/><path d="M8 19h14c0 4 6 5 6 10v21a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V29c0-5 6-6 6-10z" ${d.id === 'clear' ? 'fill="none" stroke="#8d837a" stroke-width="2"' : `fill="${css(d.t)}"`}/><path d="M6 31v17" stroke="#fff" stroke-opacity=".55" stroke-width="2.500" stroke-linecap="round"/></svg></button>`).join('');
  let shownLayers = 0;
  const USES_DYE = ['dye', 'spatter', 'oil'];   // clear water has no colour of its own; oil can be tinted as it is poured
  const syncTray = () => {
    // Only the dishes on the lamp can be picked; with one there is nothing to pick.
    if (!E.dishes.includes(E[pose.dish])) pose.dish = 'top';
    for (const b of $('dish').querySelectorAll('button')) b.hidden = !E.dishes.includes(E[b.dataset.dish]);
    $('dish').hidden = E.dishes.length < 2; shownLayers = E.dishes.length;
    for (const [box, key] of [['tools', 'tool'], ['dyes', 'dye'], ['dish', 'dish']]) for (const b of $(box).querySelectorAll('button')) { const on = b.dataset[key] === pose[key === 'dye' ? bottle() : key]; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }
    $('dyes').classList.toggle('off', !USES_DYE.includes(pose.tool)); $('dyes').querySelector('[data-dye=clear]').disabled = pose.tool !== 'oil';
    onDish();
  };
  let onDish = () => {}, eqInfo = () => {};   // the control panel (and the EQ's readout) follow the dish you are working on
  for (const [box, key] of [['tools', 'tool'], ['dyes', 'dye'], ['dish', 'dish']]) {
    $(box).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (key === 'dye') { if (!USES_DYE.includes(pose.tool)) pose.tool = 'dye'; pose[bottle()] = b.dataset.dye; } else pose[key] = b.dataset[key]; syncTray(); });
    $(box).addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...$(box).querySelectorAll('button')].filter((b) => !b.disabled && !b.hidden), b = l[(l.indexOf(document.activeElement) + d + l.length) % l.length]; b.focus(); b.click(); });
  }
  syncTray();

  /* ---------- control panel ---------- */
  const pct = (v) => `${Math.round(v * 100)}%`, rpm = (v) => Math.abs(v) < .025 ? 'Still' : `${(+v).toFixed(2)} rpm`, sag = (v) => v < .02 ? 'Flat' : pct(v), often = (v) => v < .025 ? 'Never' : `${(+v).toFixed(2)}×`;
  // [key, label, min, max, step, format]. The Dish rows belong to the dish picked in the tabs (the one your tools reach).
  const GROUPS = [
    ['Show', [['size', 'Pour size', .05, 1, .01, pct], ['speaker', 'Speaker', 0, 1, .01, (v) => v < .01 ? 'Off' : pct(v)],
      ['offset', 'Speaker delay', -150, 150, 5, (v) => +v === 0 ? 'In sync' : `${v > 0 ? '+' : ''}${v} ms`]]],
    ['Dish', [['spin', 'Turntable', -2, 2, .05, rpm], ['curve', 'Glass curve', 0, 1, .01, sag], ['heat', 'Lamp heat', 0, 1, .01, pct], ['tension', 'Surface tension', 0, 1, .01, pct],
      ['thick', 'Thickness', 0, 1, .01, pct], ['oilThick', 'Oil thickness', 0, 1, .01, pct], ['dye', 'Dye strength', .2, 1.8, .01, pct], ['lens', 'Oil refraction', 0, 4, .01, pct]], true],
    // What the autopilot does to the same dish: how busy it is, how much oil it keeps, and how often it uses each tool.
    ['Autopilot', [['autoPace', 'Pace', 0, 1, .01, (v) => v < .01 ? 'Off' : pct(v)], ['autoOil', 'Oil level', 0, .9, .01, pct], ['autoDye', 'Dye', 0, 2, .05, often],
      ['autoWater', 'Water', 0, 2, .05, often], ['autoAlcohol', 'Alcohol', 0, 2, .05, often], ['autoStir', 'Stir', 0, 2, .05, often], ['autoSqueeze', 'Squeeze', 0, 2, .05, often], ['autoTilt', 'Tilt', 0, 2, .05, often], ['autoMusic', 'Music', 0, 1, .01, (v) => v < .01 ? 'Ignores it' : pct(v)]], true],
    ['Light', [['brightness', 'Lamp', .4, 1.8, .01, pct], ['tablet', 'LED tablet', 0, 1, .01, pct], ['blacklight', 'Blacklight', 0, 1, .01, (v) => v < .01 ? 'Off' : pct(v)], ['newton', 'Newton’s rings', 0, 1, .01, (v) => v < .01 ? 'Off' : pct(v)], ['feedback', 'Feedback', 0, 1, .01, pct],
      ['zoom', 'Zoom', .9, 4, .01, (v) => `${(+v).toFixed(2)}×`], ['grain', 'Film grain', 0, 1, .01, pct], ['picSize', 'Picture size', .3, 1.6, .01, pct]]],
  ];
  const ROWS = GROUPS.flatMap(([, rows, own]) => rows.map((r) => [...r, !!own]));
  const NAMES = { Top: 'Upper', Middle: 'Middle', Bottom: 'Lower' }, side = () => pose.dish[0].toUpperCase() + pose.dish.slice(1);
  const keyOf = (k, own) => own ? k + side() : k;
  // Show, Dish, Autopilot and Light take turns under tabs, so the whole panel fits below the tray without scrolling.
  const TABBED = ['Show', 'Dish', 'Autopilot', 'Light']; let group = 'Dish';
  $('sliders').innerHTML = GROUPS.map(([n, rows, own]) => (n === TABBED[0] ? `<div class="head"><div id="groups" class="tabs wide" role="tablist" aria-label="Controls">${TABBED.map((g) => `<button role="tab" id="tab-${g}" data-group="${g}" aria-controls="g-${g}">${g}</button>`).join('')}</div></div>` : '')
    + `<section id="g-${n}"${TABBED.includes(n) ? ` role="tabpanel" aria-labelledby="tab-${n}"` : ''}><div class="head"><h2 id="h-${n}"${TABBED.includes(n) ? ' class="tabbed"' : ''}>${n}</h2>${n === 'Dish' ? `<div id="sides" class="tabs" role="tablist" aria-labelledby="h-${n}">${LL.SIDES.map((sd) => `<button role="tab" data-side="${sd}">${NAMES[sd]}</button>`).join('')}</div>` : ''}</div>`
    + (n === 'Autopilot' ? '<label for="recipes" class="pick"><span>Dyes</span><select id="recipes"></select></label>' : '')   // the bottles it pours from, on every dish
    + rows.map(([k, l, a, b, st]) => `<label for="s-${k}"><span>${l}</span><input id="s-${k}" type="range" min="${a}" max="${b}" step="${st}"><output id="o-${k}"></output></label>`).join('')
    + '</section>').join('');
  $('recipes').innerHTML = LL.RECIPES.map((r) => `<option value="${r.name}">${r.name}</option>`).join('');
  $('detail').innerHTML = ['auto', ...E.TIERS.map((t) => t.name)].map((n) => `<option value="${n}">${n === 'auto' ? 'Automatic' : n}</option>`).join('');
  const sync = () => {
    for (const [k, l, a, b, , f, own] of ROWS) {
      const v = set[keyOf(k, own)], i = $('s-' + k); i.value = v; i.style.setProperty('--v', `${(v - a) / (b - a) * 100}%`); $('o-' + k).textContent = f(v);
      i.setAttribute('aria-valuetext', f(v)); if (own) i.setAttribute('aria-label', `${l}, ${NAMES[side()].toLowerCase()} dish`);
    }
    // One dish on the lamp: nothing to pick. Otherwise a tab for each dish on it.
    const tabs = $('sides'), many = E.dishes.length > 1; tabs.hidden = !many;
    for (const b of tabs.children) { b.hidden = !E.dishes.includes(E[b.dataset.side.toLowerCase()]); const on = b.dataset.side === side(); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    for (const g of TABBED) { const on = g === group; $('g-' + g).hidden = !on; const b = $('tab-' + g); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    $('recipes').value = set.recipe;
    $('auto').setAttribute('aria-pressed', set.auto); $('detail').value = set.detail; $('layers').value = set.layers;
    eqInfo();
  };
  onDish = sync;
  for (const [k, , , , , , own] of ROWS) $('s-' + k).addEventListener('input', (e) => { set[keyOf(k, own)] = +e.target.value; sync(); save(); });
  $('groups').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { group = b.dataset.group; sync(); } });
  $('groups').addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); group = TABBED[(TABBED.indexOf(group) + d + TABBED.length) % TABBED.length]; sync(); $('tab-' + group).focus(); });
  $('sides').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; pose.dish = b.dataset.side.toLowerCase(); syncTray(); });
  $('sides').addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...$('sides').children].filter((b) => !b.hidden), b = l[(l.indexOf(document.activeElement) + d + l.length) % l.length]; b.focus(); b.click(); });
  const kitLight = () => { const r = S.recipe(); set.tablet = r.tablet; set.blacklight = r.blacklight || 0; };   // a kit comes with its own light
  $('recipes').addEventListener('change', (e) => { set.recipe = e.target.value; kitLight(); sync(); save(); });   // the plate stays: the autopilot's next drop has the new colours
  // It lets go of the keyboard once picked: a focused list would take the number keys meant for the tools.
  $('layers').addEventListener('change', (e) => { set.layers = +e.target.value; e.target.blur(); save(); });
  $('detail').addEventListener('change', (e) => { set.detail = e.target.value; best = 0; E.setTier(tierOf()); save(); });
  $('reset').addEventListener('click', () => { Object.assign(set, LL.DEFAULTS, { recipe: set.recipe }); kitLight(); E.setTier(tierOf()); sync(); save(); });
  const act = {
    auto() { set.auto = !set.auto; sync(); save(); },
    fresh() { S.freshPlate(.45); }, drain() { S.drain(); },
    full() { const d = document; if (d.fullscreenElement) d.exitFullscreen(); else d.documentElement.requestFullscreen?.().catch(() => note('Full screen is blocked here')); },
    more() { const p = $('panel'); p.hidden = !p.hidden; $('more').setAttribute('aria-expanded', !p.hidden); },
  };
  for (const k in act) $(k).addEventListener('click', act[k]);
  $('full').hidden = !document.fullscreenEnabled;

  /* ---------- a picture on the lamp ---------- */
  // Kept for next time as a JPEG (white where the image was transparent: bare paper), if it fits in local storage.
  const PIC = 'liquid-light-picture';
  const picShown = (on) => { $('nopic').hidden = !on; $('s-picSize').closest('label').hidden = !on; $('pic').setAttribute('aria-label', on ? 'Change the picture on the lamp' : 'Lay a picture on the lamp'); };
  const lay = (img, keep) => {
    E.setPicture(LL.paper(img)); picShown(true); if (!keep) return;
    try { const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = Object.assign(document.createElement('canvas'), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) }), x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); localStorage.setItem(PIC, c.toDataURL('image/jpeg', .9));
    } catch { localStorage.removeItem(PIC); note('On the lamp, but too big to keep for next time'); }
  };
  const open = (src, keep) => new Promise((ok, no) => { const img = new Image(); img.onload = () => { lay(img, keep); ok(); }; img.onerror = no; img.src = src; });
  const picture = (f) => { const u = URL.createObjectURL(f); open(u, true).catch(() => note('That picture would not open')).finally(() => URL.revokeObjectURL(u)); };
  $('pic').addEventListener('click', () => $('picfile').click());
  $('picfile').addEventListener('change', (e) => { if (e.target.files[0]) picture(e.target.files[0]); e.target.value = ''; });
  $('nopic').addEventListener('click', () => { E.setPicture(null); picShown(false); localStorage.removeItem(PIC); });
  picShown(false); { const kept = localStorage.getItem(PIC); if (kept) open(kept, false).catch(() => localStorage.removeItem(PIC)); }
  sync();
  // On a phone the tray runs along the bottom: the panel stops just above it, however tall it grows.
  new ResizeObserver(([e]) => document.documentElement.style.setProperty('--foot', `${Math.ceil(e.target.getBoundingClientRect().height)}px`)).observe(document.querySelector('footer'));

  /* ---------- music ---------- */
  const heard = () => { eqInfo(); $('mute').hidden = !S.music.src; $('mute').setAttribute('aria-label', S.music.name ? `Stop ${S.music.name}` : 'Stop'); };
  const play = (f) => S.music.file(f).then(heard, () => { S.music.stop(); heard(); note('That file would not play'); });
  $('song').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', (e) => { if (e.target.files[0]) play(e.target.files[0]); e.target.value = ''; });
  $('mute').addEventListener('click', () => { S.music.stop(); heard(); });
  const policy = document.permissionsPolicy || document.featurePolicy;
  if (navigator.mediaDevices?.getUserMedia && (policy ? policy.allowsFeature('microphone') : self === top)) $('mic').hidden = false;
  $('mic').addEventListener('click', () => S.music.mic().then(heard, () => note('The microphone was not allowed')));
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (!f) return; if (f.type.startsWith('image/')) picture(f); else play(f); });

  /* ---------- the speaker's EQ ---------- */
  // The music's spectrum on a log scale, and over it each dish's band: a bell at its frequency, as tall as its gain,
  // glowing with how hard that band is shaking the dish now. Drag a handle to move it; scroll to widen it.
  const eq = $('eqc'), ex = eq.getContext('2d'), F0 = 20, F1 = 16000, B = LL.BANDS, SIDE_OF = { top: 'Top', middle: 'Middle', bottom: 'Bottom' };
  const HUE = { Top: '#ffb347', Middle: '#5fd0bf', Bottom: '#ff7ab8' };
  let EW = 0, EH = 0, spec = null, eqDrag = null;
  const xOf = (f) => Math.log(f / F0) / Math.log(F1 / F0) * EW, yOf = (g) => EH - 5 - g / 2 * (EH - 14);
  const hz = (f) => f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)} kHz` : `${Math.round(f)} Hz`;
  const bandOf = (sd) => ({ f: set['band' + sd], w: set['bandWidth' + sd], g: set['bandGain' + sd] });
  const live = () => E.dishes.map((d) => LL.SIDES[E.all.indexOf(d)]);
  eqInfo = () => {
    const sd = side(), b = bandOf(sd), many = E.dishes.length > 1;
    $('eqinfo').innerHTML = !S.music.src ? 'Silent: play a track or drop an audio file' : set.speaker < .01 ? 'The speaker is off (Controls → Show)'
      : `<b>${many ? NAMES[sd] + ' dish' : 'Dish'}</b> · ${hz(b.f)} · ${b.w.toFixed(1)} oct · ${Math.round(b.g * 100)}%`;
    $('eq').classList.toggle('live', !!S.music.src);
  };
  const setBand = (sd, f, w, g) => {
    if (f !== undefined) set['band' + sd] = Math.max(B.lo, Math.min(B.hi, f));
    if (w !== undefined) set['bandWidth' + sd] = Math.max(.3, Math.min(4, w));
    if (g !== undefined) set['bandGain' + sd] = Math.max(0, Math.min(2, g));
    eqInfo(); save();
  };
  // The handle nearest the pointer (within reach), or else the band whose middle is nearest across.
  const nearest = (x, y, reach) => {
    let best = null, bd = 1e9;
    for (const sd of live()) { const b = bandOf(sd), d = Math.hypot(xOf(b.f) - x, reach ? yOf(b.g) - y : 0); if (d < bd) { bd = d; best = sd; } }
    return reach && bd > reach ? nearest(x, y, 0) : best;
  };
  const pick = (sd) => { const n = sd.toLowerCase(); if (pose.dish !== n) { pose.dish = n; syncTray(); } };
  const local = (e) => { const r = eq.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  eq.addEventListener('pointerdown', (e) => {
    const [x, y] = local(e), sd = nearest(x, y, 22); if (!sd) return;
    eq.setPointerCapture(e.pointerId); pick(sd); const b = bandOf(sd); eqDrag = { sd, x, y, f: b.f, g: b.g }; eqInfo();
  });
  eq.addEventListener('pointermove', (e) => {
    if (!eqDrag) return; const [x, y] = local(e), D = eqDrag;   // relative, so grabbing a handle never makes it jump
    setBand(D.sd, D.f * Math.pow(F1 / F0, (x - D.x) / EW), undefined, D.g - (y - D.y) / ((EH - 14) / 2));
  });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) eq.addEventListener(n, () => { eqDrag = null; });
  eq.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); const [x, y] = local(e), sd = nearest(x, y, 40); if (!sd) return; pick(sd); setBand(sd, undefined, bandOf(sd).w * Math.exp(e.deltaY * .0015)); }, { passive: false });
  eq.addEventListener('dblclick', (e) => { const [x, y] = local(e), sd = nearest(x, y, 22); if (sd) setBand(sd, B.band[sd], B.bandWidth, B.bandGain); });
  eq.addEventListener('keydown', (e) => {
    const sd = side(), b = bandOf(sd), k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight') setBand(sd, b.f * Math.pow(2, (k === 'ArrowRight' ? 1 : -1) / (e.shiftKey ? 24 : 6)));
    else if ((k === 'ArrowUp' || k === 'ArrowDown') && e.shiftKey) setBand(sd, undefined, b.w + (k === 'ArrowUp' ? .1 : -.1));
    else if (k === 'ArrowUp' || k === 'ArrowDown') setBand(sd, undefined, undefined, b.g + (k === 'ArrowUp' ? .05 : -.05));
    else return;
    e.preventDefault();
  });
  const drawEQ = (dt) => {
    const dpr = Math.min(2, devicePixelRatio || 1), r = eq.getBoundingClientRect();
    if (!r.width) return;
    if (EW !== r.width || EH !== r.height) { EW = r.width; EH = r.height; eq.width = Math.round(EW * dpr); eq.height = Math.round(EH * dpr); spec = new Float32Array(Math.ceil(EW) + 1); }
    ex.setTransform(dpr, 0, 0, dpr, 0, 0); ex.clearRect(0, 0, EW, EH);
    ex.fillStyle = '#000a'; ex.fillRect(0, 0, EW, EH);
    // Octave lines, and a few labels along the bottom.
    ex.font = '600 9px "Albert Sans",sans-serif'; ex.textBaseline = 'top';
    for (const [f, l] of [[50], [100, '100'], [200], [500], [1000, '1k'], [2000], [5000], [10000, '10k']]) {
      const x = Math.round(xOf(f)) + .5; ex.fillStyle = l ? '#3a3431' : '#26211f'; ex.fillRect(x, 0, 1, EH); if (l) { ex.fillStyle = '#7d7368'; ex.fillText(l, x + 3, 3); }
    }
    ex.fillStyle = '#26211f'; ex.fillRect(0, Math.round(yOf(1)) + .5, EW, 1);   // unity gain
    // The music, from the long window the speaker listens with: per column, the loudest bin it covers.
    const A = S.music, on = !!A.src;
    if (on && A.spec) {
      const bin = A.ctx.sampleRate / A.lo.fftSize, n = A.spec.length, a = 1 - Math.exp(-dt * 7);
      for (let x = 0; x <= EW; x++) {
        const f0 = F0 * Math.pow(F1 / F0, x / EW), f1 = F0 * Math.pow(F1 / F0, (x + 1) / EW), k0 = f0 / bin, k1 = f1 / bin; let db = -200;
        if (k1 - k0 < 1) { const k = Math.min(n - 2, Math.floor(k0)), t = k0 - k; db = A.spec[k] * (1 - t) + A.spec[k + 1] * t; }
        else for (let k = Math.ceil(k0); k <= Math.min(n - 1, k1); k++) db = Math.max(db, A.spec[k]);
        const v = Math.max(0, Math.min(1, (db + 95) / 70)); spec[x] = v > spec[x] ? v : spec[x] + (v - spec[x]) * a;
      }
    } else spec?.fill(0);
    ex.beginPath(); ex.moveTo(0, EH);
    for (let x = 0; x <= EW; x++) ex.lineTo(x, EH - spec[x] * (EH - 4));
    ex.lineTo(EW, EH); ex.closePath(); ex.fillStyle = '#f3ecdf2a'; ex.fill(); ex.strokeStyle = '#f3ecdf66'; ex.lineWidth = 1; ex.stroke();
    // Each dish's band: the bell of its two band-passes, filled as brightly as it is moving the dish now.
    const sel = side(), quiet = set.speaker < .01;
    for (const sd of [...live()].sort((p, q) => (p === sel) - (q === sel))) {
      const b = bandOf(sd), lv = on ? S.levels.bands?.[LL.SIDES.indexOf(sd)] || 0 : 0, c = HUE[sd], me = sd === sel;
      // only the bell's own span: where it has fallen to nothing, it leaves the floor to the others
      const span = b.w * 1.5, xa = Math.max(0, xOf(b.f / Math.pow(2, span))), xb = Math.min(EW, xOf(b.f * Math.pow(2, span))), bell = new Path2D();
      for (let x = xa; x <= xb + 1; x += 2) { const o = Math.log2(F0 * Math.pow(F1 / F0, Math.min(x, xb) / EW) / b.f) * 2 / b.w; bell.lineTo(Math.min(x, xb), yOf(b.g / (1 + o * o * o * o))); }
      const fill = new Path2D(bell); fill.lineTo(xb, yOf(0)); fill.lineTo(xa, yOf(0)); fill.closePath();
      ex.globalAlpha = quiet ? .06 : .1 + .45 * lv; ex.fillStyle = c; ex.fill(fill);
      ex.globalAlpha = quiet ? .3 : me ? 1 : .6; ex.strokeStyle = c; ex.lineWidth = me ? 1.6 : 1; ex.stroke(bell);
      const hx = xOf(b.f), hy = yOf(b.g), R = me ? 8 : 6.5;
      ex.globalAlpha = quiet ? .4 : 1; ex.beginPath(); ex.arc(hx, hy, R, 0, 7); ex.fillStyle = me ? c : '#12100f'; ex.fill(); ex.strokeStyle = c; ex.lineWidth = 1.5; ex.stroke();
      ex.fillStyle = me ? '#12100f' : c; ex.font = '700 9px "Albert Sans",sans-serif'; ex.textAlign = 'center'; ex.textBaseline = 'middle'; ex.fillText(NAMES[sd][0], hx, hy + .5); ex.textAlign = 'left'; ex.textBaseline = 'top';
      ex.globalAlpha = 1;
    }
  };

  /* ---------- hands on the dishes ---------- */
  const at = (e) => { const r = stage.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const mouse = [.5, .5]; let hover = false;
  const begin = (id, tool, p) => S.user.set(id, { tool, dish: E[pose.dish], sx: p[0], sy: p[1], seed: Math.random() * 99, ink: LL.absorb(pose.dye, 1), color: tool === 'oil' ? LL.absorb(pose.oil, LL.OIL_DYE) : undefined });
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
    if (pose.tool === 'tilt') d = 34;
    s.width = s.height = `${d}px`; s.transform = `translate(${x - d / 2}px,${y - d / 2}px)`; s.opacity = hover ? .8 : 0;
  };

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase(), btn = e.target.tagName === 'BUTTON';
    if (k === ' ') { if (btn) return; e.preventDefault(); if (!e.repeat) begin('key', 'squeeze', mouse); return; }
    if (e.repeat && k !== '[' && k !== ']') return;
    if (k >= '1' && k <= String(TOOLS.length)) { pose.tool = TOOLS[k - 1][0]; syncTray(); }
    else if (k === 't') { const o = ['top', 'middle', 'bottom'].filter((n) => E.dishes.includes(E[n])); pose.dish = o[(o.indexOf(pose.dish) + 1) % o.length]; syncTray(); }
    else if (k === '[' || k === ']') { set.size = Math.max(.05, Math.min(1, set.size + (k === ']' ? .05 : -.05))); sync(); save(); }
    else if (k === 'a') act.auto(); else if (k === 'n') act.fresh(); else if (k === 'c') act.drain(); else if (k === 'f') act.full();
    else if (k === 'p') printing = true;   // taken right after the next frame is drawn
    else if (k === 'r') record();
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
  let idle, hidden = false, printing = false;
  const wake = () => { document.body.classList.toggle('away', hidden); clearTimeout(idle); if (!hidden) idle = setTimeout(() => { if ($('panel').hidden && !document.querySelector('.ui :focus-visible')) { document.body.classList.add('away'); $('ring').style.opacity = 0; } }, 5000); };
  for (const n of ['pointermove', 'pointerdown', 'keydown']) addEventListener(n, wake, { passive: true }); wake();
  new ResizeObserver(() => E.resize()).observe(stage);

  /* ---------- a print: the projection as it is now, saved as a PNG ---------- */
  // Taken in the same task as the frame is drawn: once it has been shown, the canvas is cleared (WebGL keeps no copy, and
  // a WebGPU canvas's texture is gone). Just the light: the controls are page elements over it, not in it.
  const named = (ext) => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `liquid-light-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.${ext}`; };
  const download = (blob, name) => { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
  const print = () => stage.toBlob((blob) => blob ? download(blob, named('png')) : note('That print could not be saved'), 'image/png');

  /* ---------- a recording: the projection and the music, saved as an MP4 ---------- */
  // Each frame is copied, as it is drawn, into a canvas of its own at the size the projection had when recording began
  // (even, as video needs): the projection's own canvas changes size with the detail, and a video can't. The copy is
  // sent as one video frame, so the video has the show's frames, no more and no fewer. Where a browser can't make MP4
  // it makes WebM instead.
  const KINDS = ['video/mp4;codecs=avc1.640034,mp4a.40.2', 'video/mp4;codecs=avc1.640034,opus', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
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
    try { tracks.push(...S.music.tap().getAudioTracks()); } catch (e) { console.warn('Recording without sound:', e); }
    let r; try { r = new MediaRecorder(new MediaStream(tracks), { mimeType: kind, videoBitsPerSecond: Math.round(Math.min(40e6, Math.max(8e6, c.width * c.height * 60 * .15))), audioBitsPerSecond: 192e3 }); }
    catch (e) { S.music.untap(); tracks.forEach((t) => t.stop()); return note('The recording could not start'); }
    const chunks = [], mp4 = kind.startsWith('video/mp4');
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onerror = () => note('The recording stopped: ' + (r.error?.message || 'the browser gave up'));
    r.onstop = () => {
      S.music.untap(); tracks.forEach((t) => t.stop()); rec = null; syncRec();
      if (chunks.length) download(new Blob(chunks, { type: mp4 ? 'video/mp4' : 'video/webm' }), named(mp4 ? 'mp4' : 'webm'));
      else note('Nothing was recorded');
    };
    r.start(1000);   // in one-second pieces, so a long recording isn't one buffer that has to grow
    rec = { r, c, x, track: video.getVideoTracks()[0], t0: performance.now(), shown: 0 }; syncRec();
    if (!mp4) note('This browser records WebM, not MP4');
  };
  // Right after a frame is drawn, in the same task (see the print above): scaled to fit, should the window change shape.
  const film = () => {
    const { c, x } = rec, k = Math.min(c.width / stage.width, c.height / stage.height), w = stage.width * k, h = stage.height * k;
    if (w < c.width - 1 || h < c.height - 1) x.fillRect(0, 0, c.width, c.height);
    x.drawImage(stage, (c.width - w) / 2, (c.height - h) / 2, w, h); rec.track.requestFrame?.();
    if (performance.now() - rec.shown > 250) { rec.shown = performance.now(); syncRec(); }
  };
  $('rec').addEventListener('click', record);

  /* ---------- frame loop ---------- */
  let last = performance.now(), avg = 16.7, shown = 0, away = 0, failed = 0, quietUntil = performance.now() + 1000, slow = 0, good = 0, frames = [];
  addEventListener('visibilitychange', () => { away = performance.now(); });
  const tick = (now) => {
    requestAnimationFrame(tick);
    try { frameWork(now); failed = 0; } catch (err) {
      // Never let one bad frame stop the show; say so once if it keeps happening.
      LL.lastError = err; if (++failed === 30) { console.error(err); note('Something went wrong in the solver: ' + (err.message || err), true); }
    }
  };
  // Automatic detail. Judged on stretches of .6 s and at least four frames, never by a count of frames alone: that would
  // take the slowest machines longest to help. The worst frame of a stretch is left out, so one hitch costs nothing.
  // Far too slow drops several levels at once; if that went too far, it climbs back one at a time, never to a level that failed.
  const pace = (raw) => {
    frames.push(raw); const sum = frames.reduce((a, b) => a + b, 0); if (sum < 600 || frames.length < 4) return;
    const ms = (sum - Math.max(...frames)) / (frames.length - 1), last = E.TIERS.length - 1; frames = [];
    const go = (i) => { E.setTier(i); quietUntil = performance.now() + 400; slow = good = 0; };
    slow = ms > 19.5 ? slow + 1 : 0; good = ms < 17.5 ? good + 1 : 0;
    if ((ms > 40 || slow > 1) && E.tier < last) { best = E.tier + 1; go(Math.min(last, E.tier + (ms > 120 ? last : ms > 60 ? 3 : ms > 35 ? 2 : 1))); }
    else if (good > 6 && E.tier > best && !software && !small) go(E.tier - 1);
  };
  const frameWork = (now) => {
    const raw = now - last; last = now; const dt = Math.min(1 / 40, Math.max(1 / 240, raw / 1000));
    if (grab) { const w = Math.max(-25, Math.min(25, grab.turned / dt)); grab.turned = 0; grab.d.handOmega = grab.d.handOmega * .5 + w * .5; }
    S.update(dt); E.step(dt, S.time, S.physics);
    if (E.dishes.length !== shownLayers) syncTray();
    E.render(S.time, S.optics()); if (printing) { printing = false; print(); } if (rec) film(); drawPlatter(); if (!document.body.classList.contains('away')) drawEQ(dt);
    if (!document.hidden && now - away > 1000) { avg += (Math.min(raw, 1000) - avg) * Math.min(1, raw / 330); if (set.detail === 'auto' && now > quietUntil) pace(raw); } else frames = [];
    if (now - shown > 500) { shown = now; if (!$('panel').hidden) { $('fps').textContent = `${Math.round(1000 / avg)} fps, ${E.TIERS[E.tier].name.toLowerCase()} detail${software ? ', no GPU' : ''}`; } }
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

  const h = self.claude?.hot; h?.snapshot?.(() => ({ set })); h?.ready?.((d) => { if (d?.set) { Object.assign(set, d.set); E.setTier(tierOf()); sync(); } });
  Object.assign(LL, { engine: E, show: S, settings: set, pose, stats: () => ({ fps: 1000 / avg, tier: E.TIERS[E.tier].name, gpu, engine: E.kind, top: E.top.coverage, middle: E.middle.coverage, bottom: E.bottom.coverage, exposure: E.exposure, luma: E.luma }) });
};
