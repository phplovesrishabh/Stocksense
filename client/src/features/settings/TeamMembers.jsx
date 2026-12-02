import { useCallback, useState } from 'react';
import api from '../../lib/api';
import usePageLoad from '../../hooks/usePageLoad';

export default function TeamMembers() {
  const [page, setPage] = useState(0);
  const [members, setMembers] = useState(null);
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async signal => {
    try {
      const { data } = await api.get('/auth/users', { params: { page }, signal });
      setMembers(data.data);
      setMore(data.more);
      setError('');
    } catch (err) {
      if (!signal.aborted) setError(err.message);
    }
  }, [page]);
  const refresh = usePageLoad(load);

  function changePage(next) {
    setSelected(null);
    setMembers(null);
    setNotice('');
    setPage(next);
  }

  async function promote(member) {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.patch('/auth/users/' + member.id + '/role', { role: 'manager' });
      setMembers(rows => rows.map(row => row.id === member.id ? { ...row, ...data.data } : row));
      setSelected(null);
      setNotice(member.full_name + ' is now a manager.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return <section className="glass-card p-6 space-y-4">
    <h2 className="text-lg font-semibold">Team members</h2>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error} <button className="underline" onClick={refresh}>Refresh list</button></p>}
    {!members && !error && <p role="status">Loading members…</p>}
    {members?.map(member => <article key={member.id} className="flex flex-wrap items-center gap-4 border-t border-white/10 py-3">
      <div className="flex-1"><strong>{member.full_name}</strong><div className="text-sm text-text-secondary">Member code {member.member_code} · <span className="capitalize">{member.role}</span></div></div>
      {member.role === 'staff' && (selected === member.id ? <div className="w-full space-y-3">
        <p>Give {member.full_name} manager access to this workspace? They will be able to approve stock adjustments, review join requests, and promote other staff.</p>
        <button disabled={saving} className="glass-button px-4 py-2" onClick={() => promote(member)}>{saving ? 'Promoting…' : 'Confirm promotion'}</button>
        <button disabled={saving} className="ml-4" onClick={() => setSelected(null)}>Cancel</button>
      </div> : <button disabled={saving} className="glass-button px-4 py-2" onClick={() => { setSelected(member.id); setNotice(''); setError(''); }}>Promote to Manager</button>)}
    </article>)}
    {members && (page > 0 || more) && <div className="flex gap-4">
      <button disabled={saving || !page} onClick={() => changePage(page - 1)}>Previous</button>
      <button disabled={saving || !more} onClick={() => changePage(page + 1)}>Next</button>
    </div>}
  </section>;
}
