// Confirma los hallazgos A y B en la versión anterior (index.v1.html, sin cambios). Mismo método que tests.mjs.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const DIR = new URL('./archivos/', import.meta.url).pathname, R = [];
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const idbRead = p => p.evaluate(() => new Promise(ok => { const r = indexedDB.open('i3d-separador'); r.onsuccess = () => { const q = r.result.transaction('temas').objectStore('temas').getAll(); q.onsuccess = () => ok(q.result.map(t => ({ kind: t.kind, v: t.session.st.map(c => c.v) }))) } }));
{ const ctx = await b.newContext(), p = await ctx.newPage(); await p.goto('http://localhost:8765/anterior/index.v1.html'); await p.waitForTimeout(400);
  await p.setInputFiles('#file', DIR + 'PRUEBA_tema_10s_estereo.wav'); await p.waitForTimeout(4500);
  await p.focus('.strip[data-i="0"] .track'); for (let k = 0; k < 5; k++) await p.keyboard.press('ArrowDown');
  await p.click('#libb'); await p.waitForSelector('[data-o="demo"]'); await p.click('[data-o="demo"]'); await p.waitForTimeout(3000);
  await p.reload(); await p.waitForTimeout(600); const db = await idbRead(p); const tf = db.find(t => t.kind === 'file');
  R.push({ id: 'A-v1', prueba: 'v1: bajar Voz 5 pasos y abrir la demo antes de 500 ms; recargar', esperado_si_hay_bug: 'Voz guardada 0,78 (se perdió el cambio)', obtenido: 'Voz guardada ' + (tf && tf.v[0].toFixed(2)), bug_confirmado: tf && Math.abs(tf.v[0] - .78) < 1e-9 });
  await ctx.close() }
{ const ctx = await b.newContext(); await ctx.addInitScript('delete Array.prototype.findLastIndex'); const p = await ctx.newPage(); await p.goto('http://localhost:8765/anterior/index.v1.html'); await p.waitForTimeout(400);
  await p.click('#play'); await p.waitForTimeout(2500); await p.click('#play'); await p.waitForTimeout(350);
  const gap = await p.evaluate(() => [...document.querySelectorAll('.strip')].map(s => { const on = [...s.querySelectorAll('.meter i')].map(i => !!i.className); let last = -1, f = -1; on.forEach((x, j) => { if (x) last = j }); for (let j = 0; j < on.length; j++) if (!on[j]) { f = j; break } return last > f && f >= 0 }));
  R.push({ id: 'B-v1', prueba: 'v1 sin findLastIndex: pausa tras 2,5 s de demo, mirar a 0,35 s', esperado_si_hay_bug: 'ningún LED de pico separado', obtenido: 'canales con LED de pico: ' + gap.filter(Boolean).length + '/5', bug_confirmado: gap.filter(Boolean).length === 0 });
  await ctx.close() }
{ const ctx = await b.newContext(), p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); await p.goto('http://localhost:8765/anterior/index.v1.html'); await p.waitForTimeout(400);
  await p.setInputFiles('#file', DIR + 'PRUEBA_tema_10s_estereo.wav'); await p.waitForTimeout(4500);
  const wav = fs.readFileSync(DIR + 'PRUEBA_tema_10s_estereo.wav').toString('base64');
  const st = [0, 1, 2, 3].map(i => ({ v: i ? .78 : 'x', pan: 0, m: false, s: false, eq: [0, 0, 0] }));
  fs.writeFileSync('/tmp/v1bad.i3dnut', JSON.stringify({ app: 'i3dNut Separador', v: 1, name: 'mala', kind: 'file', type: 'audio/wav', size: 1, session: { st, mv: .78 }, audio: wav }));
  await p.setInputFiles('#imp', '/tmp/v1bad.i3dnut'); await p.waitForTimeout(1500);
  await p.focus('.strip[data-i="1"] .track'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(100);
  const cap = await p.evaluate(() => document.querySelector('.strip[data-i="0"] .db').textContent);
  await p.waitForTimeout(800); const db = await idbRead(p); const bad = db.find(t => t.v[0] === 'x');
  R.push({ id: 'C-v1', prueba: 'v1: importar sesión con Voz v = "x" (texto)', esperado_si_hay_bug: 'se acepta, se guarda el valor inválido y la consola lo interpreta como algo', obtenido: `importada; la consola muestra Voz «${cap} dB»; valor guardado en la base: ${bad ? JSON.stringify(bad.v[0]) : 'ninguno'}; errores: ${errs.slice(0, 2).join(' | ') || 'ninguno'}`, bug_confirmado: !!bad });
  await ctx.close() }
{ // Migración: un tema guardado por la v1 se abre en la v2 con su mezcla y su memoria
  const ctx = await b.newContext(), p = await ctx.newPage(); await p.goto('http://localhost:8765/anterior/index.v1.html'); await p.waitForTimeout(400);
  await p.setInputFiles('#file', DIR + 'PRUEBA_tema_10s_estereo.wav'); await p.waitForTimeout(4500);
  await p.focus('.strip[data-i="2"] .track'); for (let k = 0; k < 4; k++) await p.keyboard.press('ArrowDown');
  await p.click('#mem [data-m="D"]'); await p.waitForTimeout(900);
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(600); await p.click('#play'); await p.waitForTimeout(1500);
  const r = await p.evaluate(() => ({ e: i3dSeparador.estado(), bajo: document.querySelector('.strip[data-i="2"] .track').getAttribute('aria-valuenow'), memD: document.querySelector('#mem [data-m="D"]').classList.contains('has') }));
  R.push({ id: 'M1', prueba: 'Tema guardado con la v1 (Bajo 70 y memoria D), abierto después con la v2 en el mismo navegador', esperado: 'abre en modo file con Bajo 70 y memoria D', obtenido: `modo ${r.e.modo}, Bajo ${r.bajo}, memoria D ${r.memD}`, aprobado: r.e.modo === 'file' && r.bajo === '70' && r.memD });
  await ctx.close() }
await b.close();
fs.writeFileSync(new URL('./resultados-v1-hallazgos.json', import.meta.url), JSON.stringify({ navegador: 'Chromium headless (Playwright)', fecha: new Date().toISOString(), resultados: R }, null, 1));
console.log(JSON.stringify(R, null, 1));
