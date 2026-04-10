// routes/monitoring.js — multi-tenant
const express = require('express');
const router  = express.Router();
const { requireAuth } = require('../middleware/auth');

const Q = () => global.__Q;

router.get('/dashboard', requireAuth, (req, res) => {
  try {
    const tid     = req.user.tenant_id;
    const total   = Q().countByTenant.get(tid).total;
    const online  = Q().countOnlineByTenant.get(tid).total;
    const offline = total - online;
    const events  = Q().getEventsByTenant.all(tid, 15);
    const devices = Q().getAllDevices.all(tid).map(d => {
      const metric = Q().getLatestMetric.get(d.id);
      return { id:d.id, name:d.name, unit:d.unit, location:d.location,
               ip:d.ip, vpn_ip:d.vpn_ip, status:d.status, model:d.model,
               version:d.version, script_generated:d.script_generated,
               script_applied:d.script_applied, metric: metric||null };
    });
    res.json({ success: true, data: { summary: { total, online, offline }, devices, events } });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

router.get('/:id/metrics', requireAuth, (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    const periodMap = { '15m':15*60000,'1h':3600000,'6h':21600000,'24h':86400000,'7d':604800000 };
    const ms    = periodMap[req.query.period||'1h']||3600000;
    const since = new Date(Date.now()-ms).toISOString();
    res.json({ success: true, data: Q().getMetricsSince.all(req.params.id, since) });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

router.get('/:id/latest', requireAuth, (req, res) => {
  try {
    const device = Q().getDevice.get(req.params.id, req.user.tenant_id);
    if (!device) return res.status(404).json({ success: false, error: 'Não encontrado' });
    res.json({ success: true, data: {
      metric: Q().getLatestMetric.get(req.params.id),
      events: Q().getDeviceEvents.all(req.params.id, 20),
    }});
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

router.get('/events/all', requireAuth, (req, res) => {
  try {
    res.json({ success: true, data: Q().getEventsByTenant.all(req.user.tenant_id, parseInt(req.query.limit)||50) });
  } catch (err) { res.status(500).json({ success: false, error: err.message }); }
});

module.exports = router;
