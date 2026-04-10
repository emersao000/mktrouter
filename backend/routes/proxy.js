// routes/proxy.js - reverse proxy para acessar dispositivos atras do MikroTik via VPN
const express = require('express');
const http = require('http');
const https = require('https');
const { createProxyMiddleware, fixRequestBody, responseInterceptor } = require('http-proxy-middleware');
const { requireAuth } = require('../middleware/auth');
const { resolveAccessIp } = require('../services/accessIpResolver');
const { syncVirtualAccessRules } = require('../services/virtualAccessRules');

const router = express.Router();
const Q = () => global.__Q;

function isPrivateIP(ip) {
  if (!ip || typeof ip !== 'string') return false;
  const s = ip.trim();
  return (
    s.startsWith('10.') ||
    s.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(s)
  );
}

function parseTargetAlias(alias) {
  const raw = decodeURIComponent(alias || '').trim().toLowerCase();
  const [host, portText] = raw.split(':');
  const port = portText ? Number(portText) : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Porta de destino invalida');
  }
  return { raw, host, port, hasExplicitPort: !!portText };
}

function probeHttp(host, port, protocol = 'http') {
  return new Promise(resolve => {
    const client = protocol === 'https' ? https : http;
    const req = client.request({
      host,
      port,
      path: '/',
      method: 'GET',
      timeout: 1800,
      rejectUnauthorized: false,
    }, res => {
      res.resume();
      resolve({ ok: true, protocol, port });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => resolve({ ok: false, protocol, port }));
    req.end();
  });
}

async function detectRouterWebEndpoint(host) {
  const http80 = await probeHttp(host, 80, 'http');
  if (http80.ok) return http80;
  const https443 = await probeHttp(host, 443, 'https');
  if (https443.ok) return https443;
  return { ok: false, protocol: 'http', port: 80 };
}

function findNetworkTarget(device, tenantId, alias) {
  const target = parseTargetAlias(alias);
  const all = Q().getNetworkDevices?.all ? Q().getNetworkDevices.all(device.id) : [];
  const allowed = all.filter(n => n.tenant_id === tenantId);

  if (isPrivateIP(target.host)) {
    const isRouterSelfIp =
      (device?.vpn_ip && String(device.vpn_ip).trim().toLowerCase() === target.host) ||
      (device?.ip && String(device.ip).trim().toLowerCase() === target.host);
    if (isRouterSelfIp) {
      return {
        ip: target.host,
        port: target.port,
        hasExplicitPort: target.hasExplicitPort,
        isRouterSelf: true,
      };
    }

    const byIp = allowed.find(n => (n.ip || '').trim().toLowerCase() === target.host);
    if (!byIp) throw new Error('IP interno nao encontrado no scan deste MikroTik');
    return { ...byIp, ip: target.host, port: target.port };
  }

  const byAlias = allowed.find(n => {
    const fields = [n.device_type, n.comment, n.hostname]
      .filter(Boolean)
      .map(v => String(v).trim().toLowerCase());
    return fields.includes(target.raw);
  });
  if (!byAlias) throw new Error('Equipamento nao encontrado. Faca o scan e marque o tipo/nome.');
  return { ...byAlias, port: target.port };
}

function setTargetHeaders(proxyReq, req) {
  if (!req.__proxyHost || !req.__proxyTarget) return;

  const targetHost = `${req.__proxyHost}:${req.__proxyPort || 80}`;
  proxyReq.setHeader('host', targetHost);
  proxyReq.setHeader('origin', req.__proxyTarget);
  proxyReq.setHeader('referer', `${req.__proxyTarget}${req.__proxyRestPath || '/'}`);
  proxyReq.setHeader('accept-encoding', 'identity');

  const cookieHeader = req.headers.cookie || '';
  if (!cookieHeader) return;

  // Nao envie o cookie JWT do MKT Manager para a UI do equipamento interno.
  const seenCookieNames = new Set();
  const deviceCookies = cookieHeader
    .split(';')
    .map(v => v.trim())
    .filter(Boolean)
    .filter(v => !/^mkt_proxy_token=/i.test(v))
    .filter(v => {
      const name = v.split('=')[0].trim().toLowerCase();
      if (!name || seenCookieNames.has(name)) return false;
      seenCookieNames.add(name);
      return true;
    })
    .join('; ');

  if (deviceCookies) proxyReq.setHeader('cookie', deviceCookies);
  else proxyReq.removeHeader('cookie');
}

function shouldLogProxy(req) {
  const path = String(req.__proxyRestPath || '');
  return path.endsWith('.fcgi') || path.includes('/pt_BR/');
}

// Resolve /proxy/:deviceName/:target/* -> target http://<ip>:<port>/<rest>
// O target pode ser IP interno (ex.: 10.0.0.11) ou alias salvo no scan.
router.use('/:deviceName/:target', requireAuth, async (req, res, next) => {
  try {
    const deviceName = decodeURIComponent(req.params.deviceName || '').trim();
    const targetParam = req.params.target || '';

    if (!deviceName || !targetParam) return res.status(400).send('Parametros invalidos');

    const device = Q().getDeviceByName?.get
      ? Q().getDeviceByName.get(deviceName, req.user.tenant_id)
      : null;

    if (!device) return res.status(404).send('MikroTik nao encontrado');

    const net = findNetworkTarget(device, req.user.tenant_id, targetParam);
    if (!isPrivateIP(net.ip)) return res.status(403).send('Target bloqueado por seguranca');

    let targetPort = net.port || 80;
    const basePrefix = `/proxy/${encodeURIComponent(req.params.deviceName)}/${encodeURIComponent(req.params.target)}`;
    const restPath = req.originalUrl.split('?')[0].slice(basePrefix.length) || '/';

    await syncVirtualAccessRules(device).catch(() => null);
    const accessIp = await resolveAccessIp(device, net.ip, targetPort);
    let targetProtocol = 'http';
    if (net.isRouterSelf) {
      if (!net.hasExplicitPort && targetPort === 80) {
        const probe = await detectRouterWebEndpoint(accessIp);
        if (probe.ok) {
          targetPort = probe.port;
          targetProtocol = probe.protocol;
        }
      } else if (targetPort === 443) {
        targetProtocol = 'https';
      }
    }
    req.__proxyTarget = `${targetProtocol}://${accessIp}:${targetPort}`;
    req.__proxyHost = accessIp;
    req.__proxyPort = targetPort;
    req.__proxyRestPath = restPath;
    req.__proxyBasePrefix = basePrefix;
    req.__proxyDevicePrefix = `/proxy/${encodeURIComponent(req.params.deviceName)}`;

    return next();
  } catch (e) {
    return res.status(500).send(e.message);
  }
});

router.use('/:deviceName/:target', createProxyMiddleware({
  target: 'http://127.0.0.1',
  changeOrigin: true,
  ws: true,
  selfHandleResponse: true,
  router: req => req.__proxyTarget || 'http://127.0.0.1',
  pathRewrite: (path, req) => req.__proxyRestPath || '/',
  onProxyReq: (proxyReq, req) => {
    setTargetHeaders(proxyReq, req);
  },
  onProxyRes: (proxyRes, req) => {
    const loc = proxyRes.headers.location;
    if (loc && typeof loc === 'string' && req.__proxyTarget) {
      try {
        const u = new URL(loc, req.__proxyTarget);
        const abs = `${u.protocol}//${u.host}`;
        const tgt = new URL(req.__proxyTarget);
        const tgtAbs = `${tgt.protocol}//${tgt.host}`;
        if (abs === tgtAbs) {
          proxyRes.headers.location = (req.__proxyBasePrefix || '') + (u.pathname || '/') + (u.search || '');
        }
      } catch (_) {}
    }
  },
  on: {
    proxyReq: (proxyReq, req, res) => {
      setTargetHeaders(proxyReq, req);
      if (shouldLogProxy(req)) {
        console.log(`[PROXY] -> ${req.method} ${req.__proxyTarget}${req.__proxyRestPath || '/'}`);
      }
      fixRequestBody(proxyReq, req, res);
    },
    proxyRes: responseInterceptor(async (responseBuffer, proxyRes, req, res) => {
      if (shouldLogProxy(req)) {
        console.log(`[PROXY] <- ${proxyRes.statusCode} ${req.method} ${req.__proxyRestPath || '/'} ${String(proxyRes.headers['content-type'] || '')}`);
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.removeHeader('Content-Security-Policy');
      res.removeHeader('Cross-Origin-Opener-Policy');
      res.removeHeader('Cross-Origin-Resource-Policy');
      res.setHeader('Content-Security-Policy', "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; img-src * data: blob:; media-src * data: blob:; connect-src * ws: wss:;");

      const setCookie = proxyRes.headers['set-cookie'];
      if (setCookie) {
        const base = req.__proxyBasePrefix || '/proxy';
        res.setHeader('set-cookie', setCookie.map(cookie =>
          cookie
            .replace(/;\s*domain=[^;]+/ig, '')
            .replace(/;\s*path=[^;]+/ig, `; Path=${base}`)
        ));
      }

      const contentType = String(proxyRes.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('text/css') && !contentType.includes('javascript')) {
        return responseBuffer;
      }

      const base = req.__proxyBasePrefix || '';
      const deviceBase = req.__proxyDevicePrefix || '/proxy';
      let body = responseBuffer.toString('utf8');

      // Device UIs often use absolute root paths. Keep those requests inside this proxy.
      body = body
        .replace(/(href|src|action)=["']\/(?!\/)/gi, `$1="${base}/`)
        .replace(/url\(\s*["']?\/(?!\/)/gi, `url(${base}/`)
        .replace(/location\.href\s*=\s*["']\/(?!\/)/gi, `location.href="${base}/`)
        .replace(/window\.location\s*=\s*["']\/(?!\/)/gi, `window.location="${base}/`)
        .replace(/;\s*path=\/(["'])/gi, `; path=${base}$1`)
        .replace(/(['"])path\1\s*:\s*(['"])\/\2/gi, `$1path$1 : $2${base}$2`)
        .replace(
          /document\.cookie\s*=\s*"session="\s*\+\s*data\.session\s*\+\s*"; path=([^"]+)";/gi,
          'document.cookie = "session=; expires=Thu, 01 Jan 1970 00:00:01 GMT; path=/";\n\t\t\tdocument.cookie = "session=" + data.session + "; path=$1";'
        )
        .replace(/(["'`])\/(?!\/|proxy\/)([^"'`\s)]+\.fcgi\b[^"'`]*)/gi, `$1${base}/$2`)
        .replace(/(["'`])\/(?!\/|proxy\/)(pt_BR|assets|images|secure|css|js)\//gi, `$1${base}/$2/`)
        .replace(/https?:\/\/((?:10|192\.168|172\.(?:1[6-9]|2\d|3[0-1]))\.[\d.]+)(?::(\d+))?\//gi, (_m, ip, port) => {
          const target = port ? `${ip}:${port}` : ip;
          return `${deviceBase}/${encodeURIComponent(target)}/`;
        });

      return body;
    }),
  },
  logLevel: 'silent',
}));

module.exports = router;
