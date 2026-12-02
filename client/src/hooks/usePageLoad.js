import { useCallback, useEffect, useRef } from 'react';

// A new filter, refresh or route supersedes any request still in flight.
export default function usePageLoad(load) {
  const active = useRef(null);
  const refresh = useCallback(() => {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    return load(request.signal);
  }, [load]);

  useEffect(() => {
    refresh();
    return () => active.current?.abort();
  }, [refresh]);

  return refresh;
}
