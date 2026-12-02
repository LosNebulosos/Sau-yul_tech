// Servidor estático mínimo para probar la demo en local (sin dependencias).
// Uso: node tests/servidor-local.js [puerto]   →  http://localhost:5178
const http = require('http');
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const PUERTO = Number(process.argv[2]) || 5178;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel === '/') rel = '/index.html';
  const archivo = path.resolve(RAIZ, '.' + rel);
  if (!archivo.startsWith(RAIZ + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(archivo, (err, buf) => {
    if (err) {
      // Igual que firebase.json: rutas desconocidas sin extensión → index.html
      if (!path.extname(rel)) return fs.readFile(path.join(RAIZ, 'index.html'), (e2, b2) => { res.writeHead(200, { 'Content-Type': TIPOS['.html'] }); res.end(b2); });
      res.writeHead(404); return res.end('404');
    }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}).listen(PUERTO, () => console.log(`Demo UNAN en http://localhost:${PUERTO}`));
