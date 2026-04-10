const { assertPort } = require('../utils/security');

const GUACAMOLE_BASE_URL = String(process.env.GUACAMOLE_BASE_URL || '').trim().replace(/\/+$/, '');
const GUACAMOLE_PUBLIC_URL = String(process.env.GUACAMOLE_PUBLIC_URL || GUACAMOLE_BASE_URL).trim().replace(/\/+$/, '');
const GUACAMOLE_ADMIN_USER = String(process.env.GUACAMOLE_ADMIN_USER || '').trim();
const GUACAMOLE_ADMIN_PASS = String(process.env.GUACAMOLE_ADMIN_PASS || '').trim();
const GUACAMOLE_DATASOURCE = String(process.env.GUACAMOLE_DATASOURCE || 'postgresql').trim();
const GUACAMOLE_VERIFY_TLS = String(process.env.GUACAMOLE_VERIFY_TLS || 'false').trim().toLowerCase() === 'true';

function requireGuacamoleConfig() {
  if (!GUACAMOLE_BASE_URL || !GUACAMOLE_PUBLIC_URL || !GUACAMOLE_ADMIN_USER || !GUACAMOLE_ADMIN_PASS) {
    throw new Error('Guacamole nao configurado no backend');
  }
}

async function guacFetch(path, { method = 'GET', token, headers = {}, body } = {}) {
  requireGuacamoleConfig();
  const url = new URL(`${GUACAMOLE_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`);
  if (token) url.searchParams.set('token', token);

  const options = {
    method,
    headers: { ...headers },
    body,
  };

  if (url.protocol === 'https:' && !GUACAMOLE_VERIFY_TLS) {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
  }

  const res = await fetch(url, options);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Guacamole API ${res.status}: ${text || res.statusText}`);
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_) {
    return text;
  }
}

async function loginGuacamole() {
  const body = new URLSearchParams({
    username: GUACAMOLE_ADMIN_USER,
    password: GUACAMOLE_ADMIN_PASS,
  }).toString();

  const data = await guacFetch('/api/tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  return {
    authToken: data.authToken,
    dataSource: data.dataSource || GUACAMOLE_DATASOURCE,
  };
}

function buildConnectionName({ tenantId, deviceId, networkDeviceId, label }) {
  const safeLabel = String(label || '').trim().slice(0, 80);
  return `mkt:${tenantId}:${deviceId}:${networkDeviceId}:${safeLabel}`;
}

async function listConnections(session) {
  const data = await guacFetch(`/api/session/data/${encodeURIComponent(session.dataSource)}/connections`, {
    token: session.authToken,
  });
  return data || {};
}

function normalizeConnectionPayload(payload) {
  return {
    parentIdentifier: 'ROOT',
    name: payload.name,
    protocol: payload.protocol || 'rdp',
    parameters: payload.parameters,
    attributes: {
      'max-connections': '',
      'max-connections-per-user': '',
      weight: '',
      'failover-only': '',
      'guacd-encryption': 'none',
      'guacd-hostname': '',
      'guacd-port': '',
    },
  };
}

async function ensureRdpConnection(session, descriptor) {
  const connectionName = buildConnectionName(descriptor);
  const connections = await listConnections(session);
  const existing = Object.values(connections).find((item) => item.name === connectionName);

  const payload = normalizeConnectionPayload({
    name: connectionName,
    protocol: 'rdp',
    parameters: {
      hostname: descriptor.hostname,
      port: String(assertPort(descriptor.port || 3389, 'rdp_port')),
      username: descriptor.username,
      password: descriptor.password,
      domain: descriptor.domain || '',
      security: descriptor.securityMode || 'any',
      'ignore-cert': descriptor.ignoreCert ? 'true' : 'false',
      'enable-wallpaper': 'true',
      'enable-theming': 'true',
      'enable-font-smoothing': 'true',
      'enable-desktop-composition': 'true',
      'resize-method': 'display-update',
      'color-depth': '32',
      'disable-auth': 'false',
      'clipboard-encoding': 'UTF-8',
    },
  });

  if (existing?.identifier) {
    await guacFetch(`/api/session/data/${encodeURIComponent(session.dataSource)}/connections/${encodeURIComponent(existing.identifier)}`, {
      method: 'PUT',
      token: session.authToken,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, identifier: existing.identifier }),
    });
    return { identifier: existing.identifier, name: connectionName };
  }

  const created = await guacFetch(`/api/session/data/${encodeURIComponent(session.dataSource)}/connections`, {
    method: 'POST',
    token: session.authToken,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  return { identifier: created.identifier, name: connectionName };
}

function encodeClientIdentifier(dataSource, connectionIdentifier) {
  return Buffer.from(`c\0${dataSource}\0${connectionIdentifier}`, 'utf8').toString('base64url');
}

function buildLaunchUrl(session, connectionIdentifier) {
  const encoded = encodeClientIdentifier(session.dataSource, connectionIdentifier);
  return `${GUACAMOLE_PUBLIC_URL}/?token=${encodeURIComponent(session.authToken)}#/client/${encoded}`;
}

async function createRdpLaunchUrl(descriptor) {
  const session = await loginGuacamole();
  const connection = await ensureRdpConnection(session, descriptor);
  return {
    url: buildLaunchUrl(session, connection.identifier),
    connectionIdentifier: connection.identifier,
    dataSource: session.dataSource,
  };
}

module.exports = {
  createRdpLaunchUrl,
  requireGuacamoleConfig,
};
