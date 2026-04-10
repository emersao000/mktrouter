const net = require('net');
const { resolveVirtualIpByLocalIp } = require('./virtualSubnetIpam');

const RESOLVE_TIMEOUT_MS = parseInt(process.env.ACCESS_IP_RESOLVE_TIMEOUT_MS || '1200', 10);
const CACHE_TTL_MS = parseInt(process.env.ACCESS_IP_CACHE_TTL_MS || '300000', 10);
const cache = new Map();

function cacheKey(device, targetIp, port) {
  return `${device?.id || device?.vpn_ip || device?.ip}|${targetIp}|${port || 80}`;
}

function translatedCandidates(device, targetIp) {
  const ip = String(targetIp || '').trim();
  const out = [];
  const seen = new Set();
  const add = (candidate) => {
    if (!candidate || seen.has(candidate)) return;
    seen.add(candidate);
    out.push(candidate);
  };

  const mapped = resolveVirtualIpByLocalIp(device, ip);
  add(mapped);

  const legacySite = Number(String(device?.vpn_ip || '').match(/^10\.99\.0\.(\d+)$/)?.[1]);
  if (!Number.isInteger(legacySite) || legacySite < 1 || legacySite > 255) {
    add(ip);
    return out;
  }

  const lan192 = ip.match(/^192\.168\.(\d{1,3})\.(\d{1,3})$/);
  const lan10 = ip.match(/^10\.0\.(\d{1,3})\.(\d{1,3})$/);

  if (lan192) {
    const subnet = Number(lan192[1]);
    const host = Number(lan192[2]);
    add(`100.${subnet === 0 ? 64 : 65 + subnet}.${legacySite}.${host}`);
    add(`100.64.${legacySite}.${host}`);
  }

  if (lan10) {
    const subnet = Number(lan10[1]);
    const host = Number(lan10[2]);
    add(`100.65.${legacySite + subnet}.${host}`);
    add(`100.65.${legacySite}.${host}`);
    add(`100.${65 + subnet}.${legacySite}.${host}`);
  }

  add(ip);
  return out;
}

function canConnect(host, port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: RESOLVE_TIMEOUT_MS });
    let done = false;

    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };

    socket.on('connect', () => finish(true));
    socket.on('timeout', () => finish(false));
    socket.on('error', () => finish(false));
  });
}

async function resolveAccessIp(device, targetIp, port = 80) {
  const key = cacheKey(device, targetIp, port);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const candidates = translatedCandidates(device, targetIp);
  for (const candidate of candidates) {
    // eslint-disable-next-line no-await-in-loop
    if (await canConnect(candidate, port)) {
      cache.set(key, { value: candidate, expiresAt: Date.now() + CACHE_TTL_MS });
      return candidate;
    }
  }

  const fallback = candidates.find(candidate => candidate !== targetIp) || candidates[0] || targetIp;
  cache.set(key, { value: fallback, expiresAt: Date.now() + 10000 });
  return fallback;
}

function clearAccessIpCache(device, targetIp, port = 80) {
  if (device && targetIp) {
    cache.delete(cacheKey(device, targetIp, port));
    return;
  }
  if (device && !targetIp) {
    const prefix = `${device?.id || device?.vpn_ip || device?.ip}|`;
    for (const key of cache.keys()) {
      if (key.startsWith(prefix)) cache.delete(key);
    }
    return;
  }
  cache.clear();
}

module.exports = { resolveAccessIp, translatedCandidates, clearAccessIpCache };
