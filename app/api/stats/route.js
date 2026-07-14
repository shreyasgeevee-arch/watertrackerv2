import { sql, ensureSchema, applyCors, ML_PER_TAP } from "@/lib/db";

// NOTE: This endpoint is intentionally OPEN — no auth, no token guard.
// Anyone who knows the URL can read your water stats.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function OPTIONS() {
  const headers = applyCors(new Headers());
  return new Response(null, { status: 204, headers });
}

// Decrement a 'YYYY-MM-DD' calendar-date string by one day (tz-safe: we treat
// the string as a pure calendar date and never let local tz shift it).
function prevDay(dayStr) {
  const [y, m, d] = dayStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

// Consecutive days ending today (or yesterday) that met the goal.
// Computed in JS from the daily series so it stays timezone-correct.
function computeStreak(dailyMap, todayStr, goalMl) {
  if (goalMl <= 0) return 0;
  const yesterdayStr = prevDay(todayStr);

  let cursor;
  if ((dailyMap[todayStr] || 0) >= goalMl) {
    cursor = todayStr;
  } else if ((dailyMap[yesterdayStr] || 0) >= goalMl) {
    cursor = yesterdayStr;
  } else {
    return 0;
  }

  let streak = 0;
  while ((dailyMap[cursor] || 0) >= goalMl) {
    streak += 1;
    cursor = prevDay(cursor);
  }
  return streak;
}

export async function GET(request) {
  const headers = applyCors(new Headers({ "Content-Type": "application/json" }));

  try {
    await ensureSchema();

    const { searchParams } = new URL(request.url);
    const tz = searchParams.get("tz") || "UTC";
    const goalMl = Math.max(1, Math.round(Number(searchParams.get("goal")) || 3000));

    // Validate the timezone by asking Postgres to use it. Fall back to UTC on error.
    let safeTz = tz;
    try {
      await sql`SELECT now() AT TIME ZONE ${safeTz}`;
    } catch {
      safeTz = "UTC";
    }

    // Local "today" as a YYYY-MM-DD string, computed in the caller's timezone.
    const [{ today_str }] = await sql`
      SELECT to_char((now() AT TIME ZONE ${safeTz})::date, 'YYYY-MM-DD') AS today_str
    `;

    // Daily totals grouped by local calendar date, ascending.
    const dailyRows = await sql`
      SELECT
        to_char((logged_at AT TIME ZONE ${safeTz})::date, 'YYYY-MM-DD') AS day,
        SUM(amount_ml)::int AS total_ml,
        COUNT(*)::int        AS taps
      FROM water_logs
      GROUP BY 1
      ORDER BY 1 ASC
    `;
    const daily = dailyRows.map((r) => ({
      day: r.day,
      total_ml: r.total_ml,
      taps: r.taps,
    }));

    // Taps by local hour of day (0..23).
    const hourRows = await sql`
      SELECT
        EXTRACT(HOUR FROM (logged_at AT TIME ZONE ${safeTz}))::int AS hour,
        COUNT(*)::int         AS taps,
        SUM(amount_ml)::int   AS total_ml
      FROM water_logs
      GROUP BY 1
      ORDER BY 1 ASC
    `;
    const hourMap = new Map(hourRows.map((r) => [r.hour, r]));
    const by_hour = Array.from({ length: 24 }, (_, hour) => {
      const r = hourMap.get(hour);
      return {
        hour,
        taps: r ? r.taps : 0,
        total_ml: r ? r.total_ml : 0,
      };
    });

    // Recent logs, newest first (cap at 1000).
    const logs = await sql`
      SELECT id, amount_ml, source, logged_at
      FROM water_logs
      ORDER BY logged_at DESC
      LIMIT 1000
    `;

    // Derive scalar totals from the daily series (single source of truth).
    const dailyMap = {};
    let allTimeMl = 0;
    let allTimeTaps = 0;
    for (const d of daily) {
      dailyMap[d.day] = d.total_ml;
      allTimeMl += d.total_ml;
      allTimeTaps += d.taps;
    }
    const active_days = daily.length;
    const avg_per_active_day_ml = active_days
      ? Math.round(allTimeMl / active_days)
      : 0;

    // first_log = earliest timestamp (from the newest-first logs list, that's the last one).
    const first_log = logs.length ? logs[logs.length - 1].logged_at : null;

    // Today's numbers, pulled from the local daily map.
    const todayEntry = daily.find((d) => d.day === today_str);
    const today = {
      total_ml: todayEntry ? todayEntry.total_ml : 0,
      taps: todayEntry ? todayEntry.taps : 0,
    };

    const streak = computeStreak(dailyMap, today_str, goalMl);

    const payload = {
      tz: safeTz,
      goal_ml: goalMl,
      ml_per_tap: ML_PER_TAP,
      today,
      totals: {
        total_ml: allTimeMl,
        taps: allTimeTaps,
        first_log,
        avg_per_active_day_ml,
        active_days,
        streak,
      },
      daily,
      by_hour,
      logs,
    };

    return new Response(JSON.stringify(payload), { status: 200, headers });
  } catch (err) {
    console.error("[/api/stats] error:", err);
    return new Response(
      JSON.stringify({ ok: false, detail: err?.message || "Failed to load stats" }),
      { status: 500, headers }
    );
  }
}
