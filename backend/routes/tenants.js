const express = require('express');
const { v4: uuid } = require('uuid');
const { requireAuth, requireRole } = require('../middleware/auth');
const { assertSafeText, normalizeText } = require('../utils/security');
const { ensureTenantPool } = require('../services/virtualSubnetIpam');

const router = express.Router();
const Q = () => global.__Q;

function tenantSummary(tenant) {
  if (!tenant) return null;
  const pool = Q().getTenantPool.get(tenant.id);
  return {
    ...tenant,
    virtual_pool: pool ? `100.${pool.pool_base_second}.0.0/16 + 100.${pool.pool_base_second + 1}.0.0/16` : null,
  };
}

router.get('/me', requireAuth, (req, res) => {
  try {
    const tenant = Q().getTenant.get(req.user.tenant_id);
    if (!tenant) return res.status(404).json({ success: false, error: 'Tenant nao encontrado' });
    ensureTenantPool(tenant.id);
    res.json({ success: true, data: tenantSummary(tenant) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/', requireAuth, requireRole('superadmin'), (req, res) => {
  try {
    const tenants = Q().getAllTenants.all().map(tenantSummary);
    res.json({ success: true, data: tenants });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/', requireAuth, requireRole('superadmin'), (req, res) => {
  try {
    const name = assertSafeText(req.body?.name, 'name', 80);
    const cnpj = req.body?.cnpj ? normalizeText(req.body.cnpj, 32) : '';
    const email = req.body?.email ? normalizeText(req.body.email, 128).toLowerCase() : '';
    const plan = req.body?.plan ? normalizeText(req.body.plan, 32) : 'basic';

    const id = uuid();
    Q().insertTenant.run({ id, name, cnpj, email, plan });
    ensureTenantPool(id);
    res.status(201).json({ success: true, data: tenantSummary(Q().getTenant.get(id)) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/:id', requireAuth, requireRole('superadmin'), (req, res) => {
  try {
    const tenant = Q().getTenant.get(req.params.id);
    if (!tenant) return res.status(404).json({ success: false, error: 'Tenant nao encontrado' });

    Q().updateTenant.run({
      id: tenant.id,
      name: req.body?.name ? assertSafeText(req.body.name, 'name', 80) : tenant.name,
      cnpj: req.body?.cnpj !== undefined ? normalizeText(req.body.cnpj, 32) : tenant.cnpj,
      email: req.body?.email !== undefined ? normalizeText(req.body.email, 128).toLowerCase() : tenant.email,
      plan: req.body?.plan !== undefined ? normalizeText(req.body.plan, 32) : tenant.plan,
      active: req.body?.active !== undefined ? (req.body.active ? 1 : 0) : tenant.active,
    });
    ensureTenantPool(tenant.id);
    res.json({ success: true, data: tenantSummary(Q().getTenant.get(tenant.id)) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
