const { teams } = require('../config/teamContext');
const settings = require('./odooSettings');
const { teamDb: supabase } = require('../config/supabase');
const { syncProducts } = require('./odooService');
const AuditLog = require('../models/AuditLog');

const intervalMs = 5 * 60 * 1000;
let timer;

/**
 * Initializes all background automated jobs.
 */
function initCronJobs() {
  if (timer) return;

  async function syncTeam() {
    try {
      const { host, port, db, username, password } = await settings.resolve();

      if (!host || !db || !username || !password) {
        return;
      }

      const result = await syncProducts(supabase, host, port, db, username, password);
      
      if (result.success) {
        console.log(`[Cron] Odoo Sync successful. Synced ${result.synced_count} products.`);
        
        // Log the background sync to MongoDB Audit Log for visibility
        await AuditLog.create({
          actionType: 'ODOO_SYNC',
          performedBy: {
            userId: 'SYSTEM',
            email: 'system@stocksense.local',
            role: 'system'
          },
          details: {
            syncedCount: result.synced_count,
            trigger: 'automated_cron',
            errors: result.errors
          }
        });
      } else {
        console.error('[Cron] Odoo Sync failed:', result.error);
      }
    } catch (error) {
      console.error('[Cron] Unexpected error during automated Odoo Sync:', error);
    }
  }
  function scheduleNext() {
    const delay = intervalMs - (Date.now() % intervalMs);
    timer = setTimeout(run, delay);
    timer.unref();
  }

  async function run() {
    try {
      for (const team of await settings.configuredTeams()) await teams.run(team, syncTeam);
    } catch (error) {
      console.error('[Cron] Could not run scheduled Odoo sync:', error);
    } finally {
      // After sleep or a slow sync, resume at the next future five-minute boundary.
      scheduleNext();
    }
  }

  scheduleNext();
  console.log('[Cron] Odoo Auto-Sync scheduled (every 5 minutes).');
}

module.exports = {
  initCronJobs
};
