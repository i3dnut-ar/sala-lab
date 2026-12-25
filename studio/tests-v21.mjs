// Pruebas de los cambios v2.1: límites de carga, sincronía de pistas, fallas y guardado con pistas reales.
// Requisitos: servidor del proyecto en http://localhost:8765, servidor_pruebas.py en el puerto 8766
// y los archivos grandes generados con: python3 pruebas/gen.py pruebas/archivos --grandes
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const PAGEURL = 'http://localhost:8765/index.html', A = 'http://localhost:8765/pruebas/archivos/', X = 'http://127.0.0.1:8766';
const LOG = new URL('./servidor_pruebas.log', import.meta.url).pathname;
const MB = 1048576, R = [];
const rec = (id, funcion, prueba, esperado, obtenido, ok) => { R.push({ id, funcion, prueba, esperado, obtenido: String(obtenido), estado: ok ? 'aprobado' : 'fallido' }); console.log((ok ? 'OK   ' : 'FALLA') + ' ' + id + ' ' + funcion + ' → ' + obtenido); };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ver = browser.version();
// Cuenta las llamadas a decodeAudioData, para comprobar que lo rechazado no se decodifica
const CONTADOR = `{const o=BaseAudioContext.prototype.decodeAudioData;window.__dec=0;BaseAudioContext.prototype.decodeAudioData=function(...a){window.__dec++;return o.apply(this,a)}}`;
// v2.2: las fallas se simulan desde el entorno de pruebas (la app ya no tiene ganchos _prueba).
// Se registran las fuentes que arranca la app y el AudioContext que crea.
const SIMULA = `window.__srcs=[];{const o=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...a){window.__srcs.push(this);return o.apply(this,a)}}
{const O=window.AudioContext;const W=function(...a){const c=new O(...a);window.__ac=c;return c};W.prototype=O.prototype;window.AudioContext=W}
window.__cortar=canal=>{const a=i3dSeparador.sincronia().ultimoArranque;if(!a)return false;const k=a.fuentes.findIndex(f=>f.canal===canal);if(k<0)return false;const s=window.__srcs.slice(-a.fuentes.length)[k];s.stop();return true};`;
async function fresh() { const ctx = await browser.newContext(); await ctx.addInitScript(CONTADOR); await ctx.addInitScript(SIMULA); const p = await ctx.newPage(); p._errs = [];
  p.on('pageerror', e => p._errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g|404|Failed to load resource|ERR_/.test(m.text())) p._errs.push(m.text()) });
  await p.goto(PAGEURL); await p.waitForTimeout(400); return { ctx, p } }
const S = p => p.evaluate(() => i3dSeparador.estado());
const SY = p => p.evaluate(() => i3dSeparador.sincronia());
const PK = p => p.evaluate(() => i3dSeparador.picos());
const toastTxt = p => p.evaluate(() => { const t = document.getElementById('toast'); return t.hidden ? '' : t.textContent });
const hideToast = p => p.evaluate(() => { document.getElementById('toast').hidden = true });
const NULL4 = { voz: A + 'PRUEBA_stem_voz_ruidoA.wav', bateria: A + 'PRUEBA_stem_bateria_ruidoA_invertido.wav', bajo: A + 'PRUEBA_stem_bajo_ruidoB.wav', resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav' };
const samp = async (p, ms) => { const r = []; const t = Date.now(); while (Date.now() - t < ms) { r.push(await PK(p)); await p.waitForTimeout(40) } return r };
const mx = a => Math.max(...a.map(x => x.master));
const arrOk = a => a && a.fuentes.length > 0 && a.fuentes.every(f => f.cuando === a.cuando && f.desde === a.fuentes[0].desde);
// WAV de silencio de tamaño exacto, armado dentro de la página
const MKWAV = `window.__wav=(total)=>{const data=(total-44)-((total-44)%4),b=new ArrayBuffer(total),v=new DataView(b),w=(o,s)=>{for(let i=0;i<4;i++)v.setUint8(o+i,s.charCodeAt(i))};
 w(0,'RIFF');v.setUint32(4,36+data,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,44100,true);v.setUint32(28,176400,true);v.setUint16(32,4,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,data,true);return b}`;

// ===== 1. Límites de 100 MB por vía de entrada =====
{
  const { ctx, p } = await fresh(); await p.evaluate(MKWAV);
  // tema previo para comprobar que un rechazo no lo cambia
  await p.evaluate(A => i3dSeparador.loadStems([A + 'PRUEBA_stem_voz_ruidoA.wav', null, null, null], { name: 'PRUEBA previo' }), A);
  const base = await S(p);
  const casos = [
    ['L1', 'ArrayBuffer de exactamente 100 MB (WAV válido, 9:54 de silencio)', `[__wav(${100 * MB}),null,null,null]`, true],
    ['L2', 'ArrayBuffer de 100 MB + 1 byte', `[new ArrayBuffer(${100 * MB + 1}),null,null,null]`, false],
    ['L3', 'Blob de exactamente 100 MB', `[new Blob([__wav(${100 * MB})],{type:'audio/wav'}),null,null,null]`, true],
    ['L4', 'Blob (File) de 100 MB + 1 byte', `[new File([new Uint8Array(${100 * MB + 1})],'grande.wav'),null,null,null]`, false],
    ['L5', 'Vista Uint8Array de 100 MB + 1 byte sobre un buffer mayor', `[new Uint8Array(new ArrayBuffer(${100 * MB + 10}),5,${100 * MB + 1}),null,null,null]`, false],
    ['L6', 'Vista Uint8Array válida (pista real dentro de un buffer mayor)', `null`, true],
    ['L7', 'URL a un WAV de exactamente 100 MB', `['${A}grandes/PRUEBA_100MB_exactos.wav',null,null,null]`, true],
    ['L8', 'URL a un archivo de 100 MB + 1 byte (con Content-Length)', `['${A}grandes/PRUEBA_100MB_mas_1_byte.wav',null,null,null]`, false],
    ['L9', 'URL de 300 MB sin Content-Length (el tamaño se conoce recién al bajar)', `['${X}/sin-largo/${300 * MB}',null,null,null]`, false],
    ['L10', 'Pista vacía (0 bytes)', `[new ArrayBuffer(0),null,null,null]`, false],
  ];
  for (const [id, desc, expr, debeAbrir] of casos) {
    await hideToast(p); const d0 = await p.evaluate(() => window.__dec); const t0 = Date.now();
    let r;
    if (id === 'L6') r = await p.evaluate(async A => { const b = await (await fetch(A + 'PRUEBA_stem_voz_ruidoA.wav')).arrayBuffer(); const big = new Uint8Array(b.byteLength + 100); big.set(new Uint8Array(b), 50); return i3dSeparador.loadStems([big.subarray(50, 50 + b.byteLength), null, null, null], { name: 'PRUEBA vista' }) }, A);
    else r = await p.evaluate(`i3dSeparador.loadStems(${expr},{name:'PRUEBA ${id}'})`);
    const ms = Date.now() - t0, d1 = await p.evaluate(() => window.__dec), e = await S(p), tt = await toastTxt(p);
    if (debeAbrir) {
      rec(id, 'Límite de 100 MB', desc, 'se acepta y abre', `ok ${r.ok}, Voz ${r.pistas && r.pistas[0].estado} ${r.pistas && r.pistas[0].duracion} s, decodificaciones ${d1 - d0}, ${ms} ms`, r.ok && r.pistas[0].estado === 'ok');
    } else {
      const okRej = !r.ok && d1 === d0 && e.tema === base.tema && /tema|máximo|vacía/.test(r.mensaje);
      rec(id, 'Límite de 100 MB', desc, 'se rechaza antes de decodificar, con aviso, y el tema abierto no cambia', `ok ${r.ok}; mensaje «${r.mensaje}»; aviso en pantalla «${tt}»; decodificaciones ${d1 - d0}; tema ${e.tema === base.tema ? 'sin cambios' : 'CAMBIÓ'}; ${ms} ms`, !r.ok && d1 === d0 && e.tema === base.tema && /máximo es 100 MB|vacía/.test(r.mensaje) && tt.length > 0);
    }
    if (debeAbrir) { await p.evaluate(A => i3dSeparador.loadStems([A + 'PRUEBA_stem_voz_ruidoA.wav', null, null, null], { name: 'PRUEBA previo', id: 'previo' }), A); Object.assign(base, await S(p)) }
  }
  await p.waitForTimeout(500);
  const log = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '';
  const m = log.match(/sin-largo\/\d+ enviados=(\d+)/);
  rec('L9b', 'Descarga cortada al pasar el límite', 'Bytes que el servidor llegó a mandar en L9 (de 300 MB)', 'la conexión se corta poco después de 100 MB, sin bajar los 300 MB', m ? `${(+m[1] / MB).toFixed(1)} MB enviados de 300 MB` : 'sin registro', m && +m[1] < 150 * MB);
  rec('L-E', 'Errores de página', 'Durante L1–L10', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

// ===== 2. Cargas incompletas o fallidas =====
{
  const { ctx, p } = await fresh();
  await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA previo' }), NULL4);
  await p.focus('.strip[data-i="2"] .track'); await p.keyboard.press('ArrowDown');
  const base = await S(p), tr0 = await p.evaluate(() => JSON.stringify(i3dSeparador.tracks())), f0 = await p.evaluate(() => [...document.querySelectorAll('.track')].map(t => t.getAttribute('aria-valuenow')).join());
  await p.route('**/ABORTADA.wav', r => r.abort('failed'));
  const casos = [
    ['F1', 'Red caída en una pista (pedido abortado)', { ...NULL4, bateria: A + 'ABORTADA.wav' }],
    ['F2', 'Descarga incompleta (el servidor corta a la mitad)', { ...NULL4, bajo: X + '/cortado' }],
    ['F3', 'URL inexistente (404)', { ...NULL4, resto: A + 'NO_EXISTE.wav' }],
    ['F4', 'Una pista no es audio (falla al decodificar)', { ...NULL4, voz: A + 'PRUEBA_no_es_audio.wav' }],
    ['F5', 'Tipo de entrada no soportado (número)', { ...NULL4, voz: 12345 }],
    ['F6', 'Cantidad de pistas incorrecta', [A + 'PRUEBA_stem_voz_ruidoA.wav']],
  ];
  for (const [id, desc, inp] of casos) {
    await hideToast(p);
    const r = await p.evaluate(x => i3dSeparador.loadStems(x, { name: 'PRUEBA falla' }), inp);
    const e = await S(p), tr = await p.evaluate(() => JSON.stringify(i3dSeparador.tracks())), f = await p.evaluate(() => [...document.querySelectorAll('.track')].map(t => t.getAttribute('aria-valuenow')).join()), tt = await toastTxt(p);
    const det = r.pistas ? r.pistas.filter(x => x.estado === 'error').map(x => x.canal + ': ' + x.error).join(' · ') : '';
    rec(id, 'Carga fallida', desc + ' (modo por defecto)', 'no abre; avisa qué pista falló y por qué; consola, pistas y faders quedan como estaban', `ok ${r.ok}; «${r.mensaje}»${det ? ' [' + det + ']' : ''}; aviso «${tt.slice(0, 120)}»; tema ${e.tema === base.tema ? 'igual' : 'CAMBIÓ'}; pistas ${tr === tr0 ? 'iguales' : 'CAMBIARON'}; faders ${f === f0 ? 'iguales' : 'CAMBIARON'}`, !r.ok && e.tema === base.tema && tr === tr0 && f === f0 && tt.length > 0 && r.mensaje.length > 0);
  }
  // parcial: abre igual, el canal queda marcado con error
  await hideToast(p);
  const r = await p.evaluate(x => i3dSeparador.loadStems(x, { name: 'PRUEBA parcial', parcial: true }), { ...NULL4, bateria: A + 'ABORTADA.wav' });
  const st = await p.evaluate(() => document.querySelector('.strip[data-i="1"]').dataset.st), tt = await toastTxt(p);
  rec('F7', 'Carga parcial', 'Con parcial:true y Batería que no baja', 'abre con 3 pistas; Batería marcada con error; aviso', `ok ${r.ok}; ${r.pistas.map(x => x.canal + ' ' + x.estado).join(', ')}; canal Batería ${st}; aviso «${tt}»`, r.ok && r.pistas[1].estado === 'error' && st === 'error' && /Batería/.test(tt));
  rec('F-E', 'Errores de página', 'Durante F1–F7', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

// ===== 3. Sincronía: 4 pistas, transporte y duraciones =====
{
  const { ctx, p } = await fresh();
  const r = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA anulación' }), NULL4);
  const sy = await SY(p);
  rec('S1', 'Cuatro pistas coherentes', 'Cargar las 4 pistas de anulación (8 s cada una)', 'coherente, sin aviso; misma cantidad de muestras', `ok ${r.ok}; coherente ${sy.coherente}; aviso «${sy.aviso}»; muestras ${sy.pistas.map(x => x.muestras).join('/')}; frecuencia ${sy.frecuencia} Hz`, r.ok && sy.coherente && !sy.aviso && new Set(sy.pistas.map(x => x.muestras)).size === 1);
  // transporte: en cada arranque todas las fuentes con el mismo instante y la misma posición; master en silencio
  const steps = []; const bb = await p.locator('#bar').boundingBox();
  await p.click('#play'); await p.waitForTimeout(250); steps.push(['play', (await SY(p)).ultimoArranque, mx(await samp(p, 600))]);
  await p.click('#play'); const pPos = (await S(p)).posicion; await p.waitForTimeout(300); const pPos2 = (await S(p)).posicion;
  await p.click('#play'); await p.waitForTimeout(250); steps.push(['reanudar', (await SY(p)).ultimoArranque, mx(await samp(p, 500))]);
  for (const f of [.2, .75, .4]) { await p.mouse.click(bb.x + bb.width * f, bb.y + bb.height / 2); await p.waitForTimeout(200); steps.push(['buscar ' + f * 100 + ' %', (await SY(p)).ultimoArranque, mx(await samp(p, 400))]) }
  await p.focus('#bar'); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(200); steps.push(['teclado −5 s', (await SY(p)).ultimoArranque, mx(await samp(p, 400))]);
  await p.click('#stop'); const st = await S(p);
  await p.click('#play'); await p.waitForTimeout(250); steps.push(['play tras stop', (await SY(p)).ultimoArranque, mx(await samp(p, 400))]);
  const okAll = steps.every(([, a, m]) => arrOk(a) && a.fuentes.length === 4 && m <= -80);
  rec('S2', 'Play, Pause, Stop y Seek sincronizados', 'Play; pausa; reanudar; 3 búsquedas con la barra; −5 s con teclado; Stop; Play. En cada arranque se leen el instante y la posición de las 4 fuentes, y el master', 'las 4 fuentes con el mismo instante y la misma posición; master ≤ −80 dBFS (anulación); en pausa la posición no avanza; Stop vuelve a 0', steps.map(([n, a, m]) => `${n}: ${a ? a.fuentes.length + ' fuentes en ' + a.cuando + ' s desde ' + a.posicion + ' s, ' + (arrOk(a) ? 'iguales' : 'DISTINTAS') : 'sin arranque'}, master ${m}`).join(' · ') + ` · pausa ${pPos}→${pPos2} · stop: posición ${st.posicion}, reproduciendo ${st.reproduciendo}`, okAll && pPos === pPos2 && st.posicion === 0 && !st.reproduciendo);
  await p.click('#stop');
  // duraciones distintas fuera de tolerancia: se avisa y no se altera
  await hideToast(p);
  const r2 = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA 4 s' }), { ...NULL4, resto: A + 'PRUEBA_stem_resto_4s.wav' });
  const tt = await toastTxt(p), sy2 = await SY(p);
  rec('S3', 'Pistas de distinta duración', 'Resto de 4 s y las demás de 8 s', 'abre, avisa la diferencia, no recorta (Resto sigue con 4 s y su cantidad de muestras), duración total 8 s', `ok ${r2.ok}; coherente ${sy2.coherente}; diferencia Resto ${sy2.pistas[3].diferencia} s; muestras Resto ${sy2.pistas[3].muestras} (la mitad de ${sy2.pistas[0].muestras}); aviso «${tt}»; duración ${(await S(p)).duracion} s`, r2.ok && !sy2.coherente && sy2.pistas[3].diferencia === 4 && sy2.pistas[3].muestras * 2 === sy2.pistas[0].muestras && /no duran lo mismo/.test(tt) && (await S(p)).duracion === 8);
  // con 4 s de diferencia, las 3 largas siguen alineadas: en 5 s Voz+Batería se anulan y Bajo suena solo
  await p.focus('#bar'); await p.keyboard.press('Home'); await p.keyboard.press('ArrowRight'); await p.click('.strip[data-i="2"] .m'); await p.click('#play'); await p.waitForTimeout(300);
  const m5 = mx(await samp(p, 500)); const a5 = (await SY(p)).ultimoArranque; await p.click('#stop'); await p.click('.strip[data-i="2"] .m');
  rec('S4', 'Pista más corta que la posición', 'Mismo tema, desde 5 s con Bajo en Mute (Resto ya terminó)', 'arrancan 3 fuentes juntas (Resto no) y Voz/Batería se anulan', `fuentes ${a5.fuentes.map(f => f.canal).join(', ')} (${arrOk(a5) ? 'mismo instante y posición' : 'DISTINTAS'}); master ${m5} dBFS`, a5.fuentes.length === 3 && !a5.fuentes.some(f => f.canal === 'Resto') && arrOk(a5) && m5 <= -80);
  const r3 = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA estricto', mismaDuracion: true }), { ...NULL4, resto: A + 'PRUEBA_stem_resto_4s.wav' });
  rec('S5', 'Exigir misma duración', 'Las mismas pistas con mismaDuracion:true', 'se rechaza con el motivo y no abre', `ok ${r3.ok}; «${r3.mensaje}»`, !r3.ok && /no duran lo mismo/.test(r3.mensaje));
  await hideToast(p);
  const r4 = await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA 50 ms' }), { ...NULL4, resto: A + 'PRUEBA_stem_resto_menos50ms.wav' });
  const sy4 = await SY(p);
  rec('S6', 'Diferencia dentro de la tolerancia', 'Resto 50 ms más corto (tolerancia 100 ms)', 'coherente, sin aviso, sin recorte', `ok ${r4.ok}; coherente ${sy4.coherente}; diferencia ${sy4.pistas[3].diferencia} s; aviso «${sy4.aviso}»`, r4.ok && sy4.coherente && Math.abs(sy4.pistas[3].diferencia - .05) < .002 && !sy4.aviso);
  rec('S-E', 'Errores de página', 'Durante S1–S6', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

// ===== 4. Falla de una pista durante la reproducción, e interrupción del audio =====
{
  const { ctx, p } = await fresh();
  await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA falla en vivo' }), NULL4);
  await p.click('#play'); await p.waitForTimeout(800);
  await hideToast(p);
  const cut = await p.evaluate(() => window.__cortar('Voz')); await p.waitForTimeout(300);
  const e = await S(p), tr = await p.evaluate(() => i3dSeparador.tracks()), tt = await toastTxt(p), stv = await p.evaluate(() => document.querySelector('.strip[data-i="0"]').dataset.st);
  rec('P1', 'Falla de una pista durante la reproducción', 'A los 0,8 s se corta la fuente de Voz (simulado desde el entorno de pruebas)', 'se pausa todo, Voz queda con error y marcada, aviso claro', `cortada ${cut}; reproduciendo ${e.reproduciendo}; posición ${e.posicion}; Voz ${tr[0].estado} (${tr[0].error}); canal ${stv}; aviso «${tt}»`, cut && !e.reproduciendo && tr[0].estado === 'error' && stv === 'error' && /Voz/.test(tt) && /pausó/.test(tt));
  // ▶ sigue sin Voz; con Batería en Mute, Bajo y Resto se tienen que seguir anulando (alineados)
  await p.click('.strip[data-i="1"] .m'); await p.click('#play'); await p.waitForTimeout(250);
  const a = (await SY(p)).ultimoArranque, m = mx(await samp(p, 600)), e2 = await S(p);
  rec('P2', 'Seguir después de la falla', '▶ después de P1, con Batería en Mute', 'arrancan 3 fuentes (sin Voz) desde la posición de la pausa; Bajo y Resto se anulan', `fuentes ${a.fuentes.map(f => f.canal).join(', ')} desde ${a.posicion} s (${arrOk(a) ? 'iguales' : 'DISTINTAS'}); master ${m} dBFS; reproduciendo ${e2.reproduciendo}`, a.fuentes.length === 3 && arrOk(a) && Math.abs(a.posicion - e.posicion) < .01 && m <= -80);
  await hideToast(p);
  await p.evaluate(() => window.__ac.suspend()); await p.waitForTimeout(400);
  const e3 = await S(p), t3 = await toastTxt(p);
  await p.click('#play'); await p.waitForTimeout(500); const e4 = await S(p);
  rec('P3', 'Interrupción del audio del dispositivo', 'Suspender el AudioContext mientras suena (simulado desde el entorno de pruebas, como una llamada en iOS); después ▶', 'pausa todo y avisa; ▶ retoma', `tras suspender: reproduciendo ${e3.reproduciendo}, aviso «${t3}»; tras ▶: reproduciendo ${e4.reproduciendo}, posición ${e3.posicion}→${e4.posicion}`, !e3.reproduciendo && /interrumpió/.test(t3) && e4.reproduciendo && e4.posicion > e3.posicion);
  rec('P-E', 'Errores de página', 'Durante P1–P3', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

// ===== 5. Guardado y recuperación de la mezcla con pistas reales =====
{
  const { ctx, p } = await fresh();
  await p.evaluate(N => i3dSeparador.loadStems(N, { name: 'PRUEBA mezcla', id: 'mezcla' }), NULL4);
  await p.focus('.strip[data-i="0"] .track'); for (let k = 0; k < 3; k++) await p.keyboard.press('ArrowDown');
  await p.focus('.strip[data-i="1"] .knob'); await p.keyboard.press('Home');
  await p.click('.strip[data-i="2"] .s'); await p.click('.strip[data-i="3"] .eqb'); await p.focus('#eq .knob[data-b="0"]'); for (let k = 0; k < 4; k++) await p.keyboard.press('ArrowUp'); await p.click('#eqx');
  await p.click('#mem [data-m="B"]');
  const read = () => p.evaluate(() => { const s = [...document.querySelectorAll('.strip')].slice(0, 4); return { v: s.map(x => x.querySelector('.track').getAttribute('aria-valuenow')).join('/'), pan: s.map(x => x.querySelector('.knob').getAttribute('aria-valuenow')).join('/'), solo: s.map(x => x.querySelector('.s').getAttribute('aria-pressed')).join('/'), eqResto: document.querySelector('.strip[data-i="3"] .eqb').classList.contains('on'), memB: document.querySelector('#mem [data-m="B"]').classList.contains('has') } });
  const before = await read();
  await p.reload(); await p.waitForTimeout(600);
  await p.click('#libb'); await p.click('[data-o="mezcla"]'); await p.waitForFunction(() => i3dSeparador.estado().tema === 'mezcla');
  const after = await read(), tr = await p.evaluate(() => i3dSeparador.tracks());
  rec('G1', 'Guardado y recuperación de mezcla (pistas reales)', 'Voz −3 pasos, Batería paneo izquierda, Solo en Bajo, EQ graves +2 dB en Resto, memoria B; recargar y abrir desde Mis temas', 'misma mezcla, memoria B y 4 pistas', `antes ${JSON.stringify(before)}; después ${JSON.stringify(after)}; pistas ${tr.map(t => t.estado).join('/')}`, JSON.stringify(before) === JSON.stringify(after) && tr.every(t => t.estado === 'ok') && after.memB);
  // y vuelve a reproducir sincronizado (sin Solo)
  await p.click('.strip[data-i="2"] .s'); await p.focus('.strip[data-i="0"] .track'); await p.keyboard.press('0'); await p.focus('.strip[data-i="1"] .knob'); await p.keyboard.press('0');
  await p.click('.strip[data-i="3"] .eqb'); await p.click('#eqflat'); await p.click('#eqx');
  await p.click('#play'); await p.waitForTimeout(250); const m = mx(await samp(p, 500));
  rec('G2', 'Reproducción después de recuperar', 'Volver la mezcla a plano y reproducir', 'master ≤ −80 dBFS (siguen alineadas)', `master ${m} dBFS`, m <= -80);
  rec('G-E', 'Errores de página', 'Durante G1–G2', 'ninguno', p._errs.join(' | ') || 'ninguno', p._errs.length === 0);
  await ctx.close();
}

await browser.close();
fs.writeFileSync(new URL('./resultados-v21.json', import.meta.url), JSON.stringify({ navegador: 'Chromium ' + ver + ' headless (Playwright 1.63, Linux)', fecha: new Date().toISOString(), resultados: R }, null, 1));
console.log(`\n${R.filter(r => r.estado === 'aprobado').length}/${R.length} aprobadas`);
