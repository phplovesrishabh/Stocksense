import useRealtimeSync from '../../hooks/useRealtimeSync';
import { useCallback, useState } from 'react';
import PageHeader from '../../components/layout/PageHeader';
import usePageLoad from '../../hooks/usePageLoad';
import api from '../../lib/api';
import { supabase } from '../../lib/supabase';
import useAuthStore from '../../store/authStore';

const labels = { hold: 'Hold', resume: 'Resume', remove: 'Remove from team' };
const explanations = {
  hold: 'Inventory access will pause until a manager resumes it. The member keeps their code.',
  resume: 'This member will regain access to your inventory with the same code.',
  remove: 'This member will lose access and their team code. Their account and past inventory records will be kept. Joining again requires approval.'
};

export default function StaffPage() {
  const managerCode = useAuthStore(state => state.user?.memberCode);
  const [code, setCode] = useState('');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async signal => {
    try {
      const { data } = await api.get('/auth/users', { params: { scope: 'staff', page, code }, signal });
      if (!signal.aborted) setResult(data);
    } catch (err) {
      if (!signal.aborted) setError(err.message);
    }
  }, [code,page]);
  const refresh = usePageLoad(load);
  useRealtimeSync([], refresh, 5000);

  function browse(nextCode, nextPage) {
    setCode(nextCode); setPage(nextPage); setResult(null); setConfirmation(null); setError(''); setNotice('');
  }

  async function apply(member, action) {
    setBusy(true); setError('');
    try {
      const { error } = await supabase.rpc('manage_staff', {
        member_id: member.id, expected_code: member.member_code, action
      });
      if (error) throw error;
      const status = { hold: 'is on hold', resume: 'has active access again', remove: 'has been removed from the team' };
      setNotice(member.full_name + ' ' + status[action] + '.');
      setConfirmation(null);
      setResult(null);
      if (action === 'remove' && result.data.length === 1 && page > 0) setPage(page - 1);
      else await refresh();
    } catch (err) {
      setError(err.message);
      setConfirmation(null);
      await refresh();
    } finally { setBusy(false); }
  }

  return <div className="h-full flex flex-col">
    <PageHeader title="Staff" subtitle="Manage inventory access for your workspace." />
    <div className="overflow-auto p-5 space-y-4">
      <dl className="glass-card p-4">
        <dt className="text-sm text-text-secondary">Your manager team code</dt>
        <dd className="mt-1 font-mono text-xl font-semibold">{managerCode ?? 'Unavailable'}</dd>
      </dl>
      <label className="block max-w-xs">Find by staff code
        <input className="glass-input w-full mt-1" value={code} inputMode="numeric" maxLength={4}
          placeholder="e.g. 0042" disabled={busy}
          onChange={e => { const next = e.target.value.replace(/\D/g,''); if (next !== code) browse(next,0); }} />
      </label>
      {error && <p role="alert">{error} <button className="underline" onClick={() => { setError(''); refresh(); }}>Refresh list</button></p>}
      {notice && <p role="status">{notice}</p>}
      {!result && !error && <p role="status">Loading staff…</p>}
      {result?.data.length === 0 && <p>{code ? 'No staff match that code.' : 'No staff members on this page.'}</p>}
      {result?.data.map(member => <article key={member.id} className="glass-card p-4 flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-40"><strong>{member.full_name}</strong>
          <div className="text-sm text-text-secondary">Code {member.member_code} · {member.membership === 'held' ? 'On hold' : 'Active'}</div>
        </div>
        {confirmation?.id === member.id ? <div className="w-full space-y-3">
          <p>{labels[confirmation.action]} — {member.full_name} ({member.member_code})? {explanations[confirmation.action]}</p>
          <button className="glass-button px-4 py-2" disabled={busy} onClick={() => apply(member,confirmation.action)}>Confirm {labels[confirmation.action].toLowerCase()}</button>
          <button className="ml-4" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button>
        </div> : [member.membership === 'held' ? 'resume' : 'hold','remove'].map(action =>
          <button key={action} disabled={busy} className={'glass-button px-4 py-2 ' + (action === 'remove' ? 'text-rose-300' : '')}
            onClick={() => { setConfirmation({ id:member.id, action }); setNotice(''); setError(''); }}>{labels[action]}</button>)}
      </article>)}
      {result && (page > 0 || result.more) && <div className="flex gap-4">
        <button disabled={!page || busy} onClick={() => browse(code,page-1)}>Previous</button>
        <button disabled={!result.more || busy} onClick={() => browse(code,page+1)}>Next</button>
      </div>}
    </div>
  </div>;
}
