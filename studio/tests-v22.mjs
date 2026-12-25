// Pruebas de la orden v2.2: los 43 casos pedidos, numerados igual que en la orden.
// Tipos: "automatizada" (se ejercita la app tal cual) y "simulada" (la falla la provoca el entorno de pruebas
// desde afuera de la app: corte de una fuente, suspensión del audio o error de memoria).
// Requisitos: servidor del proyecto en http://localhost:8765, pruebas/servidor_pruebas.py en el 8766
// y los WAV grandes: python3 pruebas/gen.py pruebas/archivos --grandes
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const H = 'http://localhost:8765/', PAGEURL = H + 'index.html', A = H + 'pruebas/archivos/', X = 'http://127.0.0.1:8766';
const LOG = new URL('./servidor_pruebas.log', import.meta.url).pathname;
const MB = 1048576, R = [];
const rec = (id, grupo, funcion, tipo, prueba, esperado, obtenido, ok) => { R.push({ id, grupo, funcion, tipo, prueba, esperado, obtenido: String(obtenido), estado: ok ? 'aprobado' : 'fallido' }); console.log((ok ? 'OK   ' : 'FALLA') + ' ' + id + ' ' + funcion + ' → ' + String(obtenido).slice(0, 300)) };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ver = browser.version();
// Entorno de pruebas (no es parte de la app): cuenta decodificaciones, registra fuentes y el AudioContext,
// y permite provocar un error de memoria en la próxima decodificación.
const ENTORNO = `{const o=BaseAudioContext.prototype.decodeAudioData;window.__dec=0;window.__memFail=0;
 BaseAudioContext.prototype.decodeAudioData=function(...a){window.__dec++;if(window.__memFail>0){window.__memFail--;const e=new RangeError('Array buffer allocation failed');const cb=a[2];if(cb)setTimeout(()=>cb(e));return Promise.reject(e)}return o.apply(this,a)}}
window.__srcs=[];{const o=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...a){window.__srcs.push(this);return o.apply(this,a)}}
{const O=window.AudioContext;const W=function(...a){const c=new O(...a);window.__ac=c;return c};W.prototype=O.prototype;window.AudioContext=W}
window.__cortar=canal=>{const a=i3dSeparador.sincronia().ultimoArranque;if(!a)return false;const k=a.fuentes.findIndex(f=>f.canal===canal);if(k<0)return false;window.__srcs.slice(-a.fuentes.length)[k].stop();return true};
window.__wav=(total)=>{const data=(total-44)-((total-44)%4),b=new ArrayBuffer(total),v=new DataView(b),w=(o,s)=>{for(let i=0;i<4;i++)v.setUint8(o+i,s.charCodeAt(i))};
 w(0,'RIFF');v.setUint32(4,36+data,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,44100,true);v.setUint32(28,176400,true);v.setUint16(32,4,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,data,true);return b};`;
async function fresh(url = PAGEURL, ctx0) {
  const ctx = ctx0 || await browser.newContext(); if (!ctx0) await ctx.addInitScript(ENTORNO);
  const p = await ctx.newPage(); p._errs = [];
  p.on('pageerror', e => p._errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g|404|Failed to load resource|ERR_/.test(m.text())) p._errs.push(m.text()) });
  await p.goto(url); await p.waitForTimeout(400); return { ctx, p };
}
const S = p => p.evaluate(() => i3dSeparador.estado());
const SY = p => p.evaluate(() => i3dSeparador.sincronia());
const PK = p => p.evaluate(() => i3dSeparador.picos());
const T = p => p.evaluate(() => i3dSeparador.tracks());
const toastTxt = p => p.evaluate(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent });
const hideToast = p => p.evaluate(() => { document.getElementById('toast').hidden = true });
const faders = p => p.evaluate(() => [...document.querySelectorAll('.track')].map(t => t.getAttribute('aria-valuenow')).join('/'));
const ariaNow = (p, i) => p.evaluate(i => +document.querySelectorAll('.strip')[i].querySelector('.track').getAttribute('aria-valuenow'), i);
const keyFader = async (p, i, key, n = 1) => { await p.focus(`.strip[data-i="${i}"] .track`); for (let k = 0; k < n; k++) await p.keyboard.press(key) };
const samp = async (p, ms) => { const r = []; const t = Date.now(); while (Date.now() - t < ms) { r.push(await PK(p)); await p.waitForTimeout(40) } return r };
const mx = a => Math.max(...a.map(x => x.master)), chMax = (a, i) => Math.max(...a.map(x => x.canales[i]));
const arrOk = a => a && a.fuentes.length > 0 && a.fuentes.every(f => f.cuando === a.cuando && f.desde === a.fuentes[0].desde);
const NULL4 = { voz: A + 'PRUEBA_stem_voz_ruidoA.wav', bateria: A + 'PRUEBA_stem_bateria_ruidoA_invertido.wav', bajo: A + 'PRUEBA_stem_bajo_ruidoB.wav', resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav' };
const VOZ = A + 'PRUEBA_stem_voz_ruidoA.wav';
const load = (p, inp, opt) => p.evaluate(([i, o]) => i3dSeparador.loadStems(i, o), [inp, opt || {}]);
const logLines = () => fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n') : [];
const logFor = re => logLines().filter(l => re.test(l)).pop() || '';
const idbMeta = p => p.evaluate(() => new Promise(ok => { const r = indexedDB.open('i3d-separador'); r.onsuccess = () => { const d = r.result, out = { version: d.version, stores: [...d.objectStoreNames] }; const q = d.transaction('temas').objectStore('temas').getAll(); q.onsuccess = () => { out.temas = q.result.map(t => ({ id: t.id, name: t.name, kind: t.kind, v: t.session.st.map(c => c.v), mem: Object.keys(t.session.mem || {}), conAudioEnTemas: !!(t.bytes || (t.stems || []).some(x => x && x.bytes)) })); if (!out.stores.includes('audio')) { d.close(); return ok(out) } const a = d.transaction('audio').objectStore('audio').getAllKeys(); a.onsuccess = () => { out.audio = a.result; d.close(); ok(out) } } } }));
async function mem(p) { const c = p._cdp || (p._cdp = await p.context().newCDPSession(p)); for (let i = 0; i < 3; i++) await c.send('HeapProfiler.collectGarbage'); await p.waitForTimeout(150); await c.send('HeapProfiler.collectGarbage'); const u = await c.send('Runtime.getHeapUsage'); return +((u.backingStorageSize + u.usedSize) / MB).toFixed(1) }
const errs = (id, grupo, p) => rec(id, grupo, 'Errores de página', 'automatizada', 'Consola y excepciones durante el grupo', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);

// ===== A. Límites de carga =====
{
  const { ctx, p } = await fresh();
  await load(p, [VOZ, null, null, null], { name: 'PRUEBA previo', id: 'previo' });
  const casos = [
    ['1', 'Blob de 100 MB exactos', `[new Blob([__wav(${100 * MB})],{type:'audio/wav'}),null,null,null]`, true],
    ['2', 'Blob de 100 MB + 1 byte', `[new Blob([new Uint8Array(${100 * MB + 1})]),null,null,null]`, false],
    ['3', 'ArrayBuffer de 100 MB exactos', `[__wav(${100 * MB}),null,null,null]`, true],
    ['4', 'ArrayBuffer de 100 MB + 1 byte', `[new ArrayBuffer(${100 * MB + 1}),null,null,null]`, false],
    ['5', 'TypedArray (Uint8Array) de 100 MB exactos', `[new Uint8Array(__wav(${100 * MB})),null,null,null]`, true],
    ['6', 'TypedArray (Uint8Array) de 100 MB + 1 byte', `[new Uint8Array(${100 * MB + 1}),null,null,null]`, false],
    ['7', 'URL con Content-Length válido (WAV de 100 MB exactos)', `['${A}grandes/PRUEBA_100MB_exactos.wav',null,null,null]`, true],
    ['8', 'URL sin Content-Length (WAV válido)', `['${X}/sin-largo-archivo/PRUEBA_stem_voz_ruidoA.wav',null,null,null]`, true],
    ['9', 'URL cuyo tamaño real supera el límite (gzip: anuncia ~100 KB comprimidos y trae 101 MB)', `['${X}/gzip/${101 * MB}',null,null,null]`, false],
    ['10', 'Descarga que supera el límite durante el streaming (300 MB sin Content-Length)', `['${X}/sin-largo/${300 * MB}',null,null,null]`, false],
  ];
  for (const [id, desc, expr, debeAbrir] of casos) {
    const base = await S(p); await hideToast(p); const d0 = await p.evaluate(() => window.__dec); const t0 = Date.now();
    const r = await p.evaluate(`i3dSeparador.loadStems(${expr},{name:'PRUEBA ${id}'})`);
    const ms = Date.now() - t0, d1 = await p.evaluate(() => window.__dec), e = await S(p), tt = await toastTxt(p);
    if (debeAbrir) rec(id, 'A. Límites de carga', 'Límite de 100 MB', 'automatizada', desc, 'se acepta y abre', `ok ${r.ok}; Voz ${r.pistas && r.pistas[0].estado} ${r.pistas && r.pistas[0].duracion} s; decodificaciones ${d1 - d0}; ${ms} ms`, r.ok && r.pistas[0].estado === 'ok' && d1 - d0 === 1);
    else rec(id, 'A. Límites de carga', 'Límite de 100 MB', 'automatizada', desc, 'se rechaza sin decodificar, dice qué pista, y el tema abierto no cambia', `ok ${r.ok}; «${r.mensaje}»; aviso «${tt}»; decodificaciones ${d1 - d0}; tema ${e.tema === base.tema ? 'sin cambios' : 'CAMBIÓ'}; ${ms} ms`, !r.ok && d1 === d0 && e.tema === base.tema && /^Voz: pesa .*máximo es 100 MB/.test(r.mensaje) && /Voz/.test(tt));
    if (debeAbrir) await load(p, [VOZ, null, null, null], { name: 'PRUEBA previo', id: 'previo' });
  }
  await p.waitForTimeout(400);
  const l10 = logFor(/sin-largo\/314572800/), m10 = l10.match(/enviados=(\d+)/);
  rec('10b', 'A. Límites de carga', 'Lectura detenida al pasar el límite', 'automatizada', 'Bytes que el servidor llegó a mandar en el caso 10', 'se corta poco después de 100 MB, sin bajar los 300 MB', l10 || 'sin registro', m10 && +m10[1] < 150 * MB);
  const l9 = logFor(/gzip/);
  rec('9b', 'A. Límites de carga', 'No confiar solo en Content-Length', 'automatizada', 'Caso 9: lo que anunció el servidor contra lo que se contó', 'el servidor anunció ~100 KB y el rechazo fue por el tamaño real', l9, /gzip/.test(l9));
  const gz = []; for (const u of ['anterior/index.v2.1.html', 'index.html']) { const q = await ctx.newPage(); await q.goto(H + u); await q.waitForTimeout(300); gz.push(await q.evaluate(X => i3dSeparador.loadStems([X + '/gzip/1000000', null, null, null]).then(r => r.mensaje), X)); await q.close() }
  rec('9c', 'A. Límites de carga', 'Respuesta comprimida menor al límite', 'automatizada', 'URL gzip de 1 MB descomprimido (ceros, no es audio), en la v2.1 y en la v2.2', 'v2.2 valida el tamaño real y llega a decodificar (rechaza por formato); la v2.1 la rechazaba como incompleta', `v2.1: «${gz[0]}» · v2.2: «${gz[1]}»`, /incompleta/.test(gz[0]) && /formato no reconocido/.test(gz[1]));
  errs('A-E', 'A. Límites de carga', p); await ctx.close();
}

// ===== B. Timeout y cancelación =====
{
  const { ctx, p } = await fresh();
  await load(p, NULL4, { name: 'PRUEBA previo', id: 'previo' });
  await keyFader(p, 2, 'ArrowDown', 2); await p.waitForTimeout(700);
  const base = await S(p), f0 = await faders(p);
  const same = async () => { const e = await S(p); return e.tema === base.tema && (await faders(p)) === f0 };
  // 11. Servidor que no responde
  await hideToast(p); let t0 = Date.now();
  let r = await load(p, { ...NULL4, bateria: X + '/no-responde?a' }, { timeoutMs: 1500 }); let ms = Date.now() - t0; await p.waitForTimeout(300);
  rec('11', 'B. Timeout y cancelación', 'Servidor que no responde', 'automatizada', 'Batería apunta a un servidor que acepta y nunca contesta; timeoutMs 1500', 'falla a los ~1,5 s con "no respondió", dice la pista, conexión cerrada, tema intacto', `«${r.mensaje}»; ${ms} ms; servidor: ${logFor(/no-responde\?a/)}; tema ${await same() ? 'intacto' : 'CAMBIÓ'}`, !r.ok && /^Batería: el servidor no respondió en 1,5 s/.test(r.mensaje) && ms < 3500 && /corte_del_navegador=sí/.test(logFor(/no-responde\?a/)) && await same());
  t0 = Date.now(); r = await load(p, { ...NULL4, bateria: X + '/no-responde?b' }); ms = Date.now() - t0; await p.waitForTimeout(300);
  rec('11b', 'B. Timeout y cancelación', 'Valor predeterminado de 60 s', 'automatizada', 'El mismo servidor sin indicar timeoutMs', 'falla a los ~60 s; limites().tiempoMaximoMs = 60000', `«${r.mensaje}»; ${(ms / 1000).toFixed(1)} s; limites ${JSON.stringify(await p.evaluate(() => i3dSeparador.limites()))}`, !r.ok && /no respondió en 60 s/.test(r.mensaje) && ms >= 59500 && ms < 64000 && await same());
  // 12. Servidor lento que termina a tiempo
  t0 = Date.now(); r = await load(p, { ...NULL4, voz: X + '/lento-archivo/PRUEBA_stem_voz_ruidoA.wav/300000' }, { timeoutMs: 10000, name: 'PRUEBA lento' }); ms = Date.now() - t0;
  rec('12', 'B. Timeout y cancelación', 'Servidor que demora la descarga', 'automatizada', 'Voz llega a 300 KB/s (unos 2,4 s); timeoutMs 10000', 'abre normalmente', `ok ${r.ok}; ${ms} ms; servidor: ${logFor(/lento-archivo/)}`, r.ok && ms > 2000);
  await load(p, NULL4, { name: 'PRUEBA previo', id: 'previo' }); await keyFader(p, 2, 'ArrowDown', 2); await p.waitForTimeout(700);
  Object.assign(base, await S(p)); const f1 = await faders(p);
  const same2 = async () => (await S(p)).tema === base.tema && (await faders(p)) === f1;
  // 13. Cancelación manual
  await hideToast(p); t0 = Date.now();
  const pend = p.evaluate(N => i3dSeparador.loadStems({ ...N, resto: 'http://127.0.0.1:8766/no-responde?c' }), NULL4);
  await p.waitForTimeout(500); const c1 = await S(p); const canc = await p.evaluate(() => i3dSeparador.cancelarCarga()); r = await pend; ms = Date.now() - t0; await p.waitForTimeout(300);
  const tt13 = await toastTxt(p);
  rec('13', 'B. Timeout y cancelación', 'Cancelación manual', 'automatizada', 'Carga con Resto colgado; a los 0,5 s, i3dSeparador.cancelarCarga()', 'termina enseguida con "carga cancelada", aviso, conexión cerrada, tema intacto', `cargando antes ${c1.cargando} (descargas ${c1.descargasActivas}); cancelarCarga ${canc}; «${r.mensaje}»; aviso «${tt13}»; ${ms} ms; servidor: ${logFor(/no-responde\?c/)}; tema ${await same2() ? 'intacto' : 'CAMBIÓ'}`, c1.cargando && canc && !r.ok && r.mensaje === 'carga cancelada' && /cancelada/.test(tt13) && ms < 1500 && /corte_del_navegador=sí/.test(logFor(/no-responde\?c/)) && await same2());
  // 14. Timeout durante la descarga
  t0 = Date.now(); r = await load(p, { ...NULL4, bajo: X + '/lento/3000000/100000' }, { timeoutMs: 2000 }); ms = Date.now() - t0; await p.waitForTimeout(400);
  const l14 = logFor(/lento\/3000000/), s14 = +(l14.match(/enviados=(\d+)/) || [0, 0])[1];
  rec('14', 'B. Timeout y cancelación', 'Timeout durante la descarga', 'automatizada', 'Bajo baja 3 MB a 100 KB/s (30 s); timeoutMs 2000', 'falla a los ~2 s con "no terminó", la conexión se corta del lado del navegador, tema intacto', `«${r.mensaje}»; ${ms} ms; servidor: ${l14}; tema ${await same2() ? 'intacto' : 'CAMBIÓ'}`, !r.ok && /^Bajo: la descarga no terminó en 2 s/.test(r.mensaje) && ms < 3500 && /corte_del_navegador=sí/.test(l14) && s14 < 3000000 && await same2());
  // 15 y 16. Carga nueva con otra pendiente; la vieja no pisa a la nueva
  t0 = Date.now();
  const vieja = p.evaluate(N => i3dSeparador.loadStems({ ...N, voz: 'http://127.0.0.1:8766/lento-archivo/PRUEBA_stem_voz_ruidoA.wav/100000' }, { name: 'PRUEBA vieja', id: 'vieja' }), NULL4);
  await p.waitForTimeout(400);
  const nueva = await load(p, { ...NULL4, resto: A + 'PRUEBA_stem_resto_menos50ms.wav' }, { name: 'PRUEBA nueva', id: 'nueva' });
  const rv = await vieja; await p.waitForTimeout(1500); const e16 = await S(p), tr16 = await T(p);
  rec('15', 'B. Timeout y cancelación', 'Carga nueva con otra pendiente', 'automatizada', 'Carga "vieja" con Voz lenta (~7 s); a los 0,4 s, carga "nueva"', 'la nueva abre; la vieja termina con "reemplazada" y sin aviso de error', `nueva ok ${nueva.ok}; vieja ok ${rv.ok} «${rv.mensaje}»; ${Date.now() - t0} ms`, nueva.ok && !rv.ok && /reemplazada/.test(rv.mensaje));
  rec('16', 'B. Timeout y cancelación', 'La carga vieja no pisa a la nueva', 'automatizada', '1,5 s después de que terminó todo', 'queda abierta la nueva (Resto 7,95 s); la descarga vieja se cortó', `tema ${e16.tema}; Resto ${tr16[3].duracion} s; servidor: ${logFor(/lento-archivo.*100000/)}`, e16.tema === 'nueva' && tr16[3].duracion === 7.95 && /corte_del_navegador=sí/.test(logFor(/lento-archivo.*100000/)));
  // 16b. Abrir otro tema desde Mis temas con una carga pendiente
  const vieja2 = p.evaluate(N => i3dSeparador.loadStems({ ...N, voz: 'http://127.0.0.1:8766/lento-archivo/PRUEBA_stem_voz_ruidoA.wav/100001' }, { name: 'PRUEBA vieja 2' }), NULL4);
  await p.waitForTimeout(400); await p.click('#libb'); await p.click('[data-o="demo"]'); const rv2 = await vieja2; await p.waitForTimeout(2500);
  rec('16b', 'B. Timeout y cancelación', 'Abrir un tema a mano con una carga pendiente', 'automatizada', 'Carga lenta pendiente; abrir la demo desde Mis temas', 'queda la demo; la carga pendiente se cancela como "reemplazada"', `tema ${(await S(p)).tema}; pendiente «${rv2.mensaje}»; servidor: ${logFor(/100001/)}`, (await S(p)).tema === 'demo' && !rv2.ok && /reemplazada/.test(rv2.mensaje) && /corte_del_navegador=sí/.test(logFor(/100001/)));
  // 17. Nada activo después de cancelar
  await p.waitForTimeout(500); const e17 = await S(p);
  const abiertas = logLines().filter(l => /no-responde|lento/.test(l) && !/corte_del_navegador=sí/.test(l) && !/lento-archivo\/PRUEBA_stem_voz_ruidoA.wav\/300000/.test(l));
  rec('17', 'B. Timeout y cancelación', 'Sin procesos activos después de cancelar', 'automatizada', 'Estado de la app y registro del servidor después de 11 a 16b', 'cargando false, 0 descargas activas, y cada conexión cancelada figura cerrada por el navegador', `cargando ${e17.cargando}; descargas activas ${e17.descargasActivas}; conexiones sin cerrar: ${abiertas.length ? abiertas.join(' | ') : 'ninguna'}`, !e17.cargando && e17.descargasActivas === 0 && abiertas.length === 0);
  errs('B-E', 'B. Timeout y cancelación', p); await ctx.close();
}

// ===== C. Memoria =====
async function memSeries(url, etiqueta) {
  const { ctx, p } = await fresh(url); await p.click('#play'); await p.waitForTimeout(2200); await p.click('#stop'); // crea el audio con la demo
  const b0 = await mem(p), serie = [];
  for (let k = 0; k < 5; k++) { await p.evaluate(k => i3dSeparador.loadStems([__wav(30 * 1048576), null, null, null], { name: 'PRUEBA memoria ' + k }), k); serie.push(await mem(p)) }
  return { ctx, p, b0, serie };
}
{
  const v21 = await memSeries(H + 'anterior/index.v2.1.html'); await v21.ctx.close();
  const { ctx, p, b0, serie } = await memSeries(PAGEURL);
  const dec = 60; // 30 MB de WAV 16 bits estéreo → ~60 MB en Float32 a 44,1 kHz
  rec('18', 'C. Memoria', 'Cargar y reemplazar varios temas seguidos', 'automatizada', '5 temas seguidos de 30 MB (WAV) por loadStems con ArrayBuffer; memoria de ArrayBuffers + heap JS después de forzar GC (Chromium, CDP)', 'no crece de tema en tema y queda cerca de base + audio decodificado (~60 MB), sin el archivo comprimido', `v2.2: base ${b0} MB → ${serie.join(', ')} MB · v2.1 (comparación): base ${v21.b0} MB → ${v21.serie.join(', ')} MB`, Math.max(...serie) - b0 < dec * 1.2 && serie[4] - serie[0] < 8);
  await p.evaluate(() => i3dSeparador.cerrarTema()); const m19 = await mem(p), e19 = await S(p);
  rec('19', 'C. Memoria', 'Detener y descargar un tema', 'automatizada', 'i3dSeparador.cerrarTema() con el último tema abierto', 'sin tema, modo vacío y memoria de vuelta a la base', `tema ${e19.tema}; modo «${e19.modo}»; memoria ${m19} MB (base ${b0})`, e19.tema === null && e19.modo === '' && m19 - b0 < 8);
  // 20. Liberación al borrar el tema abierto desde Mis temas y al usar transporte muchas veces
  await p.evaluate(() => i3dSeparador.loadStems([__wav(30 * 1048576), null, null, null], { name: 'PRUEBA borrar', id: 'borrar' }));
  for (let k = 0; k < 15; k++) { await p.click('#play'); await p.waitForTimeout(40); await p.click('#stop') }
  await p.evaluate(() => { window.__srcs.length = 0 }); // el registro del entorno de pruebas también retiene las fuentes: se vacía antes de medir
  const m20a = await mem(p), pk20 = await PK(p);
  await p.click('#libb'); await p.click('[data-d="borrar"]'); await p.click('[data-d="borrar"]'); await p.waitForTimeout(500);
  const m20b = await mem(p), e20 = await S(p), db20 = await idbMeta(p);
  rec('20', 'C. Memoria', 'Liberación de recursos', 'automatizada', '15 ciclos Play/Stop; después borrar el tema abierto desde Mis temas', 'Play/Stop no acumula memoria y nada suena al parar; al borrar se cierra el tema, se libera el audio y desaparece de las dos tablas de la base', `después de 15 ciclos ${m20a} MB (picos tras Stop ${pk20.canales.join('/')}); tras borrar ${m20b} MB (base ${b0}); tema ${e20.tema}; en la base: ${db20.temas.some(t => t.id === 'borrar') || db20.audio.includes('borrar') ? 'TODAVÍA ESTÁ' : 'no está'}`, m20a - serie[4] < 8 && pk20.canales.every(x => x <= -89) && m20b - b0 < 8 && e20.tema === null && !db20.temas.some(t => t.id === 'borrar') && !db20.audio.includes('borrar'));
  errs('C-E1', 'C. Memoria', p); await ctx.close();
}
{
  const { ctx, p } = await fresh();
  await load(p, NULL4, { name: 'PRUEBA previo', id: 'previo' });
  await keyFader(p, 0, 'ArrowDown', 3); await p.click('#mem [data-m="C"]'); await p.waitForTimeout(800);
  const f0 = await faders(p), db0 = JSON.stringify((await idbMeta(p)).temas.find(t => t.id === 'previo'));
  const intacto = async () => (await S(p)).tema === 'previo' && (await faders(p)) === f0 && JSON.stringify((await idbMeta(p)).temas.find(t => t.id === 'previo')) === db0;
  await hideToast(p);
  let r = await load(p, { ...NULL4, voz: A + 'PRUEBA_no_es_audio.wav' });
  rec('21', 'C. Memoria', 'Error de decodificación', 'automatizada', 'Voz es un archivo que no es audio', 'no abre, dice qué pista, y el tema y su mezcla siguen iguales (pantalla y base)', `«${r.mensaje}»; aviso «${await toastTxt(p)}»; ${await intacto() ? 'tema y mezcla intactos' : 'CAMBIÓ ALGO'}`, !r.ok && /^Voz: formato no reconocido/.test(r.mensaje) && await intacto());
  await hideToast(p); await p.evaluate(() => { window.__memFail = 1 });
  r = await load(p, NULL4, { name: 'PRUEBA sin memoria' });
  const tt22 = await toastTxt(p);
  await p.click('#play'); await p.waitForTimeout(400); const m22 = mx(await samp(p, 300)), c22 = Math.min(...(await PK(p)).canales); await p.click('#stop');
  rec('22', 'C. Memoria', 'Error de memoria', 'simulada', 'El entorno de pruebas hace que la próxima decodificación falle con RangeError("Array buffer allocation failed")', 'mensaje claro de memoria insuficiente; el tema anterior se conserva y sigue sonando sincronizado', `«${r.mensaje}»; aviso «${tt22}»; ${await intacto() ? 'tema y mezcla intactos' : 'CAMBIÓ ALGO'}; al reproducir el anterior: canales ≥ ${c22} dBFS, master ${m22} dBFS`, !r.ok && /^Voz: no hay memoria suficiente/.test(r.mensaje) && await intacto() && c22 > -40);
  rec('23', 'C. Memoria', 'Conservar tema y mezcla si falla la carga', 'automatizada', 'Revisión después de 21 y 22: faders, memoria C y registro en la base', 'iguales a antes de las cargas fallidas', await intacto() ? 'iguales' : 'distintos', await intacto());
  errs('C-E2', 'C. Memoria', p); await ctx.close();
}

// ===== D. Sincronización =====
{
  const { ctx, p } = await fresh();
  let r = await load(p, NULL4, { name: 'PRUEBA iguales' }); let sy = await SY(p);
  await p.click('#play'); await p.waitForTimeout(250); const m24 = mx(await samp(p, 600)); const a24 = (await SY(p)).ultimoArranque; await p.click('#stop');
  rec('24', 'D. Sincronización', 'Cuatro pistas de igual duración', 'automatizada', 'Pistas de anulación de 8 s (voz=A, batería=−A, bajo=B, resto=−B)', 'coherente; las 4 arrancan en el mismo instante y posición; master ≤ −80 dBFS', `coherente ${sy.coherente}; muestras ${sy.pistas.map(x => x.muestras).join('/')}; arranque ${arrOk(a24) ? 'igual' : 'DISTINTO'} (${a24.fuentes.length} fuentes); master ${m24}`, r.ok && sy.coherente && arrOk(a24) && a24.fuentes.length === 4 && m24 <= -80);
  await hideToast(p); r = await load(p, { ...NULL4, resto: A + 'PRUEBA_stem_resto_menos50ms.wav' }, { name: 'PRUEBA 50 ms' }); sy = await SY(p);
  rec('25', 'D. Sincronización', 'Diferencias menores a 0,1 s', 'automatizada', 'Resto 50 ms más corto', 'coherente, sin aviso, sin recorte', `coherente ${sy.coherente}; diferencia ${sy.pistas[3].diferencia} s; aviso «${sy.aviso}»; muestras Resto ${sy.pistas[3].muestras}`, r.ok && sy.coherente && !sy.aviso && sy.pistas[3].muestras === 352800 - 2205);
  await hideToast(p); r = await load(p, { ...NULL4, resto: A + 'PRUEBA_stem_resto_4s.wav' }, { name: 'PRUEBA 4 s' }); sy = await SY(p); const tt26 = await toastTxt(p);
  rec('26', 'D. Sincronización', 'Diferencias mayores a 0,1 s', 'automatizada', 'Resto de 4 s, las demás de 8 s', 'abre con advertencia; no recorta ni desplaza (Resto conserva sus muestras)', `aviso «${tt26}»; muestras Resto ${sy.pistas[3].muestras}; duración ${(await S(p)).duracion} s`, r.ok && !sy.coherente && /no duran lo mismo/.test(tt26) && sy.pistas[3].muestras === 176400 && (await S(p)).duracion === 8);
  const t27 = (await S(p)).tema; r = await load(p, { ...NULL4, resto: A + 'PRUEBA_stem_resto_4s.wav' }, { mismaDuracion: true });
  rec('27', 'D. Sincronización', 'Opción mismaDuracion', 'automatizada', 'Las mismas pistas con mismaDuracion:true', 'se rechaza con el motivo; el tema abierto no cambia', `ok ${r.ok}; «${r.mensaje}»; tema ${(await S(p)).tema === t27 ? 'igual' : 'CAMBIÓ'}`, !r.ok && /no duran lo mismo/.test(r.mensaje) && (await S(p)).tema === t27);
  await hideToast(p); r = await load(p, { ...NULL4, bateria: A + 'NO_EXISTE.wav' }, { parcial: true, name: 'PRUEBA parcial' });
  rec('28', 'D. Sincronización', 'Opción parcial', 'automatizada', 'Batería con URL inexistente y parcial:true', 'abre con Batería en error y marcada; aviso', `ok ${r.ok}; ${r.pistas.map(x => x.canal + ' ' + x.estado).join(', ')}; canal ${await p.evaluate(() => document.querySelector('.strip[data-i="1"]').dataset.st)}; aviso «${await toastTxt(p)}»`, r.ok && r.pistas[1].estado === 'error' && /Batería/.test(await toastTxt(p)));
  // 29. Play, Pause, Stop y Seek
  await load(p, NULL4, { name: 'PRUEBA transporte' });
  const steps = []; const bb = await p.locator('#bar').boundingBox();
  await p.click('#play'); await p.waitForTimeout(250); steps.push(['play', (await SY(p)).ultimoArranque, mx(await samp(p, 400))]);
  await p.click('#play'); const pp1 = (await S(p)).posicion; await p.waitForTimeout(300); const pp2 = (await S(p)).posicion;
  await p.click('#play'); await p.waitForTimeout(250); steps.push(['reanudar', (await SY(p)).ultimoArranque, mx(await samp(p, 400))]);
  for (const f of [.3, .8]) { await p.mouse.click(bb.x + bb.width * f, bb.y + bb.height / 2); await p.waitForTimeout(200); steps.push(['buscar ' + f * 100 + ' %', (await SY(p)).ultimoArranque, mx(await samp(p, 300))]) }
  await p.click('#stop'); const st29 = await S(p); await p.click('#play'); await p.waitForTimeout(250); steps.push(['play tras stop', (await SY(p)).ultimoArranque, mx(await samp(p, 300))]);
  rec('29', 'D. Sincronización', 'Play, Pause, Stop y Seek', 'automatizada', 'Play, pausa, reanudar, 2 búsquedas, Stop y Play', 'en cada arranque, las 4 fuentes con el mismo instante y posición; master ≤ −80; la pausa no avanza; Stop vuelve a 0', steps.map(([n, a, m]) => `${n}: ${arrOk(a) && a.fuentes.length === 4 ? 'iguales' : 'DISTINTAS'} desde ${a.posicion} s, master ${m}`).join(' · ') + ` · pausa ${pp1}→${pp2}; stop ${st29.posicion}`, steps.every(([, a, m]) => arrOk(a) && a.fuentes.length === 4 && m <= -80) && pp1 === pp2 && st29.posicion === 0);
  // 30–33. Falla de una pista, reanudar sin ella, interrupción y alineación
  await hideToast(p); const cut = await p.evaluate(() => window.__cortar('Voz')); await p.waitForTimeout(300);
  const e30 = await S(p), tr30 = await T(p), tt30 = await toastTxt(p);
  rec('30', 'D. Sincronización', 'Fallo de una pista durante la reproducción', 'simulada', 'El entorno de pruebas corta la fuente de Voz mientras suena', 'se pausan todas, Voz queda en error y se avisa qué pista falló', `cortada ${cut}; reproduciendo ${e30.reproduciendo}; Voz ${tr30[0].estado}; aviso «${tt30}»`, cut && !e30.reproduciendo && tr30[0].estado === 'error' && /^Voz: dejó de sonar/.test(tt30));
  await p.click('.strip[data-i="1"] .m'); await p.click('#play'); await p.waitForTimeout(250);
  const a31 = (await SY(p)).ultimoArranque, m31 = mx(await samp(p, 500));
  rec('31', 'D. Sincronización', 'Reanudar sin la pista fallida', 'automatizada', '▶ después de 30', 'arrancan Batería, Bajo y Resto desde la posición común de la pausa', `fuentes ${a31.fuentes.map(f => f.canal).join(', ')} desde ${a31.posicion} s (pausa en ${e30.posicion} s)`, a31.fuentes.length === 3 && !a31.fuentes.some(f => f.canal === 'Voz') && arrOk(a31) && Math.abs(a31.posicion - e30.posicion) < .01);
  await hideToast(p); await p.evaluate(() => window.__ac.suspend()); await p.waitForTimeout(400);
  const e32 = await S(p), tt32 = await toastTxt(p); await p.click('#play'); await p.waitForTimeout(300);
  const a32 = (await SY(p)).ultimoArranque, m32 = mx(await samp(p, 500)), e32b = await S(p);
  rec('32', 'D. Sincronización', 'Interrupción del audio', 'simulada', 'El entorno de pruebas suspende el AudioContext mientras suena; después ▶', 'pausa todo con aviso; ▶ retoma desde la misma posición', `tras suspender: reproduciendo ${e32.reproduciendo}, aviso «${tt32}»; tras ▶: reproduciendo ${e32b.reproduciendo}, arranque desde ${a32.posicion} s (pausa en ${e32.posicion} s)`, !e32.reproduciendo && /interrumpió/.test(tt32) && e32b.reproduciendo && Math.abs(a32.posicion - e32.posicion) < .01);
  rec('33', 'D. Sincronización', 'Las pistas restantes siguen alineadas', 'automatizada', 'Con Batería en Mute, Bajo y Resto tienen que anularse después de 31 y de 32', 'master ≤ −80 dBFS en los dos casos', `después de 31: ${m31} dBFS; después de 32: ${m32} dBFS`, m31 <= -80 && m32 <= -80);
  errs('D-E', 'D. Sincronización', p); await ctx.close();
}

// ===== E. Regresión =====
{
  const { ctx, p } = await fresh();
  await load(p, [VOZ, null, A + 'PRUEBA_stem_bajo_ruidoB.wav', null], { name: 'PRUEBA regresión', id: 'reg' });
  await p.click('#play'); await p.waitForTimeout(300);
  const pk = async i => { const s = await samp(p, 700); return +(s.reduce((a, x) => a + x.canales[i], 0) / s.length).toFixed(1) };
  const v0 = await pk(0); await keyFader(p, 0, 'ArrowDown', 10); await p.waitForTimeout(150); const v1 = await pk(0);
  rec('34', 'E. Regresión', 'Controles de volumen', 'automatizada', 'Fader de Voz de 0 dB a −10 dB (10 pasos de teclado); pico promedio del canal', 'baja ~10 dB', `${v0} → ${v1} dBFS (${(v0 - v1).toFixed(1)} dB); aria ${await ariaNow(p, 0)}`, v0 - v1 > 8.5 && v0 - v1 < 11.5);
  await keyFader(p, 0, '0'); await p.focus('.strip[data-i="0"] .knob'); await p.keyboard.press('Home'); await keyFader(p, 2, 'Home'); await p.waitForTimeout(900);
  const ang = await p.evaluate(() => [...document.querySelectorAll('.vu .nd')].map(n => +n.getAttribute('transform').match(/rotate\(([-\d.]+)/)[1]));
  rec('35', 'E. Regresión', 'Paneo', 'automatizada', 'Voz paneada toda a la izquierda y Bajo bajado a −∞; agujas del VU L y R', 'la aguja L se mueve y la R queda en reposo', `L ${ang[0].toFixed(1)}°, R ${ang[1].toFixed(1)}°`, ang[0] > -40 && ang[1] < -46);
  await p.focus('.strip[data-i="0"] .knob'); await p.keyboard.press('0');
  // Se usa Agudos (8 kHz): en ruido blanco la mayor parte de la energía está arriba de 8 kHz, así que el cambio es claro.
  // (Con Graves, 100 Hz, el cambio en el pico es de ~1,5 dB y la medición resultó inestable: falló una vez en la verificación limpia.)
  const e0 = await pk(0); await p.click('.strip[data-i="0"] .eqb'); await p.focus('#eq .knob[data-b="2"]'); await p.keyboard.press('End'); await p.click('#eqx'); await p.waitForTimeout(150); const e1 = await pk(0);
  await p.click('.strip[data-i="0"] .eqb'); await p.focus('#eq .knob[data-b="2"]'); await p.keyboard.press('Home'); await p.click('#eqx'); await p.waitForTimeout(150); const e2 = await pk(0);
  rec('36', 'E. Regresión', 'Ecualizadores', 'automatizada', 'Agudos de Voz a +12 dB y después a −12 dB (pico promedio del canal)', 'con +12 el pico sube más de 4 dB; con −12 baja (en ruido, el pico baja poco aunque se corten los agudos)', `plano ${e0} → +12: ${e1} → −12: ${e2} dBFS`, e1 - e0 > 4 && e0 - e2 > .3);
  await p.click('.strip[data-i="0"] .eqb'); await p.click('#eqflat'); await p.click('#eqx'); await keyFader(p, 2, '0');
  await p.click('.strip[data-i="0"] .m'); await p.waitForTimeout(200); const mu = await PK(p); await p.click('.strip[data-i="0"] .m');
  rec('37', 'E. Regresión', 'Mute', 'automatizada', 'M en Voz', 'Voz en silencio, Bajo sigue', `picos ${mu.canales.join('/')}`, mu.canales[0] <= -89 && mu.canales[2] > -40);
  await p.click('.strip[data-i="2"] .s'); await p.waitForTimeout(200); const so = await PK(p); await p.click('.strip[data-i="2"] .s');
  rec('38', 'E. Regresión', 'Solo', 'automatizada', 'S en Bajo', 'solo suena Bajo', `picos ${so.canales.join('/')}`, so.canales[0] <= -89 && so.canales[2] > -40);
  await p.click('#stop');
  const vals = {}; for (const [k, n] of [['A', 1], ['B', 3], ['C', 5], ['D', 7]]) { await keyFader(p, 0, '0'); await keyFader(p, 0, 'ArrowDown', n); await p.click(`#mem [data-m="${k}"]`); vals[k] = await ariaNow(p, 0) }
  await keyFader(p, 0, 'Home'); const got = {}; for (const k of 'ABCD') { await p.click(`#mem [data-m="${k}"]`); got[k] = await ariaNow(p, 0) }
  rec('39', 'E. Regresión', 'Memorias A-D', 'automatizada', 'Guardar 4 posiciones distintas de Voz en A, B, C y D; bajar a −∞ y recuperar cada una', 'cada memoria devuelve su valor', `guardado ${JSON.stringify(vals)}; recuperado ${JSON.stringify(got)}`, JSON.stringify(vals) === JSON.stringify(got));
  await p.click('#mem [data-m="B"]'); await p.focus('.strip[data-i="2"] .knob'); await p.keyboard.press('End'); await p.waitForTimeout(800);
  const dbm = (await idbMeta(p)).temas.find(t => t.id === 'reg'), fz = await faders(p);
  rec('40', 'E. Regresión', 'Guardado de mezcla', 'automatizada', 'Recuperar B, mover el paneo de Bajo y esperar 0,8 s; leer la base', 'la base tiene la mezcla y las 4 memorias, sin audio en la tabla de temas', `Voz ${dbm.v[0]}, memorias ${dbm.mem.join('')}, audio en la tabla de temas: ${dbm.conAudioEnTemas}`, Math.abs(dbm.v[0] - (await ariaNow(p, 0)) / 100) < 1e-9 && dbm.mem.join('') === 'ABCD' && !dbm.conAudioEnTemas);
  await p.reload(); await p.waitForTimeout(600); await p.click('#play'); await p.waitForFunction(() => i3dSeparador.estado().tema === 'reg'); await p.waitForTimeout(200);
  const fz2 = await faders(p), pan2 = await p.evaluate(() => document.querySelector('.strip[data-i="2"] .knob').getAttribute('aria-valuenow')), memAll = await p.evaluate(() => [...document.querySelectorAll('#mem button')].every(b => b.classList.contains('has')));
  rec('41', 'E. Regresión', 'Recuperación de mezcla', 'automatizada', 'Recargar y tocar ▶ (abre el último tema)', 'mismos faders, paneo de Bajo a la derecha y 4 memorias', `faders ${fz2} (antes ${fz}); paneo Bajo ${pan2}; memorias ${memAll}`, fz2 === fz && pan2 === '100' && memAll);
  errs('E-E1', 'E. Regresión', p); await ctx.close();
}
{ // 42. Temas guardados por versiones anteriores (v1 y v2.1) en el mismo navegador
  const ctx = await browser.newContext(); await ctx.addInitScript(ENTORNO);
  let { p } = await fresh(H + 'anterior/index.v1.html', ctx);
  await p.setInputFiles('#file', new URL('./archivos/PRUEBA_tema_10s_estereo.wav', import.meta.url).pathname); await p.waitForTimeout(4500);
  await keyFader(p, 2, 'ArrowDown', 4); await p.click('#mem [data-m="D"]'); await p.waitForTimeout(800); await p.close();
  ({ p } = await fresh(H + 'anterior/index.v2.1.html', ctx));
  await load(p, NULL4, { name: 'PRUEBA de v2.1', id: 'dev21' }); await keyFader(p, 0, 'ArrowDown', 3); await p.waitForTimeout(800);
  const antes = await idbMeta(p); await p.close();
  ({ p } = await fresh(PAGEURL, ctx)); await p.waitForTimeout(300);
  const desp = await idbMeta(p);
  await p.click('#libb'); const fid = desp.temas.find(t => t.kind === 'file').id; await p.click(`[data-o="${fid}"]`); await p.waitForFunction(() => i3dSeparador.estado().modo === 'file');
  const bajo = await ariaNow(p, 2), memD = await p.evaluate(() => document.querySelector('#mem [data-m="D"]').classList.contains('has'));
  await p.click('#libb'); await p.click('[data-o="dev21"]'); await p.waitForFunction(() => i3dSeparador.estado().tema === 'dev21');
  const voz = await ariaNow(p, 0); await keyFader(p, 0, '0'); await p.click('#play'); await p.waitForTimeout(250); const m42 = mx(await samp(p, 400)); await p.click('#stop');
  rec('42', 'E. Regresión', 'Temas guardados en versiones anteriores', 'automatizada', 'Un tema guardado con la v1 (Bajo 70, memoria D) y otro de 4 pistas guardado con la v2.1 (Voz 72), abiertos con la v2.2 en el mismo navegador', 'la base pasa a versión 2 con la tabla de audio; los dos abren con su mezcla; las 4 pistas siguen alineadas', `base ${antes.version} [${antes.stores}] → ${desp.version} [${desp.stores}], audio para ${desp.audio.length} temas, audio en la tabla de temas: ${desp.temas.some(t => t.conAudioEnTemas)}; tema v1: Bajo ${bajo}, memoria D ${memD}; tema v2.1: Voz ${voz}, master ${m42} dBFS`, antes.version === 1 && desp.version === 2 && desp.audio.length === 2 && !desp.temas.some(t => t.conAudioEnTemas) && bajo === 70 && memD && voz === 72 && m42 <= -80);
  errs('E-E2', 'E. Regresión', p); await ctx.close();
}
{ // 43. Compatibilidad de loadStems
  const { ctx, p } = await fresh();
  const r = await p.evaluate(async A => { const ab = async f => (await fetch(A + f)).arrayBuffer();
    const voz = await ab('PRUEBA_stem_voz_ruidoA.wav'), bat = new Blob([await ab('PRUEBA_stem_bateria_ruidoA_invertido.wav')], { type: 'audio/wav' }), bajo = new Uint8Array(await ab('PRUEBA_stem_bajo_ruidoB.wav'));
    const r1 = await i3dSeparador.loadStems({ voz, bateria: bat, bajo, resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav' }, { name: 'PRUEBA mezcla de entradas' });
    const r2 = await i3dSeparador.loadStems([A + 'PRUEBA_stem_voz_ruidoA.wav', null, A + 'PRUEBA_stem_bajo_ruidoB.wav', undefined], { name: 'PRUEBA arreglo' });
    return { r1: { ok: r1.ok, e: r1.pistas.map(x => x.estado).join('/') }, r2: { ok: r2.ok, e: r2.pistas.map(x => x.estado).join('/') }, claves: Object.keys(r1).join(',') } }, A);
  await p.evaluate(A => i3dSeparador.loadStems({ voz: A + 'PRUEBA_stem_voz_ruidoA.wav', bateria: A + 'PRUEBA_stem_bateria_ruidoA_invertido.wav', bajo: A + 'PRUEBA_stem_bajo_ruidoB.wav', resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav' }), A);
  await p.click('#play'); await p.waitForTimeout(250); const m43 = mx(await samp(p, 400));
  rec('43', 'E. Regresión', 'Compatibilidad de loadStems()', 'automatizada', 'Objeto con ArrayBuffer, Blob, Uint8Array y URL; arreglo con null y undefined; forma del resultado', 'todas las formas de v2.1 siguen andando; resultado {ok, mensaje, pistas, sincronia}', `${JSON.stringify(r)}; master con 4 pistas por URL ${m43} dBFS`, r.r1.ok && r.r1.e === 'ok/ok/ok/ok' && r.r2.ok && r.r2.e === 'ok/empty/ok/empty' && r.claves === 'ok,mensaje,pistas,sincronia' && m43 <= -80);
  errs('E-E3', 'E. Regresión', p); await ctx.close();
}

await browser.close();
fs.writeFileSync(new URL('./resultados-v22.json', import.meta.url), JSON.stringify({ navegador: 'Chromium ' + ver + ' headless (Playwright 1.63, Linux)', fecha: new Date().toISOString(), resultados: R }, null, 1));
console.log(`\n${R.filter(r => r.estado === 'aprobado').length}/${R.length} aprobadas`);
