const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { createVpnUser, removeVpnUser, getServerConfig } = require('../services/vpsProvision');
const { assertPassword, assertUsername } = require('../utils/security');

const router = express.Router();
const Q = () => global.__Q;

router.get('/config', requireAuth, async (req, res) => {
  try {
    res.json({ success: true, data: await getServerConfig() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/provision-new', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const username = assertUsername(req.body?.username);
    const password = assertPassword(req.body?.password, 'password');
    res.json({ success: true, data: await createVpnUser(username, password) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/provision/:deviceId', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    const result = await createVpnUser(device.ovpn_user, device.ovpn_pass);
    Q().updateDevice.run({ ...device, ip: result.vpnIp, vpn_ip: result.vpnIp });
    Q().insertEvent.run(device.id, req.user.tenant_id, 'vpn_provisioned', `${device.ovpn_user} → ${result.vpnIp}`, 'success');
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/user/:username', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    await removeVpnUser(assertUsername(req.params.username));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
