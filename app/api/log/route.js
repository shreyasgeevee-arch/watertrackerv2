import { sql, ensureSchema, applyCors, ML_PER_TAP } from "@/lib/db";

// NOTE: These endpoints are intentionally OPEN — no auth, no token guard.
// Anyone who knows the URL can read and write your water logs.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Preflight for the browser / Shortcut CORS check.
export async function OPTIONS() {
  const headers = applyCors(new Headers());
  return new Response(null, { status: 204, headers });
}

export async function POST(request) {
  const headers = applyCors(new Headers({ "Content-Type": "application/json" }));

  try {
    await ensureSchema();

    // The body is OPTIONAL. No body at all => log one full tap (ML_PER_TAP).
    let body = {};
    try {
      const text = await request.text();
      if (text && text.trim()) body = JSON.parse(text);
    } catch {
      // Malformed / empty JSON — treat as an empty body, i.e. a full tap.
      body = {};
    }

    // Sanitize amount: round to an integer, clamp to a sane range.
    let amountMl = ML_PER_TAP;
    if (body.amount_ml !== undefined && body.amount_ml !== null) {
      const n = Math.round(Number(body.amount_ml));
      if (Number.isFinite(n)) {
        amountMl = Math.max(1, Math.min(n, 100000)); // 1 ml .. 100 L guardrails
      }
    }

    // Sanitize source: short string, default 'nfc'.
    let source = "nfc";
    if (typeof body.source === "string" && body.source.trim()) {
      source = body.source.trim().slice(0, 32);
    }

    const [logged] = await sql`
      INSERT INTO water_logs (amount_ml, source)
      VALUES (${amountMl}, ${source})
      RETURNING id, amount_ml, source, logged_at
    `;

    // Today's running total (server-local day is fine for this quick echo).
    const [{ today_total_ml }] = await sql`
      SELECT COALESCE(SUM(amount_ml), 0)::int AS today_total_ml
      FROM water_logs
      WHERE logged_at::date = now()::date
    `;

    return new Response(
      JSON.stringify({ ok: true, logged, today_total_ml }),
      { status: 200, headers }
    );
  } catch (err) {
    console.error("[/api/log] error:", err);
    return new Response(
      JSON.stringify({ ok: false, detail: err?.message || "Failed to log water" }),
      { status: 500, headers }
    );
  }
}

// Explicitly reject anything else with 405.
export async function GET() {
  const headers = applyCors(new Headers({ "Content-Type": "application/json" }));
  return new Response(
    JSON.stringify({ ok: false, detail: "Method not allowed. Use POST." }),
    { status: 405, headers }
  );
}
