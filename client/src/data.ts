// Static reference data for the HUD: team roster, Discord channels, and the
// token-usage ledger snapshot. Token figures are the real reported values
// サンプルデータ（実数値は含みません）. Anything not reported is null and rendered as
// 「未報告」 — never estimated into the UI.

export const DISCORD_SERVER_ID = "YOUR_DISCORD_SERVER_ID";

export function channelUrl(channelId: string, messageId?: string | null): string {
  const base = `https://discord.com/channels/${DISCORD_SERVER_ID}/${channelId}`;
  return messageId ? `${base}/${messageId}` : base;
}

export interface Channel {
  name: string;
  id: string;
}

export const CHANNELS = {
  ops: { name: "#team-ops", id: "YOUR_CHANNEL_ID" },
  searchProject: { name: "#search-project-会議", id: "YOUR_CHANNEL_ID" },
  research: { name: "#リサーチ", id: "YOUR_CHANNEL_ID" },
  videoProjectA: { name: "#video-a-会議", id: "YOUR_CHANNEL_ID" },
  videoProjectASubmit: { name: "#video-a-動画提出", id: "YOUR_CHANNEL_ID" },
  videoProjectB: { name: "#video-b-会議", id: "YOUR_CHANNEL_ID" },
  videoProjectBSubmit: { name: "#video-b-動画提出", id: "YOUR_CHANNEL_ID" },
  article: { name: "#article-運用", id: "YOUR_CHANNEL_ID" },
  tiktok: { name: "#tiktok-運用", id: "YOUR_CHANNEL_ID" },
  learning: { name: "#学習部屋", id: "YOUR_CHANNEL_ID" },
} satisfies Record<string, Channel>;

export interface TokenInfo {
  /** Weekly usage percent; null = not reported. */
  pct: number | null;
  /** True when the figure is an estimate, not a direct reading. */
  approx: boolean;
  /** ISO reset datetime; null = not reported / unconfirmed. */
  resetAt: string | null;
  basis: string | null;
  extraTotalOku: number | null;
  extraUsedOku: number | null;
  note: string | null;
}

export interface AgentInfo {
  key: string;
  name: string;
  short: string;
  role: string;
  color: string;
  channels: Channel[];
  token: TokenInfo;
}

const NO_TOKEN: TokenInfo = {
  pct: null,
  approx: false,
  resetAt: null,
  basis: null,
  extraTotalOku: null,
  extraUsedOku: null,
  note: null,
};

export const TOKEN_LEDGER_UPDATED = "サンプルデータ（実報告値は含みません）";

export const AGENTS: AgentInfo[] = [
  {
    key: "honke",
    name: "本家 MUSE",
    short: "本家",
    role: "全体統括・最終判定・投稿実行・YouTube Shorts生成",
    color: "#22d3ee",
    channels: [CHANNELS.ops],
    // The ledger tracks 一号〜六号 only; 本家 has no reported figure.
    token: { ...NO_TOKEN },
  },
  {
    key: "1go",
    name: "一号",
    short: "一号",
    role: "企業検索プロジェクト運営メイン＋動画プロジェクトA制作中心",
    color: "#38bdf8",
    channels: [CHANNELS.searchProject, CHANNELS.research, CHANNELS.videoProjectASubmit],
    token: {
      // Ledger holds only an estimate (approx) for 一号 — not a real report.
      // Per the 実報告値のみ rule it is displayed as 未報告.
      pct: null,
      approx: false,
      resetAt: null,
      basis: null,
      extraTotalOku: null,
      extraUsedOku: null,
      note: "未報告の場合はこのように表示されます（サンプル）",
    },
  },
  {
    key: "2go",
    name: "二号",
    short: "二号",
    role: "風景動画制作リード＋質感調整の基準",
    color: "#a78bfa",
    channels: [CHANNELS.videoProjectB, CHANNELS.videoProjectBSubmit, CHANNELS.learning],
    token: {
      pct: null,
      approx: false,
      resetAt: null,
      basis: null,
      extraTotalOku: null,
      extraUsedOku: null,
      note: null,
    },
  },
  {
    key: "3go",
    name: "三号（スマホ版）",
    short: "三号",
    role: "生成前宣言レビュー専任",
    color: "#34d399",
    channels: [CHANNELS.videoProjectA, CHANNELS.videoProjectB],
    token: {
      pct: null,
      approx: false,
      resetAt: null,
      basis: null,
      extraTotalOku: null,
      extraUsedOku: null,
      note: null,
    },
  },
  {
    key: "4go",
    name: "四号",
    short: "四号",
    role: "記事連載プロジェクト下書き＋TikTok サブアカウント投稿",
    color: "#fbbf24",
    channels: [CHANNELS.article, CHANNELS.tiktok],
    token: {
      pct: null,
      approx: false,
      resetAt: null,
      basis: null,
      extraTotalOku: null,
      extraUsedOku: null,
      note: null,
    },
  },
  {
    key: "5go",
    name: "五号",
    short: "五号",
    role: "動画プロジェクトA制作＋風景動画題材リサーチ",
    color: "#fb923c",
    channels: [CHANNELS.videoProjectASubmit, CHANNELS.videoProjectBSubmit],
    token: {
      pct: null,
      approx: false,
      resetAt: null,
      basis: null,
      extraTotalOku: null,
      extraUsedOku: null,
      note: null,
    },
  },
  {
    key: "6go",
    name: "六号",
    short: "六号",
    role: "風景動画フレームチェック一次判定＋動画プロジェクトA制作サブ＋生成バックアップ",
    color: "#f472b6",
    channels: [CHANNELS.videoProjectBSubmit, CHANNELS.videoProjectASubmit],
    token: {
      pct: null,
      approx: false,
      resetAt: null,
      basis: null,
      extraTotalOku: null,
      extraUsedOku: null,
      note: null,
    },
  },
];

export type DispatchStatus = "ok" | "warn" | "stop" | "unknown";

export function dispatchStatus(token: TokenInfo): { kind: DispatchStatus; label: string } {
  if (token.pct === null) return { kind: "unknown", label: "未報告" };
  // 二号: weekly quota is full but the extra pool (追加許可) still allows work.
  if (token.extraTotalOku !== null && token.extraUsedOku !== null && token.extraUsedOku < 2) {
    return { kind: "warn", label: "追加枠で投げ可" };
  }
  if (token.pct >= 99) return { kind: "stop", label: "停止寄り" };
  if (token.pct >= 80) return { kind: "warn", label: "注意" };
  return { kind: "ok", label: "投げ可" };
}
