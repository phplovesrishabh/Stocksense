import { timeLabel } from '../../lib/inventoryFormat';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import useAuthStore from '../../store/authStore';
import TeamChoice from './TeamChoice';

export default function TeamEnrollment({ initial }) {
  const { user, session, _resolveSession, signOut } = useAuthStore();
  const navigate = useNavigate();
  const [choice,setChoice] = useState(initial || { role:'staff', manager:'', code:'' });
  const [code,setCode] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data.session) await _resolveSession(data.session,new AbortController().signal);
  }, [_resolveSession]);
  useEffect(() => {
    if (user?.membership === 'active') navigate('/dashboard', { replace:true });
    if (!['pending','held'].includes(user?.membership)) return;
    const timer = setInterval(() => refresh().catch(err => setError(err.message)), 5000);
    return () => clearInterval(timer);
  }, [user?.membership,refresh,navigate]);
  const [request, setRequest] = useState(null);
  useEffect(() => {
    if (user?.membership !== 'pending') return;
    const controller = new AbortController();
    supabase.rpc('my_pending_request').abortSignal(controller.signal).maybeSingle().then(({data,error}) => {
      if (controller.signal.aborted) return;
      if (error) setError(error.message);
      else setRequest(data);
    });
    return () => controller.abort();
  }, [user?.id, user?.membership]);

  async function withdraw() {
    setBusy(true); setError('');
    try {
      const { error } = await supabase.rpc('withdraw_membership_request');
      if (error) throw error;
      setRequest(null);
      setChoice({ role:'staff', manager:'', code:'' });
    } catch (err) { setError(err.message); }
    finally {
      try { await refresh(); } catch (err) { setError(err.message); }
      setBusy(false);
    }
  }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const result = user.membership === 'confirm'
        ? await supabase.rpc('confirm_manager_code',{ code })
        : await supabase.rpc('begin_membership',{ choice:choice.role, manager_id:choice.manager || null, join_code:choice.code });
      if (result.error) throw result.error;
      await refresh();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  if (!session || !user) return <p role="status">Loading your account…</p>;
  return <section className="mx-auto my-10 max-w-md space-y-5 rounded-xl glass-card p-7 text-white">
    <h1 className="text-xl font-bold">Your inventory workspace</h1>
    {user.membership === 'held' ? <p>Your manager has put your team access on hold. This page updates when access resumes.</p> : user.membership === 'pending' ? <div className="space-y-3">
      <p role="status">Pending approval</p>
      {request && <><p>Requested to join {request.manager_name || 'unavailable manager'}</p>
        <p>{request.requested_at ? timeLabel(request.requested_at) : 'Submission time unavailable for this earlier request.'}</p></>}
      <button className="glass-button px-4 py-2" disabled={busy} onClick={withdraw}>Withdraw request</button>
    </div> :
      <form className="space-y-4" onSubmit={submit}>
        {user.membership === 'confirm' ? <>
          <p>Your manager code is <strong className="font-mono">{user.memberCode}</strong>. Share it with staff after activation.</p>
          <label>Confirm your four-digit code<input className="glass-input w-full" inputMode="numeric" maxLength={4} value={code} onChange={e => setCode(e.target.value)} /></label>
        </> : <>
          {user.membership === 'removed' && <p>You were removed from your team. You can request to join a team again.</p>}
          {user.membership === 'declined' && <p>Your request was declined. You can request another team.</p>}
          <TeamChoice choice={choice} onChange={setChoice} />
        </>}
        <button disabled={busy} className="glass-button px-4 py-2">{user.membership === 'confirm' ? 'Activate workspace' : choice.role === 'manager' ? 'Generate my code' : 'Request to join'}</button>
      </form>}
    {error && <p role="alert">{error}</p>}
    <button onClick={() => signOut().then(() => navigate('/login'))}>Sign out</button>
  </section>;
}
