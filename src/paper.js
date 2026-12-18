// A picture laid on the lamp under the dishes, as the camera sees it: lit from behind, through the paper.
// Paper passes about half the light, a little warm (cellulose takes some blue), and backlit it shows its formation:
// cloudy clumps of fibre a millimetre or so across, and single fibres as faint strands. The ink filters what is left,
// so its colours multiply the lamp's light. All of it is baked here once into what the sheet lets through; the shader
// multiplies the lamp by it. Stored sRGB-encoded: the shader decodes.
window.LL = window.LL || {};
LL.paper = (img, max = 1536) => {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.min(1, max / Math.max(iw, ih));
  const w = Math.max(2, Math.round(iw * k)), h = Math.max(2, Math.round(ih * k)), mm = Math.max(w, h) / 210;   // a sheet about 21 cm across
  const canvas = (cw = w, ch = h) => Object.assign(document.createElement('canvas'), { width: cw, height: ch });
  const ink = canvas(), ix = ink.getContext('2d', { willReadFrequently: true });
  ix.fillStyle = '#fff'; ix.fillRect(0, 0, w, h); ix.drawImage(img, 0, 0, w, h);   // transparent parts are bare paper
  const im = ix.getImageData(0, 0, w, h), px = im.data;

  // Single fibres: short, slightly curved strands, some denser (darker) and some thinner (lighter) than the sheet.
  const fib = canvas(), fx = fib.getContext('2d', { willReadFrequently: true }); fx.fillStyle = '#808080'; fx.fillRect(0, 0, w, h); fx.lineCap = 'round';
  for (let i = 0, n = Math.round(w * h / (14 * mm * mm) * 2.2); i < n; i++) {
    const x = Math.random() * w, y = Math.random() * h, a = Math.random() * Math.PI * 2, L = (1 + Math.random() * 2) * mm, bend = (Math.random() - .5) * L * .6;
    fx.strokeStyle = Math.random() < .55 ? '#000' : '#fff'; fx.globalAlpha = .05 + Math.random() * .12; fx.lineWidth = Math.max(.5, (.03 + Math.random() * .04) * mm);
    fx.beginPath(); fx.moveTo(x, y); fx.quadraticCurveTo(x + Math.cos(a) * L / 2 - Math.sin(a) * bend, y + Math.sin(a) * L / 2 + Math.cos(a) * bend, x + Math.cos(a) * L, y + Math.sin(a) * L); fx.stroke();
  }
  const F = fx.getImageData(0, 0, w, h).data;

  // Formation: smooth value noise, three scales from about four millimetres down to one.
  const octave = (cell) => {
    const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2, g = new Float32Array(gw * gh).map(() => Math.random());
    return (x, y) => { const u = x / cell, v = y / cell, i = u | 0, j = v | 0, s = u - i, t = v - j, a = s * s * (3 - 2 * s), b = t * t * (3 - 2 * t), o = j * gw + i;
      return (g[o] * (1 - a) + g[o + 1] * a) * (1 - b) + (g[o + gw] * (1 - a) + g[o + gw + 1] * a) * b; };
  };
  const o1 = octave(4 * mm), o2 = octave(1.8 * mm), o3 = octave(.8 * mm);
  const TINT = [1, .93, .8], lin = new Float32Array(256).map((_, i) => Math.pow(i / 255, 2.2));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, floc = .5 * o1(x, y) + .3 * o2(x, y) + .2 * o3(x, y), f = (F[i] - 128) / 128;
    const tau = .58 * (.8 + .4 * floc) * (1 + .3 * f);   // how much this bit of paper lets through
    for (let c = 0; c < 3; c++) px[i + c] = Math.round(255 * Math.pow(Math.min(1, TINT[c] * tau * Math.pow(lin[px[i + c]], 1.15)), 1 / 2.2));
    px[i + 3] = 255;
  }
  ix.putImageData(im, 0, 0);
  // The sheet lies on the lamp, under the dishes: a little out of the camera's focus.
  const out = canvas(), ox = out.getContext('2d'); ox.filter = `blur(${Math.max(.6, .12 * mm).toFixed(2)}px)`; ox.drawImage(ink, 0, 0);
  return out;
};
