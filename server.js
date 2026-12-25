const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
const rootDir = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const STATIC_ROUTES = {
  '/': path.join(rootDir, 'index.html'),
  '/index.html': path.join(rootDir, 'index.html'),
  '/public/styles.css': path.join(rootDir, 'public', 'styles.css'),
  '/public/app.js': path.join(rootDir, 'public', 'app.js'),
  '/public/vision.js': path.join(rootDir, 'public', 'vision.js'),
  '/public/exif.js': path.join(rootDir, 'public', 'exif.js'),
};

const PERMISSIONS_POLICY = 'camera=(self), geolocation=(self), gyroscope=(self), accelerometer=(self), xr-spatial-tracking=(self)';

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
    return;
  }

  const filePath = STATIC_ROUTES[urlPath];
  if (filePath && fs.existsSync(filePath)) {
    const ext = path.extname(filePath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    try {
      const content = fs.readFileSync(filePath);
      const headers = {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      };
      if (ext === '.html') {
        headers['Permissions-Policy'] = PERMISSIONS_POLICY;
      }
      res.writeHead(200, headers);
      res.end(content);
    } catch (_) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(port, host, () => {
  console.log(`Lens Pro Vision listening on http://localhost:${port}`);
});
