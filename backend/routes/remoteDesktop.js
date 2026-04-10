const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const { resolveAccessIp } = require('../services/accessIpResolver');
const { syncVirtualAccessRules } = require('../services/virtualAccessRules');
const { createRdpLaunchUrl } = require('../services/guacamoleService');
const {
  assertPassword,
  assertPort,
  assertRemoteDesktopUsername,
  assertSafeText,
  normalizeText,
} = require('../utils/security');

const router = express.Router();
const Q = () => global.__Q;
const REMOTE_ENABLED_TYPES = new Set(['pc', 'reception_pc']);

function maskProfile(profile) {
  if (!profile) return null;
  return {
    ...profile,
    password: profile.password ? '***' : '',
  };
}

function getDeviceContext(req) {
  const device = Q().getDevice.get(req.params.deviceId, req.user.tenant_id);
  if (!device) {
    const err = new Error('MikroTik nao encontrado');
    err.statusCode = 404;
    throw err;
  }

  const networkDevice = Q().getNetworkDeviceById.get(Number(req.params.networkDeviceId), req.user.tenant_id);
  if (!networkDevice || String(networkDevice.device_id) !== String(device.id)) {
    const err = new Error('Equipamento mapeado nao encontrado');
    err.statusCode = 404;
    throw err;
  }

  return { device, networkDevice };
}

router.get('/:deviceId/:networkDeviceId', requireAuth, (req, res) => {
  try {
    const { device, networkDevice } = getDeviceContext(req);
    const profile = Q().getRemoteDesktopProfile.get(req.user.tenant_id, device.id, Number(networkDevice.id));
    res.json({
      success: true,
      data: {
        profile: maskProfile(profile),
        supported: REMOTE_ENABLED_TYPES.has(String(networkDevice.device_type || '').toLowerCase()),
      },
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.put('/:deviceId/:networkDeviceId', requireAuth, requireRole('admin', 'superadmin'), (req, res) => {
  try {
    const { device, networkDevice } = getDeviceContext(req);
    if (!REMOTE_ENABLED_TYPES.has(String(networkDevice.device_type || '').toLowerCase())) {
      return res.status(400).json({ success: false, error: 'Tipo de equipamento nao suporta acesso remoto via RDP' });
    }
    const protocol = 'rdp';
    const username = assertRemoteDesktopUsername(req.body?.username, 'username');
    const existing = Q().getRemoteDesktopProfile.get(req.user.tenant_id, device.id, Number(networkDevice.id));
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    const password = rawPassword.trim()
      ? assertPassword(rawPassword, 'password', 1, 128)
      : (existing?.password || '');
    if (!password) {
      return res.status(400).json({ success: false, error: 'Informe a senha RDP para este equipamento' });
    }
    const domain = req.body?.domain ? normalizeText(req.body.domain, 128) : '';
    const securityMode = req.body?.security_mode ? assertSafeText(req.body.security_mode, 'security_mode', 32) : 'any';
    const ignoreCert = req.body?.ignore_cert === false ? 0 : 1;
    const width = req.body?.width ? Number(req.body.width) : 1600;
    const height = req.body?.height ? Number(req.body.height) : 900;

    Q().upsertRemoteDesktopProfile.run({
      tenant_id: req.user.tenant_id,
      device_id: device.id,
      network_device_id: Number(networkDevice.id),
      protocol,
      username,
      password,
      domain,
      security_mode: securityMode,
      ignore_cert: ignoreCert,
      width: Number.isFinite(width) ? Math.max(1024, Math.min(3840, Math.round(width))) : 1600,
      height: Number.isFinite(height) ? Math.max(768, Math.min(2160, Math.round(height))) : 900,
    });

    Q().insertEvent.run(
      device.id,
      req.user.tenant_id,
      'remote_desktop_profile_saved',
      `Perfil RDP salvo para ${networkDevice.display_name || networkDevice.hostname || networkDevice.ip || `equipamento ${networkDevice.id}`}`,
      'info'
    );

    const profile = Q().getRemoteDesktopProfile.get(req.user.tenant_id, device.id, Number(networkDevice.id));
    res.json({ success: true, data: maskProfile(profile) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.delete('/:deviceId/:networkDeviceId', requireAuth, requireRole('admin', 'superadmin'), (req, res) => {
  try {
    const { device, networkDevice } = getDeviceContext(req);
    Q().deleteRemoteDesktopProfile.run(req.user.tenant_id, device.id, Number(networkDevice.id));
    Q().insertEvent.run(
      device.id,
      req.user.tenant_id,
      'remote_desktop_profile_removed',
      `Perfil RDP removido de ${networkDevice.display_name || networkDevice.hostname || networkDevice.ip || `equipamento ${networkDevice.id}`}`,
      'info'
    );
    res.json({ success: true });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

router.post('/:deviceId/:networkDeviceId/launch', requireAuth, async (req, res) => {
  try {
    const { device, networkDevice } = getDeviceContext(req);
    if (!REMOTE_ENABLED_TYPES.has(String(networkDevice.device_type || '').toLowerCase())) {
      return res.status(400).json({ success: false, error: 'Tipo de equipamento nao suporta acesso remoto via RDP' });
    }
    if (!networkDevice.ip) {
      return res.status(400).json({ success: false, error: 'Equipamento sem IP atual para acesso remoto' });
    }

    const profile = Q().getRemoteDesktopProfile.get(req.user.tenant_id, device.id, Number(networkDevice.id));
    if (!profile) {
      return res.status(400).json({ success: false, error: 'Perfil RDP nao configurado para este equipamento' });
    }

    await syncVirtualAccessRules(device).catch(() => null);
    const targetPort = req.body?.port ? assertPort(req.body.port, 'port') : 3389;
    const accessIp = await resolveAccessIp(device, networkDevice.ip, targetPort);

    const launch = await createRdpLaunchUrl({
      tenantId: req.user.tenant_id,
      deviceId: device.id,
      networkDeviceId: Number(networkDevice.id),
      label: networkDevice.display_name || networkDevice.hostname || networkDevice.ip || `pc-${networkDevice.id}`,
      hostname: accessIp,
      port: targetPort,
      username: profile.username,
      password: profile.password,
      domain: profile.domain || '',
      securityMode: profile.security_mode || 'any',
      ignoreCert: !!profile.ignore_cert,
    });

    Q().insertEvent.run(
      device.id,
      req.user.tenant_id,
      'remote_desktop_launch',
      `Sessao remota aberta para ${networkDevice.display_name || networkDevice.hostname || networkDevice.ip}`,
      'info'
    );

    res.json({
      success: true,
      data: {
        url: launch.url,
        accessIp,
        port: targetPort,
      },
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

module.exports = router;
