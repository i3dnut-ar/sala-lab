# Servidor auxiliar para pruebas de descarga (puerto 8766). Solo para pruebas locales; no es parte de la app.
#   /sin-largo/<n>              envía n bytes SIN Content-Length
#   /cortado                    anuncia 1.000.000 bytes, manda 500.000 y cierra (descarga incompleta)
#   /no-responde                acepta la conexión y nunca contesta
#   /lento/<n>/<bps>            anuncia n bytes y los manda a <bps> bytes por segundo
#   /lento-archivo/<nombre>/<bps>  manda un archivo de pruebas/archivos a <bps> bytes por segundo
#   /sin-largo-archivo/<nombre> manda un archivo de pruebas/archivos SIN Content-Length
#   /gzip/<n>                   n bytes de ceros comprimidos con gzip: Content-Length es el tamaño comprimido
# Registra en pruebas/servidor_pruebas.log cada pedido: bytes enviados, segundos y si el navegador cortó la conexión.
import http.server, socketserver, sys, os, time, select, gzip, io
BASE = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(BASE, 'servidor_pruebas.log')
_gz = {}
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.0'
    def log_message(self, *a): pass
    def _head(self, length=None, extra=None):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Type', 'audio/wav')
        if length is not None: self.send_header('Content-Length', str(length))
        for k, v in (extra or {}).items(): self.send_header(k, v)
        self.end_headers()
    def _cerro(self):
        r, _, _ = select.select([self.connection], [], [], 0)
        if r:
            try: return self.connection.recv(1, 0) == b''
            except OSError: return True
        return False
    def do_GET(self):
        sent, t0, corte = 0, time.time(), 'no'
        try:
            p = self.path.split('?')[0].split('/')
            if p[1] == 'sin-largo':
                n = int(p[2]); self._head()
                while sent < n:
                    k = min(65536, n - sent); self.wfile.write(b'\0' * k); sent += k
            elif p[1] == 'sin-largo-archivo':
                data = open(os.path.join(BASE, 'archivos', os.path.basename(p[2])), 'rb').read(); self._head()
                self.wfile.write(data); sent = len(data)
            elif p[1] == 'cortado':
                self._head(1000000); self.wfile.write(b'\0' * 500000); sent = 500000; self.wfile.flush(); self.connection.shutdown(2)
            elif p[1] == 'no-responde':
                while time.time() - t0 < 120:
                    if self._cerro(): corte = 'sí'; break
                    time.sleep(0.05)
            elif p[1] in ('lento', 'lento-archivo'):
                if p[1] == 'lento': data = b'\0' * int(p[2])
                else: data = open(os.path.join(BASE, 'archivos', os.path.basename(p[2])), 'rb').read()
                bps = int(p[3]); self._head(len(data)); step = max(1, bps // 20)
                while sent < len(data):
                    if self._cerro(): corte = 'sí'; break
                    self.wfile.write(data[sent:sent + step]); self.wfile.flush(); sent += min(step, len(data) - sent); time.sleep(0.05)
            elif p[1] == 'gzip':
                n = int(p[2])
                if n not in _gz:
                    b = io.BytesIO()
                    with gzip.GzipFile(fileobj=b, mode='wb', compresslevel=9) as g:
                        z = b'\0' * 1048576
                        for _ in range(n // 1048576): g.write(z)
                        g.write(b'\0' * (n % 1048576))
                    _gz[n] = b.getvalue()
                self._head(len(_gz[n]), {'Content-Encoding': 'gzip'}); self.wfile.write(_gz[n]); sent = len(_gz[n])
            else:
                self.send_response(404); self.end_headers()
        except (BrokenPipeError, ConnectionResetError, OSError):
            corte = 'sí'
        with open(LOG, 'a') as f: f.write(f'{self.path} enviados={sent} segundos={time.time()-t0:.2f} corte_del_navegador={corte}\n')
class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
if __name__ == '__main__':
    open(LOG, 'w').close()
    S(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8766), H).serve_forever()
