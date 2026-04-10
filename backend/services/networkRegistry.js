function upsertDiscoveredDevices(device, tenantId, found = [], source = 'scan') {
  const Q = global.__Q;
  if (!Q) throw new Error('DB não inicializado');

  const existing = new Map(
    (Q.getNetworkDevices?.all(device.id) || [])
      .filter(row => row.mac)
      .map(row => [String(row.mac).toLowerCase(), row])
  );

  let created = 0;
  let updated = 0;
  let ipChanges = 0;

  for (const d of found) {
    const mac = String(d.mac || '').toLowerCase();
    if (!mac) continue;

    const prev = existing.get(mac);
    const previousIp = prev?.ip || '';
    const nextIp = d.ip || '';

    Q.upsertNetworkDevice.run({
      tenant_id: tenantId,
      device_id: device.id,
      mac,
      ip: nextIp,
      hostname: d.hostname || '',
      vendor: d.vendor || '',
      interface: d.interface || '',
      device_type: d.device_type || prev?.device_type || 'unknown',
      comment: prev?.comment || '',
    });

    if (!prev) {
      created += 1;
      continue;
    }

    updated += 1;
    if (previousIp && nextIp && previousIp !== nextIp) {
      ipChanges += 1;
      Q.insertEvent.run(
        device.id,
        tenantId,
        'network_ip_changed',
        `${prev.display_name || prev.comment || prev.hostname || mac} mudou de IP: ${previousIp} -> ${nextIp} (${source})`,
        prev.is_tracked ? 'warning' : 'info'
      );
    }
  }

  return { created, updated, ipChanges, total: found.length };
}

module.exports = { upsertDiscoveredDevices };
