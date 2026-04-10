function createRateLimit({ windowMs, max, keyFn, message }) {
  const hits = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const key = keyFn ? keyFn(req) : req.ip;
    const entry = hits.get(key);

    if (!entry || now - entry.start >= windowMs) {
      hits.set(key, { count: 1, start: now });
      return next();
    }

    if (entry.count >= max) {
      return res.status(429).json({ success: false, error: message || 'Muitas requisições' });
    }

    entry.count += 1;
    next();
  };
}

module.exports = { createRateLimit };
