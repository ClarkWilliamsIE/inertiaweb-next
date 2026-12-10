import { runSync } from '@/lib/ibkr/sync';
import { errorResponse, HttpError, isAdminEmail, requireMember } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return runSync('cron');
}

/** "Sync now" from the admin page. Optional body { from: 'yyyyMMdd', to: 'yyyyMMdd' }. */
export async function POST(req: Request) {
  try {
    const { user } = await requireMember(req);
    if (!isAdminEmail(user.email)) throw new HttpError(403, 'Only Winnerland admins can run a sync.');
    let range: { from?: string; to?: string } | undefined;
    try {
      const body = await req.json();
      const ok = (v: unknown) => (typeof v === 'string' && /^\d{8}$/.test(v) ? v : undefined);
      range = { from: ok(body?.from), to: ok(body?.to) };
    } catch {
      range = undefined;
    }
    return await runSync('manual', range);
  } catch (err) {
    return errorResponse(err);
  }
}
