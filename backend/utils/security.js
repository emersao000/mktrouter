const crypto = require('crypto');

const IPV4_OCTET = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4_RE = new RegExp(`^${IPV4_OCTET}(\\.${IPV4_OCTET}){3}$`);
const CIDR_RE = new RegExp(`^${IPV4_OCTET}(\\.${IPV4_OCTET}){3}\\/(3[0-2]|[12]?\\d)$`);
const DOMAIN_RE = /^(?=.{1,253}$)(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const USERNAME_RE = /^[A-Za-z0-9._@:-]{1,64}$/;
const REMOTE_DESKTOP_USERNAME_RE = /^[^\r\n\t<>"`;{}[\]]{1,128}$/u;
const SAFE_TEXT_RE = /^[^\r\n\t<>"`;{}[\]\\]{1,128}$/u;
const LIST_NAME_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const PROTOCOLS = new Set(['tcp', 'udp', 'icmp', 'gre', 'ipsec-esp', 'ipsec-ah']);

function requireStrongSecret(secret, label = 'JWT_SECRET') {
  if (!secret || secret.length < 32) {
    throw new Error(`${label} must be configured with at least 32 characters`);
  }
  return secret;
}

function normalizeText(value, max = 255) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
}

function escapeRouterOSString(value, max = 255) {
  return normalizeText(value, max).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function shellQuote(value) {
  return `'${String(value ?? '').replace(/'/g, `'\\''`)}'`;
}

function invalid(field) {
  throw new Error(`${field} inválido`);
}

function assertUsername(value, field = 'username') {
  const clean = normalizeText(value, 64);
  if (!USERNAME_RE.test(clean)) invalid(field);
  return clean;
}

function assertRemoteDesktopUsername(value, field = 'username') {
  const clean = normalizeText(value, 128);
  if (!REMOTE_DESKTOP_USERNAME_RE.test(clean)) invalid(field);
  return clean;
}

function assertPassword(value, field = 'password', min = 12, max = 128) {
  const clean = String(value ?? '');
  if (clean.length < min || clean.length > max) invalid(field);
  if (/[\r\n]/.test(clean)) invalid(field);
  return clean;
}

function assertDomain(value) {
  const clean = normalizeText(value, 253)
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./i, '')
    .toLowerCase();
  if (!DOMAIN_RE.test(clean)) throw new Error('Domínio inválido');
  return clean;
}

function assertIPv4(value, field = 'ip') {
  const clean = normalizeText(value, 15);
  if (!IPV4_RE.test(clean)) invalid(field);
  return clean;
}

function assertIPv4OrCIDR(value, field = 'address') {
  const clean = normalizeText(value, 18);
  if (!IPV4_RE.test(clean) && !CIDR_RE.test(clean)) invalid(field);
  return clean;
}

function assertPort(value, field = 'port') {
  const num = Number.parseInt(value, 10);
  if (!Number.isInteger(num) || num < 1 || num > 65535) invalid(field);
  return num;
}

function assertPortList(value, field = 'dstPort') {
  const clean = normalizeText(value, 64);
  if (!/^\d{1,5}([,-]\d{1,5})*$/.test(clean)) invalid(field);
  for (const part of clean.split(',')) {
    if (part.includes('-')) {
      const [start, end] = part.split('-').map(n => assertPort(n, field));
      if (start > end) invalid(field);
    } else {
      assertPort(part, field);
    }
  }
  return clean;
}

function assertProtocol(value) {
  const clean = normalizeText(value, 16).toLowerCase();
  if (!PROTOCOLS.has(clean)) throw new Error('protocol inválido');
  return clean;
}

function assertSafeText(value, field = 'value', max = 128) {
  const clean = normalizeText(value, max);
  if (clean && !SAFE_TEXT_RE.test(clean)) invalid(field);
  return clean;
}

function assertListName(value) {
  const clean = normalizeText(value, 64);
  if (!LIST_NAME_RE.test(clean)) throw new Error('list inválido');
  return clean;
}

function createSessionToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function parseCookies(cookieHeader = '') {
  return cookieHeader.split(';').reduce((acc, part) => {
    const idx = part.indexOf('=');
    if (idx <= 0) return acc;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    acc[key] = decodeURIComponent(value);
    return acc;
  }, {});
}

module.exports = {
  assertDomain,
  assertIPv4,
  assertIPv4OrCIDR,
  assertListName,
  assertPassword,
  assertPort,
  assertPortList,
  assertProtocol,
  assertRemoteDesktopUsername,
  assertSafeText,
  assertUsername,
  createSessionToken,
  escapeRouterOSString,
  normalizeText,
  parseCookies,
  requireStrongSecret,
  shellQuote,
};
