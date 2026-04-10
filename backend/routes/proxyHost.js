// routes/proxyHost.js - host dedicado para UIs internas que assumem path raiz (/)
const express = require('express');
const jwt = require('jsonwebtoken');
const http = require('http');
const https = require('https');
const { createProxyMiddleware, fixRequestBody, responseInterceptor } = require('http-proxy-middleware');
const { resolveAccessIp } = require('../services/accessIpResolver');
const { syncVirtualAccessRules } = require('../services/virtualAccessRules');
const { requireStrongSecret } = require('../utils/security');

const router = express.Router();
const Q = () => global.__Q;
const SECRET = requireStrongSecret(process.env.JWT_SECRET);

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

function buildRetryUrl(req, proto) {
  const host = req.headers.host;
  const current = new URL(req.originalUrl || '/', `http://${host}`);
  current.searchParams.set('__mkt_proto', proto);
  return `${current.pathname}${current.search}`;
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

function getTicket(req) {
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  const ticketMatch = host.match(/^mkt-([a-f0-9-]{36})\.localhost$/i);
  const aliasMatch = host.match(/^([a-z0-9][a-z0-9-]{0,62})\.localhost$/i);

  let ticketKey = null;
  let ticket = null;

  if (ticketMatch) {
    ticketKey = ticketMatch[1];
    ticket = global.__proxyTickets?.get(ticketKey);
  } else if (aliasMatch) {
    ticketKey = aliasMatch[1];
    ticket = global.__proxyAliases?.get(ticketKey);
  } else {
    return null;
  }

  const openToken = req.query?.proxy_token;
  if (openToken) {
    try {
      const decoded = jwt.verify(String(openToken), SECRET);
      if (decoded?.kind === 'proxy-open' && decoded?.deviceName && decoded?.target && decoded?.tenant_id) {
        return {
          user: {
            tenant_id: decoded.tenant_id,
            id: decoded.user_id,
            role: decoded.role,
          },
          deviceName: String(decoded.deviceName),
          target: String(decoded.target),
          expires: Date.now() + (5 * 60 * 1000),
        };
      }
    } catch (_) {}
  }

  if (!ticket || ticket.expires < Date.now()) {
    console.warn('[PROXY_HOST_TICKET_MISS]', {
      host,
      ticketKey,
      byTicket: global.__proxyTickets?.size || 0,
      byAlias: global.__proxyAliases?.size || 0,
      expired: !!ticket && ticket.expires < Date.now(),
    });
    if (ticketMatch) global.__proxyTickets?.delete(ticketKey);
    if (aliasMatch) global.__proxyAliases?.delete(ticketKey);
    return null;
  }

  return ticket;
}

router.use(async (req, res, next) => {
  try {
    const ticket = getTicket(req);
    if (!ticket) {
      const host = String(req.headers.host || '').split(':')[0].toLowerCase();
      if (/^mkt-[a-f0-9-]{36}\.localhost$/i.test(host) || /^[a-z0-9][a-z0-9-]{0,62}\.localhost$/i.test(host)) {
        return res.status(410).send('Ticket do proxy invalido ou expirado. Abra o dispositivo novamente pela aplicacao.');
      }
      return next();
    }

    const device = Q().getDeviceByName?.get
      ? Q().getDeviceByName.get(ticket.deviceName, ticket.user.tenant_id)
      : null;

    if (!device) return res.status(404).send('MikroTik nao encontrado');

    const net = findNetworkTarget(device, ticket.user.tenant_id, ticket.target);
    if (!isPrivateIP(net.ip)) return res.status(403).send('Target bloqueado por seguranca');

    let targetPort = net.port || 80;
    req.__hostProxyActive = true;
    if (req.query?.proxy_token) {
      req.__proxyRestPath = '/';
    }
    await syncVirtualAccessRules(device).catch(() => null);
    const accessIp = await resolveAccessIp(device, net.ip, targetPort);
    let targetProtocol = 'http';
    if (net.isRouterSelf) {
      const forcedProto = String(req.query?.__mkt_proto || '').toLowerCase();
      if (forcedProto === 'https') {
        targetProtocol = 'https';
        targetPort = 443;
      } else if (forcedProto === 'http') {
        targetProtocol = 'http';
        targetPort = 80;
      } else if (!net.hasExplicitPort && targetPort === 80) {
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
    req.__proxyIsRouterSelf = !!net.isRouterSelf;
    req.__proxyRestPath = req.__proxyRestPath || req.originalUrl || '/';
    req.__proxyDirectUrl = `${req.__proxyTarget}${req.__proxyRestPath}`;

    // Primeiro acesso via mkt-<ticket> pode ser redirecionado para URL direta
    // para evitar UIs de fabricantes que quebram com reverse proxy de host.
    if (req.query?.proxy_token && !req.__proxyIsRouterSelf) {
      return res.redirect(302, req.__proxyDirectUrl);
    }
    return next();
  } catch (e) {
    return res.status(500).send(e.message);
  }
});

const hostProxy = createProxyMiddleware({
  target: 'http://127.0.0.1',
  changeOrigin: true,
  ws: true,
  selfHandleResponse: true,
  router: req => req.__proxyTarget || 'http://127.0.0.1',
  pathRewrite: (path, req) => req.__proxyRestPath || '/',
  on: {
    proxyReq: (proxyReq, req, res) => {
      if (!req.__hostProxyActive) return;
      proxyReq.setHeader('host', `${req.__proxyHost}:${req.__proxyPort || 80}`);
      proxyReq.setHeader('origin', req.__proxyTarget);
      proxyReq.setHeader('referer', `${req.__proxyTarget}${req.__proxyRestPath || '/'}`);
      proxyReq.setHeader('accept-encoding', 'identity');
      fixRequestBody(proxyReq, req, res);
    },
    proxyRes: responseInterceptor(async (responseBuffer, proxyRes, req, res) => {
      if (!req.__hostProxyActive) return responseBuffer;

      res.removeHeader('Content-Security-Policy');
      res.removeHeader('Cross-Origin-Opener-Policy');
      res.removeHeader('Cross-Origin-Resource-Policy');
      res.setHeader('Content-Security-Policy', "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; img-src * data: blob:; media-src * data: blob:; connect-src * ws: wss:;");

      const setCookie = proxyRes.headers['set-cookie'];
      if (setCookie) {
        res.setHeader('set-cookie', setCookie.map(cookie =>
          cookie
            .replace(/;\s*domain=[^;]+/ig, '')
            .replace(/;\s*path=[^;]+/ig, '; Path=/')
        ));
      }

      const loc = proxyRes.headers.location;
      if (loc && typeof loc === 'string') {
        try {
          const target = new URL(req.__proxyTarget);
          const u = new URL(loc, req.__proxyTarget);
          if (u.host === target.host) {
            res.setHeader('location', `${u.pathname || '/'}${u.search || ''}`);
          }
        } catch (_) {}
      }

      const contentType = String(proxyRes.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('text/css') && !contentType.includes('javascript')) {
        return responseBuffer;
      }

      const targetOrigin = req.__proxyTarget.replace(/\/$/, '');
      const publicOrigin = `http://${req.headers.host}`;
      return responseBuffer
        .toString('utf8')
        .replace(new RegExp(targetOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), publicOrigin)
        .replace(/https?:\/\/((?:10|192\.168|172\.(?:1[6-9]|2\d|3[0-1]))\.[\d.]+)(?::(\d+))?\//gi, publicOrigin + '/')
        .replace(/(href|src|action)=["']\/(?!\/)/gi, '$1="/')
        .replace(/url\(\s*["']?\/(?!\/)/gi, 'url(/');
    }),
    error: (err, req, res) => {
      const target = req.__proxyTarget || 'unknown-target';
      console.error('[PROXY_HOST_ERROR]', target, err?.message || err);
      if (res.headersSent) return;
      if (req.__proxyIsRouterSelf && String(req.query?.__mkt_proto || '').toLowerCase() !== 'https') {
        return res.redirect(302, buildRetryUrl(req, 'https'));
      }
      if (req.__proxyDirectUrl && !req.__proxyIsRouterSelf) {
        return res.redirect(302, req.__proxyDirectUrl);
      }
      res.statusCode = 502;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(`Falha ao abrir ${target}: ${err?.message || 'proxy error'}`);
    },
  },
  logLevel: 'silent',
});

router.use((req, res, next) => {
  if (!req.__hostProxyActive) return next();
  return hostProxy(req, res, next);
});

module.exports = router;
