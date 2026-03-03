const fs = require('fs');
const path = require('path');

const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config();

const toBoolean = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
};

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4100),
  TRUST_PROXY: z.string().optional(),
  EMR_DB_HOST: z.string().min(1),
  EMR_DB_PORT: z.coerce.number().int().positive().default(3306),
  EMR_DB_USER: z.string().min(1),
  EMR_DB_PASSWORD: z.string().min(1),
  EMR_DB_NAME: z.string().min(1),
  EMR_DB_CONNECT_TIMEOUT: z.coerce.number().int().positive().default(10000),
  EMR_DB_SSL: z.string().optional(),
  EMR_API_TOKENS: z.string().min(16),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  DEFAULT_PAGE_LIMIT: z.coerce.number().int().positive().default(500),
  MAX_PAGE_LIMIT: z.coerce.number().int().positive().default(1000),
  SYNC_PUSH_ENABLED: z.string().optional(),
  SYNC_PUSH_CRON: z.string().default('0 6,18 * * *'),
  SYNC_BATCH_SIZE: z.coerce.number().int().positive().default(500),
  SYNC_LOOKBACK_MINUTES: z.coerce.number().int().positive().default(1440),
  SYNC_STATE_FILE: z.string().default('.data/sync-state.json'),
  CALL_CENTER_API_BASE_URL: z.string().optional(),
  CALL_CENTER_PUSH_PATH: z.string().default('/api/integrations/hospital-sync/push'),
  CALL_CENTER_PUSH_TOKEN: z.string().optional(),
  CALL_CENTER_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
});

const parsed = envSchema.parse(process.env);
const apiTokens = parsed.EMR_API_TOKENS.split(',')
  .map((value) => value.trim())
  .filter(Boolean);

if (!apiTokens.length) {
  throw new Error('At least one EMR API token is required.');
}

const syncStateFile = path.resolve(process.cwd(), parsed.SYNC_STATE_FILE);
fs.mkdirSync(path.dirname(syncStateFile), { recursive: true });

const config = {
  nodeEnv: parsed.NODE_ENV,
  port: parsed.PORT,
  trustProxy: toBoolean(parsed.TRUST_PROXY, false),
  emrDb: {
    host: parsed.EMR_DB_HOST,
    port: parsed.EMR_DB_PORT,
    user: parsed.EMR_DB_USER,
    password: parsed.EMR_DB_PASSWORD,
    database: parsed.EMR_DB_NAME,
    connectTimeout: parsed.EMR_DB_CONNECT_TIMEOUT,
    ssl: toBoolean(parsed.EMR_DB_SSL, false),
  },
  apiTokens: new Set(apiTokens),
  rateLimitWindowMs: parsed.RATE_LIMIT_WINDOW_MS,
  rateLimitMax: parsed.RATE_LIMIT_MAX,
  defaultPageLimit: parsed.DEFAULT_PAGE_LIMIT,
  maxPageLimit: parsed.MAX_PAGE_LIMIT,
  sync: {
    enabled: toBoolean(parsed.SYNC_PUSH_ENABLED, false),
    cron: parsed.SYNC_PUSH_CRON,
    batchSize: Math.min(parsed.SYNC_BATCH_SIZE, parsed.MAX_PAGE_LIMIT),
    lookbackMinutes: parsed.SYNC_LOOKBACK_MINUTES,
    stateFile: syncStateFile,
  },
  callCenter: {
    baseUrl: parsed.CALL_CENTER_API_BASE_URL ? parsed.CALL_CENTER_API_BASE_URL.replace(/\/+$/, '') : '',
    pushPath: parsed.CALL_CENTER_PUSH_PATH.startsWith('/')
      ? parsed.CALL_CENTER_PUSH_PATH
      : `/${parsed.CALL_CENTER_PUSH_PATH}`,
    pushToken: parsed.CALL_CENTER_PUSH_TOKEN || '',
    timeoutMs: parsed.CALL_CENTER_TIMEOUT_MS,
  },
};

module.exports = { config };
