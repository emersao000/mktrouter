// server.js
require('dotenv').config();
const express = require('express');
const http    = require('http');
const { WebSocketServer } = require('ws');
const cors    = require('cors');
const jwt     = require('jsonwebtoken');
const { requireStrongSecret } = require('./utils/security');

const PORT        = process.env.PORT        || 3001;
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173';
const JWT_SECRET  = requireStrongSecret(process.env.JWT_SECRET);

async function main() {
  const { initDatabase } = require('./database');
  const { db, Queries }  = await initDatabase();
  global.__db = db;
  global.__Q  = Queries;

  const { startMonitor, registerWSClient } = require('./services/monitorService');

  const app    = express();
  const server = http.createServer(app);

  const allowedOrigins = [CORS_ORIGIN, 'http://localhost:3000', 'http://localhost:5173'];

  // Host dedicado para acessar UIs internas com path raiz real (mkt-<ticket>.localhost).
  // Precisa rodar antes de CORS/body-parser da API, senao apps internos quebram por Origin/body consumido.
  app.use(require('./routes/proxyHost'));

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'self'; base-uri 'self'; object-src 'none'");
    next();
  });
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('Origin não permitida'));
    },
    credentials: true,
  }));
  app.use(express.json({ limit: '10mb' }));

// token via querystring para suportar iframe (não envia Authorization header)
  app.use((req, res, next) => {
    const t = Date.now();
    res.on('finish', () => {
      if (!req.path.includes('health') && !req.path.includes('metrics'))
        console.log(`[API] ${req.method} ${req.path} ${res.statusCode} ${Date.now()-t}ms`);
    });
    next();
  });

  app.get('/api/health', (_, res) => res.json({ status: 'ok', version: '2.0.0', ts: new Date().toISOString() }));

  app.use('/api/auth',       require('./routes/auth'));
  app.use('/api/tenants',    require('./routes/tenants'));
  app.use('/api/devices',    require('./routes/devices'));
  app.use('/api/monitoring', require('./routes/monitoring'));
  app.use('/api/scripts',    require('./routes/scripts'));
  app.use('/api/vpn',        require('./routes/vpn'));
  app.use('/api/network',    require('./routes/network'));
  app.use('/api/mikrotik',   require('./routes/mikrotik'));
  app.use('/api/remote-desktop', require('./routes/remoteDesktop'));

  // Reverse proxy para acessar dispositivos atrás do MikroTik via VPN
  app.use('/proxy', require('./routes/proxy'));

  app.use((req, res) => res.status(404).json({ success: false, error: `Rota ${req.path} não encontrada` }));
  app.use((err, req, res, next) => { console.error('[ERROR]', err); res.status(500).json({ success: false, error: err.message }); });

  // WebSocket autenticado por token
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws, req) => {
    try {
      const url   = new URL(req.url, 'ws://localhost');
      const token = url.searchParams.get('token');
      if (!token) {
        ws.close(1008, 'authentication required');
        return;
      }
      const decoded = jwt.verify(token, JWT_SECRET);
      ws.tenantId = decoded.tenant_id;
      ws.userId = decoded.id;
    } catch(_) {
      ws.close(1008, 'invalid token');
      return;
    }

    registerWSClient(ws);
    ws.on('message', data => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong', ts: new Date().toISOString() }));
      } catch(_) {}
    });
    ws.on('error', e => console.error('[WS]', e.message));
    ws.send(JSON.stringify({ type: 'connected', ts: new Date().toISOString() }));
  });

  server.listen(PORT, () => {
    console.log('');
    console.log('╔══════════════════════════════════════════╗');
    console.log('║   MIKROTIK MANAGER SAAS - v2.0           ║');
    console.log('╠══════════════════════════════════════════╣');
    console.log(`║  HTTP : http://localhost:${PORT}            ║`);
    console.log(`║  WPS  : ws://localhost:${PORT}/ws           ║`);
    console.log('╚══════════════════════════════════════════╝');
    console.log('');
    startMonitor();
  });

  const shutdown = () => { server.close(() => { db.close(); process.exit(0); }); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT',  shutdown);
}

main().catch(err => { console.error('[FATAL]', err); process.exit(1); });
