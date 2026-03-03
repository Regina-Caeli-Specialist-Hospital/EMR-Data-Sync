const { runPushSync } = require('../src/services/push-sync.service');

runPushSync({ trigger: 'manual-script' })
  .then((result) => {
    console.log(JSON.stringify(result, null, 2));
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
