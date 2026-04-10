// middleware/auth.js — JWT + tenant isolation
const jwt = require('jsonwebtoken');
const { parseCookies, requireStrongSecret } = require('../utils/security');

const SECRET = requireStrongSecret(process.env.JWT_SECRET);

function signToken(payload) {
  return jwt.sign(payload, SECRET, { expiresIn: '7d' });
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const cookies = parseCookies(req.headers.cookie || '');
  const token  = header.startsWith('Bearer ') ? header.slice(7) : (cookies.mkt_proxy_token || null);
  if (!token) return res.status(401).json({ success: false, error: 'Token não fornecido' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ success: false, error: 'Token inválido ou expirado' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role))
      return res.status(403).json({ success: false, error: 'Permissão insuficiente' });
    next();
  };
}

// superadmin pode ver tudo; admin e viewer só veem o próprio tenant
function tenantFilter(req) {
  return req.user.role === 'superadmin' ? null : req.user.tenant_id;
}

module.exports = { signToken, requireAuth, requireRole, tenantFilter };
