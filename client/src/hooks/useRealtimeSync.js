import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { watchPageChanges } from './watchPageChanges';

export default function useRealtimeSync(tables, onUpdate, pollMs = 0) {
  const latest = useRef(onUpdate);
  useEffect(() => { latest.current = onUpdate; }, [onUpdate]);

  const names = tables.join(',');
  useEffect(() => watchPageChanges(supabase, names ? names.split(',') : [], () => latest.current(), pollMs),
    [names, pollMs]);
}
