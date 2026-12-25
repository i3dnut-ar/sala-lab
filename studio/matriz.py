# Arma docs/03-MATRIZ-DE-PRUEBAS.md (v2.2) a partir de los resultados JSON (correr desde la carpeta del proyecto)
import json
esc=lambda s:str(s).replace('|','\\|').replace('\n',' ')
J=lambda f:json.load(open('pruebas/'+f))
v222,v221,v22,v21,reg,v1,vis,prod=J('resultados-v222.json'),J('resultados-v221.json'),J('resultados-v22.json'),J('resultados-v21.json'),J('resultados-index_html.json'),J('resultados-v1-hallazgos.json'),J('resultados-visual.json'),J('resultados-produccion.json')
NAV='Chromium headless, Linux'
L=['# i3dNut Separador v2.2.2 · Matriz de pruebas\n',
f"**Última ejecución:** {v222['fecha'][:10]}, {v222['navegador']}. Esta tabla se genera con `pruebas/matriz.py` a partir de `pruebas/resultados-*.json`.\n",
'**Tipos de prueba:**',
'- **Automatizadas ejecutadas:** todas las de esta matriz. Playwright maneja un navegador real (Chromium sin interfaz, en Linux).',
'- **Reales de navegador** (columna Tipo: *real*): la app y el navegador se comportan como en el uso normal; nada se inyecta. Por ejemplo, la base IndexedDB real, pestañas reales que se bloquean y audio decodificado de verdad.',
'- **Simuladas** (columna Tipo: *simulada*): también automatizadas, pero la falla la provoca el entorno de pruebas desde afuera de la app: corta una fuente de audio, suspende el `AudioContext`, hace fallar una decodificación por memoria o una escritura durante la migración, quita IndexedDB, o reemplaza `indexedDB.open` por una solicitud controlada para disparar eventos en un orden dado. La app no tiene ganchos para esto.',
'- El bloqueo por una pestaña de la v2.1 (Prueba A) **no es simulado**: son dos pestañas reales del mismo dominio en el mismo navegador.',
'- **Manual en navegador:** ninguna en esta entrega.',
'- **Pendiente en dispositivo real:** todas las de `08-COMPATIBILIDAD-MOVIL.md` (sección 6).\n',
'RESUMEN_AQUI\n']
cnt={'aprobado':0,'fallido':0}
def tabla(titulo,res,tipo_def='automatizada'):
    L.append(f'## {titulo}\n')
    L.append('| ID | Grupo / función | Tipo | Prueba realizada | Resultado esperado | Resultado obtenido | Navegador | Estado |')
    L.append('| --- | --- | --- | --- | --- | --- | --- | --- |')
    ok=0
    for x in res['resultados']:
        tipo=x.get('tipo',tipo_def);tipo='simulada' if (tipo=='simulada' or 'simulado' in x['prueba']) else 'real'; g=(x.get('grupo','')+' · ' if x.get('grupo') else '')+x['funcion']
        L.append(f"| {x['id']} | {esc(g)} | {tipo} | {esc(x['prueba'])} | {esc(x['esperado'])} | {esc(x['obtenido'])} | {NAV} | **{x['estado']}** |")
        cnt[x['estado']]+=1; ok+=x['estado']=='aprobado'
    n=len(res['resultados']); L.append(f"\n**{ok} aprobadas y {n-ok} fallidas, de {n}.**\n"); return ok,n
y=tabla('1. Corrección v2.2.2: error después de un bloqueo, eventos tardíos y escrituras (`pruebas/tests-v222.mjs`)',v222)
z=tabla('2. Corrección v2.2.1: IndexedDB bloqueada, migración y recuperación (`pruebas/tests-v221.mjs`)',v221)
a=tabla('3. Casos de la orden v2.2 (`pruebas/tests-v22.mjs`): numerados del 1 al 43 como en la orden, más verificaciones extra (9b, 9c, 10b, 16b) y una revisión de errores de página por grupo (X-E)',v22)
b=tabla('4. Regresión de la v2.1 sobre la v2.2.2 (`pruebas/tests-v21.mjs`)',v21)
c=tabla('5. Regresión de la v2 sobre la v2.2.2 (`pruebas/tests.mjs`)',reg)
L.append('## 6. Hallazgos históricos de la v1 y migración (`pruebas/tests-v1.mjs`)\n')
L.append('| ID | Tipo | Prueba realizada | Resultado obtenido | Navegador | Estado |'); L.append('| --- | --- | --- | --- | --- | --- |')
for x in v1['resultados']:
    if x['id']=='M1':
        st='aprobado' if x['aprobado'] else 'fallido'; cnt[st]+=1
        L.append(f"| M1 | real | {esc(x['prueba'])} (abierto con la v2.2.2) | {esc(x['obtenido'])} | {NAV} | **{st}** |")
    else: L.append(f"| {x['id']} | real | {esc(x['prueba'])} | {esc(x['obtenido'])} | {NAV} | problema de la v1 {'confirmado' if x['bug_confirmado'] else 'no reproducido'} (histórico, no cuenta) |")
L.append('\n## 7. Otras verificaciones\n')
L.append('| ID | Tipo | Verificación | Resultado | Estado |'); L.append('| --- | --- | --- | --- | --- |')
pst='aprobado' if prod['limpio'] else 'fallido'; cnt[pst]+=1
L.append(f"| PROD | real | `pruebas/verificar-produccion.py`: buscar {', '.join('`'+p+'`' for p in prod['patrones'])} en `index.html` | {'ninguna aparición' if prod['limpio'] else esc(prod['apariciones'])} | **{pst}** |")
f=lambda c:f"{c['pixeles_distintos']} px / {c['diferencia_maxima_0a255']}"
runs=vis['corridas']
for i,n in enumerate([x['vista'] for x in runs[0]]):
    av=[r[i]['anterior_vs_actual'] for r in runs]
    noise={f(r[i][k]) for r in runs for k in ('anterior_vs_anterior','actual_vs_actual') if r[i][k]['pixeles_distintos']}
    ok=any(x['pixeles_distintos']==0 for x in av) and all(x['pixeles_distintos']==0 or f(x) in noise for x in av)
    st='aprobado' if ok else 'fallido'; cnt[st]+=1
    L.append(f"| VIS-{n} | real | Capturas de la v2.2.1 contra la v2.2.2 sin tema cargado ({len(runs)} corridas, 2 capturas por versión): {' · '.join(f(x) for x in av)}; ruido entre capturas de una misma versión: {', '.join(sorted(noise)) or 'ninguno'} | {'al menos una corrida idéntica; el resto, igual al ruido' if ok else 'diferencia propia'} | **{st}** |")
pend=[('Bloqueo entre pestañas en Safari y Chrome móviles','abrir la v2.1 y la v2.2.1 en dos pestañas del celular (no se pudo probar en dispositivo)'),('Safari en iPhone','las 19 pruebas M1 a M19 de 08-COMPATIBILIDAD-MOVIL.md'),('Chrome en Android','las 18 que aplican (todas menos M2)'),('Safari en Mac y Firefox','correr las suites con Playwright WebKit o Firefox'),('Llamada, cambio de app, bloqueo y suspensión reales','M8 a M12; en esta entrega solo simulado (prueba 32)'),('Memoria real en celulares','M5 y M6; error de memoria solo simulado (prueba 22)'),('Cuota de IndexedDB llena','M18'),('Compartir con el menú del sistema','necesita HTTPS y un celular'),('VoiceOver o TalkBack','solo se revisaron los atributos ARIA')]
L.append('\n## 8. Pendientes en dispositivo real (no ejecutadas)\n')
L.append('| Pendiente | Qué hace falta | Estado |'); L.append('| --- | --- | --- |')
for p_,q in pend: L.append(f'| {p_} | {q} | **pendiente** |')
sim=sum(1 for x in v222['resultados']+v221['resultados']+v22['resultados']+v21['resultados'] if x['estado']=='aprobado' and (x.get('tipo')=='simulada' or 'simulado' in x['prueba']))
res=f"**Resumen:** {cnt['aprobado']} aprobadas, {cnt['fallido']} fallidas y {len(pend)} grupos pendientes en dispositivo real (detalle en la sección 8). Todas son automatizadas ejecutadas: {cnt['aprobado']-sim} reales de navegador y {sim} simuladas. No hay pruebas manuales. Los 3 hallazgos históricos de la v1 no cuentan."
L[L.index('RESUMEN_AQUI\n')]=res+'\n'
open('docs/03-MATRIZ-DE-PRUEBAS.md','w').write('\n'.join(L)+'\n')
json.dump({'aprobadas':cnt['aprobado'],'fallidas':cnt['fallido'],'pendientes_en_dispositivo':len(pend),'simuladas':sim,'v222':y,'v221':z,'v22':a,'v21':b,'v2':c},open('pruebas/resumen.json','w'),ensure_ascii=False)
print(cnt,len(pend),sim,y,z,a,b,c)
