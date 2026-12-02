const { teamId, legacyTeam } = require('../config/teamContext');
const settingsId = () => teamId() === legacyTeam ? 'catalog' : teamId();
const crypto = require('node:crypto');
const mongoose = require('mongoose');

const Settings = mongoose.model('OdooSettings', new mongoose.Schema({
  _id: String, host: String, port: String, db: String, username: String, secret: String
}));
const fields = ['host', 'port', 'db', 'username'];

function cipherKey() {
  return crypto.hkdfSync('sha256', process.env.ODOO_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
    'StockSense', 'Odoo credentials v1', 32);
}

function encrypt(password) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cipherKey(), iv);
  const bytes = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), bytes].map(value => value.toString('base64')).join('.');
}

function decrypt(secret) {
  const [iv, tag, bytes] = secret.split('.').map(value => Buffer.from(value, 'base64'));
  const cipher = crypto.createDecipheriv('aes-256-gcm', cipherKey(), iv);
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(bytes), cipher.final()]).toString();
}

async function stored() {
  const row = await Settings.findById(settingsId()).lean();
  if (row) return row;
  const env = teamId() === legacyTeam ? process.env : {};
  return { host: env.ODOO_HOST || '', port: env.ODOO_HOST ? env.ODOO_PORT || '' : '',
    db: env.ODOO_DB || '', username: env.ODOO_USER || '', password: env.ODOO_PASSWORD || '' };
}

function publicFields(row) {
  return Object.fromEntries(fields.map(field => [field, row[field] || '']));
}

async function resolve(input) {
  const row = await stored();
  const config = input === undefined ? publicFields(row) : Object.fromEntries(fields.map(field =>
    [field, typeof input[field] === 'string' ? input[field].trim() : '']));
  let password = input?.password;
  if (!password && fields.every(field => config[field] === (row[field] || ''))) {
    password = row.secret ? decrypt(row.secret) : row.password;
  }
  return { ...config, password };
}

async function save(config) {
  await Settings.updateOne({ _id: settingsId() }, { $set: { ...publicFields(config), secret: encrypt(config.password) } }, { upsert: true });
}

async function describe() {
  const row = await stored();
  return { ...publicFields(row), hasSecret: Boolean(row.secret || row.password) };
}

async function configuredTeams() {
  const ids = await Settings.distinct('_id');
  return [...new Set([legacyTeam, ...ids.map(id => id === 'catalog' ? legacyTeam : id)])];
}
module.exports = { resolve, save, describe, configuredTeams };
