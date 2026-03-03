const fs = require('fs/promises');

const { config } = require('../config');

const defaultState = () => ({
  lastSuccessfulSyncAt: null,
  lastRunStartedAt: null,
  lastRunFinishedAt: null,
  lastRunStatus: 'idle',
  lastRunError: null,
  lastRunSummary: null,
});

const readState = async () => {
  try {
    const contents = await fs.readFile(config.sync.stateFile, 'utf8');
    const parsed = JSON.parse(contents);
    return { ...defaultState(), ...parsed };
  } catch (error) {
    if (error.code === 'ENOENT') {
      return defaultState();
    }
    throw error;
  }
};

const writeState = async (nextState) => {
  const merged = {
    ...(await readState()),
    ...nextState,
  };
  await fs.writeFile(config.sync.stateFile, JSON.stringify(merged, null, 2));
  return merged;
};

module.exports = {
  defaultState,
  readState,
  writeState,
};
