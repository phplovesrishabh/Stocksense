let channelId = 0;

// Refresh through the page's existing authorized read, including after missed socket events.
export function watchPageChanges(client, tables, refresh, pollMs) {
  let stopped = false;
  let connected = false;
  let running = false;
  let queued = false;
  let timer;

  function requestRefresh() {
    if (stopped || document.hidden || !navigator.onLine) return;
    if (running) {
      queued = true;
      return;
    }
    if (timer) return;
    timer = setTimeout(async () => {
      timer = undefined;
      running = true;
      try {
        await refresh();
      } finally {
        running = false;
        if (queued) {
          queued = false;
          requestRefresh();
        }
      }
    }, 100);
  }

  const channel = tables.length ? client.channel('page_' + ++channelId) : null;
  for (const table of tables) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, requestRefresh);
  }
  channel?.subscribe(status => {
    connected = status === 'SUBSCRIBED';
    if (connected) requestRefresh();
  });
  window.addEventListener('online', requestRefresh);
  window.addEventListener('focus', requestRefresh);
  document.addEventListener('visibilitychange', requestRefresh);
  const interval = setInterval(() => {
    if ((pollMs || !connected) && !running) requestRefresh();
  }, pollMs || 15000);

  return () => {
    stopped = true;
    clearTimeout(timer);
    clearInterval(interval);
    window.removeEventListener('online', requestRefresh);
    window.removeEventListener('focus', requestRefresh);
    document.removeEventListener('visibilitychange', requestRefresh);
    if (channel) client.removeChannel(channel);
  };
}
