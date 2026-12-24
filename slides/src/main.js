// Liquid slides runs on WebGPU only, for now: the WebGL engine comes once the physics settles.
import { createGPUEngine } from './gpu/engine.js';

const note = (t) => { const n = document.getElementById('note'); n.innerHTML = t; n.classList.add('on', 'stuck'); };
let E = null;
try { if (!navigator.gpu) throw new Error('no WebGPU'); E = await createGPUEngine(document.getElementById('stage')); }
catch (e) { console.error(e); note('Liquid slides needs WebGPU, which this browser doesn’t have (or has turned off). Try a current Chrome, Edge or Safari. <a href="../">The liquid light show</a> runs everywhere.'); throw e; }
LL.boot(E);
