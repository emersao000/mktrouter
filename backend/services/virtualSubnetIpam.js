const POOL_SECOND_OCTET_START = parseInt(process.env.VIRTUAL_POOL_SECOND_START || '64', 10);
const POOL_SECOND_OCTET_END = parseInt(process.env.VIRTUAL_POOL_SECOND_END || '127', 10);
const POOL_THIRD_OCTET_START = parseInt(process.env.VIRTUAL_POOL_THIRD_START || '0', 10);
const POOL_THIRD_OCTET_END = parseInt(process.env.VIRTUAL_POOL_THIRD_END || '255', 10);

function Q() {
  return global.__Q;
}

function parseLocalSubnet(localSubnet) {
  const subnet = String(localSubnet || '').trim();
  const match10 = subnet.match(/^10\.0\.(\d{1,3})\.0\/24$/);
  if (match10) return { family: '10', segment: Number(match10[1]) };

  const match192 = subnet.match(/^192\.168\.(\d{1,3})\.0\/24$/);
  if (match192) return { family: '192', segment: Number(match192[1]) };

  return null;
}

function buildVirtualSubnet(poolBaseSecond, localSubnet) {
  const parsed = parseLocalSubnet(localSubnet);
  if (!parsed) return null;
  const secondOctet = parsed.family === '10' ? poolBaseSecond : (poolBaseSecond + 1);
  return `100.${secondOctet}.${parsed.segment}.0/24`;
}

function ensureTenantPool(tenantId) {
  const existing = Q().getTenantPool.get(tenantId);
  if (existing) return existing.pool_base_second;

  const used = new Set();
  for (const row of (Q().getUsedPoolBases.all() || [])) {
    const base = Number(row.pool_base_second);
    if (!Number.isInteger(base)) continue;
    used.add(base);
    used.add(base + 1);
  }
  for (let second = POOL_SECOND_OCTET_START; second <= (POOL_SECOND_OCTET_END - 1); second += 1) {
    if (used.has(second) || used.has(second + 1)) continue;
    Q().insertTenantPool.run({ tenant_id: tenantId, pool_base_second: second });
    return second;
  }

  throw new Error('Faixa virtual esgotada para novos tenants');
}

function ensureDeviceMappings(device, localSubnets = []) {
  if (!device?.tenant_id || !device?.id) {
    throw new Error('Dispositivo sem tenant_id/device_id para alocar sub-redes virtuais');
  }

  const poolBaseSecond = ensureTenantPool(device.tenant_id);
  const uniqueLocalSubnets = [...new Set(localSubnets.filter(Boolean).map(String))];
  const existing = Q().getMappingsByDevice.all(device.id) || [];
  const existingByLocal = new Map(existing.map(row => [row.local_subnet, row]));
  const usedVirtualSubnets = new Set(
    (Q().getAllMappings.all() || [])
      .filter(row => row.device_id !== device.id)
      .map(row => row.virtual_subnet)
      .filter(Boolean)
  );

  const reserveVirtualSubnet = (subnet) => {
    if (subnet) usedVirtualSubnets.add(subnet);
    return subnet;
  };

  const allocateVirtualSubnet = (localSubnet) => {
    const legacyCandidate = buildVirtualSubnet(poolBaseSecond, localSubnet);
    if (legacyCandidate && !usedVirtualSubnets.has(legacyCandidate)) {
      return reserveVirtualSubnet(legacyCandidate);
    }

    for (let second = POOL_SECOND_OCTET_START; second <= POOL_SECOND_OCTET_END; second += 1) {
      for (let third = POOL_THIRD_OCTET_START; third <= POOL_THIRD_OCTET_END; third += 1) {
        const candidate = `100.${second}.${third}.0/24`;
        if (usedVirtualSubnets.has(candidate)) continue;
        return reserveVirtualSubnet(candidate);
      }
    }

    throw new Error('Faixa virtual esgotada para novos mapeamentos');
  };

  for (const localSubnet of uniqueLocalSubnets) {
    if (!parseLocalSubnet(localSubnet)) continue;

    const row = existingByLocal.get(localSubnet);
    if (row) {
      reserveVirtualSubnet(row.virtual_subnet);
      continue;
    }

    const virtualSubnet = allocateVirtualSubnet(localSubnet);

    const collision = Q().getMappingByVirtualSubnet.get(virtualSubnet);
    if (collision && collision.device_id !== device.id) {
      throw new Error(`Conflito de subnet virtual detectado: ${virtualSubnet}`);
    }

    Q().upsertDeviceNetworkMapping.run({
      tenant_id: device.tenant_id,
      device_id: device.id,
      local_subnet: localSubnet,
      virtual_subnet: virtualSubnet,
      interface: row?.interface || '',
    });
  }

  const keepSet = new Set(uniqueLocalSubnets);
  for (const row of existing) {
    if (!keepSet.has(row.local_subnet)) Q().deleteMappingById.run(row.id);
  }

  return Q().getMappingsByDevice.all(device.id) || [];
}

function resolveVirtualIpByLocalIp(device, localIp) {
  const ip = String(localIp || '').trim();
  if (!ip) return null;

  const m10 = ip.match(/^10\.0\.(\d{1,3})\.(\d{1,3})$/);
  if (m10) {
    const subnet = `10.0.${Number(m10[1])}.0/24`;
    const map = Q().getMappingByLocalSubnet.get(device.id, subnet);
    if (!map) return null;
    const vm = map.virtual_subnet.match(/^(\d+\.\d+\.\d+)\.0\/24$/);
    return vm ? `${vm[1]}.${Number(m10[2])}` : null;
  }

  const m192 = ip.match(/^192\.168\.(\d{1,3})\.(\d{1,3})$/);
  if (m192) {
    const subnet = `192.168.${Number(m192[1])}.0/24`;
    const map = Q().getMappingByLocalSubnet.get(device.id, subnet);
    if (!map) return null;
    const vm = map.virtual_subnet.match(/^(\d+\.\d+\.\d+)\.0\/24$/);
    return vm ? `${vm[1]}.${Number(m192[2])}` : null;
  }

  return null;
}

module.exports = {
  buildVirtualSubnet,
  ensureTenantPool,
  ensureDeviceMappings,
  resolveVirtualIpByLocalIp,
};
