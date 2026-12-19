ALTER TABLE `approvals` ADD COLUMN `media` text;
--> statement-breakpoint
ALTER TABLE `approvals` ADD COLUMN `account` text;
--> statement-breakpoint
ALTER TABLE `approvals` ADD COLUMN `kind` text;
--> statement-breakpoint
ALTER TABLE `approvals` ADD COLUMN `title` text;
--> statement-breakpoint
ALTER TABLE `approvals` ADD COLUMN `preview_kind` text DEFAULT 'none' NOT NULL;
--> statement-breakpoint
ALTER TABLE `approvals` ADD COLUMN `preview_text` text;
--> statement-breakpoint
ALTER TABLE `approvals` ADD COLUMN `preview_url` text;
--> statement-breakpoint
ALTER TABLE `approvals` ADD COLUMN `thumbnail_url` text;
--> statement-breakpoint
CREATE TABLE `agent_tasks` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `agent_key` text NOT NULL,
  `agent_name` text NOT NULL,
  `task` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `agent_avatars` (
  `agent_key` text PRIMARY KEY NOT NULL,
  `avatar_url` text NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `gemini_usage` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `agent_key` text NOT NULL,
  `agent_name` text NOT NULL,
  `purpose` text NOT NULL,
  `target` text,
  `count` integer DEFAULT 1 NOT NULL,
  `last_used_at` integer NOT NULL,
  `created_at` integer NOT NULL
);
