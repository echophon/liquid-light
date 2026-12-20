// The three.js TSL copy of the light show. WebGPU only: the solver needs storage textures, workgroup memory and atomics,
// which three's WebGL 2 backend can't provide. The main version, one folder up, keeps its own WebGL 2 engine for that.
import { createTSLEngine } from './engine.js';

const note = (t) => { const n = document.getElementById('note'); n.textContent = t; n.classList.add('on', 'stuck'); };
let E;
try { E = await createTSLEngine(document.getElementById('stage')); }
catch (e) { console.error(e); note(`This copy runs on three.js TSL and needs WebGPU. ${e.message} The main version at / falls back to WebGL 2.`); throw e; }
LL.boot(E);
