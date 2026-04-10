const express = require('express');
const { v4: uuid } = require('uuid');
const { requireAuth, requireRole } = require('../middleware/auth');
const { testConnection } = require('../services/mikrotikSSH');
const { pollNow } = require('../services/monitorService');
const { createVpnUser, removeVpnUser } = require('../services/vpsProvision');
const { syncVirtualAccessRules } = require('../services/virtualAccessRules');
const {
  assertIPv4,
  assertPassword,
  assertPort,
  assertSafeText,
  assertUsername,
  normalizeText,
} = require('../utils/security');

const router = express.Router();
const Q = () => global.__Q;

function sanitizeDevice(device) {
  if (!device) return device;
  return {
    ...device,
    ssh_pass: device.ssh_pass ? '***' : null,
    ovpn_pass: device.ovpn_pass ? '***' : null,
  };
}

function buildDevicePayload(body, current = {}) {
  const has = (key) => Object.prototype.hasOwnProperty.call(body || {}, key);
  const payload = {
    name: body.name ? normalizeText(body.name, 80) : current.name,
    unit: body.unit ? normalizeText(body.unit, 80) : current.unit,
    location: body.location !== undefined ? normalizeText(body.location, 120) : current.location,
    model: body.model !== undefined ? normalizeText(body.model, 80) : current.model,
    notes: body.notes !== undefined ? normalizeText(body.notes, 500) : current.notes,
    ssh_port: body.ssh_port !== undefined ? assertPort(body.ssh_port, 'ssh_port') : (current.ssh_port || 22),
    ovpn_user: body.ovpn_user ? assertUsername(body.ovpn_user, 'ovpn_user') : (current.ovpn_user || ''),
  };

  const currentSshUser = current.ssh_user || 'admin';
  payload.ssh_user = currentSshUser;
  if (has('ssh_user') && body.ssh_user) {
    const requestedSshUser = assertUsername(body.ssh_user, 'ssh_user');
    const hasNewSshPass = has('ssh_pass') && String(body.ssh_pass || '').trim() !== '';
    // Segurança: só troca usuário SSH quando também recebemos uma nova senha.
    payload.ssh_user = requestedSshUser !== currentSshUser && !hasNewSshPass
      ? currentSshUser
      : requestedSshUser;
  }

  if (body.ip !== undefined && body.ip !== '') payload.ip = assertIPv4(body.ip, 'ip');
  else payload.ip = current.ip || '';

  if (body.vpn_ip !== undefined && body.vpn_ip !== '') payload.vpn_ip = assertIPv4(body.vpn_ip, 'vpn_ip');
  else payload.vpn_ip = current.vpn_ip || payload.ip;

  if (body.ssh_pass !== undefined) payload.ssh_pass = body.ssh_pass ? assertPassword(body.ssh_pass, 'ssh_pass', 1, 128) : current.ssh_pass;
  else payload.ssh_pass = current.ssh_pass || '';

  if (body.ovpn_pass !== undefined) payload.ovpn_pass = body.ovpn_pass ? assertPassword(body.ovpn_pass, 'ovpn_pass') : current.ovpn_pass;
  else payload.ovpn_pass = current.ovpn_pass || '';

  return payload;
}

router.get('/', requireAuth, (req, res) => {
  try {
    const devices = Q().getAllDevices.all(req.user.tenant_id).map(sanitizeDevice);
    res.json({ success: true, data: devices });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:id', requireAuth, (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    res.json({ success: true, data: sanitizeDevice(device) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    if (!req.body?.name || !req.body?.unit) {
      return res.status(400).json({ success: false, error: 'name e unit são obrigatórios' });
    }

    const payload = buildDevicePayload(req.body);
    const existingName = Q().getDeviceByName.get(payload.name, req.user.tenant_id);
    if (existingName) {
      return res.status(409).json({ success: false, error: 'Ja existe um MikroTik com este nome neste tenant' });
    }
    const id = uuid();
    const finalIp = payload.vpn_ip || payload.ip;
    Q().insertDevice.run({
      id,
      tenant_id: req.user.tenant_id,
      ...payload,
      ip: finalIp,
      vpn_ip: finalIp,
    });
    Q().insertEvent.run(id, req.user.tenant_id, 'created', `Dispositivo ${payload.name} cadastrado`, 'info');
    res.status(201).json({ success: true, data: { id } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/:id', requireAuth, requireRole('admin', 'superadmin'), (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    const payload = buildDevicePayload(req.body, device);
    if (payload.name !== device.name) {
      const existingName = Q().getDeviceByName.get(payload.name, req.user.tenant_id);
      if (existingName && existingName.id !== device.id) {
        return res.status(409).json({ success: false, error: 'Ja existe um MikroTik com este nome neste tenant' });
      }
    }
    Q().updateDevice.run({
      id: req.params.id,
      tenant_id: req.user.tenant_id,
      ...payload,
    });
    setImmediate(() => {
      pollNow(req.params.id).catch(() => null);
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/:id', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    if (device.ovpn_user) {
      try { await removeVpnUser(device.ovpn_user); } catch (_) {}
    }
    Q().deleteDevice.run(req.params.id, req.user.tenant_id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:id/reprovision', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    const result = await createVpnUser(device.ovpn_user, device.ovpn_pass);
    Q().updateDevice.run({ ...device, ip: result.vpnIp, vpn_ip: result.vpnIp });
    res.json({ success: true, data: { vpn_ip: result.vpnIp } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:id/test', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    const result = await testConnection(device);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:id/poll', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    const result = await pollNow(req.params.id);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/:id/provision-access', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });

    const ownerUser = assertUsername(req.body?.owner_user, 'owner_user');
    const ownerPass = assertPassword(req.body?.owner_pass, 'owner_pass', 1, 128);
    const appUser = assertUsername(req.body?.app_user, 'app_user');
    const appPass = assertPassword(req.body?.app_pass, 'app_pass', 1, 128);

    const { execCommands } = require('../services/mikrotikSSH');
    const tempDevice = { ...device, ssh_user: ownerUser, ssh_pass: ownerPass };
    await execCommands(tempDevice, [
      `/user remove [find name="${appUser}" comment="mkt-controle"]`,
      `/user add name="${appUser}" password="${appPass.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" group=full comment="mkt-controle"`,
    ]);

    const managedDevice = { ...device, ssh_user: appUser, ssh_pass: appPass };
    Q().updateDevice.run(managedDevice);
    Q().insertEvent.run(device.id, req.user.tenant_id, 'provision', `Acesso provisionado: usuário ${appUser} criado`, 'success');
    await syncVirtualAccessRules(managedDevice, { force: true }).catch(() => null);
    const test = await testConnection(managedDevice);
    res.json({ success: true, data: { message: `Usuário ${appUser} criado com sucesso`, test } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
