# Busca en el código de producción (index.html) cualquier rastro de funciones o ganchos de prueba.
# Uso: python3 pruebas/verificar-produccion.py  → escribe pruebas/resultados-produccion.json
import json, re
s = open('index.html', encoding='utf-8').read()
patrones = ['_prueba', 'cortarPista', 'suspenderAudio', '__srcs', '__ac', '__memFail', '__wav', '__dec', '__cortar']
hall = {p: [i + 1 for i, l in enumerate(s.split('\n')) if p in l] for p in patrones}
r = {'archivo': 'index.html', 'patrones': patrones, 'apariciones': {k: v for k, v in hall.items() if v}, 'limpio': not any(hall.values())}
open('pruebas/resultados-produccion.json', 'w').write(json.dumps(r, ensure_ascii=False, indent=1)); print(json.dumps(r, ensure_ascii=False))
