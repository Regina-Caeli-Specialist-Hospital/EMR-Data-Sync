const axios = require('axios');
const cron = require('node-cron');
const { z } = require('zod');

const { config } = require('../config');
const { listAppointments, listPatients } = require('./emr.service');
const { readState, writeState } = require('./state.service');

let running = false;
let task = null;

const syncRequestSchema = z.object({
  fullSync: z.boolean().optional().default(false),
  patientsOnly: z.boolean().optional().default(false),
  appointmentsOnly: z.boolean().optional().default(false),
  onlyContactable: z.boolean().optional().default(false),
  trigger: z.string().optional().default('manual'),
});

const ensurePushConfigured = () => {
  if (!config.callCenter.baseUrl) {
    throw new Error('CALL_CENTER_API_BASE_URL is not configured');
  }
  if (!config.callCenter.pushToken) {
    throw new Error('CALL_CENTER_PUSH_TOKEN is not configured');
  }
};

const withLookback = (isoValue, minutes) => {
  if (!isoValue) return null;
  const date = new Date(isoValue);
  date.setUTCMinutes(date.getUTCMinutes() - minutes);
  return date.toISOString();
};

const toMysqlDateTime = (value) => {
  if (!value) return null;
  return String(value).replace('T', ' ').replace('Z', '').slice(0, 19);
};

const startOfTodayMysql = () => {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day} 00:00:00`;
};

const postBatch = async ({ patients = [], diagnoses = [], metadata = {} }) => {
  const url = `${config.callCenter.baseUrl}${config.callCenter.pushPath}`;
  const response = await axios.post(
    url,
    {
      patients,
      diagnoses,
      metadata,
    },
    {
      timeout: config.callCenter.timeoutMs,
      headers: {
        Authorization: `Bearer ${config.callCenter.pushToken}`,
        'Content-Type': 'application/json',
      },
    }
  );
  return response.data;
};

const pushPatients = async ({ updatedSince, onlyContactable, metadata }) => {
  const batches = [];
  let cursor = null;
  let sent = 0;

  while (true) {
    const result = await listPatients({
      limit: config.sync.batchSize,
      cursor,
      updatedSince,
      onlyContactable,
    });

    if (result.data.length) {
      const response = await postBatch({
        patients: result.data,
        metadata: { ...metadata, entity: 'patients' },
      });
      batches.push(response);
      sent += result.data.length;
    }

    if (!result.page.hasMore || !result.page.nextCursor) {
      break;
    }

    cursor = JSON.parse(Buffer.from(result.page.nextCursor, 'base64url').toString('utf8'));
  }

  return { sent, batches: batches.length };
};

const pushAppointments = async ({ updatedSince, onlyContactable, metadata }) => {
  const batches = [];
  let cursor = null;
  let sent = 0;

  while (true) {
    const result = await listAppointments({
      limit: config.sync.batchSize,
      cursor,
      updatedSince,
      onlyContactable,
      includePast: false,
      appointmentFrom: startOfTodayMysql(),
      appointmentTo: null,
    });

    if (result.data.length) {
      const diagnoses = result.data.map((row) => ({
        id: row.id,
        patient_id: row.patient_id,
        name: row.name,
        physician: row.physician,
        date_reported: row.date_reported,
        date: row.date,
        appointment: row.appointment,
        appointment_status: row.appointment_status,
      }));

      const response = await postBatch({
        diagnoses,
        metadata: { ...metadata, entity: 'appointments' },
      });
      batches.push(response);
      sent += diagnoses.length;
    }

    if (!result.page.hasMore || !result.page.nextCursor) {
      break;
    }

    cursor = JSON.parse(Buffer.from(result.page.nextCursor, 'base64url').toString('utf8'));
  }

  return { sent, batches: batches.length };
};

const getSyncState = async () => readState();

const runPushSync = async (request = {}) => {
  const payload = syncRequestSchema.parse({
    fullSync: Boolean(request.fullSync),
    patientsOnly: Boolean(request.patientsOnly),
    appointmentsOnly: Boolean(request.appointmentsOnly),
    onlyContactable: Boolean(request.onlyContactable),
    trigger: request.trigger || 'manual',
  });

  if (running) {
    throw new Error('A sync run is already in progress');
  }

  if (payload.patientsOnly && payload.appointmentsOnly) {
    throw new Error('Choose patientsOnly or appointmentsOnly, not both');
  }

  ensurePushConfigured();
  running = true;

  const state = await readState();
  const startedAt = new Date().toISOString();
  await writeState({
    lastRunStartedAt: startedAt,
    lastRunStatus: 'running',
    lastRunError: null,
  });

  try {
    const updatedSince = payload.fullSync
      ? null
      : withLookback(state.lastSuccessfulSyncAt, config.sync.lookbackMinutes);

    const metadata = {
      source: 'regina-caeli-emr-api',
      trigger: payload.trigger,
      fullSync: payload.fullSync,
      updatedSince,
      startedAt,
    };

    const summary = {
      trigger: payload.trigger,
      fullSync: payload.fullSync,
      patients: { sent: 0, batches: 0 },
      appointments: { sent: 0, batches: 0 },
    };

    if (!payload.appointmentsOnly) {
      summary.patients = await pushPatients({
        updatedSince,
        onlyContactable: payload.onlyContactable,
        metadata,
      });
    }

    if (!payload.patientsOnly) {
      summary.appointments = await pushAppointments({
        updatedSince,
        onlyContactable: payload.onlyContactable,
        metadata,
      });
    }

    const finishedAt = new Date().toISOString();
    await writeState({
      lastSuccessfulSyncAt: finishedAt,
      lastRunFinishedAt: finishedAt,
      lastRunStatus: 'completed',
      lastRunError: null,
      lastRunSummary: summary,
    });

    return {
      ...summary,
      updatedSince,
      finishedAt,
    };
  } catch (error) {
    const finishedAt = new Date().toISOString();
    await writeState({
      lastRunFinishedAt: finishedAt,
      lastRunStatus: 'failed',
      lastRunError: error.message,
    });
    throw error;
  } finally {
    running = false;
  }
};

const startPushScheduler = () => {
  if (!config.sync.enabled || task) return;

  task = cron.schedule(
    config.sync.cron,
    async () => {
      try {
        await runPushSync({ trigger: 'cron' });
      } catch (error) {
        console.error('[emr-api] scheduled sync failed', error.message);
      }
    },
    { timezone: 'Africa/Lagos' }
  );

  task.start();
  console.log(`[emr-api] push scheduler enabled with cron: ${config.sync.cron}`);
};

const stopPushScheduler = () => {
  if (!task) return;
  task.stop();
  task.destroy();
  task = null;
};

module.exports = {
  getSyncState,
  runPushSync,
  startPushScheduler,
  stopPushScheduler,
};
