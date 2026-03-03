const { createApp } = require('./src/app');
const { config } = require('./src/config');
const { testConnection, closePool } = require('./src/database');
const { startPushScheduler, stopPushScheduler } = require('./src/services/push-sync.service');

const start = async () => {
  await testConnection();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[emr-api] listening on port ${config.port}`);
  });

  startPushScheduler();

  const shutdown = async (signal) => {
    console.log(`[emr-api] received ${signal}, shutting down`);
    stopPushScheduler();
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

start().catch((error) => {
  console.error('[emr-api] failed to start', error);
  process.exit(1);
});
