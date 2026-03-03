const errorHandler = (error, _req, res, _next) => {
  console.error('[emr-api] request failed', error);
  res.status(error.statusCode || 500).json({
    ok: false,
    error: error.message || 'Internal server error',
  });
};

const notFoundHandler = (_req, res) => {
  res.status(404).json({
    ok: false,
    error: 'Not found',
  });
};

module.exports = {
  errorHandler,
  notFoundHandler,
};
