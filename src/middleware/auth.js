const { config } = require('../config');

const extractToken = (req) => {
  const auth = String(req.headers.authorization || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return String(req.headers['x-api-key'] || '').trim();
};

const requireApiToken = (req, res, next) => {
  const token = extractToken(req);
  if (!token || !config.apiTokens.has(token)) {
    res.status(401).json({
      ok: false,
      error: 'Unauthorized',
    });
    return;
  }
  req.apiToken = token;
  next();
};

module.exports = { requireApiToken };
