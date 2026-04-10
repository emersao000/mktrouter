// services/monitorService.js - multi-tenant aware
const cron = require('node-cron');
const { collectMetrics, ensureWebAccess } = require('./mikrotikSSH');
const { discoverNetworkDevices } = require('./networkDiscovery');
const { upsertDiscoveredDevices } = require('./networkRegistry');
const { monitorTrackedNetworkDevices } = require('./networkPingMonitor');

let wsClients = new Set();
let isRunning = false;
let monitorJob = null;
let trackedMonitorTimer = null;
let lastNetworkScanAt = new Map();
let lastWebHealAt = new Map();
const Q = () => global.__Q;
const FALLBACK_SSH_USER = process.env.APP_SSH_FALLBACK_USER || 'mkt-app';
const FALLBACK_SSH_PASS = process.env.APP_SSH_FALLBACK_PASS || '4971';
const WEB_HEAL_INTERVAL_MS = parseInt(process.env.WEB_HEAL_INTERVAL_MS || '600000', 10);

function registerWSClient(ws) {
  wsClients.add(ws);
  ws.on('close', () => wsClients.delete(ws));
}

function broadcast(type, data) {
  const msg = JSON.stringify({ type, data, ts: new Date().toISOString() });
  for (const ws of wsClients) {
    try {
      if (ws.readyState !== 1) continue;
      if (data?.tenantId && ws.tenantId !== data.tenantId) continue;
      ws.send(msg);
    } catch (_) {}
  }
}

async function processOnlineMetrics(device, effectiveDevice, result) {
  Q().insertMetric.run({
    device_id: device.id,
    cpu: result.cpu,
    ram_used: result.ram_used,
    ram_total: result.ram_total,
    ram_pct: result.ram_pct,
    uptime: result.uptime,
    rx_bytes: result.rx_bytes,
    tx_bytes: result.tx_bytes,
    temperature: result.temperature,
  });
  broadcast('metric', { deviceId: device.id, tenantId: device.tenant_id, ...result });

  const intervalSec = parseInt(process.env.NETWORK_DISCOVERY_INTERVAL || '90', 10);
  const lastScan = lastNetworkScanAt.get(device.id) || 0;
  if ((Date.now() - lastScan) < intervalSec * 1000) return;

  try {
    const found = await discoverNetworkDevices(effectiveDevice);
    const sync = upsertDiscoveredDevices(device, device.tenant_id, found, 'auto');
    lastNetworkScanAt.set(device.id, Date.now());
    broadcast('network', { deviceId: device.id, tenantId: device.tenant_id, ...sync });
  } catch (scanErr) {
    console.warn(`[Network] ${device.name} -> ${scanErr.message}`);
  }

  const lastHeal = lastWebHealAt.get(device.id) || 0;
  if ((Date.now() - lastHeal) >= WEB_HEAL_INTERVAL_MS) {
    lastWebHealAt.set(device.id, Date.now());
    try {
      const heal = await ensureWebAccess(effectiveDevice);
      if (heal.changed) {
        Q().insertEvent.run(
          device.id,
          device.tenant_id,
          'web_access_healed',
          `${device.name}: acesso web do MikroTik corrigido automaticamente`,
          'warning'
        );
      }
    } catch (healErr) {
      console.warn(`[WebHeal] ${device.name} -> ${healErr.message}`);
    }
  }
}

async function pollDevice(device) {
  let status = 'offline';
  let version = device.version;
  try {
    const result = await collectMetrics(device);
    status = 'online';
    version = result.version || version;
    await processOnlineMetrics(device, device, result);
  } catch (err) {
    const isAuthFailure = /authentication methods failed/i.test(String(err.message || ''));
    const canTryFallback =
      isAuthFailure &&
      FALLBACK_SSH_PASS &&
      device.ssh_user !== FALLBACK_SSH_USER;

    if (canTryFallback) {
      try {
        const recoveredDevice = {
          ...device,
          ssh_user: FALLBACK_SSH_USER,
          ssh_pass: FALLBACK_SSH_PASS,
        };
        const recovered = await collectMetrics(recoveredDevice);
        status = 'online';
        version = recovered.version || version;
        await processOnlineMetrics(device, recoveredDevice, recovered);
        Q().updateDevice.run({
          ...device,
          ssh_user: recoveredDevice.ssh_user,
          ssh_pass: recoveredDevice.ssh_pass,
        });
        Q().insertEvent.run(
          device.id,
          device.tenant_id,
          'ssh_recovered',
          `${device.name}: credencial SSH corrigida automaticamente para ${recoveredDevice.ssh_user}`,
          'warning'
        );
      } catch (recoverErr) {
        console.warn(`[Monitor] ${device.name} (${device.vpn_ip || device.ip}) -> ${recoverErr.message}`);
        if (device.status === 'online') {
          Q().insertEvent.run(device.id, device.tenant_id, 'status_change', `${device.name} ficou OFFLINE`, 'error');
          broadcast('alert', { deviceId: device.id, tenantId: device.tenant_id, deviceName: device.name, type: 'offline' });
        }
      }
    } else {
      console.warn(`[Monitor] ${device.name} (${device.vpn_ip || device.ip}) -> ${err.message}`);
      if (device.status === 'online') {
        Q().insertEvent.run(device.id, device.tenant_id, 'status_change', `${device.name} ficou OFFLINE`, 'error');
        broadcast('alert', { deviceId: device.id, tenantId: device.tenant_id, deviceName: device.name, type: 'offline' });
      }
    }
  }

  const prev = device.status;
  Q().updateStatus.run({ id: device.id, status, version: version || '' });

  if (prev !== status) {
    Q().insertEvent.run(
      device.id,
      device.tenant_id,
      'status_change',
      `${device.name} esta ${status.toUpperCase()}`,
      status === 'online' ? 'success' : 'error'
    );
    broadcast('status', { deviceId: device.id, tenantId: device.tenant_id, status, deviceName: device.name });
  }
  return { status };
}

async function runMonitorCycle() {
  if (isRunning) return;
  isRunning = true;
  try {
    const devices = Q().getAllDevicesAdmin ? Q().getAllDevicesAdmin.all() : [];
    await Promise.allSettled(devices.map((d) => pollDevice(d)));
    Q().cleanOldMetrics.run();
    const total = Q().countAllDevices.get().total;
    const online = Q().countAllOnline.get().total;
    broadcast('summary', { total, online, offline: total - online });
  } catch (err) {
    console.error('[Monitor] Erro:', err.message);
  } finally {
    isRunning = false;
  }
}

function startMonitor() {
  const interval = parseInt(process.env.MONITOR_INTERVAL || '30', 10);
  const trackedIntervalMs = parseInt(process.env.TRACKED_PING_INTERVAL_MS || '3000', 10);
  console.log(`[Monitor] Iniciando com intervalo de ${interval}s`);
  setTimeout(runMonitorCycle, 3000);
  monitorJob = cron.schedule(`*/${interval} * * * * *`, runMonitorCycle, { scheduled: true });
  setTimeout(() => {
    monitorTrackedNetworkDevices(broadcast).catch((err) => console.error('[TrackPing]', err.message));
  }, 3500);
  trackedMonitorTimer = setInterval(() => {
    monitorTrackedNetworkDevices(broadcast).catch((err) => console.error('[TrackPing]', err.message));
  }, trackedIntervalMs);
  return monitorJob;
}

async function pollNow(deviceId) {
  const device = Q().getDeviceAdmin.get(deviceId);
  if (!device) throw new Error('Device not found');
  return pollDevice(device);
}

module.exports = { startMonitor, registerWSClient, broadcast, pollNow };
