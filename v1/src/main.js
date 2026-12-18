// Picks the engine: WebGPU compute shaders where the browser has them, WebGL 2 otherwise. Add ?gl to the address to force WebGL.
import { createGPUEngine } from './gpu/engine.js';

const want = new URLSearchParams(location.search);
const note = (t) => { const n = document.getElementById('note'); n.textContent = t; n.classList.add('on', 'stuck'); };
let E = null;
if (!want.has('gl') && navigator.gpu) {
  try { E = await createGPUEngine(document.getElementById('stage')); }
  catch (e) {
    console.warn('WebGPU engine unavailable, using WebGL 2:', e);
    // A canvas keeps the first kind of context it gave out, so WebGL needs a fresh one.
    const old = document.getElementById('stage'), fresh = old.cloneNode(false); old.replaceWith(fresh);
  }
}
if (!E) {
  try { E = LL.createEngine(document.getElementById('stage')); }
  catch (e) { console.error(e); note(`The projector needs WebGPU or WebGL 2. ${e.message}`); throw e; }
}
LL.boot(E);
