// Client-side API helpers for the dashboard.

// Best-effort IANA timezone from the browser (e.g. "Asia/Kolkata").
export function getTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

// Fetch the full dashboard payload for the given daily goal (ml).
export async function fetchStats(goalMl) {
  const tz = getTimezone();
  const res = await fetch(
    `/api/stats?tz=${encodeURIComponent(tz)}&goal=${encodeURIComponent(goalMl)}`,
    { cache: "no-store" }
  );
  if (!res.ok) {
    let detail = "Request failed";
    try {
      const j = await res.json();
      detail = j.detail || detail;
    } catch {}
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// Log a sip. Omit amountMl for a full tap (server uses ML_PER_TAP).
export async function logSip(amountMl) {
  const body = { source: "web" };
  if (amountMl !== undefined && amountMl !== null) body.amount_ml = amountMl;

  const res = await fetch("/api/log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = "Request failed";
    try {
      const j = await res.json();
      detail = j.detail || detail;
    } catch {}
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }
  return res.json();
}
