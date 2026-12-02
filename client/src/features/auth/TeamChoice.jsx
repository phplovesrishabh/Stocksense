import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

export default function TeamChoice({ choice, onChange }) {
  const [directory, setDirectory] = useState([]);
  const [status, setStatus] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (choice.role !== 'staff') return;
    const controller = new AbortController();
    async function load() {
      const managers = [];
      for (let offset = 0; ; offset += 250) {
        const { data, error } = await supabase.rpc('manager_directory').range(offset, offset + 249).abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) { setStatus('Could not load the manager directory.'); return; }
        managers.push(...data);
        if (data.length < 250) break;
      }
      setDirectory(managers);
      setStatus(managers.length ? '' : 'No active managers yet.');
    }
    load();
    return () => controller.abort();
  }, [choice.role, attempt]);
  return <fieldset className="space-y-3">
    <legend className="text-sm font-medium">Account type</legend>
    <div className="flex gap-5">{['manager','staff'].map(role => <label key={role} className="capitalize">
      <input type="radio" name="account-type" checked={choice.role === role}
        onChange={() => onChange({ ...choice, role })} /> {role}
    </label>)}</div>
    {choice.role === 'manager' ? <p className="text-sm text-slate-400">Create your own inventory workspace.</p> : <>
      <label className="block">Manager<select className="glass-input w-full" value={choice.manager}
        onChange={e => onChange({ ...choice, manager:e.target.value })}>
        <option value="">Choose a manager</option>
        {directory.map(m => <option key={m.manager_id} value={m.manager_id}>{m.display_name} · {m.manager_id.slice(0,8)}</option>)}
      </select></label>
      {status && <p role="status">{status} <button type="button" onClick={() => setAttempt(n => n+1)}>Refresh</button></p>}
      <label className="block">Four-digit team code<input className="glass-input w-full" inputMode="numeric" maxLength={4}
        value={choice.code} onChange={e => onChange({ ...choice, code:e.target.value.replace(/\D/g,'') })} /></label>
      <p className="text-sm text-slate-400">Use a code from this manager or an approved staff member. The manager reviews your request.</p>
    </>}
  </fieldset>;
}
