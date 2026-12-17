import { useEffect, useRef, useState } from 'react';
import {
  cacheHistory, listRecords, mode, orderRecords, readCounts, readLocalRecords, recordKey, saveRecord, syncRecords,
} from './repository.js';

const connected = mode === 'cloud';

function mergedRecords(...groups) {
  return orderRecords([...new Map(groups.flat().map((record) => [recordKey(record), record])).values()]);
}

export function useFieldRecords(user) {
  const [recent, setRecent] = useState([]);
  const [recentNext, setRecentNext] = useState(null);
  const [counts, setCounts] = useState(null);
  const [queued, setQueued] = useState([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [filter, setFilter] = useState('all');
  const [history, setHistory] = useState({});
  const [historyLoading, setHistoryLoading] = useState(false);
  const queue = useRef([]);
  const active = useRef(false);
  const refreshing = useRef(false);
  const refreshAgain = useRef(false);
  const sending = useRef(false);
  const fetchingHistory = useRef(new Set());
  const retry = useRef({ failures: 0, nextAt: 0 });

  function replaceQueue(records) {
    queue.current = records;
    if (active.current) setQueued(records);
  }

  async function refresh() {
    if (!connected || !navigator.onLine) return;
    if (refreshing.current) {
      refreshAgain.current = true;
      return;
    }
    refreshing.current = true;
    setLoadError('');
    try {
      const [page, totals] = await Promise.allSettled([listRecords(user, null, 'all'), readCounts(user)]);
      if (!active.current) return;
      const snapshot = {};
      if (page.status === 'fulfilled') {
        snapshot.recent = page.value.records;
        setRecent(page.value.records);
        setRecentNext(page.value.next);
      } else {
        setLoadError('Could not refresh from Supabase. Device records are still available.');
      }
      if (totals.status === 'fulfilled') {
        snapshot.counts = totals.value;
        setCounts(totals.value);
      }
      if (Object.keys(snapshot).length) await cacheHistory(user, snapshot);
    } catch {
      if (active.current) setLoadError('The latest records could not be cached on this device.');
    } finally {
      refreshing.current = false;
      if (active.current) {
        setInitialLoading(false);
        if (refreshAgain.current) {
          refreshAgain.current = false;
          refresh();
        }
      }
    }
  }

  async function syncNow(force = true) {
    if (!connected || !active.current || !navigator.onLine || sending.current || !queue.current.length) return;
    if (!force && Date.now() < retry.current.nextAt) return;
    sending.current = true;
    setSyncing(true);
    let synced = false;
    try {
      await syncRecords(user, queue.current, (record) => {
        synced = true;
        replaceQueue(queue.current.filter(({ id }) => id !== record.id));
        if (active.current) setRecent((current) => mergedRecords(current, [record]));
      }, () => active.current && navigator.onLine);
      retry.current = { failures: 0, nextAt: 0 };
    } catch {
      const failures = retry.current.failures + 1;
      retry.current = { failures, nextAt: Date.now() + Math.min(120000, 5000 * 2 ** (failures - 1)) };
    } finally {
      sending.current = false;
      if (active.current) {
        setSyncing(false);
        if (synced) refresh();
      }
    }
  }

  useEffect(() => {
    active.current = true;
    async function loadDevice() {
      try {
        const local = await readLocalRecords(user);
        if (!active.current) return;
        setRecent(local.recent);
        setCounts(local.counts);
        replaceQueue(local.queued);
      } catch {
        if (active.current) setLoadError('Device history could not be opened.');
      } finally {
        if (active.current) {
          setInitialLoading(false);
          if (connected) {
            refresh();
            syncNow();
          }
        }
      }
    }

    function onConnection() {
      setOnline(navigator.onLine);
      if (queue.current.length) syncNow();
      else refresh();
    }

    function onVisible() {
      if (!document.hidden) onConnection();
    }

    loadDevice();
    if (connected) {
      window.addEventListener('online', onConnection);
      window.addEventListener('offline', onConnection);
      document.addEventListener('visibilitychange', onVisible);
    }
    const timer = connected && setInterval(() => {
      if (!document.hidden) syncNow(false);
    }, 5000);
    return () => {
      active.current = false;
      if (timer) clearInterval(timer);
      window.removeEventListener('online', onConnection);
      window.removeEventListener('offline', onConnection);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user.id]);

  async function save(input) {
    const record = await saveRecord(user, input);
    if (connected) {
      replaceQueue(mergedRecords(queue.current, [record]));
      syncNow(false);
    } else {
      setRecent((current) => mergedRecords(current, [record]));
    }
  }

  async function fetchHistory(kind, before) {
    if (!connected || !navigator.onLine || fetchingHistory.current.has(kind)) return;
    fetchingHistory.current.add(kind);
    setHistoryLoading(true);
    setLoadError('');
    try {
      const { records, next } = await listRecords(user, before, kind);
      if (active.current) {
        setHistory((current) => ({
          ...current,
          [kind]: { items: mergedRecords(before ? current[kind]?.items ?? [] : [], records), next },
        }));
      }
    } catch {
      if (active.current) setLoadError('Could not load more records from Supabase.');
    } finally {
      fetchingHistory.current.delete(kind);
      if (active.current) setHistoryLoading(fetchingHistory.current.size > 0);
    }
  }

  const remoteIds = new Set(recent.map(recordKey));
  const recentAndQueued = mergedRecords(recent, queued.map((record) => ({
    ...record, pendingSync: !remoteIds.has(recordKey(record)),
  })));
  const current = history[filter];
  const historyRecords = mergedRecords(current?.items ?? [], recentAndQueued)
    .filter((record) => filter === 'all' || record.kind === filter);
  const next = current ? current.next : recentNext;

  function selectFilter(kind) {
    setFilter(kind);
    if (kind !== 'all' && !history[kind]) fetchHistory(kind, null);
  }

  return {
    recent: recentAndQueued,
    counts,
    queued,
    syncing,
    online,
    historyRecords,
    historyLoading,
    filter,
    selectFilter,
    hasOlder: connected && online && (Boolean(next) || (filter !== 'all' && !current)),
    loadOlder: () => fetchHistory(filter, current ? next : filter === 'all' ? recentNext : null),
    initialLoading,
    loadError,
    refresh,
    syncNow,
    save,
  };
}
