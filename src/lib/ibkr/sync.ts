import { fetchFlexStatement, flexConfig } from '@/lib/ibkr/flex';
import { parseFlexStatement } from '@/lib/ibkr/parse';
import { finishSyncRun, startSyncRun, storeFlexResult } from '@/lib/ibkr/store';
import { getServiceSupabase } from '@/lib/supabase/server';

/** A sync counts as stale once the last successful one is this old. */
export const AUTO_SYNC_STALE_MS = 20 * 60 * 60 * 1000;
/** Don't start another automatic sync within this long of any attempt (success, error or still running). */
export const AUTO_SYNC_COOLDOWN_MS = 15 * 60 * 1000;

/** Pull the Flex statement from IBKR, store it, and log the run in pf_sync_runs. */
export async function runSync(trigger: string, range?: { from?: string; to?: string }) {
  const db = getServiceSupabase();
  const runId = await startSyncRun(db, trigger);
  try {
    const { token, queryId } = flexConfig();
    const xml = await fetchFlexStatement({ token, queryId, fromDate: range?.from, toDate: range?.to, timeoutMs: 45_000 });
    const parsed = parseFlexStatement(xml);
    const counts = await storeFlexResult(db, parsed);
    const message = `Imported ${counts.navDays} days of account value, ${counts.positions} holdings, ${counts.trades} trades and ${counts.cashTransactions} cash movements.`;
    await finishSyncRun(db, runId, 'success', message, counts);
    return Response.json({ ok: true, message, counts });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await finishSyncRun(db, runId, 'error', message);
    return Response.json({ ok: false, error: message }, { status: 502 });
  }
}

/**
 * Decide whether an automatic (page-open) sync should run: only when the last
 * successful sync is stale and nothing has been tried very recently.
 */
export async function autoSyncDue(): Promise<{ due: boolean; reason: string }> {
  const db = getServiceSupabase();
  const now = Date.now();

  const [{ data: lastOk }, { data: lastAny }] = await Promise.all([
    db
      .from('pf_sync_runs')
      .select('started_at,finished_at')
      .eq('status', 'success')
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.from('pf_sync_runs').select('started_at').order('started_at', { ascending: false }).limit(1).maybeSingle(),
  ]);

  const okAt = lastOk ? Date.parse((lastOk.finished_at ?? lastOk.started_at) as string) : 0;
  if (now - okAt < AUTO_SYNC_STALE_MS) return { due: false, reason: 'fresh' };

  const anyAt = lastAny ? Date.parse(lastAny.started_at as string) : 0;
  if (now - anyAt < AUTO_SYNC_COOLDOWN_MS) return { due: false, reason: 'recent-attempt' };

  return { due: true, reason: 'stale' };
}
