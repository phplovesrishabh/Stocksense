import { create } from 'zustand';
import { supabase } from '../lib/supabase';

/**
 * useAuthStore — global auth state managed by Zustand.
 *
 * Fields:
 *   session  — raw Supabase session (null if logged out)
 *   user     — { id, email, role, fullName } derived from session + profile
 *   loading  — true while the initial session is being resolved
 *
 * Actions:
 *   initialize()  — called once at app mount to restore session
 *   setSession()  — called by Supabase onAuthStateChange listener
 *   signOut()     — logs user out and clears state
 */
const useAuthStore = create((set, get) => ({
  session: null,
  user:    null,
  loading: true,

  /**
   * Restore session on app load and subscribe to auth state changes.
   * Returns the unsubscribe function — call it on unmount.
   */
  initialize: () => {
    let pending;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      pending?.abort();
      pending = new AbortController();
      const { signal } = pending;
      if (!session) {
        set({ session: null, user: null, loading: false });
        return;
      }
      if (get().user?.id !== session.user.id) set({ session, user: null, loading: true });
      // Resolve outside the auth callback so the profile read can acquire the session lock.
      setTimeout(() => { if (!signal.aborted) get()._resolveSession(session, signal); }, 0);
    });
    let refreshing = false;
    const refreshStaff = async () => {
      const { session, user } = get();
      if (refreshing || !navigator.onLine || !session || user?.role !== 'staff' || user.membership !== 'active' || document.hidden) return;
      pending?.abort();
      pending = new AbortController();
      refreshing = true;
      try { await get()._resolveSession(session, pending.signal); }
      finally { refreshing = false; }
    };
    const timer = setInterval(refreshStaff, 5000);
    window.addEventListener('focus', refreshStaff);
    window.addEventListener('online', refreshStaff);
    document.addEventListener('visibilitychange', refreshStaff);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refreshStaff);
      window.removeEventListener('online', refreshStaff);
      document.removeEventListener('visibilitychange', refreshStaff);
      pending?.abort();
      subscription.unsubscribe();
    };
  },

  /**
   * Internal — resolves a raw Supabase session into a user profile.
   */
  _resolveSession: async (session, signal) => {
    if (!session) {
      set({ session: null, user: null, loading: false });
      return;
    }

    // Fetch user_profiles row for role + display name
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('role, full_name, membership, member_code, team_id')
      .eq('id', session.user.id)
      .abortSignal(signal)
      .single();
    if (signal.aborted) return;

    set({
      session,
      user: {
        id:       session.user.id,
        email:    session.user.email,
        membership: profile?.membership,
        memberCode: profile?.member_code,
        teamId: profile?.team_id,
        role:     profile?.role     ?? 'staff',
        fullName: profile?.full_name ?? '',
        avatarUrl: session.user.user_metadata?.avatar_url || '',
      },
      loading: false,
    });
  },

  /**
   * Sign the current user out.
   */
  signOut: async () => {
    await supabase.auth.signOut();
    set({ session: null, user: null });
  },
}));

export default useAuthStore;
