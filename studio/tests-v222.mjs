// Pruebas de la corrección v2.2.2: un error de IndexedDB después de un bloqueo nunca habilita la memoria temporal (MEMDB),
// los eventos tardíos o duplicados no cambian una decisión ya tomada, y en "bloqueada" y "error" no se escribe nada.
// Tipos: "real" (pestañas reales del mismo dominio y la base real del navegador), "simulada" (el entorno de pruebas
// reemplaza indexedDB.open por una solicitud controlada y dispara los eventos en el orden que se quiere probar, o hace
// fallar la migración, o quita IndexedDB). La app no tiene ningún gancho para esto.
// Requisitos: servidor del proyecto en http://localhost:8765
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const H = 'http://localhost:8765/', A = H + 'pruebas/archivos/', DIR = new URL('./archivos/', import.meta.url).pathname;
const R = [];
const rec = (id, escenario, funcion, tipo, pasos, esperado, obtenido, ok) => { R.push({ id, grupo: escenario, funcion, tipo, prueba: pasos, esperado, obtenido: String(obtenido), estado: ok ? 'aprobado' : 'fallido' }); console.log((ok ? 'OK   ' : 'FALLA') + ' ' + id + ' ' + funcion + ' → ' + String(obtenido).slice(0, 400)) };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ver = browser.version();
const NULL4 = { voz: A + 'PRUEBA_stem_voz_ruidoA.wav', bateria: A + 'PRUEBA_stem_bateria_ruidoA_invertido.wav', bajo: A + 'PRUEBA_stem_bajo_ruidoB.wav', resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav' };
// Entorno de pruebas (no es parte de la app):
// - cuenta escrituras reales en IndexedDB (transacciones readwrite y put/add/delete/clear);
// - ?fake-idb: indexedDB.open devuelve una solicitud controlada; __fire(tipo, opciones) dispara sus eventos;
// - ?sin-idb: el navegador "no tiene" IndexedDB;
// - ?fallar-migracion: la escritura en el store "audio" durante la migración lanza un error.
const ENTORNO = `window.__w={rw:0,ops:0};
{const t=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(s,m,...a){if(m==='readwrite')window.__w.rw++;return t.call(this,s,m,...a)}}
for(const k of ['put','add','delete','clear']){const o=IDBObjectStore.prototype[k];IDBObjectStore.prototype[k]=function(...a){window.__w.ops++;if(k==='put'&&location.search.includes('fallar-migracion')&&this.name==='audio'&&this.transaction.mode==='versionchange')throw new DOMException('falla simulada de migración','UnknownError');return o.apply(this,a)}}
if(location.search.includes('sin-idb'))Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true});
if(location.search.includes('fake-idb')){const reqs=[];window.__fake={reqs,closes:0,txs:0};
 IDBFactory.prototype.open=function(){const r={result:null,error:null,transaction:null};reqs.push(r);return r};
 window.__fire=(type,o={})=>{const r=reqs[reqs.length-1];if(!r)return 'sin solicitud';
  if(type==='error')r.error=new DOMException(o.msg||'error genérico simulado',o.name||'UnknownError');
  if(type==='success')r.result={version:2,objectStoreNames:['audio','temas'],close(){window.__fake.closes++},transaction(){window.__fake.txs++;throw new DOMException('base simulada','InvalidStateError')}};
  const h=r['on'+type];if(!h)return 'sin manejador';h({preventDefault(){},oldVersion:o.oldVersion||0,target:r});return 'disparado'}}`;
async function page(ctx, url) { const p = await ctx.newPage(); p._errs = []; p.on('pageerror', e => p._errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g|404|Failed to load resource|ERR_/.test(m.text())) p._errs.push(m.text()) }); await p.goto(H + url); await p.waitForTimeout(500); return p }
const newCtx = async () => { const c = await browser.newContext(); await c.addInitScript(ENTORNO); return c };
const S = p => p.evaluate(() => i3dSeparador.estado());
const W = p => p.evaluate(() => ({ ...window.__w }));
const ariaNow = (p, i) => p.evaluate(i => +document.querySelectorAll('.strip')[i].querySelector('.track').getAttribute('aria-valuenow'), i);
const keyFader = async (p, i, key, n = 1) => { await p.focus(`.strip[data-i="${i}"] .track`); for (let k = 0; k < n; k++) await p.keyboard.press(key) };
const banner = p => p.evaluate(() => { const g = document.getElementById('prog'); return g.hidden ? '' : g.textContent });
const libInfo = async p => { const r = await p.evaluate(() => { document.getElementById('libb').click(); return { txt: document.getElementById('libl').textContent, botones: document.querySelectorAll('#libl button').length } }); await p.waitForTimeout(150); const r2 = await p.evaluate(() => ({ txt: document.getElementById('libl').textContent, botones: document.querySelectorAll('#libl button').length })); await p.click('#libx'); return r2 };
const waitFor = async (p, fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(fn)) return true; await p.waitForTimeout(100) } return false };
const fire = (p, type, o) => p.evaluate(([t, o]) => window.__fire(t, o), [type, o || {}]);
const DUMP = () => new Promise(ok => { const r = indexedDB.open('i3d-separador'); r.onsuccess = () => { const d = r.result, out = { version: d.version, stores: [...d.objectStoreNames].sort() }; const tx = d.transaction(out.stores); const q = tx.objectStore('temas').getAll();
  q.onsuccess = () => { out.temas = q.result.map(t => ({ id: t.id, name: t.name, v: t.session.st.map(c => c.v), bytes: (t.bytes ? t.bytes.byteLength : 0) + (t.stems || []).reduce((a, x) => a + (x && x.bytes ? x.bytes.byteLength : 0), 0) })).sort((a, b) => a.id < b.id ? -1 : 1);
   if (!out.stores.includes('audio')) { d.close(); return ok(out) } const a = tx.objectStore('audio').getAll(); a.onsuccess = () => { out.audio = a.result.reduce((s, x) => s + (x.bytes ? x.bytes.byteLength : 0) + (x.stems || []).reduce((q, b) => q + (b ? b.byteLength : 0), 0), 0); d.close(); ok(out) } } } });
// Intenta todas las operaciones que podrían leer o escribir temas; devuelve un resumen
async function intentar(p) {
  const out = [];
  const r = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA intento', id: 'intento' }), NULL4); out.push('loadStems ' + (r.ok ? 'ABRIÓ' : 'rechazado'));
  await p.click('#play'); await p.waitForTimeout(500); out.push('▶ tema ' + (await S(p)).tema);
  await p.setInputFiles('#file', DIR + 'PRUEBA_tema_10s_estereo.wav'); await p.waitForTimeout(500); out.push('Cargar tema → tema ' + (await S(p)).tema);
  fs.writeFileSync('/tmp/intento.i3dnut', JSON.stringify({ app: 'i3dNut Separador', v: 1, name: 'PRUEBA import', kind: 'demo', session: { st: [0, 1, 2, 3].map(() => ({ v: .5, pan: 0, m: false, s: false, eq: [0, 0, 0] })), mv: .78 } }));
  await p.setInputFiles('#imp', '/tmp/intento.i3dnut'); await p.waitForTimeout(500); out.push('Importar → tema ' + (await S(p)).tema);
  await keyFader(p, 0, 'ArrowDown', 3); await p.waitForTimeout(700); out.push('fader movido');
  out.push('cerrarTema ' + await p.evaluate(() => i3dSeparador.cerrarTema()));
  const li = await libInfo(p); out.push('Mis temas: ' + li.botones + ' botones');
  return { r, txt: out.join(' · '), tema: (await S(p)).tema, botones: li.botones, lib: li.txt };
}
async function crearConV21(p) {
  await p.setInputFiles('#file', DIR + 'PRUEBA_tema_10s_estereo.wav'); await waitFor(p, () => i3dSeparador.estado().modo === 'file' && !document.getElementById('song').textContent.includes('cargando'));
  await keyFader(p, 2, 'ArrowDown', 4);
  await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA pistas v2.1', id: 'pistas21' }), NULL4); await keyFader(p, 0, 'ArrowDown', 3); await p.waitForTimeout(900);
}

// ===== 1. onblocked → cierre de la pestaña anterior → onsuccess: "lista" (real) =====
{
  const ctx = await newCtx(); const p21 = await page(ctx, 'anterior/index.v2.1.html'); await crearConV21(p21); const antes = await p21.evaluate(DUMP);
  const p = await page(ctx, 'index.html'); await p.waitForTimeout(800);
  const e1 = await S(p), w0 = await W(p), it = await intentar(p), w1 = await W(p), e2 = await S(p);
  rec('1a', '1. Bloqueo y luego éxito', 'Sin escrituras mientras está bloqueada', 'real', 'Pestaña v2.1 real abierta con 2 temas; abrir la v2.2.2 en otra pestaña e intentar todas las operaciones (loadStems, ▶, Cargar tema, Importar, fader, cerrarTema y Mis temas)', 'sigue "bloqueada"; nada se abre; 0 transacciones de escritura y 0 put/add/delete/clear en IndexedDB', `estado ${e1.almacenamiento} → ${e2.almacenamiento}; ${it.txt}; escrituras IndexedDB: transacciones ${w1.rw - w0.rw}, operaciones ${w1.ops - w0.ops}`, e1.almacenamiento === 'bloqueada' && e2.almacenamiento === 'bloqueada' && !it.r.ok && it.tema === null && it.botones === 0 && w1.rw === w0.rw && w1.ops === w0.ops);
  await p21.close(); const ok = await waitFor(p, () => i3dSeparador.estado().almacenamiento === 'lista');
  const d = await p.evaluate(DUMP), w2 = await W(p);
  await p.click('#libb'); await p.click('[data-o="pistas21"]'); await waitFor(p, () => i3dSeparador.estado().tema === 'pistas21'); await keyFader(p, 1, 'ArrowDown', 1); await p.waitForTimeout(900); const w3 = await W(p);
  rec('1b', '1. Bloqueo y luego éxito', 'Termina en "lista" y recién ahí se escribe', 'real', 'Cerrar la pestaña v2.1; abrir el tema de pistas y mover un fader', '"lista"; base versión 2 con los 2 temas y todo el audio; las escrituras empiezan recién después de "lista"', `lista ${ok}; versión ${d.version}; temas ${d.temas.length}; audio ${d.audio} de ${antes.temas.reduce((a, t) => a + t.bytes, 0)} bytes; escrituras después de "lista": transacciones ${w3.rw - w2.rw}`, ok && d.version === 2 && d.temas.length === 2 && d.audio === antes.temas.reduce((a, t) => a + t.bytes, 0) && w3.rw > w2.rw);
  rec('1-E', '1. Bloqueo y luego éxito', 'Errores de página', 'real', 'Pestaña v2.2.2', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

// ===== 2. onblocked → onerror genérico: "error", nunca "sin-indexeddb" (simulada) =====
{
  const ctx = await newCtx(); const res = {};
  for (const [v, url] of [['v2.2.1', 'anterior/index.v2.2.1.html?fake-idb'], ['v2.2.2', 'index.html?fake-idb']]) {
    const p = await page(ctx, url);
    const f1 = await fire(p, 'blocked'), e1 = await S(p); const f2 = await fire(p, 'error', { name: 'UnknownError' }); await p.waitForTimeout(200);
    const e2 = await S(p), it = await intentar(p), b = await banner(p);
    res[v] = { f1, f2, e1: e1.almacenamiento, e2: e2.almacenamiento, it, b, tx: await p.evaluate(() => window.__fake.txs) };
    await p.close();
  }
  const n = res['v2.2.2'], o = res['v2.2.1'];
  rec('2a', '2. Bloqueo y luego error genérico', 'Termina en "error", no en "sin-indexeddb"', 'simulada', 'Solicitud controlada: disparar onblocked y después onerror (UnknownError, sin migración en curso)', '"bloqueada" → "error"; aviso que dice que los temas siguen guardados', `eventos ${n.f1}/${n.f2}; ${n.e1} → ${n.e2}; aviso «${n.b}»`, n.e1 === 'bloqueada' && n.e2 === 'error' && /siguen guardados/.test(n.b));
  rec('2b', '2. Bloqueo y luego error genérico', 'No se habilita MEMDB ni se escribe', 'simulada', 'Después de 2a, intentar todas las operaciones', 'nada se abre ni se guarda en memoria temporal (loadStems rechazado, sin tema, Mis temas con el aviso y sin botones); la base simulada no recibe ninguna transacción', `${n.it.txt}; Mis temas «${n.it.lib.slice(0, 80)}…»; transacciones sobre la base simulada ${n.tx}`, !n.it.r.ok && n.it.tema === null && n.it.botones === 0 && /siguen guardados/.test(n.it.lib) && n.tx === 0);
  rec('2c', '2. Bloqueo y luego error genérico', 'El caso existía en la v2.2.1', 'simulada', 'La misma secuencia sobre anterior/index.v2.2.1.html', 'la v2.2.1 terminaba en "sin-indexeddb" (memoria temporal habilitada)', `v2.2.1: ${o.e1} → ${o.e2}; ${o.it.txt}`, o.e2 === 'sin-indexeddb' && o.it.r.ok);
  await ctx.close();
}

// ===== 3. onerror sin bloqueo previo y sin IndexedDB: MEMDB permitido =====
{
  const ctx = await newCtx();
  let p = await page(ctx, 'index.html?sin-idb');
  const e = await S(p), r = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA en memoria', id: 'mem' }), NULL4); await keyFader(p, 0, 'ArrowDown', 2); await p.waitForTimeout(800);
  const li = await libInfo(p), w = await W(p);
  rec('3a', '3. Sin IndexedDB', 'Navegador sin IndexedDB desde el inicio', 'simulada', 'El entorno quita window.indexedDB; abrir la app y cargar 4 pistas', '"sin-indexeddb"; funciona en memoria (el tema abre y aparece en Mis temas); no se toca IndexedDB', `estado ${e.almacenamiento}; loadStems ok ${r.ok}; Mis temas «${li.txt.slice(0, 60)}», ${li.botones} botones; escrituras IndexedDB ${w.rw}`, e.almacenamiento === 'sin-indexeddb' && r.ok && /PRUEBA en memoria/.test(li.txt) && w.rw === 0);
  await p.close();
  p = await page(ctx, 'index.html?fake-idb'); const f = await fire(p, 'error', { name: 'InvalidStateError' }); await p.waitForTimeout(200);
  const e2 = await S(p), r2 = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA en memoria 2' }), NULL4);
  rec('3b', '3. Sin IndexedDB', 'onerror sin bloqueo previo ni datos (IndexedDB no utilizable)', 'simulada', 'Solicitud controlada: onerror (InvalidStateError) sin onblocked ni migración', '"sin-indexeddb" y la app funciona en memoria (comportamiento de siempre)', `evento ${f}; estado ${e2.almacenamiento}; loadStems ok ${r2.ok}`, e2.almacenamiento === 'sin-indexeddb' && r2.ok);
  rec('3-E', '3. Sin IndexedDB', 'Errores de página', 'simulada', '3a y 3b', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

// ===== 4. Error durante la migración: datos conservados, sin escrituras, y reintento =====
{
  const ctx = await newCtx(); const p21 = await page(ctx, 'anterior/index.v2.1.html'); await crearConV21(p21); const antes = await p21.evaluate(DUMP); await p21.close();
  const pf = await page(ctx, 'index.html?fallar-migracion'); await pf.waitForTimeout(600);
  const e = await S(pf), w0 = await W(pf), it = await intentar(pf), w1 = await W(pf);
  rec('4a', '4. Error de migración', 'Queda en "error" y no escribe', 'simulada', 'Base de la v2.1 con 2 temas; la migración falla (escritura en "audio" con error); después intentar todas las operaciones', '"error"; ninguna operación abre; 0 escrituras en IndexedDB después del error', `estado ${e.almacenamiento}; ${it.txt}; escrituras después del error: transacciones ${w1.rw - w0.rw}, operaciones ${w1.ops - w0.ops}`, e.almacenamiento === 'error' && !it.r.ok && it.tema === null && w1.rw === w0.rw && w1.ops === w0.ops);
  await pf.close();
  const pc = await page(ctx, 'anterior/index.v2.1.html'); const tras = await pc.evaluate(DUMP); await pc.close();
  rec('4b', '4. Error de migración', 'Datos anteriores conservados', 'simulada', 'Leer la base después del error', 'versión 1 con los mismos temas, mezclas y audio', `versión ${tras.version}; ${JSON.stringify(tras.temas) === JSON.stringify(antes.temas) ? 'temas, mezclas y audio idénticos' : 'DISTINTOS'}`, tras.version === 1 && JSON.stringify(tras.temas) === JSON.stringify(antes.temas));
  const pr = await page(ctx, 'index.html'); await pr.waitForTimeout(600); const e2 = await S(pr), d = await pr.evaluate(DUMP);
  await pr.click('#libb'); await pr.click('[data-o="pistas21"]'); await waitFor(pr, () => i3dSeparador.estado().tema === 'pistas21'); const voz = await ariaNow(pr, 0);
  rec('4c', '4. Error de migración', 'Reintento', 'real', 'Volver a abrir la v2.2.2 sin la falla', '"lista"; migra completa; el tema abre con su mezcla', `estado ${e2.almacenamiento}; versión ${d.version}; temas ${d.temas.length}; audio ${d.audio} de ${antes.temas.reduce((a, t) => a + t.bytes, 0)} bytes; Voz ${voz}`, e2.almacenamiento === 'lista' && d.version === 2 && d.temas.length === 2 && d.audio === antes.temas.reduce((a, t) => a + t.bytes, 0) && voz === 72);
  rec('4-E', '4. Error de migración', 'Errores de página', 'real', 'Pestaña del reintento', 'ninguno', pr._errs.join(' | ') || 'ninguno', pr._errs.length === 0);
  await ctx.close();
}

// ===== 5. Eventos tardíos o duplicados =====
{
  const ctx = await newCtx(); const casos = [];
  const run = async (nombre, seq) => { const p = await page(ctx, 'index.html?fake-idb'); const est = []; for (const [t, o] of seq) { await fire(p, t, o); await p.waitForTimeout(150); est.push(t + '→' + (await S(p)).almacenamiento) }
    const fk = await p.evaluate(() => ({ closes: window.__fake.closes, txs: window.__fake.txs })), r = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA tardía' }), NULL4), b = await banner(p), fin = (await S(p)).almacenamiento; await p.close(); return { nombre, est, fk, r, b, fin } };
  const a = await run('a', [['blocked'], ['error', { name: 'UnknownError' }], ['success']]);
  rec('5a', '5. Eventos tardíos', 'Éxito tardío después de bloqueo + error', 'simulada', 'onblocked → onerror → onsuccess tardío', 'queda en "error"; la conexión tardía se cierra y no se usa (0 transacciones); no se habilitan escrituras', `${a.est.join(', ')}; conexiones cerradas ${a.fk.closes}; transacciones ${a.fk.txs}; loadStems ${a.r.ok ? 'ABRIÓ' : 'rechazado'}`, a.fin === 'error' && a.fk.closes === 1 && a.fk.txs === 0 && !a.r.ok);
  const b = await run('b', [['error', { name: 'InvalidStateError' }], ['success'], ['blocked']]);
  rec('5b', '5. Eventos tardíos', 'Éxito y bloqueo tardíos después de "sin-indexeddb"', 'simulada', 'onerror (sin bloqueo) → onsuccess tardío → onblocked tardío', 'queda en "sin-indexeddb" con memoria; la conexión tardía se cierra y no se usa; no aparece el aviso de bloqueo', `${b.est.join(', ')}; conexiones cerradas ${b.fk.closes}; transacciones ${b.fk.txs}; aviso «${b.b}»`, b.fin === 'sin-indexeddb' && b.fk.closes === 1 && b.fk.txs === 0 && !b.b);
  const c = await run('c', [['success'], ['blocked'], ['error', { name: 'UnknownError' }], ['success']]);
  rec('5c', '5. Eventos tardíos', 'Eventos duplicados después de "lista"', 'simulada', 'onsuccess → onblocked → onerror → onsuccess duplicado', 'queda en "lista"; el duplicado se cierra; sin aviso de bloqueo ni de error', `${c.est.join(', ')}; conexiones cerradas ${c.fk.closes}; aviso «${c.b}»`, c.fin === 'lista' && c.fk.closes === 1 && !c.b);
  const d = await run('d', [['blocked'], ['blocked'], ['success']]);
  rec('5d', '5. Eventos tardíos', 'Bloqueo duplicado y después éxito', 'simulada', 'onblocked → onblocked → onsuccess', '"bloqueada" → "lista", sin cierres de más', `${d.est.join(', ')}; conexiones cerradas ${d.fk.closes}`, d.fin === 'lista' && d.est[1] === 'blocked→bloqueada' && d.fk.closes === 0);
  // 5e real: otra pestaña abre una versión más nueva; después nada se escribe
  const p = await page(ctx, 'index.html'); await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA abierta', id: 'abierta' }), NULL4); await p.waitForTimeout(700);
  const q = await ctx.newPage(); await q.goto(H + 'README.md'); const vq = await q.evaluate(() => new Promise(ok => { const r = indexedDB.open('i3d-separador', 3); r.onsuccess = () => { const v = r.result.version; r.result.close(); ok(v) }; r.onerror = () => ok('error'); r.onblocked = () => ok('bloqueada') }));
  await p.waitForTimeout(300); const w0 = await W(p); await keyFader(p, 0, 'ArrowDown', 2); await p.waitForTimeout(900); const it = await intentar(p); const w1 = await W(p), e = await S(p);
  rec('5e', '5. Eventos tardíos', 'Conexión invalidada por otra pestaña: no se reactiva', 'real', 'Con un tema abierto, otra pestaña real abre la base en versión 3; después mover un fader e intentar todas las operaciones', '"cerrada"; 0 escrituras en IndexedDB; nada se abre', `otra pestaña: versión ${vq}; estado ${e.almacenamiento}; ${it.txt}; escrituras después: transacciones ${w1.rw - w0.rw}, operaciones ${w1.ops - w0.ops}`, vq === 3 && e.almacenamiento === 'cerrada' && w1.rw === w0.rw && w1.ops === w0.ops && !it.r.ok);
  rec('5-E', '5. Eventos tardíos', 'Errores de página', 'real', 'Pestaña de 5e', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

await browser.close();
fs.writeFileSync(new URL('./resultados-v222.json', import.meta.url), JSON.stringify({ navegador: 'Chromium ' + ver + ' headless (Playwright 1.63, Linux)', fecha: new Date().toISOString(), resultados: R }, null, 1));
console.log(`\n${R.filter(r => r.estado === 'aprobado').length}/${R.length} aprobadas`);
