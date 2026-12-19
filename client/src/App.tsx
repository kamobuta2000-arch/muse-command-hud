import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import honkeAvatarImg from "./assets/honke-avatar.webp";
import {
  AGENTS,
  TOKEN_LEDGER_UPDATED,
  channelUrl,
  dispatchStatus,
  type AgentInfo,
  type DispatchStatus,
} from "./data";

type Approval = ApiResponse<typeof api, "listApprovals">["approvals"][number];
type CtxMsg = Approval["context"][number];
type AgentTask = ApiResponse<typeof api, "listAgentState">["tasks"][number];
type GeminiEntry = ApiResponse<typeof api, "listGeminiUsage">["entries"][number];
type MeetingReport = ApiResponse<typeof api, "listMeetingReports">["reports"][number];
type TikTokStat = ApiResponse<typeof api, "listTikTokStats">["stats"][number];
type ViewMode = "office" | "table" | "split";

const STATUS_COLOR: Record<DispatchStatus, string> = {
  ok: "#34d399",
  warn: "#fbbf24",
  stop: "#f87171",
  unknown: "#64748b",
};

const TASK_STATUS_LABEL: Record<AgentTask["status"], string> = {
  active: "対応中",
  done: "完了",
  paused: "保留",
};

function fmtDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function fmtReset(resetAt: string | null, now: number): string {
  if (!resetAt) return "未報告";
  const d = new Date(resetAt);
  const label = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
  const diff = d.getTime() - now;
  if (diff <= 0) return `${label}（経過）`;
  const mins = Math.floor(diff / 60000);
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const rest = mins % 60;
  const cd = days > 0 ? `あと${days}日${hours}時間` : hours > 0 ? `あと${hours}時間${rest}分` : `あと${rest}分`;
  return `${label}（${cd}）`;
}

/** "YYYY-MM-DD" -> 「12月19日の記録」 style label for meeting reports. */
function fmtReportDate(reportDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reportDate);
  if (!m) return reportDate;
  return `${Number(m[2])}月${Number(m[3])}日の記録`;
}

/** 「未記入」 marker for summary fields the submitter left empty. */
function Missing() {
  return <span className="font-medium text-amber-300">未記入</span>;
}

/* ------------------------------------------------------------------ */
/* Avatar (server-set Discord icon URL, else the built-in color mark)  */
/* ------------------------------------------------------------------ */

export function AgentAvatar({
  agent,
  avatarUrl,
  size = 28,
}: {
  agent: AgentInfo;
  avatarUrl: string | null;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  // 本家's icon is a bundled placeholder image (public copy: the real
  // avatar image is not included; replace the asset to use your own).
  const src = agent.key === "honke" ? honkeAvatarImg : avatarUrl;
  if (src && !broken) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        onError={() => setBroken(true)}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-slate-950"
      style={{ background: agent.color, width: size, height: size, fontSize: Math.max(10, size * 0.42) }}
    >
      {agent.short.slice(0, 1)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Isometric command room (1200x680, restored command-room design)     */
/* ------------------------------------------------------------------ */

// Desk anchor points in the 1200x680 viewBox, three tiers around the core.
// (x, y) is the centre of the desk top surface.
const DESK_POS: Record<string, { x: number; y: number }> = {
  "2go": { x: 330, y: 218 },
  "5go": { x: 870, y: 218 },
  "1go": { x: 185, y: 385 },
  "4go": { x: 1015, y: 385 },
  "3go": { x: 420, y: 545 },
  "6go": { x: 780, y: 545 },
};

function SvgAvatar({
  agent,
  avatarUrl,
  cx,
  cy,
  r,
}: {
  agent: AgentInfo;
  avatarUrl: string | null;
  cx: number;
  cy: number;
  r: number;
}) {
  const clipId = `av-${agent.key}`;
  // 本家 uses the bundled placeholder avatar asset (see AgentAvatar).
  const src = agent.key === "honke" ? honkeAvatarImg : avatarUrl;
  return (
    <g>
      <defs>
        <clipPath id={clipId}>
          <circle cx={cx} cy={cy} r={r} />
        </clipPath>
      </defs>
      <circle cx={cx} cy={cy} r={r + 2.5} fill="none" stroke={agent.color} strokeWidth={1.6} opacity={0.9} />
      {src ? (
        <image
          href={src}
          x={cx - r}
          y={cy - r}
          width={r * 2}
          height={r * 2}
          clipPath={`url(#${clipId})`}
          preserveAspectRatio="xMidYMid slice"
        />
      ) : (
        <g>
          <circle cx={cx} cy={cy} r={r} fill={agent.color} opacity={0.92} />
          <text x={cx} y={cy + r * 0.36} textAnchor="middle" fontSize={r * 0.95} fontWeight={700} fill="#04121f">
            {agent.short.slice(0, 1)}
          </text>
        </g>
      )}
    </g>
  );
}

function Desk({
  agent,
  avatarUrl,
  taskCount,
  active,
  dimmed,
  alert,
  fxColor,
  onHover,
  onLeave,
}: {
  agent: AgentInfo;
  avatarUrl: string | null;
  taskCount: number;
  active: boolean;
  dimmed: boolean;
  alert: boolean;
  fxColor: string | null;
  onHover: () => void;
  onLeave: () => void;
}) {
  const pos = DESK_POS[agent.key];
  if (!pos) return null;
  const { x, y } = pos;
  const st = dispatchStatus(agent.token);
  const c = agent.color;
  return (
    <g
      opacity={dimmed ? 0.32 : 1}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      style={{ cursor: "pointer", transition: "opacity .2s" }}
    >
      {/* under-glow */}
      <ellipse cx={x} cy={y + 30} rx={118} ry={26} fill={c} opacity={active ? 0.16 : 0.07} />
      {/* desk legs / body */}
      <polygon points={`${x - 98},${y} ${x},${y + 38} ${x},${y + 52} ${x - 98},${y + 14}`} fill="#0a1c33" />
      <polygon points={`${x + 98},${y} ${x},${y + 38} ${x},${y + 52} ${x + 98},${y + 14}`} fill="#081426" />
      {/* desk top (iso rhombus) */}
      <polygon
        points={`${x - 98},${y} ${x},${y - 38} ${x + 98},${y} ${x},${y + 38}`}
        fill={active ? "#123a5c" : "#0d2745"}
        stroke={active ? "#22d3ee" : c}
        strokeWidth={active ? 2 : 1.2}
      />
      <polygon
        points={`${x - 80},${y} ${x},${y - 28} ${x + 80},${y} ${x},${y + 28}`}
        fill="none"
        stroke={c}
        strokeWidth={0.7}
        opacity={0.35}
      />
      {/* main monitor */}
      <polygon
        points={`${x - 56},${y - 108} ${x + 26},${y - 88} ${x + 26},${y - 34} ${x - 56},${y - 54}`}
        fill="#020617"
        stroke={c}
        strokeWidth={1.4}
      />
      <polygon
        points={`${x - 51},${y - 102} ${x + 21},${y - 84} ${x + 21},${y - 40} ${x - 51},${y - 58}`}
        fill={c}
        opacity={0.26}
      />
      <line x1={x - 46} y1={y - 92} x2={x + 14} y2={y - 77} stroke={c} strokeWidth={1.6} opacity={0.85} />
      <line x1={x - 46} y1={y - 83} x2={x + 6} y2={y - 70} stroke={c} strokeWidth={1.2} opacity={0.55} />
      {/* mini bar chart on the monitor */}
      <g fill={c} opacity={0.8}>
        <rect x={x - 44} y={y - 68} width={7} height={9} />
        <rect x={x - 33} y={y - 66} width={7} height={13} />
        <rect x={x - 22} y={y - 62} width={7} height={7} />
      </g>
      {/* monitor stand */}
      <line x1={x - 15} y1={y - 34} x2={x - 15} y2={y - 16} stroke={c} strokeWidth={2} opacity={0.7} />
      {/* side monitor */}
      <polygon
        points={`${x + 44},${y - 88} ${x + 84},${y - 74} ${x + 84},${y - 38} ${x + 44},${y - 52}`}
        fill="#020617"
        stroke={c}
        strokeWidth={1.1}
        opacity={0.95}
      />
      <polygon
        points={`${x + 48},${y - 83} ${x + 80},${y - 71} ${x + 80},${y - 43} ${x + 48},${y - 55}`}
        fill={c}
        opacity={0.18}
      />
      <line x1={x + 52} y1={y - 74} x2={x + 76} y2={y - 66} stroke={c} strokeWidth={1} opacity={0.7} />
      <line x1={x + 52} y1={y - 66} x2={x + 70} y2={y - 61} stroke={c} strokeWidth={1} opacity={0.45} />
      {/* keyboard slab on the desk */}
      <polygon points={`${x - 34},${y + 8} ${x + 6},${y - 6} ${x + 22},${y + 2} ${x - 18},${y + 16}`} fill="#0a1c33" stroke={c} strokeWidth={0.8} opacity={0.9} />
      {/* avatar + status */}
      <SvgAvatar agent={agent} avatarUrl={avatarUrl} cx={x - 84} cy={y - 92} r={19} />
      {fxColor && (
        <g pointerEvents="none">
          <circle cx={x - 84} cy={y - 92} r={30} fill="none" stroke={fxColor} strokeWidth={2.4} className="fx-ring" />
          <ellipse cx={x} cy={y + 6} rx={112} ry={44} fill={fxColor} opacity={0.14} className="desk-blink" />
        </g>
      )}
      <circle cx={x - 68} cy={y - 76} r={4.6} fill={STATUS_COLOR[st.kind]} stroke="#050b18" strokeWidth={1.4} />
      {alert && (
        <circle cx={x + 92} cy={y - 92} r={6} fill="#e879f9" className="desk-blink" stroke="#050b18" strokeWidth={1.4} />
      )}
      {/* name plate */}
      <text x={x} y={y + 78} textAnchor="middle" fontSize={17} fill={active ? "#e0f2fe" : "#e2e8f0"} fontWeight={700}>
        {agent.name}
      </text>
      <text x={x} y={y + 97} textAnchor="middle" fontSize={11.5} fill="#7d93b2">
        {taskCount > 0 ? `現在のタスク ${taskCount}件` : agent.role.length > 22 ? `${agent.role.slice(0, 22)}…` : agent.role}
      </text>
    </g>
  );
}

function OfficeView({
  hovered,
  setHovered,
  alertAgents,
  avatars,
  tasksByAgent,
  fx,
  onSelectAgent,
}: {
  hovered: string | null;
  setHovered: (k: string | null) => void;
  alertAgents: Set<string>;
  avatars: Map<string, string>;
  tasksByAgent: Map<string, AgentTask[]>;
  fx: DispatchFx | null;
  onSelectAgent: (k: string) => void;
}) {
  const honke = AGENTS[0];
  const activeCount = (k: string) => (tasksByAgent.get(k) ?? []).filter((t) => t.status === "active").length;
  return (
    <svg viewBox="0 0 1200 680" className="h-auto w-full" role="img" aria-label="アイソメトリック司令室">
      <defs>
        <linearGradient id="beam" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.45" />
        </linearGradient>
        <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.9" />
          <stop offset="60%" stopColor="#22d3ee" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="roomBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#030814" />
          <stop offset="55%" stopColor="#050d1f" />
          <stop offset="100%" stopColor="#071426" />
        </linearGradient>
      </defs>

      {/* room background */}
      <rect x={0} y={0} width={1200} height={680} fill="url(#roomBg)" />
      {/* back wall seams */}
      <g stroke="#123058" strokeWidth={1} opacity={0.7}>
        <line x1={600} y1={0} x2={600} y2={150} />
        <line x1={0} y1={118} x2={1200} y2={118} />
        <line x1={210} y1={0} x2={330} y2={118} />
        <line x1={990} y1={0} x2={870} y2={118} />
      </g>
      {/* wall screens */}
      <g opacity={0.85}>
        <rect x={56} y={30} width={168} height={62} fill="#04101f" stroke="#1d4e6b" strokeWidth={1} />
        <line x1={70} y1={50} x2={196} y2={50} stroke="#22d3ee" strokeWidth={2} opacity={0.7} />
        <line x1={70} y1={64} x2={168} y2={64} stroke="#38bdf8" strokeWidth={1.4} opacity={0.5} />
        <line x1={70} y1={77} x2={184} y2={77} stroke="#38bdf8" strokeWidth={1.4} opacity={0.35} />
        <rect x={976} y={30} width={168} height={62} fill="#04101f" stroke="#4c3a75" strokeWidth={1} />
        <line x1={990} y1={50} x2={1116} y2={50} stroke="#a78bfa" strokeWidth={2} opacity={0.7} />
        <line x1={990} y1={64} x2={1088} y2={64} stroke="#a78bfa" strokeWidth={1.4} opacity={0.5} />
        <line x1={990} y1={77} x2={1104} y2={77} stroke="#a78bfa" strokeWidth={1.4} opacity={0.35} />
        <text x={600} y={52} textAnchor="middle" fontSize={15} fill="#3f6d8f" letterSpacing={6} className="font-hud">
          VIRTUAL OFFICE — COMMAND ROOM
        </text>
      </g>

      {/* floor */}
      <polygon points="600,132 1172,404 600,664 28,404" fill="#071426" stroke="#1e3a5f" strokeWidth={1.4} />
      <polygon points="600,170 1086,404 600,626 114,404" fill="none" stroke="#14335c" strokeWidth={0.8} opacity={0.8} />
      <g stroke="#14335c" strokeWidth={0.8}>
        <line x1={457} y1={200} x2={1029} y2={472} />
        <line x1={314} y1={268} x2={886} y2={540} />
        <line x1={171} y1={336} x2={743} y2={608} />
        <line x1={743} y1={200} x2={171} y2={472} />
        <line x1={886} y1={268} x2={314} y2={540} />
        <line x1={1029} y1={336} x2={457} y2={608} />
      </g>
      {/* neon floor edge accents */}
      <polyline points="28,404 600,664 1172,404" fill="none" stroke="#22d3ee" strokeWidth={1.6} opacity={0.5} />
      {/* floor particles drifting along the grid */}
      <g fill="#22d3ee">
        <circle className="particle" style={{ "--dx": "260px", "--dy": "126px", "--dur": "9s" } as CSSProperties} cx={180} cy={330} r={2.6} opacity={0} />
        <circle className="particle" style={{ "--dx": "-240px", "--dy": "116px", "--dur": "11s", animationDelay: "2s" } as CSSProperties} cx={1010} cy={320} r={2.3} opacity={0} />
        <circle className="particle" style={{ "--dx": "200px", "--dy": "-96px", "--dur": "10s", animationDelay: "4s" } as CSSProperties} cx={330} cy={520} r={2.4} opacity={0} />
        <circle className="particle" style={{ "--dx": "-190px", "--dy": "-92px", "--dur": "12s", animationDelay: "1s" } as CSSProperties} cx={880} cy={530} r={2.1} opacity={0} />
        <circle className="particle" style={{ "--dx": "150px", "--dy": "72px", "--dur": "8s", animationDelay: "5s" } as CSSProperties} cx={470} cy={250} r={2} opacity={0} />
        <circle className="particle" style={{ "--dx": "-150px", "--dy": "72px", "--dur": "9.5s", animationDelay: "3s" } as CSSProperties} cx={740} cy={245} r={2} opacity={0} />
      </g>

      {/* desks */}
      {AGENTS.slice(1).map((a) => (
        <g key={a.key} onClick={() => onSelectAgent(a.key)}>
          <Desk
            agent={a}
            avatarUrl={avatars.get(a.key) ?? null}
            taskCount={activeCount(a.key)}
            active={hovered === a.key}
            dimmed={hovered !== null && hovered !== a.key}
            alert={alertAgents.has(a.key)}
            fxColor={fx && fx.agentKey === a.key ? (fx.decision === "approved" ? "#34d399" : "#f87171") : null}
            onHover={() => setHovered(a.key)}
            onLeave={() => setHovered(null)}
          />
        </g>
      ))}

      {/* central hologram core (本家) */}
      {honke && (
        <g
          onMouseEnter={() => setHovered(honke.key)}
          onMouseLeave={() => setHovered(null)}
          onClick={() => onSelectAgent(honke.key)}
          style={{ cursor: "pointer" }}
          opacity={hovered !== null && hovered !== honke.key ? 0.4 : 1}
        >
          <polygon points="600,128 668,392 532,392" fill="url(#beam)" />
          <ellipse cx={600} cy={392} rx={128} ry={36} fill="none" stroke="#22d3ee" strokeWidth={1.2} opacity={0.55} className="ring-spin" strokeDasharray="10 8" />
          <ellipse cx={600} cy={392} rx={88} ry={24} fill="none" stroke="#22d3ee" strokeWidth={1.2} opacity={0.8} />
          <ellipse cx={600} cy={392} rx={88} ry={24} fill="#22d3ee" opacity={0.06} />
          <circle cx={600} cy={238} r={64} fill="url(#coreGlow)" className="core-pulse" />
          <SvgAvatar agent={honke} avatarUrl={avatars.get(honke.key) ?? null} cx={600} cy={238} r={34} />
          <circle cx={600} cy={238} r={44} fill="none" stroke="#a5f3fc" strokeWidth={1} opacity={0.5} strokeDasharray="4 6" className="ring-spin" />
          {alertAgents.has(honke.key) && (
            <circle cx={648} cy={192} r={7} fill="#e879f9" className="desk-blink" stroke="#050b18" strokeWidth={1.6} />
          )}
          <text x={600} y={462} textAnchor="middle" fontSize={19} fill="#e0f2fe" fontWeight={700}>
            本家 MUSE
          </text>
          <text x={600} y={484} textAnchor="middle" fontSize={11} fill="#7dd3fc" letterSpacing={3}>
            COMMAND CORE{activeCount(honke.key) > 0 ? ` ・ 現在のタスク ${activeCount(honke.key)}件` : ""}
          </text>
        </g>
      )}

      {/* dispatch effect: command beam from the core to the target desk */}
      {fx &&
        (() => {
          const col = fx.decision === "approved" ? "#34d399" : "#f87171";
          if (fx.agentKey === "honke") {
            return (
              <g key={fx.nonce} pointerEvents="none">
                <circle cx={600} cy={238} r={56} fill="none" stroke={col} strokeWidth={3} className="fx-ring" />
                <circle cx={600} cy={238} r={76} fill="none" stroke={col} strokeWidth={1.4} opacity={0.6} className="fx-ring" />
                <text x={600} y={150} textAnchor="middle" fontSize={14} fontWeight={700} fill={col}>
                  {fx.decision === "approved" ? "指令受信：承認" : "指令受信：差し戻し"}
                </text>
              </g>
            );
          }
          const p = DESK_POS[fx.agentKey];
          if (!p) return null;
          const tx = p.x - 84;
          const ty = p.y - 92;
          const mx = (600 + tx) / 2;
          const my = Math.min(252, ty) - 70;
          const d = `M600,252 Q${mx},${my} ${tx},${ty}`;
          return (
            <g key={fx.nonce} pointerEvents="none">
              <path d={d} fill="none" stroke={col} strokeWidth={6} opacity={0.22} strokeLinecap="round" />
              <path d={d} fill="none" stroke={col} strokeWidth={2.4} strokeDasharray="12 9" className="fx-beam" strokeLinecap="round" />
              {[0, 0.16, 0.32].map((begin) => (
                <circle key={begin} r={4.6} fill={col} opacity={0.95}>
                  <animateMotion dur="0.55s" begin={`${begin}s`} repeatCount={6} path={d} />
                </circle>
              ))}
              <text x={tx} y={ty - 46} textAnchor="middle" fontSize={13.5} fontWeight={700} fill={col}>
                {fx.decision === "approved" ? "指令受信：承認" : "指令受信：差し戻し"}
              </text>
            </g>
          );
        })()}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Current tasks                                                       */
/* ------------------------------------------------------------------ */

function TaskList({ tasks, compact = false }: { tasks: AgentTask[]; compact?: boolean }) {
  if (tasks.length === 0) {
    return <span className="text-xs text-[var(--dim)]">未登録</span>;
  }
  const sorted = [...tasks].sort((a, b) => {
    const rank = { active: 0, paused: 1, done: 2 } as const;
    return rank[a.status] - rank[b.status] || b.id - a.id;
  });
  return (
    <ul className={compact ? "space-y-1" : "space-y-1.5"}>
      {sorted.map((t) => (
        <li key={t.id} className="flex items-start gap-1.5 text-xs">
          <span
            className={`mt-0.5 shrink-0 rounded px-1 py-px text-[10px] font-semibold ${
              t.status === "active"
                ? "bg-cyan-500/20 text-cyan-200"
                : t.status === "paused"
                  ? "bg-amber-500/20 text-amber-200"
                  : "bg-slate-500/20 text-slate-400"
            }`}
          >
            {TASK_STATUS_LABEL[t.status]}
          </span>
          <span className={t.status === "done" ? "text-[var(--dim)] line-through" : ""}>
            {t.task}
            <span className="ml-1 text-[10px] text-[var(--dim)] no-underline">{fmtDateTime(t.updatedAt)}更新</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Agent table                                                         */
/* ------------------------------------------------------------------ */

function AgentTable({
  hovered,
  setHovered,
  alertAgents,
  now,
  tasksByAgent,
  geminiByAgent,
  avatars,
  compact = false,
}: {
  hovered: string | null;
  setHovered: (k: string | null) => void;
  alertAgents: Set<string>;
  now: number;
  tasksByAgent: Map<string, AgentTask[]>;
  geminiByAgent: Map<string, GeminiEntry[]>;
  avatars: Map<string, string>;
  /** SPLIT view: the panel is half-width, so always use the card layout. */
  compact?: boolean;
}) {
  const geminiLine = (key: string): string => {
    const entries = geminiByAgent.get(key) ?? [];
    if (entries.length === 0) return "Gemini利用：未報告";
    const latest = entries[0];
    if (!latest) return "Gemini利用：未報告";
    return `Gemini：${latest.purpose}${latest.target ? `（${latest.target}）` : ""} ×${latest.count} ・ 直近 ${fmtDateTime(latest.lastUsedAt)}`;
  };
  return (
    <>
      {/* Card layout: phone always, and SPLIT view at any width (half-width panel) */}
      <ul className={`space-y-2 ${compact ? "" : "sm:hidden"}`}>
        {AGENTS.map((a) => {
          const st = dispatchStatus(a.token);
          const active = hovered === a.key;
          return (
            <li
              key={a.key}
              onMouseEnter={() => setHovered(a.key)}
              onMouseLeave={() => setHovered(null)}
              className={`rounded-[var(--radius)] border p-3 ${
                active ? "border-cyan-400 bg-cyan-950/60" : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <AgentAvatar agent={a} avatarUrl={avatars.get(a.key) ?? null} size={26} />
                <span className="font-medium">{a.name}</span>
                {alertAgents.has(a.key) && (
                  <span className="alert-blink rounded bg-fuchsia-500 px-1.5 py-0.5 text-[10px] font-bold text-white">要承認</span>
                )}
                <span
                  className="ml-auto rounded-full border px-2 py-0.5 text-xs"
                  style={{ color: STATUS_COLOR[st.kind], borderColor: STATUS_COLOR[st.kind] }}
                >
                  {st.label}
                </span>
              </div>
              <p className="mt-1 text-sm text-[var(--dim)]">{a.role}</p>
              <div className="mt-2 border-t border-[var(--border)] pt-2">
                <p className="mb-1 text-[11px] font-semibold tracking-wider text-[var(--dim)]">現在の担当タスク</p>
                <TaskList tasks={tasksByAgent.get(a.key) ?? []} compact />
              </div>
              <p className="font-hud mt-2 text-xs text-[var(--dim)]">
                週次使用率:{" "}
                {a.token.pct === null ? "未報告" : `${a.token.pct}%${a.token.approx ? "（推定）" : ""}`}
                {"　"}リセット: {fmtReset(a.token.resetAt, now)}
              </p>
              <p className="mt-1 text-xs text-[var(--dim)]">{geminiLine(a.key)}</p>
              <p className="mt-1 text-xs">
                {a.channels.map((ch) => (
                  <a
                    key={ch.id}
                    href={channelUrl(ch.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="mr-2 inline-block py-1 text-cyan-300 underline decoration-cyan-800 underline-offset-2"
                  >
                    {ch.name}
                  </a>
                ))}
              </p>
            </li>
          );
        })}
      </ul>

      {/* Full table: TABLE view on sm and up */}
      <div className={`${compact ? "hidden" : "hidden sm:block"} overflow-x-auto rounded-[var(--radius)] border border-[var(--border)]`}>
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <thead>
            <tr className="bg-[var(--surface-2)] text-left text-xs text-[var(--dim)]">
              <th className="px-3 py-2 font-medium">エージェント</th>
              <th className="px-3 py-2 font-medium">担当業務</th>
              <th className="px-3 py-2 font-medium">現在の担当タスク</th>
              <th className="px-3 py-2 font-medium">状態</th>
              <th className="px-3 py-2 font-medium">週次使用率</th>
              <th className="px-3 py-2 font-medium">リセット</th>
              <th className="px-3 py-2 font-medium">Discord</th>
            </tr>
          </thead>
          <tbody>
            {AGENTS.map((a) => {
              const st = dispatchStatus(a.token);
              const active = hovered === a.key;
              return (
                <tr
                  key={a.key}
                  onMouseEnter={() => setHovered(a.key)}
                  onMouseLeave={() => setHovered(null)}
                  className={active ? "bg-cyan-950/70" : "bg-[var(--surface)]"}
                  style={{ transition: "background .15s" }}
                >
                  <td className="px-3 py-2.5 align-top">
                    <span className="inline-flex items-center gap-2 font-medium whitespace-nowrap">
                      <AgentAvatar agent={a} avatarUrl={avatars.get(a.key) ?? null} size={26} />
                      {a.name}
                      {alertAgents.has(a.key) && (
                        <span className="alert-blink rounded bg-fuchsia-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          要承認
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block text-[11px] font-normal whitespace-nowrap text-[var(--dim)]">
                      {geminiLine(a.key)}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 align-top text-[var(--dim)]">{a.role}</td>
                  <td className="min-w-[180px] px-3 py-2.5 align-top">
                    <TaskList tasks={tasksByAgent.get(a.key) ?? []} compact />
                  </td>
                  <td className="px-3 py-2.5 align-top whitespace-nowrap">
                    <span
                      className="rounded-full border px-2 py-0.5 text-xs"
                      style={{ color: STATUS_COLOR[st.kind], borderColor: STATUS_COLOR[st.kind] }}
                    >
                      {st.label}
                    </span>
                  </td>
                  <td className="font-hud px-3 py-2.5 align-top whitespace-nowrap">
                    {a.token.pct === null ? (
                      <span className="text-[var(--dim)]">未報告</span>
                    ) : (
                      `${a.token.pct}%${a.token.approx ? "（推定）" : ""}`
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top text-xs whitespace-nowrap text-[var(--dim)]">
                    {fmtReset(a.token.resetAt, now)}
                  </td>
                  <td className="px-3 py-2.5 align-top whitespace-nowrap">
                    {a.channels.map((ch) => (
                      <a
                        key={ch.id}
                        href={channelUrl(ch.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="mr-2 text-cyan-300 underline decoration-cyan-800 underline-offset-2 hover:text-cyan-100"
                      >
                        {ch.name}
                      </a>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Token usage panel                                                   */
/* ------------------------------------------------------------------ */

function TokenPanel({ now, avatars }: { now: number; avatars: Map<string, string> }) {
  return (
    <section aria-label="TOKEN USAGE" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-hud text-sm font-bold tracking-widest text-cyan-200">TOKEN USAGE</h2>
        <p className="text-xs text-[var(--dim)]">台帳 {TOKEN_LEDGER_UPDATED} 時点の実報告値</p>
      </div>
      <p className="mb-3 text-xs text-[var(--dim)]">
        割り振り基準：80%未満＝投げ可／80〜98%＝注意／99%以上＝停止寄り。未報告の項目は「未報告」と表示します。
      </p>
      <ul className="space-y-3">
        {AGENTS.map((a) => {
          const st = dispatchStatus(a.token);
          const pct = a.token.pct;
          return (
            <li key={a.key}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                <span className="inline-flex w-28 items-center gap-1.5 font-medium">
                  <AgentAvatar agent={a} avatarUrl={avatars.get(a.key) ?? null} size={18} />
                  {a.short}
                </span>
                <span className="font-hud">
                  {pct === null ? <span className="text-[var(--dim)]">未報告</span> : `${pct}%${a.token.approx ? "（推定）" : ""}`}
                </span>
                <span className="text-xs" style={{ color: STATUS_COLOR[st.kind] }}>
                  {st.label}
                </span>
                <span className="text-xs text-[var(--dim)]">リセット: {fmtReset(a.token.resetAt, now)}</span>
                {a.token.basis && <span className="text-xs text-[var(--dim)]">根拠: {a.token.basis}</span>}
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-slate-800">
                {pct !== null && (
                  <div
                    className="h-full rounded"
                    style={{ width: `${Math.min(pct, 100)}%`, background: STATUS_COLOR[st.kind] }}
                  />
                )}
              </div>
              {a.token.extraTotalOku !== null && a.token.extraUsedOku !== null && (
                <div className="mt-2">
                  <p className="text-xs text-[var(--dim)]">
                    追加配布枠：合計20億（無料10億＋追加10億）／追加使用 {a.token.extraUsedOku}億
                    （2億で注意・3億で追加枠を食う新規の重い業務を停止）
                  </p>
                  <div className="relative mt-1 h-2 rounded bg-slate-800">
                    <div
                      className="h-full rounded bg-violet-400"
                      style={{ width: `${(a.token.extraUsedOku / a.token.extraTotalOku) * 100}%` }}
                    />
                    <span className="absolute top-[-3px] h-[14px] w-[2px] bg-amber-400" style={{ left: "20%" }} title="追加使用2億で注意" />
                    <span className="absolute top-[-3px] h-[14px] w-[2px] bg-red-400" style={{ left: "30%" }} title="追加使用3億で停止" />
                    <span className="absolute top-[16px] text-[10px] text-amber-300" style={{ left: "20%", transform: "translateX(-50%)" }}>2億 注意</span>
                    <span className="absolute top-[16px] text-[10px] text-red-300" style={{ left: "30%", transform: "translateX(-50%)" }}>3億 停止</span>
                  </div>
                  <div className="h-4" />
                </div>
              )}
              {a.token.note && <p className="mt-0.5 text-xs text-[var(--dim)]">{a.token.note}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Gemini usage panel                                                  */
/* ------------------------------------------------------------------ */

function GeminiPanel({
  geminiByAgent,
  avatars,
  loading,
  isError,
}: {
  geminiByAgent: Map<string, GeminiEntry[]>;
  avatars: Map<string, string>;
  loading: boolean;
  isError: boolean;
}) {
  return (
    <section aria-label="GEMINI USAGE" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-hud text-sm font-bold tracking-widest text-violet-300">GEMINI USAGE</h2>
        <p className="text-xs text-[var(--dim)]">各エージェントのGemini利用ログ（実報告のみ）</p>
      </div>
      <p className="mb-3 text-xs text-[var(--dim)]">
        用途・対象・回数・直近の利用日時を表示します。記録がないエージェントは「未報告」と表示し、推測では埋めません。
      </p>
      {loading ? (
        <p className="text-sm text-[var(--dim)]">読み込み中…</p>
      ) : isError ? (
        <p className="text-sm text-red-300">Gemini利用ログの取得に失敗しました。</p>
      ) : (
        <ul className="space-y-3">
          {AGENTS.map((a) => {
            const entries = geminiByAgent.get(a.key) ?? [];
            return (
              <li key={a.key}>
                <div className="flex items-center gap-1.5 text-sm">
                  <AgentAvatar agent={a} avatarUrl={avatars.get(a.key) ?? null} size={18} />
                  <span className="font-medium">{a.short}</span>
                  {entries.length === 0 && <span className="text-xs text-[var(--dim)]">未報告</span>}
                </div>
                {entries.length > 0 && (
                  <ul className="mt-1 space-y-1 pl-6">
                    {entries.map((e) => (
                      <li key={e.id} className="text-xs text-[var(--dim)]">
                        <span className="text-slate-200">{e.purpose}</span>
                        {e.target && <span>（対象：{e.target}）</span>}
                        <span> ・ {e.count}回</span>
                        <span> ・ 直近 {fmtDateTime(e.lastUsedAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* TikTok analytics panel                                              */
/* ------------------------------------------------------------------ */

// The two TikTok accounts this HUD tracks, with what each is used for.
const TIKTOK_ACCOUNTS: { account: string; usage: string }[] = [
  { account: "@example_a", usage: "動画プロジェクトA転用先" },
  { account: "@example_b", usage: "動画プロジェクトB用" },
];

function fmtCount(v: number | null): string {
  return v === null ? "取得不可" : v.toLocaleString("ja-JP");
}

function TikTokPanel({
  stats,
  loading,
  isError,
}: {
  stats: TikTokStat[];
  loading: boolean;
  isError: boolean;
}) {
  const byAccount = new Map(stats.map((s) => [s.account, s]));
  return (
    <section aria-label="TikTok分析" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-hud text-sm font-bold tracking-widest text-cyan-200">TikTok分析</h2>
        <p className="text-xs text-[var(--dim)]">TikTok 2アカウントの分析状況（実取得データのみ）</p>
      </div>
      <p className="mb-3 text-xs text-[var(--dim)]">
        取れていない項目は「取得不可」と表示し、推測では埋めません。
      </p>
      {loading ? (
        <p className="text-sm text-[var(--dim)]">読み込み中…</p>
      ) : isError ? (
        <p className="text-sm text-red-300">TikTok分析データの取得に失敗しました。</p>
      ) : stats.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">TikTok分析データはまだありません</p>
      ) : (
        <div className="space-y-4">
          {TIKTOK_ACCOUNTS.map(({ account, usage }) => {
            const s = byAccount.get(account);
            return (
              <div key={account} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-hud text-sm font-bold">{account}</span>
                  <span className="text-xs text-[var(--dim)]">{usage}</span>
                </div>
                {!s ? (
                  <p className="mt-2 text-sm text-[var(--dim)]">このアカウントの分析データはまだ登録されていません</p>
                ) : (
                  <>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
                      <div>
                        <dt className="text-[11px] text-[var(--dim)]">フォロワー</dt>
                        <dd className="font-hud">{fmtCount(s.followers)}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--dim)]">フォロー中</dt>
                        <dd className="font-hud">{fmtCount(s.following)}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--dim)]">総いいね</dt>
                        <dd className="font-hud">{fmtCount(s.totalLikes)}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--dim)]">投稿本数</dt>
                        <dd className="font-hud">{fmtCount(s.videoCount)}</dd>
                      </div>
                    </dl>
                    <div className="mt-3 border-t border-[var(--border)] pt-2">
                      <p className="text-[11px] font-semibold tracking-wider text-[var(--dim)]">直近投稿</p>
                      {s.latestPostTitle || s.latestPostAt ? (
                        <>
                          <p className="mt-1 text-sm">
                            {s.latestPostTitle ?? "（タイトル取得不可）"}
                            {s.latestPostAt && (
                              <span className="ml-2 text-xs text-[var(--dim)]">{fmtDateTime(s.latestPostAt)}</span>
                            )}
                          </p>
                          <p className="mt-1 text-xs text-[var(--dim)]">
                            再生数：<span className="font-hud text-slate-200">{fmtCount(s.latestPostPlays)}</span>
                            {"　"}いいね：<span className="font-hud text-slate-200">{fmtCount(s.latestPostLikes)}</span>
                          </p>
                        </>
                      ) : (
                        <p className="mt-1 text-sm text-[var(--dim)]">取得不可</p>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-[var(--dim)]">取得日時：{fmtDateTime(s.fetchedAt)}</p>
                    {s.statusNote && (
                      <p className="mt-1 text-xs whitespace-pre-wrap text-[var(--dim)]">取得状況：{s.statusNote}</p>
                    )}
                  </>
                )}
              </div>
            );
          })}
          {stats
            .filter((s) => !TIKTOK_ACCOUNTS.some((a) => a.account === s.account))
            .map((s) => (
              <div key={s.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <span className="font-hud text-sm font-bold">{s.account}</span>
                <p className="mt-1 text-xs text-[var(--dim)]">
                  フォロワー：{fmtCount(s.followers)} ・ 取得日時：{fmtDateTime(s.fetchedAt)}
                </p>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Approval summary (要点) + preview                                   */
/* ------------------------------------------------------------------ */

function SendStatusChip({ sendStatus }: { sendStatus: Approval["sendStatus"] }) {
  if (sendStatus === "sent")
    return <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">送信済み</span>;
  if (sendStatus === "pending_send")
    return <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-300">Discordへ送信待ち</span>;
  return <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-xs text-slate-400">未判断</span>;
}

function DecisionChip({ decision }: { decision: NonNullable<Approval["decision"]> }) {
  return decision === "approved" ? (
    <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-xs font-medium text-cyan-200">承認</span>
  ) : (
    <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-medium text-red-300">差し戻し</span>
  );
}

/** 要点 in the approval modal: plain label/value rows, v1-style simple layout. */
function SummaryBox({ a }: { a: Pick<Approval, "media" | "account" | "kind" | "title"> }) {
  const row = (label: string, value: string | null) => (
    <p className="text-sm">
      <span className="mr-2 text-xs text-[var(--dim)]">{label}</span>
      <span className="font-medium break-words">{value ?? <Missing />}</span>
    </p>
  );
  return (
    <div className="space-y-1">
      {row("媒体", a.media)}
      {row("アカウント", a.account)}
      {row("種別", a.kind)}
      {row("タイトル", a.title)}
    </div>
  );
}

function PreviewBlock({
  a,
}: {
  a: Pick<Approval, "previewKind" | "previewText" | "previewUrl" | "thumbnailUrl" | "title">;
}) {
  const [playing, setPlaying] = useState(false);
  const linkLabel = a.previewKind === "image" ? "画像を開く" : "元のページを開く";
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold tracking-wider text-[var(--dim)]">プレビュー</p>
      {a.previewKind === "video" && (
        <div className="space-y-2">
          {playing && a.previewUrl ? (
            <video
              src={a.previewUrl}
              controls
              autoPlay
              playsInline
              className="max-h-[60dvh] w-full rounded-[var(--radius)] border border-[var(--border)] bg-black"
              aria-label={a.title ? `${a.title} の映像プレビュー` : "映像プレビュー"}
            />
          ) : a.previewUrl ? (
            <button
              type="button"
              onClick={() => setPlaying(true)}
              aria-label="映像をこの場で再生する"
              className="relative block w-full overflow-hidden rounded-[var(--radius)] border border-[var(--border)]"
            >
              {a.thumbnailUrl ? (
                <img
                  src={a.thumbnailUrl}
                  alt={a.title ? `${a.title} のサムネイル` : "映像のサムネイル"}
                  className="max-h-56 w-full object-cover"
                  loading="lazy"
                />
              ) : (
                <span className="flex h-36 w-full items-center justify-center bg-[var(--surface-2)] px-3 text-xs text-[var(--dim)]">
                  サムネイル未登録（再生ボタンで直接再生できます）
                </span>
              )}
              <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-cyan-500 text-2xl font-bold text-[var(--on-accent)] shadow-lg">
                  ▶
                </span>
              </span>
            </button>
          ) : (
            <div className="space-y-1.5">
              {a.thumbnailUrl ? (
                <img
                  src={a.thumbnailUrl}
                  alt={a.title ? `${a.title} のサムネイル` : "映像のサムネイル"}
                  className="max-h-56 w-full rounded-[var(--radius)] border border-[var(--border)] object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="flex h-28 items-center justify-center rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface-2)] text-xs text-[var(--dim)]">
                  サムネイル未登録
                </div>
              )}
              <p className="text-xs text-[var(--dim)]">再生URL：<Missing /></p>
            </div>
          )}
          {a.previewText && <p className="text-sm whitespace-pre-wrap text-[var(--dim)]">{a.previewText}</p>}
        </div>
      )}
      {a.previewKind === "image" && (
        <div className="space-y-2">
          {a.previewUrl || a.thumbnailUrl ? (
            <img
              src={a.previewUrl ?? a.thumbnailUrl ?? ""}
              alt={a.title ? `${a.title} の画像` : "承認対象の画像"}
              className="max-h-72 w-full rounded-[var(--radius)] border border-[var(--border)] object-contain"
              loading="lazy"
            />
          ) : (
            <p className="text-xs text-[var(--dim)]">画像：<Missing /></p>
          )}
          {a.previewText && <p className="text-sm whitespace-pre-wrap text-[var(--dim)]">{a.previewText}</p>}
        </div>
      )}
      {(a.previewKind === "text" || a.previewKind === "summary") && (
        <div className="space-y-2">
          {a.previewText ? (
            <div className="max-h-[55dvh] overflow-y-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <p className="text-sm whitespace-pre-wrap">{a.previewText}</p>
            </div>
          ) : (
            <p className="text-xs text-[var(--dim)]">{a.previewKind === "summary" ? "変更内容の要約" : "本文プレビュー"}：<Missing /></p>
          )}
          {a.previewUrl && (
            <a
              href={a.previewUrl}
              target="_blank"
              rel="noreferrer"
              className="text-sm text-cyan-300 underline decoration-cyan-800 underline-offset-2"
            >
              {linkLabel}
            </a>
          )}
        </div>
      )}
      {a.previewKind === "none" &&
        (a.previewText ? (
          <div className="max-h-[55dvh] overflow-y-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <p className="text-sm whitespace-pre-wrap">{a.previewText}</p>
          </div>
        ) : (
          <p className="text-xs text-[var(--dim)]">プレビュー未登録</p>
        ))}
    </div>
  );
}

function ContextTimeline({
  context,
  fallbackContent,
  channelId,
}: {
  context: CtxMsg[];
  fallbackContent: string;
  channelId: string;
}) {
  const messages: CtxMsg[] =
    context.length > 0
      ? context
      : [{ author: "", text: fallbackContent, at: null, messageId: null, target: true }];
  return (
    <ol className="space-y-2">
      {messages.map((m, i) => (
        <li
          key={i}
          className={
            m.target
              ? "rounded-[var(--radius)] border-2 border-fuchsia-400 bg-fuchsia-500/10 p-3"
              : "rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3"
          }
        >
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
            {m.author && <span className="font-semibold text-slate-100">{m.author}</span>}
            {m.at && <span className="text-[var(--dim)]">{m.at}</span>}
            {m.target && (
              <span className="rounded bg-fuchsia-500 px-1.5 py-0.5 text-[10px] font-bold text-white">承認対象</span>
            )}
            {m.messageId && (
              <a
                href={channelUrl(channelId, m.messageId)}
                target="_blank"
                rel="noreferrer"
                className="ml-auto text-cyan-300 underline decoration-cyan-800 underline-offset-2"
              >
                Discordで開く
              </a>
            )}
          </div>
          <p className="text-sm whitespace-pre-wrap">{m.text}</p>
        </li>
      ))}
    </ol>
  );
}

interface ModalData {
  agent: string;
  channelId: string;
  channelName: string;
  content: string;
  discordMessageId: string | null;
  context: CtxMsg[];
  media: string | null;
  account: string | null;
  kind: string | null;
  title: string | null;
  previewKind: Approval["previewKind"];
  previewText: string | null;
  previewUrl: string | null;
  thumbnailUrl: string | null;
  status: Approval["status"];
  decision: Approval["decision"];
  decidedAt: string | null;
  sendStatus: Approval["sendStatus"];
}

function ApprovalModal({
  data,
  onClose,
  onDecide,
  deciding,
  decideError,
}: {
  data: ModalData;
  onClose: () => void;
  onDecide: (d: "approved" | "rejected") => void;
  deciding: boolean;
  decideError: string | null;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="承認内容の確認"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl bg-[var(--surface)] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-[var(--border)] px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold">{data.agent} からの承認依頼</h3>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                <a
                  href={channelUrl(data.channelId, data.discordMessageId)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-cyan-300 underline decoration-cyan-800 underline-offset-2"
                >
                  {data.channelName} のメッセージを開く
                </a>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="rounded border border-[var(--border)] px-2.5 text-lg leading-none"
            >
              ×
            </button>
          </div>
          <div className="mt-3 border-t border-[var(--border)] pt-3">
            <SummaryBox a={data} />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <PreviewBlock key={`${data.previewKind}:${data.previewUrl ?? ""}`} a={data} />
          <p className="mt-4 mb-2 text-xs text-[var(--dim)]">前後のやり取り（承認対象はマゼンタ枠）</p>
          <ContextTimeline context={data.context} fallbackContent={data.content} channelId={data.channelId} />
        </div>

        <div className="border-t border-[var(--border)] px-4 py-3 pb-safe">
          {data.status === "pending" ? (
            <>
              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={deciding}
                  onClick={() => onDecide("approved")}
                  className="flex-1 rounded-[var(--radius)] bg-cyan-500 px-4 py-3.5 text-base font-bold text-[var(--on-accent)] disabled:opacity-50"
                >
                  承認
                </button>
                <button
                  type="button"
                  disabled={deciding}
                  onClick={() => onDecide("rejected")}
                  className="flex-1 rounded-[var(--radius)] border border-red-400/60 px-4 py-3.5 text-base font-bold text-red-300 disabled:opacity-50"
                >
                  差し戻し
                </button>
              </div>
              {decideError && (
                <p role="alert" className="mt-2 text-sm text-red-300">
                  {decideError}
                </p>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {data.decision && <DecisionChip decision={data.decision} />}
              <span className="text-[var(--dim)]">{fmtDateTime(data.decidedAt)} に判断</span>
              <SendStatusChip sendStatus={data.sendStatus} />
              <button
                type="button"
                onClick={onClose}
                className="ml-auto rounded-[var(--radius)] border border-[var(--border)] px-4 py-1.5"
              >
                閉じる
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Meeting reports (毎朝9時の会議レポート)                              */
/* ------------------------------------------------------------------ */

function MeetingReportPanel({
  reports,
  loading,
  isError,
  onOpen,
}: {
  reports: MeetingReport[];
  loading: boolean;
  isError: boolean;
  onOpen: (r: MeetingReport) => void;
}) {
  const unread = reports.filter((r) => !r.read);
  const latestUnread = unread[0];
  return (
    <section
      aria-label="会議レポート"
      className={`rounded-[var(--radius)] border p-4 ${
        unread.length > 0
          ? "border-fuchsia-400/70 bg-fuchsia-500/10"
          : "border-[var(--border)] bg-[var(--surface)]"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-hud text-sm font-bold tracking-widest text-cyan-200">会議レポート</h2>
        {unread.length > 0 && (
          <span className="alert-blink rounded bg-fuchsia-500 px-2 py-0.5 text-xs font-bold text-white">
            未確認 {unread.length}件
          </span>
        )}
      </div>

      {loading ? (
        <p className="mt-2 text-sm text-[var(--dim)]">読み込み中…</p>
      ) : isError ? (
        <p className="mt-2 text-sm text-red-300">会議レポートの取得に失敗しました。</p>
      ) : reports.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">会議レポートはまだありません</p>
      ) : (
        <>
          {latestUnread && (
            <div className="mt-3">
              <p className="text-sm">
                <span className="font-semibold">{fmtReportDate(latestUnread.reportDate)}</span>
                <span className="ml-2 text-[var(--dim)]">{latestUnread.title}</span>
              </p>
              <button
                type="button"
                onClick={() => onOpen(latestUnread)}
                className="mt-2 rounded-[var(--radius)] bg-fuchsia-500 px-4 py-2.5 text-sm font-bold text-white"
              >
                {fmtReportDate(latestUnread.reportDate)}の報告書を開く
              </button>
            </div>
          )}

          <h3 className="mt-4 mb-2 text-xs font-semibold tracking-wider text-[var(--dim)]">履歴</h3>
          <ul className="space-y-1.5">
            {reports.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onOpen(r)}
                  className="flex w-full flex-wrap items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-left text-sm"
                >
                  <span className="font-medium">{fmtReportDate(r.reportDate)}</span>
                  <span className="min-w-0 flex-1 truncate text-[var(--dim)]">{r.title}</span>
                  {r.read ? (
                    <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-xs text-slate-400">確認済み</span>
                  ) : (
                    <span className="rounded-full bg-fuchsia-500/20 px-2 py-0.5 text-xs font-medium text-fuchsia-200">未確認</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function MeetingReportModal({
  report,
  onClose,
  onConfirm,
  confirming,
  confirmError,
}: {
  report: MeetingReport;
  onClose: () => void;
  onConfirm: () => void;
  confirming: boolean;
  confirmError: string | null;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="会議レポート"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl bg-[var(--surface)] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-[var(--border)] px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold">{report.title}</h3>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                {fmtReportDate(report.reportDate)} ・ 登録 {fmtDateTime(report.createdAt)}
                {report.read && report.readAt && ` ・ ${fmtDateTime(report.readAt)} に確認済み`}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="rounded border border-[var(--border)] px-2.5 text-lg leading-none"
            >
              ×
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <p className="text-sm whitespace-pre-wrap">{report.body}</p>
        </div>

        <div className="border-t border-[var(--border)] px-4 py-3 pb-safe">
          {report.read ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="rounded-full bg-slate-500/15 px-2 py-0.5 text-xs text-slate-300">確認済み</span>
              <button
                type="button"
                onClick={onClose}
                className="ml-auto rounded-[var(--radius)] border border-[var(--border)] px-4 py-1.5"
              >
                閉じる
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={confirming}
                onClick={onConfirm}
                className="w-full rounded-[var(--radius)] bg-cyan-500 px-4 py-3.5 text-base font-bold text-[var(--on-accent)] disabled:opacity-50"
              >
                確認しました
              </button>
              {confirmError && (
                <p role="alert" className="mt-2 text-sm text-red-300">
                  {confirmError}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dispatch effect sound (Web Audio beeps, mutable)                    */
/* ------------------------------------------------------------------ */

function playBeeps(decision: "approved" | "rejected") {
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const notes = decision === "approved" ? [880, 1175, 1568] : [523, 330];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t = ctx.currentTime + i * 0.11;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.1, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.1);
    });
    window.setTimeout(() => {
      void ctx.close();
    }, 900);
  } catch {
    // Sound is decorative only; never let it break the flow.
  }
}

export interface DispatchFx {
  agentKey: string;
  decision: "approved" | "rejected";
  nonce: number;
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<ViewMode>("split");
  const [hovered, setHovered] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [selected, setSelected] = useState<Approval | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);
  const [selectedReport, setSelectedReport] = useState<MeetingReport | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  const [soundOn, setSoundOn] = useState(true);
  const [fx, setFx] = useState<DispatchFx | null>(null);
  const [fxAgentKey, setFxAgentKey] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!fx) return;
    const t = setTimeout(() => setFx(null), 3600);
    return () => clearTimeout(t);
  }, [fx]);

  const approvalsQuery = useQuery({
    queryKey: ["approvals"],
    queryFn: () => api.listApprovals({}),
    refetchInterval: 20000,
  });
  const agentStateQuery = useQuery({
    queryKey: ["agentState"],
    queryFn: () => api.listAgentState({}),
    refetchInterval: 30000,
  });
  const geminiQuery = useQuery({
    queryKey: ["geminiUsage"],
    queryFn: () => api.listGeminiUsage({}),
    refetchInterval: 30000,
  });
  const reportsQuery = useQuery({
    queryKey: ["meetingReports"],
    queryFn: () => api.listMeetingReports({}),
    refetchInterval: 30000,
  });
  const tiktokQuery = useQuery({
    queryKey: ["tiktokStats"],
    queryFn: () => api.listTikTokStats({}),
    refetchInterval: 60000,
  });

  const approvals = useMemo(() => approvalsQuery.data?.approvals ?? [], [approvalsQuery.data]);
  const pending = approvals.filter((a) => a.status === "pending");
  const decided = approvals.filter((a) => a.status === "decided");

  const tasksByAgent = useMemo(() => {
    const m = new Map<string, AgentTask[]>();
    for (const t of agentStateQuery.data?.tasks ?? []) {
      const list = m.get(t.agentKey) ?? [];
      list.push(t);
      m.set(t.agentKey, list);
    }
    return m;
  }, [agentStateQuery.data]);

  const avatars = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of agentStateQuery.data?.avatars ?? []) m.set(a.agentKey, a.avatarUrl);
    return m;
  }, [agentStateQuery.data]);

  const geminiByAgent = useMemo(() => {
    const m = new Map<string, GeminiEntry[]>();
    for (const e of geminiQuery.data?.entries ?? []) {
      const list = m.get(e.agentKey) ?? [];
      list.push(e);
      m.set(e.agentKey, list);
    }
    return m;
  }, [geminiQuery.data]);

  const agentKeyOf = (name: string): string | null =>
    AGENTS.find((a) => a.name === name || a.short === name)?.key ?? null;

  const alertAgents = useMemo(() => {
    const s = new Set<string>();
    for (const a of pending) {
      const k = agentKeyOf(a.agent);
      if (k) s.add(k);
    }
    return s;
  }, [pending]);

  const decide = useMutation({
    mutationFn: async (args: { id: number; decision: "approved" | "rejected" }) =>
      await api.decideApproval(args),
    onSuccess: (res) => {
      setDecideError(null);
      // Close the modal so the dispatch effect in the command room is visible.
      setSelected(null);
      // Dispatch effect: command beam from the core to the agent's desk.
      if (fxAgentKey) {
        setFx({ agentKey: fxAgentKey, decision: res.decision, nonce: Date.now() });
        if (soundOn) playBeeps(res.decision);
      }
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => setDecideError(e instanceof Error ? e.message : "保存に失敗しました"),
  });

  const reports = useMemo(() => reportsQuery.data?.reports ?? [], [reportsQuery.data]);

  const markRead = useMutation({
    mutationFn: async (id: number) => await api.markMeetingReportRead({ id }),
    onSuccess: () => {
      setConfirmError(null);
      setSelectedReport(null);
      queryClient.invalidateQueries({ queryKey: ["meetingReports"] });
    },
    onError: (e) => setConfirmError(e instanceof Error ? e.message : "確認の保存に失敗しました"),
  });

  const openFirstPending = () => {
    const first = pending[0];
    if (first) {
      setDecideError(null);
      setSelected(first);
    }
  };

  const modalData: ModalData | null = selected
    ? {
        agent: selected.agent,
        channelId: selected.channelId,
        channelName: selected.channelName,
        content: selected.content,
        discordMessageId: selected.discordMessageId,
        context: selected.context,
        media: selected.media,
        account: selected.account,
        kind: selected.kind,
        title: selected.title,
        previewKind: selected.previewKind,
        previewText: selected.previewText,
        previewUrl: selected.previewUrl,
        thumbnailUrl: selected.thumbnailUrl,
        status: selected.status,
        decision: selected.decision,
        decidedAt: selected.decidedAt,
        sendStatus: selected.sendStatus,
      }
    : null;

  const hoveredAgent = hovered ? AGENTS.find((a) => a.key === hovered) : undefined;
  const hoveredTasks = hovered ? (tasksByAgent.get(hovered) ?? []) : [];

  return (
    <div className="min-h-screen text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-6xl px-3 pb-10 sm:px-4">
        {/* Meeting reports: always at the very top */}
        <div className="pt-4">
          <MeetingReportPanel
            reports={reports}
            loading={reportsQuery.isPending}
            isError={reportsQuery.isError}
            onOpen={(r) => {
              setConfirmError(null);
              setSelectedReport(r);
            }}
          />
        </div>

        {/* Control bar (the shell shows the title; this is controls only) */}
        <div className="flex flex-wrap items-center gap-2 py-4">
          <div className="flex overflow-hidden rounded-[var(--radius)] border border-[var(--border)]" role="tablist" aria-label="表示切替">
            {(["office", "table", "split"] as ViewMode[]).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`font-hud px-3 py-1.5 text-xs tracking-wider ${
                  view === v ? "bg-cyan-500 font-bold text-[var(--on-accent)]" : "bg-[var(--surface)] text-[var(--dim)]"
                }`}
              >
                {v === "office" ? "OFFICE" : v === "table" ? "TABLE" : "SPLIT"}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            aria-pressed={soundOn}
            aria-label="承認時の電子音のオン・オフ"
            className={`font-hud rounded-[var(--radius)] border px-3 py-1.5 text-xs tracking-wider ${
              soundOn
                ? "border-cyan-700 bg-cyan-950/60 font-bold text-cyan-200"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
            }`}
          >
            {soundOn ? "音：ON" : "音：OFF"}
          </button>

          {pending.length > 0 ? (
            <button
              type="button"
              onClick={openFirstPending}
              className="alert-blink ml-auto rounded-[var(--radius)] bg-fuchsia-500 px-4 py-2 text-sm font-bold text-white"
            >
              要承認確認（{pending.length}件）
            </button>
          ) : (
            <span className="ml-auto text-sm text-[var(--dim)]">承認待ちはありません</span>
          )}
        </div>

        {/* Views */}
        <div className={view === "split" ? "grid gap-4 lg:grid-cols-2" : "grid gap-4"}>
          {view !== "table" && (
            <section
              aria-label="司令室ビュー"
              className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[#050b18]"
            >
              <OfficeView
                hovered={hovered}
                setHovered={setHovered}
                alertAgents={alertAgents}
                avatars={avatars}
                tasksByAgent={tasksByAgent}
                fx={fx}
                onSelectAgent={(k) => setHovered(k)}
              />
              <p className="px-3 pb-2 text-xs text-[var(--dim)]">
                {hoveredAgent
                  ? `${hoveredAgent.name}：${hoveredAgent.role}${
                      hoveredTasks.length > 0
                        ? ` ／ 現在のタスク：${hoveredTasks
                            .filter((t) => t.status === "active")
                            .map((t) => t.task)
                            .join("、") || "対応中のタスクなし"}`
                        : " ／ 現在のタスク：未登録"
                    }`
                  : "デスクに触れると担当業務と現在のタスクを表示します。マゼンタの点滅は承認待ちの合図です。"}
              </p>
            </section>
          )}
          {view !== "office" && (
            <section aria-label="エージェント一覧">
              <AgentTable
                hovered={hovered}
                setHovered={setHovered}
                alertAgents={alertAgents}
                now={now}
                tasksByAgent={tasksByAgent}
                geminiByAgent={geminiByAgent}
                avatars={avatars}
                compact={view === "split"}
              />
            </section>
          )}
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-5">
          <div className="space-y-4 lg:col-span-3">
            <TokenPanel now={now} avatars={avatars} />
            <GeminiPanel
              geminiByAgent={geminiByAgent}
              avatars={avatars}
              loading={geminiQuery.isPending}
              isError={geminiQuery.isError}
            />
            <TikTokPanel
              stats={tiktokQuery.data?.stats ?? []}
              loading={tiktokQuery.isPending}
              isError={tiktokQuery.isError}
            />
          </div>

          {/* Approval queue */}
          <section aria-label="承認キュー" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 lg:col-span-2">
            <h2 className="font-hud text-sm font-bold tracking-widest text-cyan-200">承認キュー</h2>

            <h3 className="mt-3 mb-2 text-xs font-semibold tracking-wider text-[var(--dim)]">承認待ち</h3>
            {approvalsQuery.isPending ? (
              <p className="text-sm text-[var(--dim)]">読み込み中…</p>
            ) : approvalsQuery.isError ? (
              <p className="text-sm text-red-300">承認データの取得に失敗しました。</p>
            ) : pending.length === 0 ? (
              <p className="text-sm text-[var(--dim)]">承認待ちはありません</p>
            ) : (
              <ul className="space-y-2">
                {pending.map((a) => (
                  <li key={a.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-semibold">{a.agent}</span>
                      <a
                        href={channelUrl(a.channelId, a.discordMessageId)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-cyan-300 underline decoration-cyan-800 underline-offset-2"
                      >
                        {a.channelName}
                      </a>
                      <span className="ml-auto text-xs text-[var(--dim)]">{fmtDateTime(a.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-sm whitespace-pre-wrap">{a.content}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setDecideError(null);
                        setSelected(a);
                      }}
                      className="mt-2 rounded bg-fuchsia-500 px-4 py-2 text-sm font-bold text-white"
                    >
                      要承認確認
                    </button>
                  </li>
                ))}
              </ul>
            )}


            <h3 className="mt-4 mb-2 text-xs font-semibold tracking-wider text-[var(--dim)]">判断済み・送信状況</h3>
            {decided.length === 0 ? (
              <p className="text-sm text-[var(--dim)]">判断済みのレコードはまだありません</p>
            ) : (
              <ul className="space-y-2">
                {decided.map((a) => (
                  <li key={a.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-2)] p-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">{a.agent}</span>
                      {a.decision && <DecisionChip decision={a.decision} />}
                      <SendStatusChip sendStatus={a.sendStatus} />
                      <span className="ml-auto text-xs text-[var(--dim)]">{fmtDateTime(a.decidedAt)}</span>
                    </div>
                    <p className="mt-1 text-sm whitespace-pre-wrap">{a.content}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setDecideError(null);
                        setSelected(a);
                      }}
                      className="mt-1.5 text-xs text-cyan-300 underline decoration-cyan-800 underline-offset-2"
                    >
                      詳細を見る
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </main>

      {selectedReport && (
        <MeetingReportModal
          report={selectedReport}
          onClose={() => setSelectedReport(null)}
          confirming={markRead.isPending}
          confirmError={confirmError}
          onConfirm={() => markRead.mutate(selectedReport.id)}
        />
      )}

      {modalData && (
        <ApprovalModal
          data={modalData}
          onClose={() => setSelected(null)}
          deciding={decide.isPending}
          decideError={decideError}
          onDecide={(d) => {
            if (selected) {
              setFxAgentKey(agentKeyOf(selected.agent));
              decide.mutate({ id: selected.id, decision: d });
            }
          }}
        />
      )}
    </div>
  );
}
