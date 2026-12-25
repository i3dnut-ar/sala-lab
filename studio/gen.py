# Genera archivos de prueba claramente identificados (no son música real)
import numpy as np, wave, os, sys
out=sys.argv[1]; sr=44100
def w(name,x):
    x=np.clip(x,-1,1); x=(x*32767).astype('<i2')
    ch=1 if x.ndim==1 else x.shape[1]
    with wave.open(os.path.join(out,name),'wb') as f:
        f.setnchannels(ch); f.setsampwidth(2); f.setframerate(sr); f.writeframes(x.tobytes())
rng=np.random.default_rng(1234)
t=np.arange(int(sr*10))/sr
# Tema de prueba (10 s, estéreo): acorde + pulso cada 0,5 s
tono=0.15*(np.sin(2*np.pi*220*t)+np.sin(2*np.pi*277.18*t)+np.sin(2*np.pi*329.63*t))
pulso=np.where((t%0.5)<0.02,0.5*np.sin(2*np.pi*1000*t),0)
w('PRUEBA_tema_10s_estereo.wav',np.stack([tono+pulso,tono*0.8+pulso],1))
# Pistas para prueba de anulación: voz=A, bateria=-A, bajo=B, resto=-B (8 s, mono)
n=int(sr*8); A=0.3*rng.uniform(-1,1,n); B=0.3*rng.uniform(-1,1,n)
w('PRUEBA_stem_voz_ruidoA.wav',A); w('PRUEBA_stem_bateria_ruidoA_invertido.wav',-A)
w('PRUEBA_stem_bajo_ruidoB.wav',B); w('PRUEBA_stem_resto_ruidoB_invertido.wav',-B)
# Duraciones distintas: resto de 4 s, y resto 50 ms más corto (dentro de la tolerancia)
w('PRUEBA_stem_resto_4s.wav',-B[:sr*4])
w('PRUEBA_stem_resto_menos50ms.wav',-B[:n-sr//20])
# No es audio: bytes al azar con extensión .wav
open(os.path.join(out,'PRUEBA_no_es_audio.wav'),'wb').write(rng.integers(0,256,50000,dtype=np.uint8).tobytes())
# Archivos grandes (solo con --grandes; no van en el ZIP): WAV de exactamente 100 MB (104.857.600 bytes) y de 100 MB + 1 byte
if '--grandes' in sys.argv:
    import struct
    g=os.path.join(out,'grandes');os.makedirs(g,exist_ok=True)
    def wav_exacto(name,total):
        data=total-44; data-=data%4
        with open(os.path.join(g,name),'wb') as f:
            f.write(b'RIFF'+struct.pack('<I',36+data)+b'WAVEfmt '+struct.pack('<IHHIIHH',16,1,2,sr,sr*4,4,16)+b'data'+struct.pack('<I',data))
            f.truncate(total)  # silencio (ceros) hasta el tamaño pedido
    wav_exacto('PRUEBA_100MB_exactos.wav',100*1048576)
    with open(os.path.join(g,'PRUEBA_100MB_mas_1_byte.wav'),'wb') as f: f.truncate(100*1048576+1)
print('ok')
