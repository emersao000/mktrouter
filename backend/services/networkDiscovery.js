// services/networkDiscovery.js
// Descobre dispositivos conectados ao MikroTik via SSH (ARP, DHCP, Neighbors)
const { execCommands } = require('./mikrotikSSH');

// OUI lookup simplificado (primeiros 3 bytes do MAC → fabricante)
const OUI_MAP = {
  '00:50:56': 'VMware',      '00:0c:29': 'VMware',
  'b8:27:eb': 'Raspberry Pi','dc:a6:32': 'Raspberry Pi',
  '00:1a:2b': 'Cisco',       '00:1c:57': 'Cisco',       'f8:7b:20': 'Cisco',
  'c8:69:cd': 'Ubiquiti',    'fc:ec:da': 'Ubiquiti',     '80:2a:a8': 'Ubiquiti',
  '24:a4:3c': 'MikroTik',    '6c:3b:6b': 'MikroTik',    '74:4d:28': 'MikroTik',
  'd4:ca:6d': 'MikroTik',    '4c:5e:0c': 'MikroTik',    '2c:c8:1b': 'MikroTik',
  '00:15:5d': 'Microsoft',   '00:03:ff': 'Microsoft',
  '00:1b:21': 'Intel',       '8c:8d:28': 'Intel',
  '00:e0:4c': 'Realtek',
  'ac:de:48': 'Apple',       'a4:5e:60': 'Apple',
  '00:26:bb': 'Apple',       'f0:18:98': 'Apple',
  'c8:bc:c8': 'Samsung',     '50:01:bb': 'Samsung',
  '00:1d:7e': 'Cisco-Linksys','00:18:01': 'Cisco-Linksys',
  'e4:8d:8c': 'TP-Link',     '14:cc:20': 'TP-Link',      '50:3e:aa': 'TP-Link',
  '90:9a:4a': 'D-Link',      '14:d6:4d': 'D-Link',
  '00:09:0f': 'Fortinet',
  '00:10:db': 'Juniper',
  'a8:9d:21': 'Hikvision',   '44:19:b6': 'Hikvision',    'c0:56:e3': 'Hikvision',
  'e4:24:6c': 'Dahua',       'bc:ad:ab': 'Dahua',
  '00:60:e0': 'Intelbras',   '5c:cf:7f': 'Intelbras',    'e8:94:f6': 'Intelbras',
};

function getMacVendor(mac = '') {
  const prefix = mac.toLowerCase().substring(0, 8);
  return OUI_MAP[prefix] || 'Desconhecido';
}

function guessDeviceType(hostname = '', vendor = '', ip = '') {
  const h = (hostname || '').toLowerCase();
  const v = (vendor  || '').toLowerCase();

  if (h.includes('sw') || h.includes('switch') || v.includes('cisco') || v.includes('juniper') || v.includes('d-link'))
    return 'switch';
  if (h.includes('dvr') || h.includes('nvr'))
    return 'dvr';
  if (h.includes('tablet') || h.includes('ipad') || h.includes('tab'))
    return 'tablet';
  if (h.includes('recepcao') || h.includes('recepção') || h.includes('reception') || h.includes('frontdesk'))
    return 'reception_pc';
  if (h.includes('antena') || h.includes('wireless') || h.includes('wifi') || h.includes('radio') || h.includes('airmax') ||
      v.includes('ubiquiti') || v.includes('tp-link') || (v.includes('intelbras') && h.includes('ap')))
    return 'wifi_antenna';
  if (h.includes('ap') || h.includes('access'))
    return 'ap';
  if (h.includes('cam') || h.includes('nvr') || h.includes('dvr') || v.includes('hikvision') || v.includes('dahua'))
    return 'camera';
  if (h.includes('print') || h.includes('hp') || h.includes('brother') || h.includes('epson'))
    return 'printer';
  if (h.includes('catr') || h.includes('control') || h.includes('acesso') || h.includes('toten'))
    return 'catraca';
  if (h.includes('phone') || h.includes('iphone') || h.includes('android') || v.includes('samsung') && !h.includes('pc'))
    return 'phone';
  if (v.includes('mikrotik'))
    return 'router';
  if (v.includes('vmware') || v.includes('microsoft') || v.includes('intel') || v.includes('realtek'))
    return 'pc';
  return 'unknown';
}

function parseRouterOSTable(raw = '') {
  // Converte output de /x print detail em array de objetos
  const rows = [];
  let current = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Nova linha numerada: " 0 FLAG key=val key=val"
    if (/^\d+\s/.test(trimmed)) {
      if (Object.keys(current).length) rows.push(current);
      current = {};
      // Remove índice e flags
      const cleaned = trimmed.replace(/^\d+\s+[DAXI ]*/, '');
      for (const [, k, v] of cleaned.matchAll(/(\S+?)=("([^"]*?)"|(\S+))/g))
        current[k] = v.replace(/"/g, '');
    } else {
      // Continuação
      for (const [, k, v] of trimmed.matchAll(/(\S+?)=("([^"]*?)"|(\S+))/g))
        current[k] = v.replace(/"/g, '');
    }
  }
  if (Object.keys(current).length) rows.push(current);
  return rows;
}

function normalizeMac(mac = '') {
  return String(mac || '').trim().toLowerCase();
}

function buildTrackedMacSnapshot(results = [], trackedMacs = []) {
  const wanted = new Set((trackedMacs || []).map(normalizeMac).filter(Boolean));
  const snapshots = new Map();

  const ensure = (mac) => {
    const normalized = normalizeMac(mac);
    if (!normalized || !wanted.has(normalized)) return null;
    if (!snapshots.has(normalized)) {
      snapshots.set(normalized, {
        mac: normalized,
        ip: '',
        hostname: '',
        vendor: getMacVendor(normalized),
        interface: '',
        device_type: 'unknown',
        present: false,
        presentInArp: false,
        presentInBridge: false,
        seenIn: [],
      });
    }
    return snapshots.get(normalized);
  };

  const arpRows = parseRouterOSTable(results[0]?.stdout || '');
  for (const row of arpRows) {
    const item = ensure(row['mac-address'] || row.mac);
    if (!item) continue;
    item.present = true;
    item.presentInArp = true;
    item.ip = row.address || row.ip || item.ip || '';
    item.interface = row.interface || item.interface || '';
    if (!item.seenIn.includes('arp')) item.seenIn.push('arp');
  }

  const leaseRows = parseRouterOSTable(results[1]?.stdout || '');
  for (const row of leaseRows) {
    const item = ensure(row['mac-address'] || row.mac);
    if (!item) continue;
    item.ip = row.address || item.ip || '';
    item.hostname = row['host-name'] || row.hostname || row.comment || item.hostname || '';
    if (!item.seenIn.includes('dhcp')) item.seenIn.push('dhcp');
  }

  const bridgeRows = parseRouterOSTable(results[2]?.stdout || '');
  for (const row of bridgeRows) {
    const item = ensure(row['mac-address'] || row.mac);
    if (!item) continue;
    item.present = true;
    item.presentInBridge = true;
    item.interface = row.interface || row['on-interface'] || item.interface || '';
    if (!item.seenIn.includes('bridge')) item.seenIn.push('bridge');
  }

  for (const item of snapshots.values()) {
    item.device_type = guessDeviceType(item.hostname, item.vendor, item.ip);
  }

  return snapshots;
}

async function discoverNetworkDevices(device) {
  const cmds = [
    // ARP table
    '/ip arp print detail',
    // DHCP leases
    '/ip dhcp-server lease print detail',
    // IP neighbors (LLDP/CDP - switches, APs)
    '/ip neighbor print detail',
    // Interfaces bridge hosts (switches em bridge)
    '/interface bridge host print detail',
  ];

  let results;
  try {
    results = await execCommands(device, cmds);
  } catch (err) {
    throw new Error(`SSH falhou: ${err.message}`);
  }

  const discovered = new Map(); // mac → device

  // ── ARP table
  const arpRows = parseRouterOSTable(results[0]?.stdout || '');
  for (const row of arpRows) {
    const mac = (row['mac-address'] || row.mac || '').toLowerCase();
    const ip  = row.address || row.ip || '';
    const iface = row.interface || '';
    if (!mac || mac === '00:00:00:00:00:00') continue;
    const vendor = getMacVendor(mac);
    if (!discovered.has(mac)) {
      discovered.set(mac, { mac, ip, hostname: '', vendor, interface: iface, sources: ['arp'] });
    } else {
      const d = discovered.get(mac);
      if (ip) d.ip = ip;
      if (!d.sources.includes('arp')) d.sources.push('arp');
    }
  }

  // ── DHCP leases (adiciona hostname)
  const leaseRows = parseRouterOSTable(results[1]?.stdout || '');
  for (const row of leaseRows) {
    const mac      = (row['mac-address'] || '').toLowerCase();
    const ip       = row.address || '';
    const hostname = row['host-name'] || row.hostname || row.comment || '';
    if (!mac) continue;
    if (discovered.has(mac)) {
      const d = discovered.get(mac);
      if (hostname) d.hostname = hostname;
      if (ip) d.ip = ip;
      d.sources.push('dhcp');
    } else {
      const vendor = getMacVendor(mac);
      discovered.set(mac, { mac, ip, hostname, vendor, interface: '', sources: ['dhcp'] });
    }
  }

  // ── IP Neighbors (LLDP/CDP — switches, APs gerenciáveis)
  const neighborRows = parseRouterOSTable(results[2]?.stdout || '');
  for (const row of neighborRows) {
    const mac      = (row['mac-address'] || row['interface-mac'] || '').toLowerCase();
    const ip       = row.address || row['ip-address'] || '';
    const hostname = row.identity || row.system || '';
    const iface    = row.interface || '';
    if (!mac) continue;
    const vendor = getMacVendor(mac);
    if (discovered.has(mac)) {
      const d = discovered.get(mac);
      if (hostname) d.hostname = hostname;
      if (ip) d.ip = ip;
      d.sources.push('lldp');
    } else {
      discovered.set(mac, { mac, ip, hostname, vendor, interface: iface, sources: ['lldp'] });
    }
  }

  // ── Bridge hosts
  const bridgeRows = parseRouterOSTable(results[3]?.stdout || '');
  for (const row of bridgeRows) {
    const mac   = (row['mac-address'] || '').toLowerCase();
    const iface = row.interface || row['on-interface'] || '';
    if (!mac) continue;
    if (discovered.has(mac)) {
      const d = discovered.get(mac);
      if (!d.interface && iface) d.interface = iface;
    }
  }

  // Monta resultado final
  const devices = [];
  for (const [mac, d] of discovered.entries()) {
    // Pula o próprio MikroTik
    if (d.ip === device.vpn_ip || d.ip === device.ip) continue;
    const deviceType = guessDeviceType(d.hostname, d.vendor, d.ip);
    devices.push({
      mac,
      ip:          d.ip,
      hostname:    d.hostname,
      vendor:      d.vendor,
      interface:   d.interface,
      device_type: deviceType,
      sources:     d.sources,
    });
  }

  return devices.sort((a, b) => {
    // Ordena por IP
    const ia = a.ip.split('.').map(Number);
    const ib = b.ip.split('.').map(Number);
    for (let i = 0; i < 4; i++) if (ia[i] !== ib[i]) return ia[i] - ib[i];
    return 0;
  });
}

async function resolveTrackedMac(device, mac) {
  const normalizedMac = normalizeMac(mac);
  if (!normalizedMac) return null;

  const cmds = [
    '/ip arp print detail',
    '/ip dhcp-server lease print detail',
    '/interface bridge host print detail',
  ];

  const results = await execCommands(device, cmds);
  return buildTrackedMacSnapshot(results, [normalizedMac]).get(normalizedMac) || null;
}

async function resolveTrackedMacs(device, macs = []) {
  const trackedMacs = (macs || []).map(normalizeMac).filter(Boolean);
  if (trackedMacs.length === 0) return new Map();

  const cmds = [
    '/ip arp print detail',
    '/ip dhcp-server lease print detail',
    '/interface bridge host print detail',
  ];

  const results = await execCommands(device, cmds);
  return buildTrackedMacSnapshot(results, trackedMacs);
}

module.exports = { discoverNetworkDevices, getMacVendor, guessDeviceType, parseRouterOSTable, resolveTrackedMac, resolveTrackedMacs };
