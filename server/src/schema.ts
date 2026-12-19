// Drizzle schema for this space.
//
// approvals: one row = one approval case submitted by an agent.
//   status:     pending -> decided
//   decision:   null -> approved | rejected   (set when the user judges)
//   sendStatus: none -> pending_send -> sent  (pending_send when judged,
//               sent when the external Discord bridge confirms delivery)
//   media/account/kind/title: the 要点 (summary) of what is being approved.
//               Null means the submitter did not fill it in — the UI renders
//               those as 「未記入」, never as a blank.
//   previewKind/previewText/previewUrl/thumbnailUrl: what the approver
//               looks at before judging (video thumbnail + link, text
//               excerpt, image, or a change summary).
//
// agent_tasks: each agent's current assigned tasks (現在の担当タスク).
//   Updated via setAgentTask whenever an assignment is thrown on Discord.
//
// agent_avatars: per-agent avatar image URL (Discord icon). Absent row =
//   fall back to the built-in color-dot icon.
//
// gemini_usage: per-agent Gemini usage log (purpose / target / count /
//   last used). Rows exist only from real reports; agents without rows are
//   shown as 「未報告」.
//
// tiktok_stats: one row = the latest fetched stats snapshot for one
//   TikTok account (account is unique; registerTikTokStats upserts).
//   Numeric fields are nullable: a value that could not be fetched stays
//   null and the UI renders it as 「取得不可」 — never estimated.
//
// meeting_reports: one row = one daily (09:00) meeting report.
//   reportDate: the meeting day as YYYY-MM-DD (Asia/Tokyo).
//   read/readAt: set when the 社長 presses 「確認しました」 in the report
//   modal. Unread reports are highlighted at the top of the HUD; read ones
//   stay in the history list.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const approvals = sqliteTable("approvals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agent: text("agent").notNull(),
  channelId: text("channel_id").notNull(),
  channelName: text("channel_name").notNull(),
  content: text("content").notNull(),
  discordMessageId: text("discord_message_id"),
  // JSON array of surrounding Discord messages:
  // [{ author, text, at, messageId, target }] — target=true marks the
  // message that is up for approval.
  contextJson: text("context_json").notNull().default("[]"),
  media: text("media"),
  account: text("account"),
  kind: text("kind"),
  title: text("title"),
  previewKind: text("preview_kind", {
    enum: ["video", "text", "image", "summary", "none"],
  })
    .notNull()
    .default("none"),
  previewText: text("preview_text"),
  previewUrl: text("preview_url"),
  thumbnailUrl: text("thumbnail_url"),
  status: text("status", { enum: ["pending", "decided"] })
    .notNull()
    .default("pending"),
  decision: text("decision", { enum: ["approved", "rejected"] }),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  sendStatus: text("send_status", { enum: ["none", "pending_send", "sent"] })
    .notNull()
    .default("none"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const agentTasks = sqliteTable("agent_tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentKey: text("agent_key").notNull(),
  agentName: text("agent_name").notNull(),
  task: text("task").notNull(),
  status: text("status", { enum: ["active", "done", "paused"] })
    .notNull()
    .default("active"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const agentAvatars = sqliteTable("agent_avatars", {
  agentKey: text("agent_key").primaryKey(),
  avatarUrl: text("avatar_url").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const meetingReports = sqliteTable("meeting_reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Meeting day, YYYY-MM-DD (Asia/Tokyo).
  reportDate: text("report_date").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  read: integer("read", { mode: "boolean" }).notNull().default(false),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tiktokStats = sqliteTable("tiktok_stats", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Account handle, e.g. "@example_main" / "@example_sub". Unique: one
  // snapshot row per account, replaced on each new fetch.
  account: text("account").notNull().unique(),
  followers: integer("followers"),
  following: integer("following"),
  totalLikes: integer("total_likes"),
  videoCount: integer("video_count"),
  latestPostTitle: text("latest_post_title"),
  // ISO datetime string of the latest post, as reported by the fetcher.
  latestPostAt: text("latest_post_at"),
  latestPostPlays: integer("latest_post_plays"),
  latestPostLikes: integer("latest_post_likes"),
  // How the numbers were obtained / what could not be fetched.
  statusNote: text("status_note"),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const geminiUsage = sqliteTable("gemini_usage", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentKey: text("agent_key").notNull(),
  agentName: text("agent_name").notNull(),
  purpose: text("purpose").notNull(),
  target: text("target"),
  count: integer("count").notNull().default(1),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
