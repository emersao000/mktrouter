const { resolveTrackedMacs } = require('./networkDiscovery');
const { upsertDiscoveredDevices } = require('./networkRegistry');
const { pingManyFromRouter } = require('./mikrotikSSH');

const Q = () => global.__Q;
let cycleRunning = false;
const OFFLINE_FAILURE_THRESHOLD = parseInt(process.env.TRACKED_DEVICE_FAILURE_THRESHOLD || '2', 10);
const failureStreakByDevice = new Map();
const ARP_FALLBACK_TYPES = new Set(['pc', 'reception_pc', 'phone', 'tablet']);

function nowSql() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

async function monitorTrackedNetworkDevices(broadcast) {
  if (cycleRunning) return;
  cycleRunning = true;

  const tracked = Q().getTrackedNetworkDevices?.all?.() || [];
  try {
    const grouped = new Map();
    for (const item of tracked) {
      if (!grouped.has(item.device_id)) grouped.set(item.device_id, []);
      grouped.get(item.device_id).push(item);
    }

    await Promise.allSettled([...grouped.entries()].map(async ([deviceId, items]) => {
      const router = Q().getDeviceAdmin?.get?.(deviceId);
      if (!router || router.status !== 'online') return;

      const checkedAt = nowSql();
      const trackedMacs = items.map(row => row.mac).filter(Boolean);
      const resolvedMap = await resolveTrackedMacs(router, trackedMacs).catch(() => new Map());
      const found = [...resolvedMap.values()].filter(row => row.present || row.ip || row.hostname || row.interface);
      if (found.length > 0) upsertDiscoveredDevices(router, items[0].tenant_id, found, 'tracked-refresh');

      const currentItems = items.map((item) => {
        const match = resolvedMap.get(String(item.mac || '').toLowerCase());
        if (match?.ip && match.ip !== item.ip) {
          return Q().getNetworkDeviceByMac.get(item.device_id, item.mac) || { ...item, ip: match.ip };
        }
        return item;
      });

      const pingTargets = currentItems.map(item => item.ip).filter(Boolean);
      const pingMap = await pingManyFromRouter(router, pingTargets).catch(() => new Map());

      for (const current of currentItems) {
        const prevStatus = current.ping_status || 'unknown';
        const match = resolvedMap.get(String(current.mac || '').toLowerCase());
        const pingResult = pingMap.get(current.ip) || { online: false, latencyMs: null };
        const arpFallbackOnline = ARP_FALLBACK_TYPES.has(String(current.device_type || '').toLowerCase()) && !!match?.presentInArp;
        const isReachableNow = pingResult.online || arpFallbackOnline;
        const streakKey = `${current.device_id}:${current.id}`;
        const nextFailureStreak = isReachableNow ? 0 : ((failureStreakByDevice.get(streakKey) || 0) + 1);
        failureStreakByDevice.set(streakKey, nextFailureStreak);
        const nextStatus = isReachableNow || nextFailureStreak < OFFLINE_FAILURE_THRESHOLD ? 'online' : 'offline';
        const offlineSince = nextStatus === 'online'
          ? null
          : (prevStatus === 'offline' ? current.offline_since || checkedAt : checkedAt);

        Q().updateNetDevPing.run({
          id: current.id,
          ping_status: nextStatus,
          last_ping_at: checkedAt,
          last_ping_latency_ms: pingResult.latencyMs,
          offline_since: offlineSince,
        });

        if (prevStatus !== nextStatus) {
          const label = current.display_name || current.comment || current.hostname || current.mac || current.ip;
          const message = nextStatus === 'online'
            ? `${label} voltou a ficar ONLINE na rede`
            : `${label} ficou OFFLINE`;
          Q().insertEvent.run(current.device_id, current.tenant_id, 'network_device_ping', message, nextStatus === 'online' ? 'success' : 'error');
          broadcast('network_device_status', {
            tenantId: current.tenant_id,
            deviceId: current.device_id,
            netDeviceId: current.id,
            ip: current.ip,
            ping_status: nextStatus,
            offline_since: offlineSince,
            last_ping_at: checkedAt,
            last_ping_latency_ms: pingResult.latencyMs,
          });
        }
      }
    }));
  } finally {
    cycleRunning = false;
  }
}

module.exports = { monitorTrackedNetworkDevices };
