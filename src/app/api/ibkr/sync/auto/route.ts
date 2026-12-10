import { autoSyncDue, runSync } from '@/lib/ibkr/sync';
import { errorResponse, requireMember } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Called by the Fund page when it opens. Any signed-in member can call it, but it
 * only reaches IBKR when the data is more than ~20 hours old and no sync has been
 * tried in the last 15 minutes, so at most about one automatic sync a day.
 */
export async function POST(req: Request) {
  try {
    await requireMember(req);
    const { due, reason } = await autoSyncDue();
    if (!due) return Response.json({ ok: true, synced: false, reason });
    const res = await runSync('auto');
    const body = await res.json();
    return Response.json({ ...body, synced: body.ok === true }, { status: res.status });
  } catch (err) {
    return errorResponse(err);
  }
}
