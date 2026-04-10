const { Client } = require('ssh2');
const fs = require('fs');
require('dotenv').config();
const { assertPassword, assertUsername, shellQuote } = require('../utils/security');

const VPS_HOST = process.env.VPS_SSH_HOST || '147.93.70.206';
const VPS_PORT = parseInt(process.env.VPS_SSH_PORT || '22', 10);
const VPS_USER = process.env.VPS_SSH_USER || 'root';
const VPS_PASS = process.env.VPS_SSH_PASS || null;
const VPS_KEY_PATH = process.env.VPS_SSH_KEY || null;

const USERS_FILE = process.env.OVPN_USERS_FILE || '/etc/openvpn/users.txt';
const CCD_DIR = process.env.OVPN_CCD_DIR || '/etc/openvpn/ccd';
const SERVER_CONF = process.env.OVPN_SERVER_CONF || '/etc/openvpn/server/server.conf';

function ipToInt(ip) {
  const parts = String(ip || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) return null;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function intToIp(intValue) {
  const n = Number(intValue) >>> 0;
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}

function prefixToMask(prefix) {
  const p = Number(prefix);
  if (!Number.isInteger(p) || p < 0 || p > 32) throw new Error(`Prefixo CIDR invalido: ${prefix}`);
  let mask = 0;
  for (let i = 0; i < p; i += 1) mask = (mask | (1 << (31 - i))) >>> 0;
  return intToIp(mask);
}

function maskToPrefix(mask) {
  const value = ipToInt(mask);
  if (value === null) throw new Error(`Mascara invalida: ${mask}`);
  let bits = 0;
  let sawZero = false;
  for (let i = 31; i >= 0; i -= 1) {
    const bit = (value >>> i) & 1;
    if (bit === 1) {
      if (sawZero) throw new Error(`Mascara nao contigua: ${mask}`);
      bits += 1;
    } else {
      sawZero = true;
    }
  }
  return bits;
}

function parseNetworkCidr(rawSubnet, rawMask) {
  const raw = String(rawSubnet || '').trim();
  if (raw.includes('/')) {
    const [ip, prefixText] = raw.split('/');
    const prefix = Number(prefixText);
    const ipInt = ipToInt(ip);
    if (ipInt === null || !Number.isInteger(prefix) || prefix < 8 || prefix > 30) {
      throw new Error(`VPN_SUBNET invalido: ${raw}`);
    }
    const maskInt = prefix === 0 ? 0 : ((~0 << (32 - prefix)) >>> 0);
    const networkInt = (ipInt & maskInt) >>> 0;
    const broadcastInt = (networkInt | (~maskInt >>> 0)) >>> 0;
    return {
      cidr: `${intToIp(networkInt)}/${prefix}`,
      networkIp: intToIp(networkInt),
      networkInt,
      broadcastInt,
      prefix,
      mask: prefixToMask(prefix),
    };
  }

  const subnetIp = raw || '10.99.0.0';
  const ipInt = ipToInt(subnetIp);
  if (ipInt === null) throw new Error(`VPN_SUBNET invalido: ${subnetIp}`);
  const prefix = maskToPrefix(rawMask || '255.255.255.0');
  const maskInt = prefix === 0 ? 0 : ((~0 << (32 - prefix)) >>> 0);
  const networkInt = (ipInt & maskInt) >>> 0;
  const broadcastInt = (networkInt | (~maskInt >>> 0)) >>> 0;
  return {
    cidr: `${intToIp(networkInt)}/${prefix}`,
    networkIp: intToIp(networkInt),
    networkInt,
    broadcastInt,
    prefix,
    mask: prefixToMask(prefix),
  };
}

const NETWORK = parseNetworkCidr(
  process.env.VPN_SUBNET_CIDR || process.env.VPN_SUBNET,
  process.env.VPN_SUBNET_MASK || '255.255.255.0'
);
const SUBNET_MASK = process.env.VPN_SUBNET_MASK || NETWORK.mask;
const SERVER_VPN_IP = process.env.VPN_SERVER_VPN_IP || intToIp((NETWORK.networkInt + 1) >>> 0);
const SERVER_VPN_IP_INT = ipToInt(SERVER_VPN_IP);

function parseBound(value, fallbackInt) {
  if (value === undefined || value === null || String(value).trim() === '') return fallbackInt;
  const raw = String(value).trim();
  if (raw.includes('.')) {
    const intValue = ipToInt(raw);
    return intValue === null ? fallbackInt : intValue;
  }
  const asNumber = Number(raw);
  if (!Number.isInteger(asNumber)) return fallbackInt;
  return (NETWORK.networkInt + asNumber) >>> 0;
}

const defaultStartInt = (NETWORK.networkInt + 10) >>> 0;
const defaultEndInt = (NETWORK.broadcastInt - 1) >>> 0;
const IP_START_INT = parseBound(process.env.VPN_IP_START, defaultStartInt);
const IP_END_INT = parseBound(process.env.VPN_IP_END, defaultEndInt);

function sshConnect() {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    const cfg = { host: VPS_HOST, port: VPS_PORT, username: VPS_USER, readyTimeout: 15000 };
    if (VPS_KEY_PATH && fs.existsSync(VPS_KEY_PATH)) {
      cfg.privateKey = fs.readFileSync(VPS_KEY_PATH);
    } else if (VPS_PASS) {
      cfg.password = VPS_PASS;
    } else {
      return reject(new Error('Configure VPS_SSH_PASS ou VPS_SSH_KEY no .env'));
    }
    conn.on('ready', () => resolve(conn));
    conn.on('error', reject);
    conn.connect(cfg);
  });
}

function sshExec(conn, cmd) {
  return new Promise((resolve, reject) => {
    conn.exec(cmd, (err, stream) => {
      if (err) return reject(err);
      let out = '';
      let errOut = '';
      stream.on('data', d => { out += d.toString(); });
      stream.stderr.on('data', d => { errOut += d.toString(); });
      stream.on('close', code => resolve({ code, stdout: out.trim(), stderr: errOut.trim() }));
    });
  });
}

async function getUsedIPs(conn) {
  const users = await readUsersMap(conn);
  const ips = [];
  for (const username of users.keys()) {
    const ccdPath = `${CCD_DIR}/${username}`;
    const r = await sshExec(conn, `awk '/ifconfig-push/{print $2; exit}' ${shellQuote(ccdPath)} 2>/dev/null || true`);
    const ip = (r.stdout || '').trim();
    if (ip) ips.push(ip);
  }
  return ips;
}

async function nextAvailableIP(conn) {
  const used = new Set(await getUsedIPs(conn));
  const rangeStart = Math.max(IP_START_INT, NETWORK.networkInt + 1);
  const rangeEnd = Math.min(IP_END_INT, NETWORK.broadcastInt - 1);

  for (let ipInt = rangeStart; ipInt <= rangeEnd; ipInt += 1) {
    if (ipInt === NETWORK.networkInt || ipInt === NETWORK.broadcastInt || ipInt === SERVER_VPN_IP_INT) continue;
    const ip = intToIp(ipInt);
    if (!used.has(ip)) return ip;
  }
  throw new Error(`Sem IPs disponiveis na subnet ${NETWORK.cidr}`);
}

async function writeUsersFile(conn, map) {
  const content = [...map.entries()].map(([u, p]) => `${u}:${p}`).join('\n') + '\n';
  const b64 = Buffer.from(content).toString('base64');
  await sshExec(conn, `echo ${shellQuote(b64)} | base64 -d > ${shellQuote(USERS_FILE)}`);
}

async function writeRemoteFile(conn, path, content) {
  const b64 = Buffer.from(content).toString('base64');
  await sshExec(conn, `echo ${shellQuote(b64)} | base64 -d > ${shellQuote(path)}`);
}

async function reloadOpenVPN(conn) {
  await sshExec(conn, 'systemctl reload openvpn-server@server 2>/dev/null || systemctl reload openvpn@server 2>/dev/null || true');
}

async function readUsersMap(conn) {
  const result = await sshExec(conn, `cat ${shellQuote(USERS_FILE)} 2>/dev/null || true`);
  const seen = new Map();
  for (const line of result.stdout.split('\n').map(l => l.trim()).filter(l => l.includes(':'))) {
    const idx = line.indexOf(':');
    seen.set(line.substring(0, idx), line.substring(idx + 1));
  }
  return seen;
}

async function createVpnUser(username, password) {
  const safeUsername = assertUsername(username);
  const safePassword = assertPassword(password, 'password');
  const conn = await sshConnect();
  try {
    const seen = await readUsersMap(conn);
    const ccdPath = `${CCD_DIR}/${safeUsername}`;
    const ccdCheck = await sshExec(conn, `cat ${shellQuote(ccdPath)} 2>/dev/null || true`);
    const ccdMatch = ccdCheck.stdout.match(/ifconfig-push\s+([\d.]+)/);
    let vpnIp = ccdMatch ? ccdMatch[1] : null;

    if (seen.has(safeUsername) && vpnIp) {
      if (seen.get(safeUsername) !== safePassword) {
        seen.set(safeUsername, safePassword);
        await writeUsersFile(conn, seen);
        await reloadOpenVPN(conn);
      }
      return { username: safeUsername, vpnIp, alreadyExisted: true, message: `Usuario ${safeUsername} ja existe com IP ${vpnIp}` };
    }

    if (!vpnIp) vpnIp = await nextAvailableIP(conn);

    seen.set(safeUsername, safePassword);
    await writeUsersFile(conn, seen);
    await sshExec(conn, `mkdir -p ${shellQuote(CCD_DIR)}`);
    await sshExec(conn, `echo ${shellQuote(`ifconfig-push ${vpnIp} ${SUBNET_MASK}`)} > ${shellQuote(ccdPath)}`);
    await reloadOpenVPN(conn);

    return { username: safeUsername, vpnIp, alreadyExisted: false, message: `Usuario ${safeUsername} criado com IP fixo ${vpnIp}` };
  } finally {
    conn.end();
  }
}

async function removeVpnUser(username) {
  const safeUsername = assertUsername(username);
  const conn = await sshConnect();
  try {
    await sshExec(conn, `sed -i '/^${safeUsername}:/d' ${shellQuote(USERS_FILE)} 2>/dev/null || true`);
    await sshExec(conn, `rm -f ${shellQuote(`${CCD_DIR}/${safeUsername}`)}`);
    await reloadOpenVPN(conn);
  } finally {
    conn.end();
  }
  return { message: `Usuario ${safeUsername} removido` };
}

async function getServerConfig() {
  const conn = await sshConnect();
  try {
    const seen = await readUsersMap(conn);
    const ccdMap = {};
    for (const username of seen.keys()) {
      const ccdPath = `${CCD_DIR}/${username}`;
      const ipRes = await sshExec(conn, `awk '/ifconfig-push/{print $2; exit}' ${shellQuote(ccdPath)} 2>/dev/null || true`);
      const ip = (ipRes.stdout || '').trim();
      if (ip) ccdMap[username] = ip;
    }
    const users = [...seen.keys()].map(user => ({ username: user, vpnIp: ccdMap[user] || null }));
    const usedIPs = new Set(Object.values(ccdMap));
    let nextIP = 'Esgotado';
    const rangeStart = Math.max(IP_START_INT, NETWORK.networkInt + 1);
    const rangeEnd = Math.min(IP_END_INT, NETWORK.broadcastInt - 1);
    for (let ipInt = rangeStart; ipInt <= rangeEnd; ipInt += 1) {
      if (ipInt === NETWORK.networkInt || ipInt === NETWORK.broadcastInt || ipInt === SERVER_VPN_IP_INT) continue;
      const ip = intToIp(ipInt);
      if (!usedIPs.has(ip)) {
        nextIP = ip;
        break;
      }
    }
    return {
      publicIP: VPS_HOST,
      port: process.env.VPN_SERVER_PORT || '1194',
      proto: process.env.VPN_SERVER_PROTO || 'tcp',
      subnet: NETWORK.cidr,
      subnetMask: SUBNET_MASK,
      serverVpnIP: SERVER_VPN_IP,
      usersFile: USERS_FILE,
      ccdDir: CCD_DIR,
      users,
      nextIP,
    };
  } finally {
    conn.end();
  }
}

function subnetMaskFromCidr(subnet = '') {
  const match = String(subnet).trim().match(/\/(\d{1,2})$/);
  if (!match) throw new Error(`CIDR nao suportado para rota VPN: ${subnet}`);
  return prefixToMask(Number(match[1]));
}

async function syncVpnClientRoutes({ username, vpnIp, mappings = [] }) {
  const safeUsername = assertUsername(username);
  const conn = await sshConnect();
  try {
    const ccdPath = `${CCD_DIR}/${safeUsername}`;
    const routeSubnets = [
      ...new Set(
        mappings.flatMap(mapping => [mapping.localSubnet, mapping.virtualSubnet]).filter(Boolean)
      ),
    ];

    const ccdLines = [
      `ifconfig-push ${vpnIp} ${SUBNET_MASK}`,
      ...routeSubnets.map(subnet => {
        const network = subnet.replace(/\/\d+$/, '');
        return `iroute ${network} ${subnetMaskFromCidr(subnet)}`;
      }),
    ];
    const nextCcd = ccdLines.join('\n') + '\n';

    await sshExec(conn, `mkdir -p ${shellQuote(CCD_DIR)}`);
    const currentCcd = await sshExec(conn, `cat ${shellQuote(ccdPath)} 2>/dev/null || true`);
    const ccdChanged = (currentCcd.stdout || '') !== nextCcd.trimEnd();
    await writeRemoteFile(conn, ccdPath, nextCcd);

    const confRes = await sshExec(conn, `cat ${shellQuote(SERVER_CONF)} 2>/dev/null || true`);
    let serverConf = confRes.stdout || '';
    const routeLines = routeSubnets.flatMap(subnet => {
      const network = subnet.replace(/\/\d+$/, '');
      const mask = subnetMaskFromCidr(subnet);
      return [
        `route ${network} ${mask}`,
        `push "route ${network} ${mask}"`,
      ];
    });

    let changed = false;
    for (const line of routeLines) {
      if (!serverConf.includes(line)) {
        serverConf += `${serverConf.endsWith('\n') || !serverConf ? '' : '\n'}${line}\n`;
        changed = true;
      }
    }

    if (changed) {
      await sshExec(conn, `cp ${shellQuote(SERVER_CONF)} ${shellQuote(`${SERVER_CONF}.bak-mkt-auto-${Date.now()}`)}`);
      await writeRemoteFile(conn, SERVER_CONF, serverConf);
    }

    await reloadOpenVPN(conn);
    return { username: safeUsername, routes: routeSubnets, changed: changed || ccdChanged, ccdChanged, serverChanged: changed };
  } finally {
    conn.end();
  }
}

async function migrateServerSubnetConfig() {
  const conn = await sshConnect();
  try {
    const confRes = await sshExec(conn, `cat ${shellQuote(SERVER_CONF)} 2>/dev/null || true`);
    if (!confRes.stdout) {
      throw new Error(`Arquivo do OpenVPN nao encontrado ou vazio: ${SERVER_CONF}`);
    }

    const expectedServerLine = `server ${NETWORK.networkIp} ${NETWORK.mask}`;
    const expectedTopologyLine = 'topology subnet';
    const originalLines = confRes.stdout.split(/\r?\n/);
    const nextLines = [];
    let replacedServer = false;
    let replacedTopology = false;

    for (const line of originalLines) {
      if (/^\s*server\s+/.test(line)) {
        if (!replacedServer) {
          nextLines.push(expectedServerLine);
          replacedServer = true;
        }
        continue;
      }
      if (/^\s*topology\s+/.test(line)) {
        if (!replacedTopology) {
          nextLines.push(expectedTopologyLine);
          replacedTopology = true;
        }
        continue;
      }
      nextLines.push(line);
    }

    if (!replacedServer) nextLines.push(expectedServerLine);
    if (!replacedTopology) nextLines.push(expectedTopologyLine);

    const nextConf = `${nextLines.join('\n').replace(/\n+$/, '')}\n`;
    const changed = nextConf !== `${confRes.stdout.replace(/\r\n/g, '\n').replace(/\n+$/, '')}\n`;

    let backupPath = null;
    if (changed) {
      backupPath = `${SERVER_CONF}.bak-mkt-scale-${Date.now()}`;
      await sshExec(conn, `cp ${shellQuote(SERVER_CONF)} ${shellQuote(backupPath)}`);
      await writeRemoteFile(conn, SERVER_CONF, nextConf);
    }

    const users = await readUsersMap(conn);
    const ccdUsersUpdated = [];
    for (const username of users.keys()) {
      const ccdPath = `${CCD_DIR}/${username}`;
      const ccdRes = await sshExec(conn, `cat ${shellQuote(ccdPath)} 2>/dev/null || true`);
      if (!ccdRes.stdout) continue;
      const nextCcd = `${ccdRes.stdout.replace(
        /^ifconfig-push\s+([\d.]+)(?:\s+[\d.]+)?/m,
        `ifconfig-push $1 ${SUBNET_MASK}`
      ).replace(/\n+$/, '')}\n`;
      const currentCcd = `${ccdRes.stdout.replace(/\r\n/g, '\n').replace(/\n+$/, '')}\n`;
      if (nextCcd !== currentCcd) {
        await writeRemoteFile(conn, ccdPath, nextCcd);
        ccdUsersUpdated.push(username);
      }
    }

    await sshExec(conn, 'systemctl restart openvpn-server@server 2>/dev/null || systemctl restart openvpn@server 2>/dev/null || true');
    const status = await sshExec(conn, 'systemctl is-active openvpn-server@server 2>/dev/null || systemctl is-active openvpn@server 2>/dev/null || true');

    return {
      changed,
      backupPath,
      ccdUsersUpdated,
      serverConf: SERVER_CONF,
      expectedServerLine,
      expectedTopologyLine,
      openvpnStatus: status.stdout || 'unknown',
    };
  } finally {
    conn.end();
  }
}

module.exports = {
  createVpnUser,
  removeVpnUser,
  getServerConfig,
  syncVpnClientRoutes,
  migrateServerSubnetConfig,
};
