const { AsyncLocalStorage } = require('node:async_hooks');
const teams = new AsyncLocalStorage();
const legacyTeam = '00000000-0000-4000-8000-000000000001';
function teamId() {
  const team = teams.getStore();
  if (!team) throw new Error('An active team is required.');
  return team;
}
module.exports = { teams, teamId, legacyTeam };
