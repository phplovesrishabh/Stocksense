const { teams, teamId } = require('./teamContext');
const { createClient } = require('@supabase/supabase-js');

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error(
    'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.'
  );
}

/**
 * Admin client — uses the service_role key.
 * Bypasses RLS. Use ONLY in server-side code, never expose to clients.
 */
const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    global: { fetch: (url, options) => {
      const headers = new Headers(options.headers);
      if (teams.getStore()) headers.set('x-stocksense-team', teamId());
      return fetch(url, { ...options, headers });
    } },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
);

// The verified membership selects the workspace for every inventory operation.
const teamDb = {
  from(table) {
    const team = teamId();
    const builder = supabaseAdmin.from(table);
    return {
      select: (...args) => builder.select(...args).eq('team_id', team),
      delete: () => builder.delete().eq('team_id', team),
      update: fields => builder.update(fields).eq('team_id', team),
      insert: rows => builder.insert(rows.map(row => ({ ...row, team_id: team }))),
      upsert: (rows, options) => builder.upsert(rows.map(row => ({ ...row, team_id: team })), { ...options, onConflict: 'team_id,sku' })
    };
  },
  rpc(name, args) { teamId(); return supabaseAdmin.rpc(name, args); }
};
module.exports = { supabaseAdmin, teamDb };
