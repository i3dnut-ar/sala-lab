// Pruebas automáticas de i3dNut Separador v2 (Chromium headless con Playwright).
// Uso: servir la carpeta del proyecto en http://localhost:8765 y correr: node pruebas/tests.mjs [index.html]
// Archivos de prueba: pruebas/archivos (generados con pruebas/gen.py). Ninguna prueba usa servicios externos.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const PAGE = process.argv[2] || 'index.html';
const PAGEURL = 'http://localhost:8765/' + PAGE;
const A = 'http://localhost:8765/pruebas/archivos/';
const DIR = new URL('./archivos/', import.meta.url).pathname;
const R = [];
const rec = (id, funcion, prueba, esperado, obtenido, ok) => { R.push({ id, funcion, prueba, esperado, obtenido: String(obtenido), estado: ok ? 'aprobado' : 'fallido' }); console.log((ok ? 'OK   ' : 'FALLA') + ' ' + id + ' ' + funcion + ' → ' + obtenido); };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ver = browser.version();
async function fresh(init) {
  const ctx = await browser.newContext();
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p._errs = [];
  p.on('pageerror', e => p._errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g/.test(m.text())) p._errs.push(m.text()) });
  await p.goto(PAGEURL); await p.waitForTimeout(400);
  return { ctx, p };
}
const S = p => p.evaluate(() => i3dSeparador.estado());
const T = p => p.evaluate(() => i3dSeparador.tracks());
const PK = p => p.evaluate(() => i3dSeparador.picos());
const ariaNow = (p, i) => p.evaluate(i => +document.querySelectorAll('.strip')[i].querySelector('.track').getAttribute('aria-valuenow'), i);
const waitFor = async (p, fn, arg, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(fn, arg)) return true; await p.waitForTimeout(100) } return false };
const toastSeen = async (p, re, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { const x = await p.evaluate(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent }); if (re.test(x)) return x; await p.waitForTimeout(60) } return '' };
const idbRead = p => p.evaluate(() => new Promise(ok => { const r = indexedDB.open('i3d-separador'); r.onsuccess = () => { const q = r.result.transaction('temas').objectStore('temas').getAll(); q.onsuccess = () => { ok(q.result.map(t => ({ id: t.id, name: t.name, kind: t.kind, v: t.session.st.map(c => c.v), mem: Object.keys(t.session.mem || {}) }))); r.result.close() } } }));
const loadFile = async (p, f) => { await p.setInputFiles('#file', DIR + f); return waitFor(p, () => { const s = i3dSeparador.estado(); return s.modo === 'file' && s.tema && !document.getElementById('song').textContent.includes('cargando') }) };
const keyFader = async (p, i, key, n = 1) => { await p.focus(`.strip[data-i="${i}"] .track`); for (let k = 0; k < n; k++) await p.keyboard.press(key) };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// 1. Cargar un tema
{
  const { ctx, p } = await fresh();
  const ok = await loadFile(p, 'PRUEBA_tema_10s_estereo.wav');
  const tr = await T(p), s = await S(p);
  rec('1', 'Cargar un tema', 'Elegir PRUEBA_tema_10s_estereo.wav con «Cargar tema»', 'modo file, 4 canales ok, duración 10 s', `modo ${s.modo}, estados ${tr.map(t => t.estado).join('/')}, ${s.duracion} s`, ok && s.modo === 'file' && tr.every(t => t.estado === 'ok') && near(s.duracion, 10, .01));
  // 2. Reproducir, pausar y reanudar
  await p.click('#play'); await p.waitForTimeout(1000);
  const a = await S(p); await p.click('#play'); const b1 = await S(p); await p.waitForTimeout(600); const b2 = await S(p);
  await p.click('#play'); await p.waitForTimeout(500); const c = await S(p);
  rec('2', 'Reproducir, pausar y reanudar', 'Play 1 s, pausa 0,6 s, play 0,5 s', 'avanza ~1 s, queda quieto en pausa, sigue desde ahí', `play ${a.posicion} s; pausa ${b1.posicion}→${b2.posicion}; reanuda ${c.posicion}`, a.reproduciendo && near(a.posicion, 1, .35) && !b2.reproduciendo && b1.posicion === b2.posicion && near(c.posicion - b2.posicion, .5, .3));
  // 4. Buscar una posición (barra) mientras suena y con teclado
  const bb = await p.locator('#bar').boundingBox(); await p.mouse.click(bb.x + bb.width * .5, bb.y + bb.height / 2); await p.waitForTimeout(300); const d = await S(p);
  await p.focus('#bar'); await p.keyboard.press('Home'); await p.waitForTimeout(150); const d2 = await S(p);
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150); const d3 = await S(p);
  const ar = await p.evaluate(() => { const b = document.getElementById('bar'); return [b.getAttribute('role'), b.getAttribute('aria-valuemax')].join(' ') });
  rec('4', 'Buscar una posición', 'Clic en el 50 % de la barra; teclado Inicio y →', '~5 s; 0 s; +5 s; role slider', `clic ${d.posicion} s; Inicio ${d2.posicion} s; → ${d3.posicion} s; ${ar}`, near(d.posicion, 5.3, .35) && d2.posicion < .4 && near(d3.posicion, 5.1, .4) && ar === 'slider 10');
  // 3. Detener y volver al inicio
  await p.click('#stop'); await p.waitForTimeout(150); const e = await S(p); const tx = await p.textContent('#time');
  rec('3', 'Detener y volver al inicio', 'Stop mientras suena', 'para y vuelve a 0:00', `reproduciendo ${e.reproduciendo}, posición ${e.posicion}, LCD ${tx}`, !e.reproduciendo && e.posicion === 0 && tx === '0:00 / 0:10');
  // Fin del tema
  await p.focus('#bar'); await p.keyboard.press('End'); await p.click('#play'); await p.waitForTimeout(1200); const f = await S(p);
  rec('3b', 'Fin del tema', 'Reproducir desde 9,5 s', 'se detiene solo al llegar a 10 s y vuelve a 0', `reproduciendo ${f.reproduciendo}, posición ${f.posicion}`, !f.reproduciendo && f.posicion === 0);
  rec('E1', 'Errores de página', 'Consola y excepciones durante 1–4', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

// 5. Cambiar de tema inmediatamente después de modificar un fader (prueba del hallazgo A)
// 13. No se mezclan datos entre sesiones
{
  const { ctx, p } = await fresh();
  await loadFile(p, 'PRUEBA_tema_10s_estereo.wav');
  await keyFader(p, 0, 'ArrowDown', 5); // Voz 0.78 → 0.68
  await p.click('#libb'); await p.waitForSelector('[data-o="demo"]'); await p.click('[data-o="demo"]'); // antes de los 500 ms
  await waitFor(p, () => i3dSeparador.estado().modo === 'demo');
  const demoV = await ariaNow(p, 0);
  await p.waitForTimeout(800);
  await p.reload(); await p.waitForTimeout(600);
  const db = await idbRead(p); const tf = db.find(t => t.kind === 'file');
  rec('5', 'Cambiar de tema enseguida después de un fader', 'Bajar Voz 5 pasos y abrir la demo antes de 500 ms; recargar', 'el tema guarda Voz = 0,68; la demo sigue en 0,78', `tema Voz ${tf && tf.v[0].toFixed(2)}; demo Voz ${(demoV / 100).toFixed(2)}`, tf && near(tf.v[0], .68, 1e-9) && demoV === 78);
  // 13: abrir tema A (file) y luego demo: valores propios
  await p.click('#libb'); await p.waitForSelector('[data-o="' + tf.id + '"]'); await p.click('[data-o="' + tf.id + '"]');
  await waitFor(p, () => i3dSeparador.estado().modo === 'file');
  const va = await ariaNow(p, 0);
  await p.click('#mem [data-m="B"]'); // guarda memoria B en el tema A
  await p.waitForTimeout(100);
  await p.click('#libb'); await p.waitForSelector('[data-o="demo"]'); await p.click('[data-o="demo"]');
  await waitFor(p, () => i3dSeparador.estado().modo === 'demo');
  const vd = await ariaNow(p, 0); const memDemo = await p.evaluate(() => document.querySelector('#mem [data-m="B"]').classList.contains('has'));
  await p.waitForTimeout(700); const db2 = await idbRead(p);
  const A2 = db2.find(t => t.kind === 'file'), D2 = db2.find(t => t.id === 'demo');
  rec('13', 'No se mezclan datos entre sesiones', 'Tema A con Voz 0,68 y memoria B; abrir demo', 'demo con Voz 0,78 y sin memoria B; A conserva lo suyo', `A Voz ${va / 100}, memorias A [${A2.mem}]; demo Voz ${vd / 100}, memoria B en demo: ${memDemo}, memorias demo [${D2 ? D2.mem : ''}]`, va === 68 && vd === 78 && !memDemo && A2.mem.includes('B') && D2 && !D2.mem.includes('B'));
  await ctx.close();
}

// 6. Recargar y recuperar una sesión; 7. Memorias
{
  const { ctx, p } = await fresh();
  await loadFile(p, 'PRUEBA_tema_10s_estereo.wav');
  await keyFader(p, 2, 'ArrowUp', 3); // Bajo 0.78 → 0.84
  await p.click('#mem [data-m="A"]'); // memoria A vacía → guarda
  await keyFader(p, 2, 'ArrowDown', 10); // Bajo → 0.64
  const before = await ariaNow(p, 2);
  await p.click('#mem [data-m="A"]'); // recupera
  const rec7 = await ariaNow(p, 2);
  await keyFader(p, 1, 'ArrowDown', 2); // Batería 0.74
  await p.waitForTimeout(700);
  await p.reload(); await p.waitForTimeout(600);
  const pend = await p.textContent('#song');
  await p.click('#play'); await waitFor(p, () => i3dSeparador.estado().modo === 'file'); await p.waitForTimeout(200);
  const v1 = await ariaNow(p, 1), v2 = await ariaNow(p, 2);
  const hasA = await p.evaluate(() => document.querySelector('#mem [data-m="A"]').classList.contains('has'));
  rec('6', 'Recargar y recuperar una sesión', 'Cambiar faders, esperar 0,7 s, recargar y tocar ▶', 'abre el último tema con Batería 74 y Bajo 84', `LCD «${pend}»; Batería ${v1}, Bajo ${v2}`, /tocá ▶/.test(pend) && v1 === 74 && v2 === 84);
  rec('7', 'Guardar y recuperar memorias', 'Guardar A con Bajo 84, bajar a 64, tocar A; recargar', 'vuelve a 84 y A sigue guardada', `antes ${before}, tras recuperar ${rec7}, A guardada tras recargar: ${hasA}`, before === 64 && rec7 === 84 && hasA);
  await p.click('#stop');
  // 7b: mantener apretado sobrescribe
  await keyFader(p, 2, 'ArrowDown', 1);
  const mA = await p.locator('#mem [data-m="A"]').boundingBox(); await p.mouse.move(mA.x + 10, mA.y + 10); await p.mouse.down(); await p.waitForTimeout(800); await p.mouse.up();
  await keyFader(p, 2, 'ArrowUp', 5); await p.click('#mem [data-m="A"]'); const ov = await ariaNow(p, 2);
  rec('7b', 'Sobrescribir memoria', 'Mantener A 0,8 s con Bajo 82, mover y tocar A', 'vuelve a 82', `Bajo ${ov}`, ov === 82);
  await ctx.close();
}

// 6b. Cerrar o recargar antes de que se cumplan los 500 ms (guardado al salir de la página)
{
  const { ctx, p } = await fresh();
  await loadFile(p, 'PRUEBA_tema_10s_estereo.wav'); await p.waitForTimeout(700);
  await keyFader(p, 3, 'ArrowDown', 2); // Resto 0.74
  await p.reload(); await p.waitForTimeout(600);
  const db = await idbRead(p); const tf = db.find(t => t.kind === 'file');
  rec('6b', 'Recargar antes de los 500 ms', 'Bajar Resto 2 pasos y recargar enseguida', 'el cambio queda guardado (Resto 0,74)', `Resto guardado ${tf && tf.v[3].toFixed(2)}`, tf && near(tf.v[3], .74, 1e-9));
  await ctx.close();
}

// 8. Importar .i3dnut válido; 9. rechazar corruptos
{
  const wav = fs.readFileSync(DIR + 'PRUEBA_tema_10s_estereo.wav');
  const ses = { st: [{ v: .5, pan: -.5, m: false, s: false, eq: [3, 0, -3] }, { v: .78, pan: 0, m: true, s: false, eq: [0, 0, 0] }, { v: .78, pan: 0, m: false, s: false, eq: [0, 0, 0] }, { v: .78, pan: 0, m: false, s: false, eq: [0, 0, 0] }], mv: .78, TV: -1, REF: -14, mem: {} };
  const good = { app: 'i3dNut Separador', v: 1, name: 'PRUEBA importada.wav', kind: 'file', type: 'audio/wav', size: wav.length, session: ses, audio: wav.toString('base64') };
  fs.mkdirSync('/tmp/imp', { recursive: true });
  const W = (n, o) => { const f = '/tmp/imp/' + n; fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); return f };
  const { ctx, p } = await fresh();
  await loadFile(p, 'PRUEBA_tema_10s_estereo.wav'); await keyFader(p, 3, 'ArrowDown', 4); await p.waitForTimeout(700);
  const base = await S(p), baseDb = await idbRead(p), baseResto = await ariaNow(p, 3);
  const bad = [
    ['JSON cortado a la mitad', W('cortado.i3dnut', JSON.stringify(good).slice(0, 5000))],
    ['base64 malformado', W('b64.i3dnut', { ...good, audio: good.audio.slice(0, 1001) + '###' })],
    ['volumen fuera de rango (v = 5)', W('rango.i3dnut', { ...good, session: { ...ses, st: ses.st.map((c, i) => i ? c : { ...c, v: 5 }) } })],
    ['NaN como texto', W('nan.i3dnut', JSON.stringify({ ...good, session: { ...ses, mv: 'NaN' } }))],
    ['3 canales en vez de 4', W('canales.i3dnut', { ...good, session: { ...ses, st: ses.st.slice(0, 3) } })],
    ['versión 9', W('version.i3dnut', { ...good, v: 9 })],
    ['otra app', W('app.i3dnut', { ...good, app: 'Otra' })],
    ['audio que no es audio', W('noaudio.i3dnut', { ...good, audio: fs.readFileSync(DIR + 'PRUEBA_no_es_audio.wav').toString('base64') })],
    ['memoria dañada', W('mem.i3dnut', { ...good, session: { ...ses, mem: { A: '{"st":[1,2]' } } })],
  ];
  // archivo de 151 MB (disperso) para el límite de tamaño
  const big = '/tmp/imp/grande.i3dnut'; fs.writeFileSync(big, ''); fs.truncateSync(big, 151 * 1048576); bad.push(['archivo de 151 MB', big]);
  const out = [];
  for (const [n, f] of bad) {
    await p.evaluate(() => { document.getElementById('toast').hidden = true });
    await p.setInputFiles('#imp', f);
    const tt = await toastSeen(p, /No se importó|No se pudo abrir/, 8000);
    await p.waitForTimeout(150);
    const s = await S(p), r3 = await ariaNow(p, 3);
    out.push({ n, tt, same: s.tema === base.tema && s.modo === 'file' && r3 === baseResto });
  }
  const db = await idbRead(p);
  const allRejected = out.every(o => o.tt && o.same);
  rec('9', 'Rechazar .i3dnut corruptos', bad.length + ' archivos inválidos: ' + bad.map(b => b[0]).join('; '), 'todos rechazados con aviso; tema abierto y base sin cambios', out.map(o => `${o.n}: ${o.tt ? '«' + o.tt + '»' : 'SIN AVISO'}${o.same ? '' : ' (CAMBIÓ EL TEMA)'}`).join(' · ') + ` · temas en base ${baseDb.length}→${db.length}`, allRejected && db.length === baseDb.length && JSON.stringify(db) === JSON.stringify(baseDb));
  await p.evaluate(() => { document.getElementById('toast').hidden = true });
  await p.setInputFiles('#imp', W('bueno.i3dnut', good));
  const ttok = await toastSeen(p, /Sesión importada/, 8000); await p.waitForTimeout(200);
  const s2 = await S(p), v0 = await ariaNow(p, 0), mute = await p.evaluate(() => document.querySelector('.strip[data-i="1"] .m').getAttribute('aria-pressed'));
  const db3 = await idbRead(p);
  rec('8', 'Importar un .i3dnut válido', 'Importar sesión v1 con Voz 0,5 y Batería en Mute', 'se abre como tema nuevo con esa mezcla', `aviso «${ttok}», tema nuevo ${s2.tema !== base.tema}, Voz ${v0}, Mute Batería ${mute}, temas ${db.length}→${db3.length}`, ttok && s2.tema !== base.tema && v0 === 50 && mute === 'true' && db3.length === db.length + 1);
  // 8b. Importar un .i3dnut v2 (pistas reales)
  const b64 = f => fs.readFileSync(DIR + f).toString('base64');
  const v2 = { app: 'i3dNut Separador', v: 2, name: 'PRUEBA v2', kind: 'stems', size: 0, session: ses, stems: [{ name: 'voz', type: 'audio/wav', size: 1, audio: b64('PRUEBA_stem_voz_ruidoA.wav') }, null, { name: 'bajo', type: 'audio/wav', size: 1, audio: b64('PRUEBA_stem_bajo_ruidoB.wav') }, { name: 'resto', type: 'audio/wav', size: 1, audio: b64('PRUEBA_stem_resto_4s.wav') }] };
  await p.evaluate(() => { document.getElementById('toast').hidden = true });
  await p.setInputFiles('#imp', W('v2.i3dnut', v2));
  const t2 = await toastSeen(p, /Sesión importada|No se/, 8000); await p.waitForTimeout(200);
  const e2 = await S(p), tr2 = await T(p), v2v = await ariaNow(p, 0);
  rec('8b', 'Importar un .i3dnut v2 (pistas)', 'Sesión v2 con Voz, Bajo y Resto (4 s) y Batería en null', 'modo stems; Batería sin pista; Resto 4 s; mezcla de la sesión (Voz 50)', `aviso «${t2}», modo ${e2.modo}, ${tr2.map(t => t.estado + ' ' + t.duracion).join(' / ')}, Voz ${v2v}`, /importada/.test(t2) && e2.modo === 'stems' && tr2[1].estado === 'empty' && tr2[3].duracion === 4 && v2v === 50);
  rec('E2', 'Errores de página', 'Consola y excepciones durante 8–9', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  // Pegar código: válido conserva memorias propias; inválido rechazado
  await p.click('#mem [data-m="C"]');
  const code = await p.evaluate(() => { const se = { st: [0, 1, 2, 3].map(() => ({ v: .3, pan: 0, m: false, s: false, eq: [0, 0, 0] })), mv: .78, TV: -1, REF: -14, mem: { C: JSON.stringify({ st: [0, 1, 2, 3].map(() => ({ v: .1, pan: 0, m: false, s: false, eq: [0, 0, 0] })), mv: .78 }), D: JSON.stringify({ st: [0, 1, 2, 3].map(() => ({ v: .2, pan: 0, m: false, s: false, eq: [0, 0, 0] })), mv: .78 }) } };
    return 'I3D1:' + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ name: 'x ñ', session: se })))) });
  await p.click('#libb'); await p.click('#codeb'); await p.fill('#codet', code); await p.click('#codeok');
  const tc = await toastSeen(p, /Mezcla aplicada/); const vv = await ariaNow(p, 0);
  await p.click('#libx'); await p.click('#mem [data-m="C"]'); const vc = await ariaNow(p, 0); await p.click('#mem [data-m="D"]'); const vdd = await ariaNow(p, 0);
  await p.click('#libb'); await p.click('#codeb'); await p.fill('#codet', 'I3D1:' + 'eyJzZXNzaW9uIjp7InN0IjpbXX19'); await p.click('#codeok'); const tbad = await toastSeen(p, /Código inválido/);
  rec('10c', 'Pegar código de mezcla', 'Código con Voz 0,3 y memorias C y D; luego un código con 0 canales', 'aplica 0,3; mi C se conserva (Voz 50); D llega del código (Voz 20); el inválido se rechaza', `aviso «${tc}», Voz ${vv}; C→${vc}; D→${vdd}; inválido «${tbad}»`, vv === 30 && vc === 50 && vdd === 20 && !!tbad);
  await ctx.close();
}

// 10. LEDs y VU; bucle de medición que se duerme; retención de pico
{
  const { ctx, p } = await fresh('delete Array.prototype.findLastIndex');
  await p.click('#play'); await p.waitForTimeout(2500);
  const m = await p.evaluate(() => { const st = [...document.querySelectorAll('.strip')]; return { leds: st.map(s => [...s.querySelectorAll('.meter i')].filter(i => i.className).length), ang: [...document.querySelectorAll('.vu .nd')].map(n => +n.getAttribute('transform').match(/rotate\(([-\d.]+)/)[1]) } });
  rec('10', 'LEDs y VU', 'Demo 2,5 s', 'LEDs encendidos en los 5 canales; agujas L y R por encima de −48°', `LEDs ${m.leds.join('/')}; agujas ${m.ang.map(a => a.toFixed(1)).join('/')}°`, m.leds.every(n => n > 0) && m.ang.every(a => a > -40));
  await p.click('#play'); await p.waitForTimeout(350);
  const gap = await p.evaluate(() => [...document.querySelectorAll('.strip')].map(s => { const on = [...s.querySelectorAll('.meter i')].map(i => !!i.className); let last = -1, firstOff = -1; on.forEach((x, j) => { if (x) last = j }); for (let j = 0; j < on.length; j++) if (!on[j]) { firstOff = j; break } return last > firstOff && firstOff >= 0 }));
  rec('B1', 'Retención de pico sin findLastIndex', 'findLastIndex borrado del navegador; pausa tras 2,5 s de demo y mirar a 0,35 s', 'queda encendido el LED de pico por encima del nivel que cae', `canales con LED de pico separado: ${gap.filter(Boolean).length}/5`, gap.filter(Boolean).length >= 3);
  const pp = (await S(p)).posicion; const a1 = (await S(p)).bucleActivo; await p.waitForTimeout(9500); const a2 = (await S(p)).bucleActivo;
  const dark = await p.evaluate(() => [...document.querySelectorAll('.meter i')].filter(i => i.className).length);
  await p.click('#play'); await p.waitForTimeout(400); const a3 = (await S(p)).bucleActivo; const pos = (await S(p)).posicion;
  rec('E-rAF', 'Bucle de medición bajo demanda', 'Pausa y esperar 9,5 s; volver a ▶', 'sigue activo mientras caen los LEDs, después se apaga; vuelve con ▶', `tras pausa ${a1}; a 9,8 s ${a2} (LEDs encendidos ${dark}); tras ▶ ${a3}, posición ${pp}→${pos}`, a1 && !a2 && dark === 0 && a3 && near(pos - pp, .4, .25));
  rec('E3', 'Errores de página', 'Consola y excepciones durante 10', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  // 11. Mute, Solo y Tocá vos (con la demo, que tiene 4 pistas propias)
  const pk = async () => { await p.waitForTimeout(350); const r = []; for (let k = 0; k < 6; k++) { r.push((await PK(p)).canales); await p.waitForTimeout(60) } return [0, 1, 2, 3].map(i => Math.max(...r.map(x => x[i]))) };
  await p.click('.strip[data-i="0"] .m'); const mu = await pk(); await p.click('.strip[data-i="0"] .m');
  await p.click('.strip[data-i="2"] .s'); const so = await pk(); await p.click('.strip[data-i="2"] .s');
  await p.click('#tv [data-t="1"]'); const tv = await pk(); await p.click('#tv [data-t="-1"]'); const all = await pk();
  const sil = x => x <= -89;
  rec('11', 'Mute, Solo y Tocá vos', 'Demo sonando: M en Voz; S en Bajo; Tocá vos Batería; Todo', 'Voz muda; solo suena Bajo; Batería muda; vuelven todas', `M Voz ${mu.join('/')}; S Bajo ${so.join('/')}; TV Bat ${tv.join('/')}; Todo ${all.join('/')} dBFS`, sil(mu[0]) && !sil(mu[1]) && sil(so[0]) && sil(so[1]) && !sil(so[2]) && sil(so[3]) && sil(tv[1]) && !sil(tv[0]) && all.every(x => !sil(x)));
  await ctx.close();
}

// 12. Cuatro buffers independientes sincronizados (prueba de anulación)
async function nullTest(init, id, label) {
  const { ctx, p } = await fresh(init);
  const res = await p.evaluate(A => i3dSeparador.loadStems({ voz: A + 'PRUEBA_stem_voz_ruidoA.wav', bateria: A + 'PRUEBA_stem_bateria_ruidoA_invertido.wav', bajo: A + 'PRUEBA_stem_bajo_ruidoB.wav', resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav' }, { name: 'PRUEBA anulación' }), A);
  await p.click('#play');
  const samp = async ms => { const r = []; const t = Date.now(); while (Date.now() - t < ms) { r.push(await PK(p)); await p.waitForTimeout(40) } return r };
  await p.waitForTimeout(300);
  const s1 = await samp(1200);
  await p.click('#play'); await p.waitForTimeout(300); await p.click('#play'); await p.waitForTimeout(200); const s2 = await samp(800);
  const bb = await p.locator('#bar').boundingBox(); await p.mouse.click(bb.x + bb.width * .6, bb.y + 5); await p.waitForTimeout(200); const s3 = await samp(800);
  const mx = a => Math.max(...a.map(x => x.master)), chMin = a => Math.min(...a.map(x => Math.min(...x.canales)));
  await p.click('.strip[data-i="1"] .m'); await p.waitForTimeout(300); const s4 = await samp(400);
  const ok = res.ok && res.pistas.every(t => t.estado === 'ok') && mx(s1) <= -80 && mx(s2) <= -80 && mx(s3) <= -80 && chMin(s1) > -20 && mx(s4) > -25;
  rec(id, label, 'loadStems con 4 WAV: voz=A, batería=−A, bajo=B, resto=−B. Si no están alineadas a la muestra, el master no da silencio. Play, pausa/reanudar, búsqueda al 60 %, luego Mute en Batería', 'canales con señal (> −20 dBFS); master ≤ −80 dBFS en todo momento; con Mute en Batería el master suena', `estados ${res.pistas.map(t => t.estado).join('/')}; canal mínimo ${chMin(s1)} dBFS; master máx: play ${mx(s1)}, tras reanudar ${mx(s2)}, tras buscar ${mx(s3)}; con Mute ${mx(s4)} dBFS`, ok);
  rec('E-' + id, 'Errores de página', 'Consola y excepciones durante ' + id, 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}
await nullTest(null, '12', 'Cuatro buffers independientes sincronizados');
await nullTest('delete AudioContext.prototype.createStereoPanner; delete BaseAudioContext.prototype.createStereoPanner', 'G1', 'Respaldo de paneo sin StereoPannerNode');

// 12b. Duraciones distintas, pista faltante y pistas con error
{
  const { ctx, p } = await fresh();
  const r = await p.evaluate(A => i3dSeparador.loadStems([A + 'PRUEBA_stem_voz_ruidoA.wav', null, A + 'PRUEBA_stem_bajo_ruidoB.wav', A + 'PRUEBA_stem_resto_4s.wav'], { name: 'PRUEBA duraciones' }), A);
  const st = await p.evaluate(() => [...document.querySelectorAll('.strip')].slice(0, 4).map(s => s.dataset.st));
  await p.focus('#bar'); await p.keyboard.press('ArrowRight'); await p.click('#play'); await p.waitForTimeout(700);
  const pk = await PK(p); const s = await S(p);
  rec('12b', 'Pistas de distinta duración y pista faltante', 'Voz 8 s, Batería sin pista (null), Bajo 8 s, Resto 4 s; reproducir desde 5 s', 'duración total 8 s; Batería «empty» y en silencio; Resto ya terminó (silencio); Voz y Bajo suenan', `estados ${r.pistas.map(t => t.estado + ' ' + t.duracion + 's').join(' / ')}; canal marcado ${st.join('/')}; total ${s.duracion} s; picos ${pk.canales.join('/')} dBFS`, s.duracion === 8 && r.pistas[1].estado === 'empty' && st[1] === 'empty' && pk.canales[1] <= -89 && pk.canales[3] <= -89 && pk.canales[0] > -20 && pk.canales[2] > -20);
  const r2 = await p.evaluate(A => i3dSeparador.loadStems([A + 'PRUEBA_stem_voz_ruidoA.wav', A + 'NO_EXISTE.wav', A + 'PRUEBA_no_es_audio.wav', null], { name: 'PRUEBA errores', parcial: true }), A);
  rec('12c', 'Error por pista (modo parcial)', 'Con parcial:true: Voz válida, Batería con URL inexistente (404), Bajo que no es audio, Resto null', 'abre igual con Voz; cada error queda en su canal', r2.pistas.map(t => `${t.canal}: ${t.estado}${t.error ? ' (' + t.error + ')' : ''}`).join(' · '), r2.ok && r2.pistas[0].estado === 'ok' && r2.pistas[1].estado === 'error' && r2.pistas[2].estado === 'error' && r2.pistas[3].estado === 'empty');
  const before = await S(p);
  const r3 = await p.evaluate(A => i3dSeparador.loadStems([A + 'PRUEBA_no_es_audio.wav', null, null, null], { name: 'PRUEBA nada' }), A);
  const after = await S(p);
  rec('12d', 'Ninguna pista válida', 'Solo un archivo que no es audio', 'no abre y el tema anterior sigue abierto', `ok ${r3.ok}; tema ${before.tema === after.tema ? 'igual' : 'CAMBIÓ'}`, !r3.ok && before.tema === after.tema);
  // Persistencia y compartir de un tema de pistas (formato v2)
  await p.reload(); await p.waitForTimeout(600);
  const db = await idbRead(p);
  rec('12e', 'Tema de pistas guardado', 'Recargar después de 12b y 12c', 'los temas de pistas quedan en Mis temas con kind stems', db.map(t => t.name + ':' + t.kind).join(', '), db.filter(t => t.kind === 'stems').length === 2);
  // abrir el de duraciones desde la base y ver que vuelve a armar las 4 pistas
  const id = db.find(t => t.name === 'PRUEBA duraciones').id;
  await p.click('#libb'); await p.click('[data-o="' + id + '"]'); await waitFor(p, () => i3dSeparador.estado().modo === 'stems');
  const tr = await T(p);
  rec('12f', 'Reabrir tema de pistas desde Mis temas', 'Abrir «PRUEBA duraciones» tras recargar', 'mismas pistas y estados', tr.map(t => t.estado + ' ' + t.duracion).join(' / '), tr[0].estado === 'ok' && tr[1].estado === 'empty' && tr[3].duracion === 4);
  rec('E-12b', 'Errores de página', 'Consola y excepciones durante 12b–12f', 'solo el 404 esperado', p._errs.join(' | ') || 'ninguno', p._errs.every(e => /404/.test(e)));
  await ctx.close();
}

// Accesibilidad básica
{
  const { ctx, p } = await fresh();
  const a = await p.evaluate(() => { const s = document.querySelector('.strip[data-i="0"]'); const g = (el, k) => el.getAttribute(k); const tr = s.querySelector('.track'), kn = s.querySelector('.knob'); return [g(tr, 'aria-valuemin'), g(tr, 'aria-valuemax'), g(tr, 'aria-valuenow'), g(tr, 'aria-valuetext'), g(kn, 'aria-valuetext'), g(s.querySelector('.m'), 'aria-pressed')].join(' | ') });
  await p.focus('.strip[data-i="0"] .knob'); await p.keyboard.press('Home'); const pl = await p.evaluate(() => document.querySelector('.strip[data-i="0"] .knob').getAttribute('aria-valuetext'));
  await keyFader(p, 0, 'Home'); const z = await p.evaluate(() => document.querySelector('.strip[data-i="0"] .track').getAttribute('aria-valuetext'));
  await keyFader(p, 0, '0'); const u = await ariaNow(p, 0);
  rec('F1', 'Accesibilidad de faders y paneo', 'Leer atributos ARIA; teclado Inicio en paneo y fader; tecla 0', 'min/max/now/text presentes; paneo «100 % izquierda»; fader «-∞ dB»; 0 vuelve a 0 dB', `${a}; paneo Inicio «${pl}»; fader Inicio «${z}»; tecla 0 → ${u}`, a.startsWith('0 | 100 | 78 | 0.0 dB | Centro | false') && pl === '100 % izquierda' && z === '-∞ dB' && u === 78);
  await ctx.close();
}

// Compatibilidad del código de mezcla con la versión anterior (escape/unescape)
{
  const { ctx, p } = await fresh();
  const r = await p.evaluate(() => { const o = { name: 'Canción ñandú «rock» 🎸', session: { a: 1 } }; const viejo = 'I3D1:' + btoa(unescape(encodeURIComponent(JSON.stringify(o)))); const u = new TextEncoder().encode(JSON.stringify(o)); let s = ''; u.forEach(b => s += String.fromCharCode(b)); const nuevo = 'I3D1:' + btoa(s); return viejo === nuevo });
  rec('G2', 'Código de mezcla sin escape()/unescape()', 'Mismo objeto con ñ, comillas y emoji codificado a la vieja y a la nueva', 'texto idéntico', r, r === true);
  await ctx.close();
}

await browser.close();
const out = { navegador: 'Chromium ' + ver + ' headless (Playwright 1.63, Linux)', pagina: PAGE, fecha: new Date().toISOString(), resultados: R };
fs.writeFileSync(new URL('./resultados-' + PAGE.replace(/\W/g, '_') + '.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(`\n${R.filter(r => r.estado === 'aprobado').length}/${R.length} aprobadas`);
