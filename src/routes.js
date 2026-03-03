const { Router } = require('express');

const { query } = require('./database');
const { requireApiToken } = require('./middleware/auth');
const {
  listPatients,
  listAppointments,
  parsePatientsQuery,
  parseAppointmentsQuery,
} = require('./services/emr.service');
const {
  getSyncState,
  runPushSync,
} = require('./services/push-sync.service');

const router = Router();

router.get('/health', async (_req, res, next) => {
  try {
    await query('SELECT 1 AS ok');
    res.json({
      ok: true,
      service: 'emr-api',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

router.use('/api/v1', requireApiToken);

router.get('/api/v1/patients', async (req, res, next) => {
  try {
    const filters = parsePatientsQuery(req.query || {});
    const payload = await listPatients(filters);
    res.json({ ok: true, ...payload });
  } catch (error) {
    next(error);
  }
});

router.get('/api/v1/appointments', async (req, res, next) => {
  try {
    const filters = parseAppointmentsQuery(req.query || {});
    const payload = await listAppointments(filters);
    res.json({ ok: true, ...payload });
  } catch (error) {
    next(error);
  }
});

router.get('/api/v1/sync/state', async (_req, res, next) => {
  try {
    const state = await getSyncState();
    res.json({ ok: true, state });
  } catch (error) {
    next(error);
  }
});

router.post('/api/v1/sync/push', async (req, res, next) => {
  try {
    const result = await runPushSync({
      ...req.body,
      trigger: 'http',
    });
    res.status(202).json({ ok: true, result });
  } catch (error) {
    next(error);
  }
});

module.exports = { router };
