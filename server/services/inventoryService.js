const { teamDb } = require('../config/supabase');

function actorFor(user) {
  return { userId: user.id, email: user.email, role: user.role };
}

async function inventoryRpc(name, args) {
  const { data, error } = await teamDb.rpc(name, args);
  if (error) {
    const status = { PT404: 404, PT409: 409, PT422: 422, '23505': 409 }[error.code]
      || (/^(22|23)|^P0001$/.test(error.code) ? 400 : 500);
    const failure = Object.assign(new Error(error.message), { status });
    if (name === 'validate_inventory_document' && status === 422 && error.details) {
      try { failure.shortage = JSON.parse(error.details); } catch { /* Older database error details can be plain text. */ }
    }
    throw failure;
  }
  return data;
}

module.exports = { actorFor, inventoryRpc };
