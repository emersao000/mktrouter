const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const { discoverNetworkDevices } = require('../services/networkDiscovery');
const { upsertDiscoveredDevices } = require('../services/networkRegistry');
const { syncVirtualAccessRules } = require('../services/virtualAccessRules');
const { resolveAccessIp } = require('../services/accessIpResolver');

const Q = () => global.__Q;

router.post('/:deviceId/scan', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Dispositivo nao encontrado' });
    if (device.status !== 'online') {
      return res.status(400).json({ success: false, error: 'Dispositivo offline. Aguarde conectar.' });
    }

    await syncVirtualAccessRules(device).catch(() => null);
    const found = await discoverNetworkDevices(device);
    const sync = upsertDiscoveredDevices(device, req.user.tenant_id, found, 'manual');

    Q().insertEvent.run(
      device.id,
      req.user.tenant_id,
      'network_scan',
      `Scan encontrou ${found.length} dispositivos na rede (${sync.created} novos, ${sync.ipChanges} IPs alterados)`,
      'info'
    );

    res.json({ success: true, data: { count: found.length, devices: found, sync } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:deviceId', requireAuth, (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Dispositivo nao encontrado' });

    const staleMinutes = parseInt(process.env.NETWORK_DEVICE_STALE_MINUTES || '10', 10);
    const netDevices = Q().getNetworkDevices.all(req.params.deviceId).map((d) => ({
      ...d,
      is_present: !!d.last_seen && ((Date.now() - new Date(d.last_seen).getTime()) <= (staleMinutes * 60 * 1000)),
      is_online: d.is_tracked
        ? d.ping_status === 'online'
        : (!!d.last_seen && ((Date.now() - new Date(d.last_seen).getTime()) <= (staleMinutes * 60 * 1000))),
    }));
    res.json({ success: true, data: netDevices });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:deviceId/resolve/:targetIp', requireAuth, async (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Dispositivo nao encontrado' });

    const targetIp = String(req.params.targetIp || '').trim();
    const port = Number(req.query?.port || 80);
    if (!targetIp) return res.status(400).json({ success: false, error: 'targetIp obrigatorio' });
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({ success: false, error: 'porta invalida' });
    }

    await syncVirtualAccessRules(device).catch(() => null);
    const accessIp = await resolveAccessIp(device, targetIp, port);
    res.json({ success: true, data: { accessIp, targetIp, port } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/:deviceId/:netDevId', requireAuth, requireRole('admin', 'superadmin'), (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Dispositivo nao encontrado' });

    const { device_type, comment, display_name, is_tracked } = req.body;
    Q().updateNetDevType.run({
      id: req.params.netDevId,
      tenant_id: req.user.tenant_id,
      device_type: device_type || 'unknown',
      comment: comment || display_name || '',
      display_name: display_name || '',
      is_tracked: is_tracked ? 1 : 0,
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/:deviceId', requireAuth, requireRole('admin', 'superadmin'), (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Dispositivo nao encontrado' });
    Q().deleteNetworkDevices.run(req.params.deviceId);
    Q().deleteMappingsByDevice?.run?.(req.params.deviceId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;

