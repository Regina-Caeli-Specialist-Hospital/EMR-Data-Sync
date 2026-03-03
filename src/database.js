const mysql = require('mysql2/promise');

const { config } = require('./config');

const pool = mysql.createPool({
  host: config.emrDb.host,
  port: config.emrDb.port,
  user: config.emrDb.user,
  password: config.emrDb.password,
  database: config.emrDb.database,
  connectTimeout: config.emrDb.connectTimeout,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4',
  dateStrings: true,
  ssl: config.emrDb.ssl ? {} : undefined,
});

const query = async (sql, params = []) => {
  const [rows] = await pool.query(sql, params);
  return rows;
};

const testConnection = async () => {
  await query('SELECT 1 AS ok');
};

const closePool = async () => {
  await pool.end();
};

module.exports = {
  query,
  testConnection,
  closePool,
};
