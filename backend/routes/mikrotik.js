const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const {
  getDnsFilterStatus, applyDnsFilterProfile,
  getCategoryStatus, applyCategories,
  getCustomBlocks, addCustomBlock, removeCustomBlock,
  getFullFirewall, addFilterRule, removeFilterRule, toggleFilterRule,
  addNatRule, removeNatRule,
  addAddressListEntry, removeAddressListEntry,
  getWifiNetworks, getConnectedClients, createWifiNetwork, setWifiEnabled,
} = require('../services/mikrotikActions');

const Q = () => global.__Q;

function getDevice(req, res, requireOnline = false) {
  const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
  if (!device) {
    res.status(404).json({ success: false, error: 'Dispositivo nao encontrado' });
    return null;
  }
  if (requireOnline && device.status === 'offline') {
    res.status(503).json({ success: false, error: 'Dispositivo offline. Conecte via VPN primeiro.' });
    return null;
  }
  return device;
}

router.get('/:deviceId/content/dns-status', requireAuth, async (req, res) => {
  try {
    const device = getDevice(req, res);
    if (!device) return;
    const status = await getDnsFilterStatus(device);
    res.json({ success: true, data: status });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/content/dns-apply', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    const profileId = req.body?.profileId || null;
    const result = await applyDnsFilterProfile(device, profileId);
    Q().insertEvent.run(
      device.id,
      req.user.tenant_id,
      'content_dns',
      result.profile
        ? `Filtro DNS aplicado: ${result.profile.provider} (${result.profile.label})`
        : 'Filtro DNS desativado',
      'info'
    );
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:deviceId/content/status', requireAuth, async (req, res) => {
  try {
    const device = getDevice(req, res);
    if (!device) return;
    const status = await getCategoryStatus(device);
    res.json({ success: true, data: status });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/content/apply', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    const { categories } = req.body;
    await applyCategories(device, categories);
    const active = Object.entries(categories).filter(([, value]) => value).map(([key]) => key);
    Q().insertEvent.run(
      device.id,
      req.user.tenant_id,
      'firewall',
      `Filtros de conteudo atualizados: ${active.join(', ') || 'nenhum'}`,
      'info'
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:deviceId/content/custom', requireAuth, async (req, res) => {
  try {
    const device = getDevice(req, res);
    if (!device) return;
    const domains = await getCustomBlocks(device);
    res.json({ success: true, data: domains });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/content/custom', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    const { domain } = req.body;
    if (!domain) return res.status(400).json({ success: false, error: 'domain obrigatorio' });
    const result = await addCustomBlock(device, domain);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/:deviceId/content/custom', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    const { domain } = req.body;
    if (!domain) return res.status(400).json({ success: false, error: 'domain obrigatorio' });
    await removeCustomBlock(device, domain);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:deviceId/firewall', requireAuth, async (req, res) => {
  try {
    const device = getDevice(req, res);
    if (!device) return;
    const data = await getFullFirewall(device);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/firewall/filter', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    await addFilterRule(device, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/:deviceId/firewall/filter/:index', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    await removeFilterRule(device, parseInt(req.params.index, 10));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.patch('/:deviceId/firewall/filter/:index/toggle', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    await toggleFilterRule(device, parseInt(req.params.index, 10), req.body.disabled);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/firewall/nat', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    await addNatRule(device, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/:deviceId/firewall/nat/:index', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    await removeNatRule(device, parseInt(req.params.index, 10));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/firewall/address-list', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    await addAddressListEntry(device, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/:deviceId/firewall/address-list', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    await removeAddressListEntry(device, req.body);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:deviceId/wifi', requireAuth, async (req, res) => {
  try {
    const device = getDevice(req, res);
    if (!device) return;
    const data = await getWifiNetworks(device);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/wifi', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    const { ssid, password } = req.body;
    if (!ssid || !password) return res.status(400).json({ success: false, error: 'ssid e password obrigatorios' });
    if (password.length < 8) return res.status(400).json({ success: false, error: 'Senha minimo 8 caracteres' });
    const result = await createWifiNetwork(device, req.body);
    Q().insertEvent.run(device.id, req.user.tenant_id, 'wifi', `WiFi "${ssid}" configurado`, 'success');
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.patch('/:deviceId/wifi/:ifaceName/toggle', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = getDevice(req, res, true);
    if (!device) return;
    await setWifiEnabled(device, req.params.ifaceName, req.body.enabled);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:deviceId/clients', requireAuth, async (req, res) => {
  try {
    const device = getDevice(req, res);
    if (!device) return;
    const data = await getConnectedClients(device);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
