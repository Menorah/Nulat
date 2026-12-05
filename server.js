// Servidor local para Plugin Tester; sirve únicamente el manifiesto y el proveedor.
const http = require('http');
const fs = require('fs');
const path = require('path');
const files = { '/manifest.json': 'manifest.json', '/providers/gnulahd.js': 'providers/gnulahd.js' };
http.createServer((req, res) => {
  const pathname = (req.url || '').split('?')[0];
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!files[pathname]) { res.writeHead(404); return res.end('Not found'); }
  res.setHeader('Content-Type', pathname.endsWith('.json') ? 'application/json' : 'application/javascript');
  fs.createReadStream(path.join(__dirname, files[pathname])).on('error', () => { res.writeHead(500); res.end(); }).pipe(res);
}).listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('Plugin Tester en puerto ' + (process.env.PORT || 3000)));
