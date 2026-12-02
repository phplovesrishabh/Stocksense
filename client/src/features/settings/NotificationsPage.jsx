import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import usePageLoad from '../../hooks/usePageLoad';
import PageHeader from '../../components/layout/PageHeader';

export default function NotificationsPage() {
  const [requests,setRequests] = useState(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const { data,error } = await supabase.rpc('membership_requests');
    if (error) setError(error.message);
    else { setRequests(data); setError(''); }
  },[]);
  usePageLoad(refresh);
  useEffect(() => { const timer=setInterval(refresh,5000); return () => clearInterval(timer); },[refresh]);
  async function review(applicant,accept) {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('review_membership',{applicant,accept});
      if (error) setError(error.message); else await refresh();
    } finally { setBusy(false); }
  }
  return <><PageHeader title="Notifications" subtitle="Review requests to join your inventory team." />
    <div className="p-6 space-y-3">{error && <p role="alert">{error}</p>}
      {requests === null ? 'Loading requests…' : !requests.length ? 'No pending requests.' :
        requests.map(r => <article key={r.applicant} className="glass-card flex flex-wrap items-center gap-4 p-4">
          <span className="flex-1">{r.display_name} ({r.email}) wants to join your team.</span>
          <button className="glass-button px-3 py-2" disabled={busy} onClick={() => review(r.applicant,true)}>Accept</button>
          <button className="glass-button px-3 py-2" disabled={busy} onClick={() => review(r.applicant,false)}>Decline</button>
        </article>)}
    </div></>;
}
