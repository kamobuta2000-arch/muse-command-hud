CREATE TABLE `tiktok_stats` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account` text NOT NULL,
	`followers` integer,
	`following` integer,
	`total_likes` integer,
	`video_count` integer,
	`latest_post_title` text,
	`latest_post_at` text,
	`latest_post_plays` integer,
	`latest_post_likes` integer,
	`status_note` text,
	`fetched_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tiktok_stats_account_unique` ON `tiktok_stats` (`account`);
