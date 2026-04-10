const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuid } = require('uuid');
const { signToken, requireAuth, requireRole } = require('../middleware/auth');
const { createRateLimit } = require('../middleware/rateLimit');
const { assertPassword, assertSafeText, normalizeText, requireStrongSecret } = require('../utils/security');
const { ensureTenantPool } = require('../services/virtualSubnetIpam');

const router = express.Router();
const Q = () => global.__Q;
const SECRET = requireStrongSecret(process.env.JWT_SECRET);

function proxyAliasPart(value, fallback) {
  return String(value || fallback || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || fallback;
}

const loginRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyFn: (req) => `${req.ip}:${normalizeText(req.body?.email || '', 128).toLowerCase()}`,
  message: 'Muitas tentativas de login. Tente novamente mais tarde.',
});

const registerRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyFn: (req) => req.ip,
  message: 'Muitas tentativas de cadastro. Tente novamente mais tarde.',
});

function sanitizeUserInput({ name, email, password }) {
  return {
    name: assertSafeText(name, 'name', 80),
    email: normalizeText(email, 128).toLowerCase(),
    password: assertPassword(password, 'password', 8, 128),
  };
}

router.post('/register', registerRateLimit, async (req, res) => {
  try {
    const { tenantName, tenantCnpj, tenantEmail, userName, email, password } = req.body;
    if (!tenantName || !userName || !email || !password) {
      return res.status(400).json({ success: false, error: 'Campos obrigatórios: tenantName, userName, email, password' });
    }

    const tenant = {
      name: assertSafeText(tenantName, 'tenantName', 80),
      cnpj: tenantCnpj ? normalizeText(tenantCnpj, 32) : '',
      email: tenantEmail ? normalizeText(tenantEmail, 128).toLowerCase() : normalizeText(email, 128).toLowerCase(),
    };
    const userInput = sanitizeUserInput({ name: userName, email, password });

    const existing = Q().getUserByEmail.get(userInput.email);
    if (existing) return res.status(409).json({ success: false, error: 'E-mail já cadastrado' });

    const tenantId = uuid();
    const userId = uuid();
    const hash = await bcrypt.hash(userInput.password, 12);

    Q().insertTenant.run({ id: tenantId, name: tenant.name, cnpj: tenant.cnpj, email: tenant.email, plan: 'basic' });
    ensureTenantPool(tenantId);
    Q().insertUser.run({ id: userId, tenant_id: tenantId, name: userInput.name, email: userInput.email, password_hash: hash, role: 'admin' });

    const token = signToken({ id: userId, tenant_id: tenantId, name: userInput.name, email: userInput.email, role: 'admin' });
    res.status(201).json({
      success: true,
      data: {
        token,
        user: {
          id: userId,
          name: userInput.name,
          email: userInput.email,
          role: 'admin',
          tenant_id: tenantId,
          tenantName: tenant.name,
        },
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/login', loginRateLimit, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'E-mail e senha obrigatórios' });
    }

    const cleanEmail = normalizeText(email, 128).toLowerCase();
    const cleanPassword = assertPassword(password, 'password', 1, 128);
    const user = Q().getUserByEmail.get(cleanEmail);
    if (!user) return res.status(401).json({ success: false, error: 'Credenciais inválidas' });

    const ok = await bcrypt.compare(cleanPassword, user.password_hash);
    if (!ok) return res.status(401).json({ success: false, error: 'Credenciais inválidas' });

    const tenant = Q().getTenant.get(user.tenant_id);
    const token = signToken({ id: user.id, tenant_id: user.tenant_id, name: user.name, email: user.email, role: user.role });
    res.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          tenant_id: user.tenant_id,
          tenantName: tenant?.name || '',
        },
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/proxy-session', requireAuth, (req, res) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(400).json({ success: false, error: 'Authorization header obrigatório' });
  }
  const token = header.slice(7);
  res.setHeader('Set-Cookie', `mkt_proxy_token=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/proxy; Max-Age=900`);
  res.json({ success: true });
});

router.post('/proxy-ticket', requireAuth, (req, res) => {
  const { deviceId, deviceName, target, label } = req.body || {};
  if (!deviceName || !target) {
    return res.status(400).json({ success: false, error: 'deviceName e target obrigatorios' });
  }
  const device = deviceId
    ? Q().getDevice.get(String(deviceId), req.user.tenant_id)
    : Q().getDeviceByName.get(String(deviceName), req.user.tenant_id);
  if (!device) {
    return res.status(404).json({ success: false, error: 'MikroTik nao encontrado para o tenant' });
  }

  global.__proxyTickets = global.__proxyTickets || new Map();
  global.__proxyAliases = global.__proxyAliases || new Map();
  const ticket = uuid();
  const proxyTicket = {
    user: req.user,
    deviceName: String(deviceName),
    target: String(target),
    expires: Date.now() + (4 * 60 * 60 * 1000),
  };

  const devicePart = proxyAliasPart(device.name || deviceName, 'mikrotik');
  const targetPart = proxyAliasPart(label || target, 'dispositivo');
  const tenantPart = proxyAliasPart((req.user.tenant_id || '').slice(0, 8), 'tenant');
  const entropyPart = ticket.split('-')[0];
  const alias = `${tenantPart}-${devicePart}-${targetPart}-${entropyPart}`.slice(0, 63).replace(/-+$/g, '');
  const openToken = jwt.sign({
    kind: 'proxy-open',
    tenant_id: req.user.tenant_id,
    user_id: req.user.id,
    role: req.user.role,
    deviceName: String(device.name || deviceName),
    target: String(target),
  }, SECRET, { expiresIn: '15m' });

  global.__proxyTickets.set(ticket, proxyTicket);
  global.__proxyAliases.set(alias, { ...proxyTicket, ticket });

  res.json({ success: true, data: { ticket, alias, openToken } });
});

router.get('/me', requireAuth, (req, res) => {
  try {
    const user = Q().getUserById.get(req.user.id);
    if (!user) return res.status(404).json({ success: false, error: 'Usuário não encontrado' });
    const tenant = Q().getTenant.get(user.tenant_id);
    res.json({
      success: true,
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenant_id: user.tenant_id,
        tenantName: tenant?.name || '',
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/users', requireAuth, (req, res) => {
  try {
    const users = Q().getUsersByTenant.all(req.user.tenant_id);
    res.json({ success: true, data: users });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/users', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const { name, email, password, role = 'viewer' } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, error: 'name, email e password obrigatórios' });
    }

    const validRoles = req.user.role === 'superadmin' ? ['viewer', 'admin', 'superadmin'] : ['viewer', 'admin'];
    if (!validRoles.includes(role)) {
      return res.status(400).json({ success: false, error: `Role inválido. Use: ${validRoles.join(', ')}` });
    }

    const userInput = sanitizeUserInput({ name, email, password });
    const existing = Q().getUserByEmail.get(userInput.email);
    if (existing) return res.status(409).json({ success: false, error: 'E-mail já cadastrado' });

    const id = uuid();
    const hash = await bcrypt.hash(userInput.password, 12);
    Q().insertUser.run({
      id,
      tenant_id: req.user.tenant_id,
      name: userInput.name,
      email: userInput.email,
      password_hash: hash,
      role,
    });
    res.status(201).json({ success: true, data: { id, name: userInput.name, email: userInput.email, role } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/users/:id', requireAuth, requireRole('admin', 'superadmin'), async (req, res) => {
  try {
    const { name, email, role, active, password } = req.body;
    const user = Q().getUserById.get(req.params.id);
    if (!user || user.tenant_id !== req.user.tenant_id) {
      return res.status(404).json({ success: false, error: 'Usuário não encontrado' });
    }

    const validRoles = req.user.role === 'superadmin' ? ['viewer', 'admin', 'superadmin'] : ['viewer', 'admin'];
    const nextRole = role || user.role;
    if (!validRoles.includes(nextRole)) {
      return res.status(400).json({ success: false, error: `Role inválido. Use: ${validRoles.join(', ')}` });
    }

    Q().updateUser.run({
      id: req.params.id,
      tenant_id: req.user.tenant_id,
      name: name ? assertSafeText(name, 'name', 80) : user.name,
      email: email ? normalizeText(email, 128).toLowerCase() : user.email,
      role: nextRole,
      active: active ?? user.active,
    });

    if (password) {
      const hash = await bcrypt.hash(assertPassword(password, 'password', 8, 128), 12);
      Q().updatePassword.run(req.params.id, hash);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/users/:id', requireAuth, requireRole('admin', 'superadmin'), (req, res) => {
  try {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ success: false, error: 'Não é possível excluir a si mesmo' });
    }
    Q().deleteUser.run(req.params.id, req.user.tenant_id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
