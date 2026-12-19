// Actions for the Virtual Office HUD.
//
// Approvals: approval cases live in the `approvals` table, judging one
// writes a decision record with sendStatus="pending_send", and an external
// Discord bridge picks those up (listPendingSend) and marks them sent
// (markSent). Agents submit new cases via registerApproval, including the
// structured 要点 (media / account / kind / title) and a preview so the
// approver can judge without opening Discord first.
//
// Agent state: current assigned tasks (agent_tasks), avatar URLs
// (agent_avatars) and the Gemini usage log (gemini_usage) are kept here so
// the Discord-side assignment flow can update them through actions.
//
// Meeting reports: the daily 09:00 meeting results are stored in
// meeting_reports via registerMeetingReport; the HUD shows them at the
// top, and markMeetingReportRead records the 社長's confirmation.

import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { and, asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const contextMessage = z.object({
  author: z.string().min(1).max(80),
  text: z.string().min(1).max(4000),
  at: z.string().max(40).nullable(),
  messageId: z.string().max(32).nullable(),
  target: z.boolean(),
});

const approvalShape = z.object({
  id: z.number(),
  agent: z.string(),
  channelId: z.string(),
  channelName: z.string(),
  content: z.string(),
  discordMessageId: z.string().nullable(),
  context: z.array(contextMessage),
  media: z.string().nullable(),
  account: z.string().nullable(),
  kind: z.string().nullable(),
  title: z.string().nullable(),
  previewKind: z.enum(["video", "text", "image", "summary", "none"]),
  previewText: z.string().nullable(),
  previewUrl: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  status: z.enum(["pending", "decided"]),
  decision: z.enum(["approved", "rejected"]).nullable(),
  decidedAt: z.string().nullable(),
  sendStatus: z.enum(["none", "pending_send", "sent"]),
  createdAt: z.string(),
});

type ApprovalRow = typeof schema.approvals.$inferSelect;
type ContextMessage = z.infer<typeof contextMessage>;

function parseContext(json: string): ContextMessage[] {
  try {
    const parsed: unknown = JSON.parse(json);
    const result = z.array(contextMessage).safeParse(parsed);
    return result.success ? result.data : [];
  } catch {
    return [];
  }
}

function toApproval(row: ApprovalRow): z.infer<typeof approvalShape> {
  return {
    id: row.id,
    agent: row.agent,
    channelId: row.channelId,
    channelName: row.channelName,
    content: row.content,
    discordMessageId: row.discordMessageId,
    context: parseContext(row.contextJson),
    media: row.media,
    account: row.account,
    kind: row.kind,
    title: row.title,
    previewKind: row.previewKind,
    previewText: row.previewText,
    previewUrl: row.previewUrl,
    thumbnailUrl: row.thumbnailUrl,
    status: row.status,
    decision: row.decision,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    sendStatus: row.sendStatus,
    createdAt: row.createdAt.toISOString(),
  };
}

const agentTaskShape = z.object({
  id: z.number(),
  agentKey: z.string(),
  agentName: z.string(),
  task: z.string(),
  status: z.enum(["active", "done", "paused"]),
  updatedAt: z.string(),
});

const avatarShape = z.object({
  agentKey: z.string(),
  avatarUrl: z.string(),
  updatedAt: z.string(),
});

const meetingReportShape = z.object({
  id: z.number(),
  reportDate: z.string(),
  title: z.string(),
  body: z.string(),
  read: z.boolean(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});

const markReadResponse = z.object({
  id: z.number(),
  read: z.literal(true),
  readAt: z.string(),
});

const tiktokStatsShape = z.object({
  id: z.number(),
  account: z.string(),
  followers: z.number().nullable(),
  following: z.number().nullable(),
  totalLikes: z.number().nullable(),
  videoCount: z.number().nullable(),
  latestPostTitle: z.string().nullable(),
  latestPostAt: z.string().nullable(),
  latestPostPlays: z.number().nullable(),
  latestPostLikes: z.number().nullable(),
  statusNote: z.string().nullable(),
  fetchedAt: z.string(),
  createdAt: z.string(),
});

const geminiUsageShape = z.object({
  id: z.number(),
  agentKey: z.string(),
  agentName: z.string(),
  purpose: z.string(),
  target: z.string().nullable(),
  count: z.number(),
  lastUsedAt: z.string(),
});

export const Actions = {
  listApprovals: defineAction({
    description:
      "承認案件を全件返す。承認待ち（未判断）が先、判断済みは判断日時の新しい順。承認モーダルと履歴表示に使う。",
    request: z.object({}),
    response: z.object({ approvals: z.array(approvalShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.approvals).orderBy(asc(schema.approvals.id));
      const approvals = rows.map(toApproval);
      const pending = approvals.filter((a) => a.status === "pending");
      const decided = approvals
        .filter((a) => a.status === "decided")
        .sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
      return { approvals: [...pending, ...decided] };
    },
  }),

  registerApproval: defineAction({
    description:
      "新しい承認待ち案件を登録する。要点（媒体 media／アカウント account／種別 kind／タイトル title）とプレビュー（previewKind と previewText・previewUrl・thumbnailUrl）も一緒に渡す。未入力の項目は null のままで、画面では「未記入」と表示される。",
    request: z.object({
      agent: z.string().min(1).max(40),
      channelId: z.string().min(1).max(32),
      channelName: z.string().min(1).max(80),
      content: z.string().min(1).max(4000),
      discordMessageId: z.string().max(32).nullable().default(null),
      context: z.array(contextMessage).max(12).default([]),
      media: z.string().max(40).nullable().default(null),
      account: z.string().max(60).nullable().default(null),
      kind: z.string().max(40).nullable().default(null),
      title: z.string().max(200).nullable().default(null),
      previewKind: z
        .enum(["video", "text", "image", "summary", "none"])
        .default("none"),
      previewText: z.string().max(4000).nullable().default(null),
      previewUrl: z.string().max(1000).nullable().default(null),
      thumbnailUrl: z.string().max(1000).nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.approvals)
        .values({
          agent: args.agent,
          channelId: args.channelId,
          channelName: args.channelName,
          content: args.content,
          discordMessageId: args.discordMessageId,
          contextJson: JSON.stringify(args.context),
          media: args.media,
          account: args.account,
          kind: args.kind,
          title: args.title,
          previewKind: args.previewKind,
          previewText: args.previewText,
          previewUrl: args.previewUrl,
          thumbnailUrl: args.thumbnailUrl,
        })
        .returning();
      if (!inserted) throw new Error("registerApproval: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  decideApproval: defineAction({
    description:
      "承認待ち案件に判断（承認／差し戻し）を記録する。判断日時を保存し、ステータスはDiscord送信待ち（pending_send）になる。",
    request: z.object({
      id: z.number().int().positive(),
      decision: z.enum(["approved", "rejected"]),
    }),
    response: z.object({
      id: z.number(),
      decision: z.enum(["approved", "rejected"]),
      decidedAt: z.string(),
      sendStatus: z.enum(["pending_send"]),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.approvals)
        .where(eq(schema.approvals.id, args.id))
        .limit(1);
      if (!row) throw new Error("対象の承認案件が見つかりません");
      if (row.status !== "pending") throw new Error("この案件はすでに判断済みです");
      const decidedAt = new Date();
      await db
        .update(schema.approvals)
        .set({
          status: "decided",
          decision: args.decision,
          decidedAt,
          sendStatus: "pending_send",
        })
        .where(eq(schema.approvals.id, args.id));
      ctx.invalidateQueries();
      return {
        id: args.id,
        decision: args.decision,
        decidedAt: decidedAt.toISOString(),
        sendStatus: "pending_send" as const,
      };
    },
  }),

  listPendingSend: defineAction({
    description:
      "Discordへ未送信の判断済みレコード（sendStatus=pending_send）を判断日時の古い順に返す。外部ブリッジ処理が送信対象を取得するために使う。",
    request: z.object({}),
    response: z.object({ records: z.array(approvalShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.approvals)
        .where(
          and(
            eq(schema.approvals.status, "decided"),
            eq(schema.approvals.sendStatus, "pending_send"),
          ),
        )
        .orderBy(asc(schema.approvals.decidedAt));
      return { records: rows.map(toApproval) };
    },
  }),

  markSent: defineAction({
    description:
      "承認レコードを送信済み（sent）に更新する。外部ブリッジ処理がDiscordへの送信を完了したあとに呼ぶ。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ id: z.number(), sendStatus: z.enum(["sent"]) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.approvals)
        .where(eq(schema.approvals.id, args.id))
        .limit(1);
      if (!row) throw new Error("対象の承認レコードが見つかりません");
      if (row.sendStatus !== "pending_send") {
        throw new Error("このレコードは送信待ちではありません");
      }
      await db
        .update(schema.approvals)
        .set({ sendStatus: "sent" })
        .where(eq(schema.approvals.id, args.id));
      ctx.invalidateQueries();
      return { id: args.id, sendStatus: "sent" as const };
    },
  }),

  listMeetingReports: defineAction({
    description:
      "会議レポートを全件返す。未読を先に（日付の新しい順）、既読はその後（日付の新しい順）。HUD最上部の会議レポートエリアと履歴一覧に使う。",
    request: z.object({}),
    response: z.object({ reports: z.array(meetingReportShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.meetingReports)
        .orderBy(desc(schema.meetingReports.reportDate), desc(schema.meetingReports.id));
      const reports = rows.map((r) => ({
        id: r.id,
        reportDate: r.reportDate,
        title: r.title,
        body: r.body,
        read: r.read,
        readAt: r.readAt ? r.readAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      }));
      const unread = reports.filter((r) => !r.read);
      const read = reports.filter((r) => r.read);
      return { reports: [...unread, ...read] };
    },
  }),

  registerMeetingReport: defineAction({
    description:
      "毎朝9時の会議レポートを登録する。reportDate は会議の日付（YYYY-MM-DD）、title は件名、body は報告書の全文（方針・決定事項・各号のタスク・未達など）。登録直後は未読。",
    request: z.object({
      reportDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "reportDate は YYYY-MM-DD 形式で指定してください"),
      title: z.string().min(1).max(200),
      body: z.string().min(1).max(20000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.meetingReports)
        .values({ reportDate: args.reportDate, title: args.title, body: args.body })
        .returning();
      if (!inserted) throw new Error("registerMeetingReport: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  markMeetingReportRead: defineAction({
    description:
      "会議レポートを既読にする（社長が報告書を開いて「確認しました」を押したときに呼ぶ）。既に既読の場合はそのまま成功を返す。",
    request: z.object({ id: z.number().int().positive() }),
    response: markReadResponse,
    async handler(ctx, args): Promise<z.infer<typeof markReadResponse>> {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.meetingReports)
        .where(eq(schema.meetingReports.id, args.id))
        .limit(1);
      if (!row) throw new Error("対象の会議レポートが見つかりません");
      if (row.read && row.readAt) {
        return { id: args.id, read: true as const, readAt: row.readAt.toISOString() };
      }
      const readAt = new Date();
      await db
        .update(schema.meetingReports)
        .set({ read: true, readAt })
        .where(eq(schema.meetingReports.id, args.id));
      ctx.invalidateQueries();
      return { id: args.id, read: true as const, readAt: readAt.toISOString() };
    },
  }),

  listAgentState: defineAction({
    description:
      "各エージェントの現在の担当タスク一覧とアバターURL設定を返す。TABLE／SPLITビューの担当タスク表示に使う。",
    request: z.object({}),
    response: z.object({
      tasks: z.array(agentTaskShape),
      avatars: z.array(avatarShape),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const taskRows = await db
        .select()
        .from(schema.agentTasks)
        .orderBy(asc(schema.agentTasks.agentKey), asc(schema.agentTasks.id));
      const avatarRows = await db.select().from(schema.agentAvatars);
      return {
        tasks: taskRows.map((r) => ({
          id: r.id,
          agentKey: r.agentKey,
          agentName: r.agentName,
          task: r.task,
          status: r.status,
          updatedAt: r.updatedAt.toISOString(),
        })),
        avatars: avatarRows.map((r) => ({
          agentKey: r.agentKey,
          avatarUrl: r.avatarUrl,
          updatedAt: r.updatedAt.toISOString(),
        })),
      };
    },
  }),

  setAgentTask: defineAction({
    description:
      "エージェントの現在の担当タスクを登録・更新する。id を渡すと既存タスクの内容と状態を更新し、省略すると新規登録する。Discordで割り振りを投げたら同時にこれを呼ぶ前提の更新口。",
    request: z.object({
      id: z.number().int().positive().nullable().default(null),
      agentKey: z.string().min(1).max(20),
      agentName: z.string().min(1).max(40),
      task: z.string().min(1).max(300),
      status: z.enum(["active", "done", "paused"]).default("active"),
    }),
    response: z.object({ id: z.number(), updatedAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      if (args.id !== null) {
        const [row] = await db
          .select()
          .from(schema.agentTasks)
          .where(eq(schema.agentTasks.id, args.id))
          .limit(1);
        if (!row) throw new Error("対象の担当タスクが見つかりません");
        await db
          .update(schema.agentTasks)
          .set({ task: args.task, status: args.status, updatedAt: now })
          .where(eq(schema.agentTasks.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id, updatedAt: now.toISOString() };
      }
      const [inserted] = await db
        .insert(schema.agentTasks)
        .values({
          agentKey: args.agentKey,
          agentName: args.agentName,
          task: args.task,
          status: args.status,
          updatedAt: now,
        })
        .returning();
      if (!inserted) throw new Error("setAgentTask: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id, updatedAt: now.toISOString() };
    },
  }),

  removeAgentTask: defineAction({
    description: "担当タスクのレコードを削除する（割り振り自体が取り消された場合に使う）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.agentTasks).where(eq(schema.agentTasks.id, args.id));
      ctx.invalidateQueries();
      return { id: args.id };
    },
  }),

  setAgentAvatar: defineAction({
    description:
      "エージェントのアバター画像URL（Discordアイコン）を設定する。avatarUrl に null を渡すと設定を取り消し、画面は標準アイコンに戻る。",
    request: z.object({
      agentKey: z.string().min(1).max(20),
      avatarUrl: z.string().max(1000).nullable(),
    }),
    response: z.object({ agentKey: z.string(), avatarUrl: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.avatarUrl === null) {
        await db
          .delete(schema.agentAvatars)
          .where(eq(schema.agentAvatars.agentKey, args.agentKey));
      } else {
        const now = new Date();
        await db
          .insert(schema.agentAvatars)
          .values({ agentKey: args.agentKey, avatarUrl: args.avatarUrl, updatedAt: now })
          .onConflictDoUpdate({
            target: schema.agentAvatars.agentKey,
            set: { avatarUrl: args.avatarUrl, updatedAt: now },
          });
      }
      ctx.invalidateQueries();
      return { agentKey: args.agentKey, avatarUrl: args.avatarUrl };
    },
  }),

  listGeminiUsage: defineAction({
    description:
      "Gemini利用ログを全件、最終利用日時の新しい順に返す。記録がないエージェントは画面で「未報告」と表示される。",
    request: z.object({}),
    response: z.object({ entries: z.array(geminiUsageShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.geminiUsage)
        .orderBy(desc(schema.geminiUsage.lastUsedAt));
      return {
        entries: rows.map((r) => ({
          id: r.id,
          agentKey: r.agentKey,
          agentName: r.agentName,
          purpose: r.purpose,
          target: r.target,
          count: r.count,
          lastUsedAt: r.lastUsedAt.toISOString(),
        })),
      };
    },
  }),

  logGeminiUsage: defineAction({
    description:
      "Gemini利用を記録する。同じエージェント×用途の記録が既にあれば回数を加算し、対象と最終利用日時を更新する。なければ新規登録する。",
    request: z.object({
      agentKey: z.string().min(1).max(20),
      agentName: z.string().min(1).max(40),
      purpose: z.string().min(1).max(120),
      target: z.string().max(200).nullable().default(null),
      count: z.number().int().positive().max(10000).default(1),
      usedAt: z.string().max(40).nullable().default(null),
    }),
    response: z.object({ id: z.number(), count: z.number(), lastUsedAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const usedAt = args.usedAt ? new Date(args.usedAt) : new Date();
      if (Number.isNaN(usedAt.getTime())) throw new Error("usedAt の日時形式が不正です");
      const [existing] = await db
        .select()
        .from(schema.geminiUsage)
        .where(
          and(
            eq(schema.geminiUsage.agentKey, args.agentKey),
            eq(schema.geminiUsage.purpose, args.purpose),
          ),
        )
        .limit(1);
      if (existing) {
        const newCount = existing.count + args.count;
        const newLast = usedAt.getTime() >= existing.lastUsedAt.getTime() ? usedAt : existing.lastUsedAt;
        await db
          .update(schema.geminiUsage)
          .set({
            count: newCount,
            target: args.target ?? existing.target,
            lastUsedAt: newLast,
          })
          .where(eq(schema.geminiUsage.id, existing.id));
        ctx.invalidateQueries();
        return { id: existing.id, count: newCount, lastUsedAt: newLast.toISOString() };
      }
      const [inserted] = await db
        .insert(schema.geminiUsage)
        .values({
          agentKey: args.agentKey,
          agentName: args.agentName,
          purpose: args.purpose,
          target: args.target,
          count: args.count,
          lastUsedAt: usedAt,
        })
        .returning();
      if (!inserted) throw new Error("logGeminiUsage: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id, count: inserted.count, lastUsedAt: usedAt.toISOString() };
    },
  }),

  updateGeminiUsage: defineAction({
    description:
      "Gemini利用ログの既存レコードを修正する（用途・対象・回数・最終利用日時の訂正用）。",
    request: z.object({
      id: z.number().int().positive(),
      purpose: z.string().min(1).max(120).nullable().default(null),
      target: z.string().max(200).nullable().default(null),
      count: z.number().int().nonnegative().max(100000).nullable().default(null),
      usedAt: z.string().max(40).nullable().default(null),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.geminiUsage)
        .where(eq(schema.geminiUsage.id, args.id))
        .limit(1);
      if (!row) throw new Error("対象のGemini利用ログが見つかりません");
      const patch: Partial<typeof schema.geminiUsage.$inferInsert> = {};
      if (args.purpose !== null) patch.purpose = args.purpose;
      if (args.target !== null) patch.target = args.target;
      if (args.count !== null) patch.count = args.count;
      if (args.usedAt !== null) {
        const d = new Date(args.usedAt);
        if (Number.isNaN(d.getTime())) throw new Error("usedAt の日時形式が不正です");
        patch.lastUsedAt = d;
      }
      if (Object.keys(patch).length > 0) {
        await db.update(schema.geminiUsage).set(patch).where(eq(schema.geminiUsage.id, args.id));
      }
      ctx.invalidateQueries();
      return { id: args.id };
    },
  }),

  removeGeminiUsage: defineAction({
    description: "Gemini利用ログのレコードを削除する（誤登録の取り消し用）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.geminiUsage).where(eq(schema.geminiUsage.id, args.id));
      ctx.invalidateQueries();
      return { id: args.id };
    },
  }),

  listTikTokStats: defineAction({
    description:
      "TikTok分析データをアカウントごとに全件返す（アカウント名の昇順）。未登録のアカウントは含まれないので、画面側は「まだありません」と表示する。",
    request: z.object({}),
    response: z.object({ stats: z.array(tiktokStatsShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tiktokStats)
        .orderBy(asc(schema.tiktokStats.account));
      return {
        stats: rows.map((r) => ({
          id: r.id,
          account: r.account,
          followers: r.followers,
          following: r.following,
          totalLikes: r.totalLikes,
          videoCount: r.videoCount,
          latestPostTitle: r.latestPostTitle,
          latestPostAt: r.latestPostAt,
          latestPostPlays: r.latestPostPlays,
          latestPostLikes: r.latestPostLikes,
          statusNote: r.statusNote,
          fetchedAt: r.fetchedAt.toISOString(),
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  registerTikTokStats: defineAction({
    description:
      "TikTokアカウントの分析スナップショットを登録する。同じアカウントが既にあれば最新取得で置き換える。取れなかった数値は null のまま渡す（画面では「取得不可」と表示される）。",
    request: z.object({
      account: z.string().min(1).max(60),
      followers: z.number().int().nonnegative().nullable().default(null),
      following: z.number().int().nonnegative().nullable().default(null),
      totalLikes: z.number().int().nonnegative().nullable().default(null),
      videoCount: z.number().int().nonnegative().nullable().default(null),
      latestPostTitle: z.string().max(300).nullable().default(null),
      latestPostAt: z.string().max(40).nullable().default(null),
      latestPostPlays: z.number().int().nonnegative().nullable().default(null),
      latestPostLikes: z.number().int().nonnegative().nullable().default(null),
      statusNote: z.string().max(1000).nullable().default(null),
      fetchedAt: z.string().max(40).nullable().default(null),
    }),
    response: z.object({ id: z.number(), account: z.string(), fetchedAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const fetchedAt = args.fetchedAt ? new Date(args.fetchedAt) : new Date();
      if (Number.isNaN(fetchedAt.getTime())) throw new Error("fetchedAt の日時形式が不正です");
      const values = {
        account: args.account,
        followers: args.followers,
        following: args.following,
        totalLikes: args.totalLikes,
        videoCount: args.videoCount,
        latestPostTitle: args.latestPostTitle,
        latestPostAt: args.latestPostAt,
        latestPostPlays: args.latestPostPlays,
        latestPostLikes: args.latestPostLikes,
        statusNote: args.statusNote,
        fetchedAt,
      };
      const [row] = await db
        .insert(schema.tiktokStats)
        .values(values)
        .onConflictDoUpdate({
          target: schema.tiktokStats.account,
          set: values,
        })
        .returning();
      if (!row) throw new Error("registerTikTokStats: upsert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id, account: row.account, fetchedAt: fetchedAt.toISOString() };
    },
  }),
} satisfies ActionsModule;
