# Compara las capturas de visual.mjs: anterior contra actual, y cada una contra sí misma (ruido de render).
# Cada ejecución se agrega como una "corrida" en pruebas/resultados-visual.json (con --nuevo se empieza de cero).
import json, sys, os
from PIL import Image, ImageChops
def cmp(x,y):
    a=Image.open(x).convert('RGB');b=Image.open(y).convert('RGB')
    if a.size!=b.size: return {'igual_tamaño':False}
    h=ImageChops.difference(a,b).convert('L').histogram()
    return {'igual_tamaño':True,'pixeles_distintos':sum(h[1:]),'diferencia_maxima_0a255':max([i for i,v in enumerate(h) if v] or [0])}
r=[]
for n in ['iphone-vertical','iphone-horizontal','pc']:
    f=lambda t,k:f'/tmp/vis-{n}-{t}-{k}.png'
    r.append({'vista':n,'anterior_vs_actual':cmp(f('base',1),f('actual',1)),'anterior_vs_anterior':cmp(f('base',1),f('base',2)),'actual_vs_actual':cmp(f('actual',1),f('actual',2))})
P='pruebas/resultados-visual.json'
d={'corridas':[]} if '--nuevo' in sys.argv or not os.path.exists(P) else json.load(open(P))
if 'corridas' not in d: d={'corridas':[]}
d['corridas'].append(r);open(P,'w').write(json.dumps(d,ensure_ascii=False,indent=1));print(json.dumps(r,ensure_ascii=False))
