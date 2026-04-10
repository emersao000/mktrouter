const { execCommands, reconnectOvpnClient } = require('./mikrotikSSH');
const { parseRouterOSTable } = require('./networkDiscovery');
const { clearAccessIpCache } = require('./accessIpResolver');
const { syncVpnClientRoutes } = require('./vpsProvision');
const { ensureDeviceMappings } = require('./virtualSubnetIpam');

const CACHE_TTL_MS = parseInt(process.env.VIRTUAL_ACCESS_RULES_CACHE_TTL_MS || '300000', 10);
const VPN_SUBNET = process.env.VPN_SUBNET || '10.99.0.0/24';
const syncCache = new Map();

function cacheKey(device) {
  return String(device?.id || device?.vpn_ip || device?.ip || '');
}

function isLanInterface(name = '') {
  const value = String(name || '').toLowerCase();
  if (!value) return true;
  return !(
    value.includes('ovpn') ||
    value.includes('pptp') ||
    value.includes('l2tp') ||
    value.includes('wg') ||
    value.includes('wireguard') ||
    value.includes('pppoe-out') ||
    value.includes('sstp')
  );
}

function detectLanSubnets(addressRows = []) {
  const seen = new Set();
  const subnets = [];

  for (const row of addressRows) {
    const address = String(row.address || '').trim();
    const iface = String(row.interface || row['actual-interface'] || '').trim();
    if (!address || !isLanInterface(iface)) continue;

    const match10 = address.match(/^10\.0\.(\d{1,3})\.\d{1,3}\/24$/);
    if (match10) {
      const subnet = `10.0.${Number(match10[1])}.0/24`;
      if (!seen.has(subnet)) {
        seen.add(subnet);
        subnets.push({ localSubnet: subnet, interface: iface });
      }
      continue;
    }

    const match192 = address.match(/^192\.168\.(\d{1,3})\.\d{1,3}\/24$/);
    if (match192) {
      const subnet = `192.168.${Number(match192[1])}.0/24`;
      if (!seen.has(subnet)) {
        seen.add(subnet);
        subnets.push({ localSubnet: subnet, interface: iface });
      }
    }
  }

  return subnets;
}

function buildSyncCommands(mappings = []) {
  const commands = [
    '/ip firewall nat remove [find comment~"^mkt-mgr-vmap-"]',
    '/ip firewall nat remove [find comment~"^mkt-mgr-vpn-to-lan-"]',
    '/ip firewall filter remove [find comment="mkt-mgr-forward-vpn"]',
    `/ip firewall filter add chain=forward src-address=${VPN_SUBNET} action=accept comment="mkt-mgr-forward-vpn"`,
    ':do { /ip firewall filter move [find comment="mkt-mgr-forward-vpn"] destination=0 } on-error={ }',
  ];

  for (const mapping of mappings) {
    commands.push(
      `/ip firewall nat add chain=dstnat dst-address=${mapping.virtualSubnet} action=netmap to-addresses=${mapping.localSubnet} comment="mkt-mgr-vmap-${mapping.localSubnet}"`,
      `/ip firewall nat add chain=srcnat src-address=${VPN_SUBNET} dst-address=${mapping.localSubnet} action=masquerade comment="mkt-mgr-vpn-to-lan-${mapping.localSubnet}"`
    );
  }

  return commands;
}

async function syncVirtualAccessRules(device, { force = false } = {}) {
  const key = cacheKey(device);
  if (!key) throw new Error('Dispositivo sem identificador para sincronizar acesso virtual');

  const cached = syncCache.get(key);
  if (!force && cached && cached.expiresAt > Date.now()) return cached.value;

  if (!device?.vpn_ip) throw new Error('vpn_ip do MikroTik invalido para acesso virtual');

  const results = await execCommands(device, ['/ip address print detail']);
  const addressRows = parseRouterOSTable(results[0]?.stdout || '');
  const lanSubnets = detectLanSubnets(addressRows);
  const persistedMappings = ensureDeviceMappings(device, lanSubnets.map(item => item.localSubnet));
  const mappings = persistedMappings.map((mapping) => {
    const iface = lanSubnets.find(item => item.localSubnet === mapping.local_subnet)?.interface || mapping.interface || '';
    return {
      interface: iface,
      localSubnet: mapping.local_subnet,
      virtualSubnet: mapping.virtual_subnet,
    };
  });

  if (mappings.length === 0) {
    const value = { mappings: [], syncedAt: new Date().toISOString() };
    syncCache.set(key, { value, expiresAt: Date.now() + 60000 });
    return value;
  }

  await execCommands(device, buildSyncCommands(mappings), 30000);
  let vpnRouteSync = null;
  if (device?.ovpn_user && device?.vpn_ip) {
    vpnRouteSync = await syncVpnClientRoutes({ username: device.ovpn_user, vpnIp: device.vpn_ip, mappings });
    if (vpnRouteSync?.changed) {
      await reconnectOvpnClient(device).catch(() => null);
    }
  }
  clearAccessIpCache(device);

  const value = { mappings, syncedAt: new Date().toISOString(), vpnRouteSync };
  syncCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

module.exports = { syncVirtualAccessRules };
