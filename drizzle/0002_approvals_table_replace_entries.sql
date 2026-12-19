DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  channel_name TEXT NOT NULL,
  content TEXT NOT NULL,
  discord_message_id TEXT,
  context_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  decision TEXT,
  decided_at INTEGER,
  send_status TEXT NOT NULL DEFAULT 'none',
  created_at INTEGER NOT NULL
);
