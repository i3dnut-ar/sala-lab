// Pruebas de la corrección v2.2.1: apertura de IndexedDB bloqueada por una pestaña anterior, operaciones durante el
// bloqueo, error de migración, recuperación y migraciones normales.
// Todas son automatizadas en Chromium sin interfaz con pestañas reales del mismo origen. Solo la Prueba C es simulada:
// el entorno de pruebas hace fallar una escritura durante la migración.
// Requisitos: servidor del proyecto en http://localhost:8765
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const H = 'http://localhost:8765/', A = H + 'pruebas/archivos/', DIR = new URL('./archivos/', import.meta.url).pathname;
const R = [];
const rec = (id, prueba, funcion, tipo, pasos, esperado, obtenido, ok) => { R.push({ id, grupo: prueba, funcion, tipo, prueba: pasos, esperado, obtenido: String(obtenido), estado: ok ? 'aprobado' : 'fallido' }); console.log((ok ? 'OK   ' : 'FALLA') + ' ' + id + ' ' + funcion + ' → ' + String(obtenido).slice(0, 400)) };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ver = browser.version();
const NULL4 = { voz: A + 'PRUEBA_stem_voz_ruidoA.wav', bateria: A + 'PRUEBA_stem_bateria_ruidoA_invertido.wav', bajo: A + 'PRUEBA_stem_bajo_ruidoB.wav', resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav' };
// Falla simulada: solo cuando la URL trae ?fallar-migracion, la escritura en el store "audio" lanza un error durante la migración
const FALLA = `if(location.search.includes('fallar-migracion')){const o=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...a){if(this.name==='audio'&&this.transaction.mode==='versionchange')throw new DOMException('falla simulada de migración','UnknownError');return o.apply(this,a)}}`;
async function page(ctx, url) { const p = await ctx.newPage(); p._errs = []; p.on('pageerror', e => p._errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g|404|Failed to load resource|ERR_/.test(m.text())) p._errs.push(m.text()) }); await p.goto(H + url); await p.waitForTimeout(500); return p }
const S = p => p.evaluate(() => i3dSeparador.estado());
const ariaNow = (p, i) => p.evaluate(i => +document.querySelectorAll('.strip')[i].querySelector('.track').getAttribute('aria-valuenow'), i);
const keyFader = async (p, i, key, n = 1) => { await p.focus(`.strip[data-i="${i}"] .track`); for (let k = 0; k < n; k++) await p.keyboard.press(key) };
const toastTxt = p => p.evaluate(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent });
const banner = p => p.evaluate(() => { const g = document.getElementById('prog'); return g.hidden ? '' : g.textContent });
const libTxt = async p => { await p.click('#libb'); await p.waitForTimeout(200); const t = await p.evaluate(() => document.getElementById('libl').textContent); await p.click('#libx'); return t };
const waitFor = async (p, fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(fn)) return true; await p.waitForTimeout(100) } return false };
const mx = async p => { let m = -999; for (let k = 0; k < 10; k++) { m = Math.max(m, (await p.evaluate(() => i3dSeparador.picos())).master); await p.waitForTimeout(40) } return m };
// Lee la base con una conexión propia que se cierra enseguida (sin pedir versión, para no provocar una migración)
const DUMP = () => new Promise(ok => { const r = indexedDB.open('i3d-separador'); r.onsuccess = () => { const d = r.result, out = { version: d.version, stores: [...d.objectStoreNames].sort() }; const tx = d.transaction(out.stores); const q = tx.objectStore('temas').getAll();
  q.onsuccess = () => { out.temas = q.result.map(t => ({ id: t.id, name: t.name, kind: t.kind, v: t.session.st.map(c => c.v), mem: Object.keys(t.session.mem || {}).sort().join(''), bytesEnTemas: (t.bytes ? t.bytes.byteLength : 0) + (t.stems || []).reduce((a, x) => a + (x && x.bytes ? x.bytes.byteLength : 0), 0) })).sort((a, b) => a.id < b.id ? -1 : 1);
   if (!out.stores.includes('audio')) { d.close(); return ok(out) } const a = tx.objectStore('audio').getAll(); a.onsuccess = () => { out.audio = a.result.map(x => ({ id: x.id, bytes: (x.bytes ? x.bytes.byteLength : 0) + (x.stems || []).reduce((s, b) => s + (b ? b.byteLength : 0), 0) })).sort((a, b) => a.id < b.id ? -1 : 1); d.close(); ok(out) } } }; r.onerror = () => ok({ error: r.error && r.error.name }) });
const audioTotal = d => d.temas.reduce((a, t) => a + t.bytesEnTemas, 0);
// Crea con la v2.1 un tema simple (Bajo 70, memoria D) y uno de 4 pistas (Voz 72)
async function crearConV21(p) {
  await p.setInputFiles('#file', DIR + 'PRUEBA_tema_10s_estereo.wav'); await waitFor(p, () => i3dSeparador.estado().modo === 'file' && !document.getElementById('song').textContent.includes('cargando'));
  await keyFader(p, 2, 'ArrowDown', 4); await p.click('#mem [data-m="D"]');
  await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA pistas v2.1', id: 'pistas21' }), NULL4); await keyFader(p, 0, 'ArrowDown', 3); await p.waitForTimeout(900);
}

// ===== Prueba A (y B) — pestaña v2.1 abierta =====
{
  const ctx = await browser.newContext();
  const p21 = await page(ctx, 'anterior/index.v2.1.html');
  await crearConV21(p21);
  const antes = await p21.evaluate(DUMP);
  const p22 = await page(ctx, 'index.html'); await p22.waitForTimeout(1200);
  const e1 = await S(p22), b1 = await banner(p22), l1 = await libTxt(p22);
  rec('A1', 'Prueba A — pestaña v2.1 abierta', 'La migración queda bloqueada', 'automatizada', 'v2.1 abierta con 2 temas guardados (simple y de 4 pistas); abrir v2.2.1 en otra pestaña del mismo dominio', 'almacenamiento "bloqueada"; aviso fijo que pide cerrar la pestaña anterior; Mis temas muestra el aviso, no una lista vacía; la base sigue en versión 1', `almacenamiento ${e1.almacenamiento}; aviso «${b1}»; Mis temas «${l1}»; base de la v2.1: versión ${antes.version}, ${antes.temas.length} temas`, e1.almacenamiento === 'bloqueada' && /Cerrala/.test(b1) && /otra pestaña/.test(l1) && !/Todavía no guardaste/.test(l1) && antes.version === 1 && antes.temas.length === 2);
  // Prueba B — operaciones durante el bloqueo
  const ops = [];
  let r = await p22.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA durante bloqueo', id: 'bloqueo' }), NULL4); ops.push(`loadStems: ok ${r.ok} «${r.mensaje.slice(0, 60)}…»`);
  await p22.click('#play'); await p22.waitForTimeout(600); let e = await S(p22); ops.push(`▶: tema ${e.tema}, modo «${e.modo}»`);
  await p22.setInputFiles('#file', DIR + 'PRUEBA_tema_10s_estereo.wav'); await p22.waitForTimeout(600); e = await S(p22); ops.push(`Cargar tema: tema ${e.tema}`);
  fs.writeFileSync('/tmp/bloqueo.i3dnut', JSON.stringify({ app: 'i3dNut Separador', v: 1, name: 'PRUEBA import', kind: 'demo', session: { st: [0, 1, 2, 3].map(() => ({ v: .5, pan: 0, m: false, s: false, eq: [0, 0, 0] })), mv: .78 } }));
  await p22.setInputFiles('#imp', '/tmp/bloqueo.i3dnut'); await p22.waitForTimeout(600); e = await S(p22); ops.push(`Importar: tema ${e.tema}`);
  await keyFader(p22, 1, 'ArrowDown', 5); ops.push('fader movido sin tema');
  const cerr = await p22.evaluate(() => i3dSeparador.cerrarTema()); ops.push(`cerrarTema: ${cerr}`);
  const botones = await p22.evaluate(() => { document.getElementById('libb').click(); return document.querySelectorAll('#libl button').length }); await p22.click('#libx'); ops.push(`botones de abrir/compartir/borrar en Mis temas: ${botones}`);
  // mientras tanto, la pestaña v2.1 sigue trabajando y guarda un cambio
  await p21.click('#libb'); await p21.click('[data-o="pistas21"]'); await p21.waitForTimeout(800); await keyFader(p21, 1, 'ArrowDown', 2); await p21.waitForTimeout(900);
  // Nota: durante el bloqueo no se puede abrir otra conexión a la base (quedaría en fila detrás de la migración),
  // así que lo que guardó o no guardó cada pestaña se verifica apenas termina la migración (B1 y B2 se registran ahí).
  const e2 = await S(p22);
  await p22.evaluate(() => { document.getElementById('toast').hidden = true });
  await p21.close(); const ok = await waitFor(p22, () => i3dSeparador.estado().almacenamiento === 'lista', 8000);
  const t3 = await toastTxt(p22), b3 = await banner(p22), desp = await p22.evaluate(DUMP), l3 = await libTxt(p22);
  const durante = desp;
  rec('B1', 'Prueba B — operaciones durante el bloqueo', 'Guardar, editar, eliminar y cambiar de tema durante el bloqueo', 'automatizada', 'En la v2.2.1 bloqueada: loadStems, ▶ (abrir último tema o demo), Cargar tema, Importar sesión, mover un fader, cerrarTema y Mis temas', 'ninguna operación abre, guarda ni borra; cada intento avisa; sigue "bloqueada"; después de migrar, la base tiene solo los 2 temas de la v2.1 (nada de la v2.2.1 ni de memoria temporal)', ops.join(' · ') + ` · estado ${e2.almacenamiento}, tema ${e2.tema}; temas en la base al terminar: ${durante.temas.map(t => t.name).join(', ')}`, !r.ok && /otra pestaña/.test(r.mensaje) && e2.tema === null && e2.almacenamiento === 'bloqueada' && botones === 0 && !cerr && durante.temas.length === 2 && !durante.temas.some(t => /bloqueo|import/i.test(t.name)));
  rec('B2', 'Prueba B — operaciones durante el bloqueo', 'La pestaña anterior puede seguir guardando', 'automatizada', 'Durante el bloqueo, en la v2.1: abrir el tema de 4 pistas y bajar Batería 2 pasos', 'el cambio queda guardado y llega a la base migrada', `Batería en la base migrada: ${durante.temas.find(t => t.id === 'pistas21').v[1]}`, Math.abs(durante.temas.find(t => t.id === 'pistas21').v[1] - .74) < 1e-9);
  // (la pestaña v2.1 ya se cerró arriba → la migración terminó)
  const ids = desp.temas.map(t => t.id), sinDup = new Set(ids).size === ids.length && desp.audio.length === desp.temas.filter(t => t.kind !== 'demo').length;
  const audOk = desp.audio.reduce((a, x) => a + x.bytes, 0) === audioTotal(antes);
  rec('A2', 'Prueba A — pestaña v2.1 abierta', 'La migración termina al cerrar la pestaña anterior', 'automatizada', 'Cerrar la pestaña v2.1', 'pasa a "lista" sola, avisa, saca el aviso fijo; base versión 2 con los mismos temas, sin duplicados, con el audio movido completo (mismos bytes) y sin audio en la tabla de temas', `lista ${ok}; aviso «${t3}»; aviso fijo «${b3}»; base v${desp.version} [${desp.stores}]; temas ${desp.temas.map(t => t.name).join(', ')}; audio ${desp.audio.reduce((a, x) => a + x.bytes, 0)} bytes (antes ${audioTotal(antes)} en la tabla de temas de la v2.1); audio que quedó en la tabla de temas ${audioTotal(desp)}; sin duplicados ${sinDup}; Mis temas «${l3.slice(0, 120)}»`, ok && /actualizado/.test(t3) && !b3 && desp.version === 2 && desp.temas.length === 2 && sinDup && audOk && audioTotal(desp) === 0 && /PRUEBA pistas v2.1/.test(l3));
  // todos los temas y audios disponibles, con las mezclas (incluido el cambio hecho durante el bloqueo)
  const fid = desp.temas.find(t => t.kind === 'file').id;
  await p22.click('#libb'); await p22.click(`[data-o="${fid}"]`); await waitFor(p22, () => i3dSeparador.estado().modo === 'file');
  const bajo = await ariaNow(p22, 2), memD = await p22.evaluate(() => document.querySelector('#mem [data-m="D"]').classList.contains('has'));
  await p22.click('#libb'); await p22.click('[data-o="pistas21"]'); await waitFor(p22, () => i3dSeparador.estado().tema === 'pistas21');
  const voz = await ariaNow(p22, 0), bat = await ariaNow(p22, 1);
  await keyFader(p22, 0, '0'); await keyFader(p22, 1, '0'); await p22.click('#play'); await p22.waitForTimeout(300); const m = await mx(p22); await p22.click('#stop');
  rec('A3', 'Prueba A — pestaña v2.1 abierta', 'Temas y audios anteriores disponibles', 'automatizada', 'Abrir en la v2.2.1 los dos temas migrados', 'tema simple: Bajo 70 y memoria D; tema de pistas: Voz 72 y Batería 74 (el cambio hecho durante el bloqueo); las 4 pistas suenan alineadas', `simple: Bajo ${bajo}, memoria D ${memD}; pistas: Voz ${voz}, Batería ${bat}; master (anulación) ${m} dBFS`, bajo === 70 && memD && voz === 72 && bat === 74 && m <= -80);
  await keyFader(p22, 2, 'ArrowDown', 1); await p22.waitForTimeout(900); const gu = (await p22.evaluate(DUMP)).temas.find(t => t.id === 'pistas21').v[2];
  rec('A4', 'Prueba A — pestaña v2.1 abierta', 'Después del bloqueo se guarda normalmente', 'automatizada', 'Bajar Bajo un paso en el tema de pistas', 'el cambio queda en la base versión 2', `Bajo en la base ${gu}`, Math.abs(gu - .76) < 1e-9);
  // Prueba D (a): volver a abrir la app y ver que todo sigue íntegro
  await p22.reload(); await p22.waitForTimeout(800); const re = await p22.evaluate(DUMP), e4 = await S(p22);
  rec('D1', 'Prueba D — recuperación', 'Datos íntegros al volver a abrir (después del bloqueo)', 'automatizada', 'Recargar la v2.2.1', '"lista" enseguida; mismos temas y audios', `almacenamiento ${e4.almacenamiento}; temas ${re.temas.length}; audio ${re.audio.reduce((a, x) => a + x.bytes, 0)} bytes`, e4.almacenamiento === 'lista' && re.temas.length === 2 && re.audio.reduce((a, x) => a + x.bytes, 0) === audioTotal(antes));
  rec('A-E', 'Prueba A — pestaña v2.1 abierta', 'Errores de página', 'automatizada', 'Pestaña v2.2.1 durante A, B y D1', 'ninguno', p22._errs.join(' | ') || 'ninguno', p22._errs.length === 0);
  await ctx.close();
}

// ===== Prueba C — error de migración (simulado) y Prueba D (b) — recuperación =====
{
  const ctx = await browser.newContext(); await ctx.addInitScript(FALLA);
  const p21 = await page(ctx, 'anterior/index.v2.1.html'); await crearConV21(p21); const antes = await p21.evaluate(DUMP); await p21.close();
  const pf = await page(ctx, 'index.html?fallar-migracion'); await pf.waitForTimeout(800);
  const e = await S(pf), b = await banner(pf), l = await libTxt(pf);
  const r = await pf.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA tras error' }), NULL4);
  rec('C1', 'Prueba C — error de migración', 'Se informa y no se muestra una biblioteca vacía', 'simulada', 'El entorno de pruebas hace fallar la escritura en el store nuevo "audio" durante la migración de una base de la v2.1 con 2 temas', 'almacenamiento "error"; aviso que dice que los temas siguen guardados; Mis temas muestra el aviso (no "Todavía no guardaste temas"); no se puede abrir ni guardar', `almacenamiento ${e.almacenamiento}; aviso «${b}»; Mis temas «${l}»; loadStems ok ${r.ok}`, e.almacenamiento === 'error' && /siguen guardados/.test(b) && /siguen guardados/.test(l) && !/Todavía no guardaste/.test(l) && !r.ok);
  await pf.close();
  const pc = await page(ctx, 'anterior/index.v2.1.html'); const tras = await pc.evaluate(DUMP); await pc.close();
  rec('C2', 'Prueba C — error de migración', 'La base queda como estaba', 'simulada', 'Leer la base después del error (con una conexión aparte)', 'sigue en versión 1, con los mismos temas y todo el audio (la migración se deshizo entera)', `versión ${tras.version}; temas ${tras.temas.map(t => t.name).join(', ')}; audio ${audioTotal(tras)} bytes (antes ${audioTotal(antes)})`, tras.version === 1 && JSON.stringify(tras.temas) === JSON.stringify(antes.temas) && audioTotal(tras) === audioTotal(antes));
  const pd = await page(ctx, 'index.html'); await pd.waitForTimeout(800);
  const e2 = await S(pd), d = await pd.evaluate(DUMP);
  await pd.click('#libb'); await pd.click('[data-o="pistas21"]'); await waitFor(pd, () => i3dSeparador.estado().tema === 'pistas21'); const voz = await ariaNow(pd, 0);
  await keyFader(pd, 0, '0'); await pd.click('#play'); await pd.waitForTimeout(300); const m = await mx(pd); await pd.click('#stop');
  rec('D2', 'Prueba D — recuperación', 'Recuperación después del error', 'automatizada', 'Abrir la v2.2.1 sin la falla simulada', 'migra completa: versión 2, 2 temas, todo el audio; el tema de pistas abre con su mezcla y suena alineado', `almacenamiento ${e2.almacenamiento}; versión ${d.version}; temas ${d.temas.length}; audio ${d.audio.reduce((a, x) => a + x.bytes, 0)} bytes; Voz ${voz}; master ${m} dBFS`, e2.almacenamiento === 'lista' && d.version === 2 && d.temas.length === 2 && d.audio.reduce((a, x) => a + x.bytes, 0) === audioTotal(antes) && voz === 72 && m <= -80);
  rec('C-E', 'Prueba C — error de migración', 'Errores de página', 'automatizada', 'Pestaña v2.2.1 de D2', 'ninguno', pd._errs.join(' | ') || 'ninguno', pd._errs.length === 0);
  await ctx.close();
}

// ===== Prueba E — migración normal =====
{ // E1. Instalación nueva
  const ctx = await browser.newContext(); const p = await page(ctx, 'index.html');
  const e = await S(p); const r = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA nueva', id: 'nueva' }), NULL4); await p.waitForTimeout(600); const d = await p.evaluate(DUMP);
  rec('E1', 'Prueba E — migración normal', 'Instalación nueva', 'automatizada', 'Navegador sin datos; abrir la v2.2.1 y cargar 4 pistas', '"lista"; base versión 2 con temas y audio; el tema queda guardado', `almacenamiento ${e.almacenamiento}; carga ok ${r.ok}; base v${d.version} [${d.stores}]; temas ${d.temas.map(t => t.id)}; audio ${d.audio.map(a => a.id)}`, e.almacenamiento === 'lista' && r.ok && d.version === 2 && d.temas.length === 1 && d.audio.length === 1);
  await ctx.close();
}
{ // E2. Desde la v1 sin otras pestañas
  const ctx = await browser.newContext(); const p1 = await page(ctx, 'anterior/index.v1.html');
  await p1.setInputFiles('#file', DIR + 'PRUEBA_tema_10s_estereo.wav'); await p1.waitForTimeout(4500); await keyFader(p1, 2, 'ArrowDown', 4); await p1.click('#mem [data-m="D"]'); await p1.waitForTimeout(900); await p1.close();
  const p = await page(ctx, 'index.html'); const e = await S(p), d = await p.evaluate(DUMP);
  await p.click('#play'); await waitFor(p, () => i3dSeparador.estado().modo === 'file'); const bajo = await ariaNow(p, 2);
  rec('E2', 'Prueba E — migración normal', 'Migración desde la v1', 'automatizada', 'Tema guardado con la v1 (Bajo 70, memoria D), pestaña cerrada; abrir la v2.2.1 y tocar ▶', '"lista"; base versión 2; el tema abre con su mezcla', `almacenamiento ${e.almacenamiento}; versión ${d.version}; audio ${d.audio.length}; Bajo ${bajo}`, e.almacenamiento === 'lista' && d.version === 2 && d.audio.length === 1 && bajo === 70);
  await ctx.close();
}
{ // E3. Desde la v2.1 sin otras pestañas
  const ctx = await browser.newContext(); const p21 = await page(ctx, 'anterior/index.v2.1.html'); await crearConV21(p21); const antes = await p21.evaluate(DUMP); await p21.close();
  const p = await page(ctx, 'index.html'); const e = await S(p), d = await p.evaluate(DUMP);
  rec('E3', 'Prueba E — migración normal', 'Migración desde la v2.1', 'automatizada', '2 temas guardados con la v2.1, pestaña cerrada; abrir la v2.2.1', '"lista" sin pasar por "bloqueada"; mismos temas y todo el audio', `almacenamiento ${e.almacenamiento}; versión ${d.version}; temas ${d.temas.length}; audio ${d.audio.reduce((a, x) => a + x.bytes, 0)} de ${audioTotal(antes)} bytes`, e.almacenamiento === 'lista' && d.version === 2 && d.temas.length === 2 && d.audio.reduce((a, x) => a + x.bytes, 0) === audioTotal(antes));
  await ctx.close();
}
{ // E4. Desde la v2.2 (misma versión de base, sin migración)
  const ctx = await browser.newContext(); const p0 = await page(ctx, 'anterior/index.v2.2.html');
  await p0.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA de v2.2', id: 'de22' }), NULL4); await keyFader(p0, 3, 'ArrowDown', 2); await p0.waitForTimeout(900); await p0.close();
  const p = await page(ctx, 'index.html'); const e = await S(p);
  await p.click('#libb'); await p.click('[data-o="de22"]'); await waitFor(p, () => i3dSeparador.estado().tema === 'de22'); const resto = await ariaNow(p, 3);
  rec('E4', 'Prueba E — migración normal', 'Temas guardados con la v2.2', 'automatizada', 'Tema de 4 pistas guardado con la v2.2 (Resto 74); abrir con la v2.2.1', '"lista"; abre con su mezcla', `almacenamiento ${e.almacenamiento}; Resto ${resto}`, e.almacenamiento === 'lista' && resto === 74);
  await ctx.close();
}
{ // F. Otra pestaña abre una versión más nueva de la base mientras la v2.2.1 está abierta
  const ctx = await browser.newContext(); const p = await page(ctx, 'index.html');
  await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA abierta', id: 'abierta' }), NULL4); await p.waitForTimeout(600);
  const q = await ctx.newPage(); await q.goto(H + 'README.md');
  const vq = await q.evaluate(() => new Promise(ok => { const r = indexedDB.open('i3d-separador', 3); r.onsuccess = () => { const v = r.result.version; r.result.close(); ok(v) }; r.onerror = () => ok('error ' + r.error.name); r.onblocked = () => ok('bloqueada') }));
  await p.waitForTimeout(300); const e = await S(p), b = await banner(p);
  await keyFader(p, 0, 'ArrowDown', 2); await p.waitForTimeout(900);
  const t = await toastTxt(p);
  rec('F1', 'Extra — versión más nueva en otra pestaña', 'La v2.2.1 cede la base y deja de guardar con aviso', 'automatizada', 'Con un tema abierto, otra pestaña del mismo dominio abre la base en versión 3', 'la v2.2.1 cierra su conexión (la otra no queda bloqueada), pasa a "cerrada", avisa que hay que recargar y no escribe nada', `otra pestaña abrió versión ${vq}; almacenamiento ${e.almacenamiento}; aviso fijo «${b}»; al mover un fader: «${t}»`, vq === 3 && e.almacenamiento === 'cerrada' && /Recargá/.test(b) && /Recargá/.test(t));
  rec('F-E', 'Extra — versión más nueva en otra pestaña', 'Errores de página', 'automatizada', 'Pestaña v2.2.1 de F1', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

await browser.close();
fs.writeFileSync(new URL('./resultados-v221.json', import.meta.url), JSON.stringify({ navegador: 'Chromium ' + ver + ' headless (Playwright 1.63, Linux)', fecha: new Date().toISOString(), resultados: R }, null, 1));
console.log(`\n${R.filter(r => r.estado === 'aprobado').length}/${R.length} aprobadas`);
