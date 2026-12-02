const test = require('node:test');
const assert = require('node:assert/strict');
process.env.SUPABASE_URL = 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture';
const settings = require('../services/odooSettings');
const { initCronJobs } = require('../services/cronService');

test('a late wake runs once and schedules the next future slot after completion', async t => {
  const timers = [];
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (run, delay) => {
    timers.push({ run, delay });
    return { unref() {} };
  });
  const log = t.mock.method(console, 'log', () => {});
  const error = t.mock.method(console, 'error', () => {});
  let finishLookup;
  const lookup = t.mock.method(settings, 'configuredTeams', () => new Promise(resolve => { finishLookup = resolve; }));
  t.mock.method(settings, 'resolve', async () => ({}));
  initCronJobs();
  assert.equal(timers[0].delay, 300000);
  now = 7250000;
  const running = timers[0].run();
  initCronJobs();
  assert.equal(timers.length, 1);
  assert.equal(lookup.mock.callCount(), 1);
  finishLookup(['unconfigured-team']);
  now += 320000;
  await running;
  assert.equal(timers.length, 2);
  assert.equal(timers[1].delay, 230000);
  assert.equal(log.mock.callCount(), 1); // Startup only.
  assert.equal(error.mock.callCount(), 0);
  lookup.mock.mockImplementation(async () => { throw new Error('database unavailable'); });
  await timers[1].run();
  assert.equal(error.mock.callCount(), 1);
  assert.equal(timers.length, 3);
});
