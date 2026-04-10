const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { generateScript } = require('../services/scriptGenerator');

const router = express.Router();
const Q = () => global.__Q;

router.post('/generate/:deviceId', requireAuth, requireRole('admin', 'superadmin'), (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    if (!device.vpn_ip) return res.status(400).json({ success: false, error: 'IP VPN não alocado' });

    const script = generateScript(device);
    Q().saveScript.run(device.id, script, '4.0');
    Q().updateScriptFlag.run({ id: device.id, generated: 1, applied: device.script_applied });
    Q().insertEvent.run(device.id, req.user.tenant_id, 'script_generated', `Script gerado para ${device.name}`, 'info');
    res.json({ success: true, data: { script, deviceName: device.name } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:deviceId/latest', requireAuth, (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    const script = Q().getLatestScript.get(req.params.deviceId);
    if (!script) return res.status(404).json({ success: false, error: 'Nenhum script gerado' });
    res.json({ success: true, data: script });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/mark-applied', requireAuth, requireRole('admin', 'superadmin'), (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    Q().updateScriptFlag.run({ id: req.params.deviceId, generated: device.script_generated, applied: 1 });
    Q().insertEvent.run(req.params.deviceId, req.user.tenant_id, 'script_applied', `Script aplicado em ${device.name}`, 'success');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/config/vpn', requireAuth, (req, res) => {
  res.json({
    success: true,
    data: {
      vpnServerPublicIP: process.env.VPN_SERVER_PUBLIC_IP || '',
      vpnServerPort: process.env.VPN_SERVER_PORT || '1194',
      vpnServerProto: process.env.VPN_SERVER_PROTO || 'tcp',
    },
  });
});

module.exports = router;
