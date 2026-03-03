const { z } = require('zod');

const { config } = require('../config');
const { query } = require('../database');

const patientSyncExpr = `
COALESCE(
  STR_TO_DATE(NULLIF(status_date, ''), '%Y-%m-%d %H:%i:%s'),
  STR_TO_DATE(NULLIF(status_date, ''), '%Y-%m-%d'),
  STR_TO_DATE(NULLIF(\`date\`, ''), '%Y-%m-%d %H:%i:%s'),
  STR_TO_DATE(NULLIF(\`date\`, ''), '%Y-%m-%d')
)`;

const patientSyncStringExpr = `
DATE_FORMAT(${patientSyncExpr}, '%Y-%m-%d %H:%i:%s')`;

const appointmentSyncExpr = `
COALESCE(
  STR_TO_DATE(NULLIF(d.\`date\`, ''), '%Y-%m-%d %H:%i:%s'),
  STR_TO_DATE(NULLIF(d.\`date\`, ''), '%Y-%m-%d'),
  STR_TO_DATE(NULLIF(d.date_reported, ''), '%Y-%m-%d %H:%i:%s'),
  STR_TO_DATE(NULLIF(d.date_reported, ''), '%Y-%m-%d')
)`;

const appointmentSyncStringExpr = `
DATE_FORMAT(${appointmentSyncExpr}, '%Y-%m-%d %H:%i:%s')`;

const appointmentDateExpr = `
COALESCE(
  STR_TO_DATE(NULLIF(d.appointment, ''), '%Y-%m-%d %H:%i:%s'),
  STR_TO_DATE(NULLIF(d.appointment, ''), '%Y-%m-%d')
)`;

const appointmentDateStringExpr = `
DATE_FORMAT(${appointmentDateExpr}, '%Y-%m-%d %H:%i:%s')`;

const toBoolean = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
};

const toMysqlDateTime = (value) => {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed} 00:00:00`;
  }
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(trimmed)) {
    return trimmed.replace('T', ' ').replace('Z', '').slice(0, 19);
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    return trimmed.replace('T', ' ').replace('Z', '').slice(0, 19);
  }
  return trimmed.slice(0, 19);
};

const encodeCursor = (payload) => Buffer.from(JSON.stringify(payload)).toString('base64url');

const decodeCursor = (value) => {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
};

const sharedQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(config.maxPageLimit).default(config.defaultPageLimit),
  cursor: z.string().optional(),
  updatedSince: z.string().optional(),
  onlyContactable: z.union([z.boolean(), z.string()]).optional(),
});

const patientsQuerySchema = sharedQuerySchema;

const appointmentsQuerySchema = sharedQuerySchema.extend({
  appointmentFrom: z.string().optional(),
  appointmentTo: z.string().optional(),
  includePast: z.union([z.boolean(), z.string()]).optional(),
});

const parsePatientsQuery = (input) => {
  const parsed = patientsQuerySchema.parse(input);
  const cursor = decodeCursor(parsed.cursor);
  return {
    limit: parsed.limit,
    cursor,
    updatedSince: toMysqlDateTime(parsed.updatedSince),
    onlyContactable: toBoolean(parsed.onlyContactable, false),
  };
};

const parseAppointmentsQuery = (input) => {
  const parsed = appointmentsQuerySchema.parse(input);
  const cursor = decodeCursor(parsed.cursor);
  return {
    limit: parsed.limit,
    cursor,
    updatedSince: toMysqlDateTime(parsed.updatedSince),
    onlyContactable: toBoolean(parsed.onlyContactable, false),
    includePast: toBoolean(parsed.includePast, false),
    appointmentFrom: parsed.appointmentFrom ? toMysqlDateTime(parsed.appointmentFrom) : null,
    appointmentTo: parsed.appointmentTo ? toMysqlDateTime(parsed.appointmentTo) : null,
  };
};

const buildCursorClause = (expr, cursor, params, dateParser = "STR_TO_DATE(?, '%Y-%m-%d %H:%i:%s')") => {
  if (!cursor?.syncTimestamp || !cursor?.id) return '';
  params.push(cursor.syncTimestamp, cursor.syncTimestamp, Number(cursor.id));
  return ` AND ( ${expr} > ${dateParser} OR (${expr} = ${dateParser} AND id > ?) ) `;
};

const buildAppointmentsCursorClause = (expr, cursor, params) => {
  if (!cursor?.syncTimestamp || !cursor?.id) return '';
  params.push(cursor.syncTimestamp, cursor.syncTimestamp, Number(cursor.id));
  return ` AND ( ${expr} > STR_TO_DATE(?, '%Y-%m-%d %H:%i:%s') OR (${expr} = STR_TO_DATE(?, '%Y-%m-%d %H:%i:%s') AND d.id > ?) ) `;
};

const formatPage = (rows, limit, idField = 'id') => {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);
  return {
    items,
    page: {
      limit,
      count: items.length,
      hasMore,
      nextCursor: hasMore && last
        ? encodeCursor({ id: last[idField], syncTimestamp: last.syncTimestamp })
        : null,
    },
  };
};

const listPatients = async ({ limit, cursor, updatedSince, onlyContactable }) => {
  const params = [];
  let where = 'WHERE 1=1';

  if (updatedSince) {
    where += ` AND ${patientSyncExpr} >= STR_TO_DATE(?, '%Y-%m-%d %H:%i:%s')`;
    params.push(updatedSince);
  }

  where += buildCursorClause(patientSyncExpr, cursor, params);

  if (onlyContactable) {
    where += `
      AND (
        LENGTH(TRIM(COALESCE(phone_no, ''))) >= 10
        OR (
          TRIM(COALESCE(email, '')) <> ''
          AND email LIKE '%@%'
          AND email NOT LIKE '% %'
        )
      )`;
  }

  params.push(limit + 1);

  const rows = await query(
    `
      SELECT
        id,
        patient_id,
        department,
        title,
        firstName,
        middleName,
        lastName,
        dateOfBirth,
        gender,
        marital_status,
        nationality,
        state_of_origin,
        lga,
        phone_no,
        email,
        profession,
        state_of_residence,
        address,
        \`date\`,
        status,
        town,
        permanent_address,
        status_date,
        ${patientSyncStringExpr} AS syncTimestamp
      FROM patient
      ${where}
      ORDER BY ${patientSyncExpr} ASC, id ASC
      LIMIT ?
    `,
    params
  );

  const { items, page } = formatPage(rows, limit);
  return {
    data: items,
    page,
    filters: {
      updatedSince,
      onlyContactable,
    },
    generatedAt: new Date().toISOString(),
  };
};

const listAppointments = async ({
  limit,
  cursor,
  updatedSince,
  onlyContactable,
  includePast,
  appointmentFrom,
  appointmentTo,
}) => {
  const params = [];
  let where = `WHERE TRIM(COALESCE(d.appointment, '')) <> ''`;

  if (updatedSince) {
    where += ` AND ${appointmentSyncExpr} >= STR_TO_DATE(?, '%Y-%m-%d %H:%i:%s')`;
    params.push(updatedSince);
  }

  if (includePast !== true) {
    where += ` AND ${appointmentDateExpr} >= CURDATE()`;
  }

  if (appointmentFrom) {
    where += ` AND ${appointmentDateExpr} >= STR_TO_DATE(?, '%Y-%m-%d %H:%i:%s')`;
    params.push(appointmentFrom);
  }

  if (appointmentTo) {
    where += ` AND ${appointmentDateExpr} <= STR_TO_DATE(?, '%Y-%m-%d %H:%i:%s')`;
    params.push(appointmentTo);
  }

  where += buildAppointmentsCursorClause(appointmentSyncExpr, cursor, params);

  if (onlyContactable) {
    where += `
      AND (
        LENGTH(TRIM(COALESCE(p.phone_no, ''))) >= 10
        OR (
          TRIM(COALESCE(p.email, '')) <> ''
          AND p.email LIKE '%@%'
          AND p.email NOT LIKE '% %'
        )
      )`;
  }

  params.push(limit + 1);

  const rows = await query(
    `
      SELECT
        d.id,
        d.patient_id,
        d.name,
        d.physician,
        d.date_reported,
        d.\`date\`,
        d.appointment,
        d.appointment_status,
        ${appointmentSyncStringExpr} AS syncTimestamp,
        ${appointmentDateStringExpr} AS appointmentAt
      FROM doctors_diagnosis d
      LEFT JOIN patient p ON p.patient_id = d.patient_id
      ${where}
      ORDER BY ${appointmentSyncExpr} ASC, d.id ASC
      LIMIT ?
    `,
    params
  );

  const normalized = rows.map((row) => ({
    id: row.id,
    patient_id: row.patient_id,
    name: row.name,
    physician: row.physician,
    date_reported: row.date_reported,
    date: row.date,
    appointment: row.appointment,
    appointment_status: row.appointment_status,
    appointmentAt: row.appointmentAt,
    syncTimestamp: row.syncTimestamp,
  }));

  const { items, page } = formatPage(normalized, limit);
  return {
    data: items,
    page,
    filters: {
      updatedSince,
      includePast,
      appointmentFrom: appointmentFrom || null,
      appointmentTo: appointmentTo || null,
      onlyContactable,
    },
    generatedAt: new Date().toISOString(),
  };
};

module.exports = {
  listPatients,
  listAppointments,
  parsePatientsQuery,
  parseAppointmentsQuery,
};
