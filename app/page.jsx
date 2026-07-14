"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  CartesianGrid,
} from "recharts";
import { fetchStats, logSip, getTimezone } from "@/lib/api";

const DEFAULT_GOAL_ML = 3000;
const REFRESH_MS = 30000;

/* ---------- small formatting helpers ---------- */

// ml -> liters string, dropping a trailing ".0" (e.g. 2500 -> "2.5", 3000 -> "3").
function toL(ml) {
  const l = (ml || 0) / 1000;
  return Number.isInteger(l) ? String(l) : l.toFixed(1);
}

// 24h hour -> "2pm", "12am", etc.
function hour12(h) {
  const ampm = h < 12 ? "am" : "pm";
  let hr = h % 12;
  if (hr === 0) hr = 12;
  return `${hr}${ampm}`;
}

// Local YYYY-MM-DD for "today" (browser timezone).
function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${da}`;
}

// Decrement a YYYY-MM-DD calendar string by one day.
function prevDay(dayStr) {
  const [y, m, d] = dayStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

// Friendly relative time for a log timestamp.
function relTime(iso) {
  const d = new Date(iso);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((today - dDay) / 86400000);
  if (diffDays === 0) return `Today ${time}`;
  if (diffDays === 1) return `Yesterday ${time}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

/* ---------- chart tooltips ---------- */

function HourTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const p = payload[0].payload;
  return (
    <div className="recharts-tooltip-glass">
      <div className="rt-label">{hour12(p.hour)}</div>
      <div>
        {p.taps} tap{p.taps === 1 ? "" : "s"} · {toL(p.total_ml)} L
      </div>
    </div>
  );
}

function TrendTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const p = payload[0].payload;
  return (
    <div className="recharts-tooltip-glass">
      <div className="rt-label">{p.label}</div>
      <div>{p.liters} L</div>
    </div>
  );
}

/* ---------- goal ring ---------- */

function GoalRing({ todayMl, goalMl }) {
  const pct = goalMl > 0 ? Math.min(1, todayMl / goalMl) : 0;
  const reached = todayMl >= goalMl && goalMl > 0;
  const r = 104;
  const C = 2 * Math.PI * r;
  const offset = C * (1 - pct);
  const pctLabel = Math.round((goalMl > 0 ? todayMl / goalMl : 0) * 100);

  return (
    <div className="ring-wrap">
      <svg width="240" height="240" viewBox="0 0 240 240">
        <defs>
          <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--cyan)" />
            <stop offset="100%" stopColor="var(--green)" />
          </linearGradient>
        </defs>
        <circle
          cx="120"
          cy="120"
          r={r}
          fill="none"
          stroke="rgba(120,160,220,0.12)"
          strokeWidth="16"
        />
        <circle
          className="ring-fg"
          cx="120"
          cy="120"
          r={r}
          fill="none"
          stroke="url(#ringGrad)"
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={offset}
          transform="rotate(-90 120 120)"
        />
      </svg>
      <div className="ring-center">
        <div className="ring-liters">
          {toL(todayMl)}
          <span> / {toL(goalMl)} L</span>
        </div>
        <div className="ring-sub">
          {reached ? "Goal reached 🎉" : `${pctLabel}% of goal`}
        </div>
        <div className="ring-goal">Today</div>
      </div>
    </div>
  );
}

/* ---------- calendar heatmap ---------- */

const WEEKS = 26;

function heatLevel(t, goal) {
  if (!t) return 0;
  const p = t / goal;
  if (p < 0.25) return 1;
  if (p < 0.5) return 2;
  if (p < 1) return 3;
  return 4;
}

function buildHeatmap(dailyMap, goalMl) {
  const end = todayStr();
  // Find weekday of end (0=Sun).
  const [ey, em, ed] = end.split("-").map(Number);
  const endWeekday = new Date(Date.UTC(ey, em - 1, ed)).getUTCDay();

  // Start on the Sunday that begins the (WEEKS-1) weeks before this week.
  let start = end;
  for (let i = 0; i < endWeekday + (WEEKS - 1) * 7; i++) start = prevDay(start);

  const columns = [];
  let cursor = start;
  let prevMonth = null;
  for (let c = 0; c < WEEKS; c++) {
    const days = [];
    let monthLabel = "";
    for (let r = 0; r < 7; r++) {
      if (cursor > end) break; // don't render future days
      const total = dailyMap[cursor] || 0;
      const [yy, mm, dd] = cursor.split("-").map(Number);
      if (r === 0) {
        if (mm !== prevMonth) {
          monthLabel = new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString(
            [],
            { month: "short" }
          );
          prevMonth = mm;
        }
      }
      days.push({
        day: cursor,
        total,
        level: heatLevel(total, goalMl),
        pretty: new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString([], {
          month: "short",
          day: "numeric",
        }),
      });
      cursor = nextDay(cursor);
    }
    columns.push({ days, monthLabel });
  }
  return columns;
}

function nextDay(dayStr) {
  const [y, m, d] = dayStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

/* ---------- main page ---------- */

export default function Page() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [logging, setLogging] = useState(false);
  const [goalMl, setGoalMl] = useState(DEFAULT_GOAL_ML);
  const goalRef = useRef(DEFAULT_GOAL_ML);
  const tz = typeof window !== "undefined" ? getTimezone() : "UTC";

  // Load persisted goal once on mount.
  useEffect(() => {
    const saved = Number(window.localStorage.getItem("goalMl"));
    if (Number.isFinite(saved) && saved > 0) {
      setGoalMl(saved);
      goalRef.current = saved;
    }
  }, []);

  async function load(showSpinner = false) {
    if (showSpinner) setLoading(true);
    try {
      const data = await fetchStats(goalRef.current);
      setStats(data);
      setError(null);
    } catch (err) {
      setError(err.message || "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  // Initial fetch + 30s auto-refresh.
  useEffect(() => {
    load(true);
    const id = setInterval(() => load(false), REFRESH_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLog() {
    setLogging(true);
    try {
      await logSip(); // full tap
      await load(false);
    } catch (err) {
      setError(err.message || "Couldn't log water");
    } finally {
      setLogging(false);
    }
  }

  function changeGoal() {
    const cur = (goalRef.current / 1000).toString();
    const input = window.prompt("Set your daily goal (in liters):", cur);
    if (input === null) return;
    const liters = Number(input);
    if (!Number.isFinite(liters) || liters <= 0) return;
    const ml = Math.round(liters * 1000);
    setGoalMl(ml);
    goalRef.current = ml;
    window.localStorage.setItem("goalMl", String(ml));
    load(false);
  }

  /* ----- derived view data (safe on empty DB) ----- */

  const dailyMap = useMemo(() => {
    const map = {};
    if (stats?.daily) for (const d of stats.daily) map[d.day] = d.total_ml;
    return map;
  }, [stats]);

  const trendData = useMemo(() => {
    const out = [];
    let day = todayStr();
    const days = [];
    for (let i = 0; i < 30; i++) {
      days.push(day);
      day = prevDay(day);
    }
    days.reverse();
    for (const d of days) {
      const [, mm, dd] = d.split("-").map(Number);
      out.push({
        day: d,
        label: `${mm}/${dd}`,
        liters: Number((((dailyMap[d] || 0) / 1000)).toFixed(2)),
      });
    }
    return out;
  }, [dailyMap]);

  const byHour = stats?.by_hour || [];
  const peakHour = useMemo(() => {
    let best = null;
    for (const h of byHour) {
      if (h.taps > 0 && (!best || h.taps > best.taps)) best = h;
    }
    return best;
  }, [byHour]);

  const heatColumns = useMemo(
    () => buildHeatmap(dailyMap, goalMl),
    [dailyMap, goalMl]
  );

  const recentLogs = (stats?.logs || []).slice(0, 8);
  const goalL = goalMl / 1000;

  /* ----- loading state ----- */
  if (loading && !stats) {
    return (
      <>
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="center-load">
          <div className="spinner" />
          <div>Filling your dashboard…</div>
        </div>
      </>
    );
  }

  const today = stats?.today || { total_ml: 0, taps: 0 };
  const totals = stats?.totals || {
    total_ml: 0,
    taps: 0,
    avg_per_active_day_ml: 0,
    active_days: 0,
    streak: 0,
  };
  const mlPerTap = stats?.ml_per_tap || 1000;

  return (
    <>
      <div className="orb orb-1" />
      <div className="orb orb-2" />

      <div className="wrap">
        {/* Header */}
        <header className="header">
          <div className="brand">
            <div className="drop">💧</div>
            <div>
              <h1>Water Tracker</h1>
              <p>Tap. Sip. Track.</p>
            </div>
          </div>
          <button className="goal-pill" onClick={changeGoal} title="Change daily goal">
            Goal <strong>{toL(goalMl)} L</strong> <small>/ day</small>
          </button>
        </header>

        {/* Error banner */}
        {error && (
          <div className="banner">
            ⚠️ Couldn&apos;t reach the database — check your <code>DATABASE_URL</code>.
            <br />
            <span style={{ opacity: 0.75, fontWeight: 400 }}>{error}</span>
          </div>
        )}

        {/* Hero */}
        <section className="panel hero">
          <GoalRing todayMl={today.total_ml} goalMl={goalMl} />
          <button className="log-btn" onClick={handleLog} disabled={logging}>
            {logging ? "Logging…" : "+ Log 1 L"}
          </button>
          <p className="hero-hint">
            {today.taps > 0
              ? `${today.taps} tap${today.taps === 1 ? "" : "s"} today`
              : "No water logged yet today"}
          </p>
        </section>

        {/* Stat cards */}
        <section className="stats-row">
          <div className="panel stat-card">
            <p className="stat-label">Daily average</p>
            <div className="stat-value">
              {toL(totals.avg_per_active_day_ml)} <span>L</span>
            </div>
            <p className="stat-foot">over {totals.active_days} day{totals.active_days === 1 ? "" : "s"}</p>
          </div>
          <div className="panel stat-card">
            <p className="stat-label">Goal streak</p>
            <div className="stat-value">
              {totals.streak} <span>🔥</span>
            </div>
            <p className="stat-foot">
              {totals.streak > 0 ? "day" + (totals.streak === 1 ? "" : "s") + " in a row" : "start one today"}
            </p>
          </div>
          <div className="panel stat-card">
            <p className="stat-label">All-time total</p>
            <div className="stat-value">
              {toL(totals.total_ml)} <span>L</span>
            </div>
            <p className="stat-foot">{totals.taps} tap{totals.taps === 1 ? "" : "s"}</p>
          </div>
          <div className="panel stat-card">
            <p className="stat-label">Per tap</p>
            <div className="stat-value">
              {toL(mlPerTap)} <span>L</span>
            </div>
            <p className="stat-foot">per NFC tap</p>
          </div>
        </section>

        {/* Analytics grid */}
        <section className="grid">
          {/* Refill patterns */}
          <div className="panel card">
            <h3>Refill patterns</h3>
            <p className="card-sub">
              {peakHour
                ? `You drink most around ${hour12(peakHour.hour)}`
                : "Taps by hour of day"}
            </p>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byHour} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(120,160,220,0.08)" vertical={false} />
                  <XAxis
                    dataKey="hour"
                    tick={{ fill: "var(--text-faint)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    interval={2}
                    tickFormatter={hour12}
                  />
                  <YAxis
                    tick={{ fill: "var(--text-faint)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                    width={28}
                  />
                  <Tooltip content={<HourTooltip />} cursor={{ fill: "rgba(120,160,220,0.06)" }} />
                  <Bar dataKey="taps" radius={[4, 4, 0, 0]}>
                    {byHour.map((h) => (
                      <Cell
                        key={h.hour}
                        fill={
                          peakHour && h.hour === peakHour.hour
                            ? "var(--green)"
                            : "rgba(56,189,248,0.55)"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Intake trend */}
          <div className="panel card">
            <h3>Intake trend</h3>
            <p className="card-sub">Last 30 days · liters per day</p>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 4, right: 6, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--cyan)" stopOpacity={0.45} />
                      <stop offset="100%" stopColor="var(--cyan)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(120,160,220,0.08)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "var(--text-faint)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    interval={6}
                  />
                  <YAxis
                    tick={{ fill: "var(--text-faint)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    width={28}
                  />
                  <Tooltip content={<TrendTooltip />} cursor={{ stroke: "rgba(120,160,220,0.2)" }} />
                  <ReferenceLine
                    y={goalL}
                    stroke="var(--green)"
                    strokeDasharray="5 5"
                    strokeOpacity={0.8}
                  />
                  <Area
                    type="monotone"
                    dataKey="liters"
                    stroke="var(--cyan)"
                    strokeWidth={2}
                    fill="url(#trendFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Calendar heatmap */}
          <div className="panel card">
            <h3>Consistency</h3>
            <p className="card-sub">Last {WEEKS} weeks · shade = % of goal</p>
            <div className="heat-scroll">
              <div
                className="heat-months"
                style={{
                  display: "grid",
                  gridAutoFlow: "column",
                  gridTemplateColumns: `repeat(${heatColumns.length}, 14px)`,
                  gap: "4px",
                }}
              >
                {heatColumns.map((col, i) => (
                  <span key={i}>{col.monthLabel}</span>
                ))}
              </div>
              <div className="heat-grid">
                {heatColumns.flatMap((col) =>
                  col.days.map((d) => (
                    <div
                      key={d.day}
                      className={`heat-cell${d.level ? " heat-l" + d.level : ""}`}
                      title={`${d.pretty} — ${toL(d.total)} L`}
                    />
                  ))
                )}
              </div>
            </div>
            <div className="heat-legend">
              <span>Less</span>
              <div className="heat-cell" />
              <div className="heat-cell heat-l1" />
              <div className="heat-cell heat-l2" />
              <div className="heat-cell heat-l3" />
              <div className="heat-cell heat-l4" />
              <span>More</span>
            </div>
          </div>

          {/* Recent taps */}
          <div className="panel card">
            <h3>Recent taps</h3>
            <p className="card-sub">Your latest sips</p>
            {recentLogs.length === 0 ? (
              <div className="empty">No taps yet — tap your sticker or hit “+ Log 1 L”.</div>
            ) : (
              <div className="taps-list">
                {recentLogs.map((log) => (
                  <div className="tap-row" key={log.id}>
                    <div className="tap-left">
                      <span className="tap-amt">{toL(log.amount_ml)} L</span>
                      <span className="tap-time">{relTime(log.logged_at)}</span>
                    </div>
                    <span
                      className={`pill ${log.source === "web" ? "pill-web" : "pill-nfc"}`}
                    >
                      {log.source}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Footer */}
        <footer className="footer">
          Auto-refreshes every 30s · timezone {stats?.tz || tz}
        </footer>
      </div>
    </>
  );
}
