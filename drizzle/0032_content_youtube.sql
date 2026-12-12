CREATE TABLE `content_update_request` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_by` text,
	`updated_via` text DEFAULT 'app' NOT NULL,
	`code` text NOT NULL,
	`asset_id` text NOT NULL,
	`notes` text NOT NULL,
	`attachments` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`resolved_version` integer,
	`resolution_note` text,
	`resolved_by` text,
	`resolved_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `content_asset`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`resolved_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_update_request_status_check" CHECK("status" IN ('open', 'in_progress', 'done', 'dismissed')),
	CONSTRAINT "content_update_request_via_check" CHECK("updated_via" IN ('app', 'mcp'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_update_request_code_unique` ON `content_update_request` (`code`);--> statement-breakpoint
CREATE INDEX `content_update_request_asset_idx` ON `content_update_request` (`asset_id`,`status`);--> statement-breakpoint
CREATE INDEX `content_update_request_updated_idx` ON `content_update_request` (`updated_at`);--> statement-breakpoint
CREATE TABLE `yt_playlist` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_by` text,
	`updated_via` text DEFAULT 'app' NOT NULL,
	`code` text NOT NULL,
	`title` text NOT NULL,
	`url` text,
	`description` text,
	`status` text DEFAULT 'planned' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "yt_playlist_status_check" CHECK("status" IN ('planned', 'live')),
	CONSTRAINT "yt_playlist_via_check" CHECK("updated_via" IN ('app', 'mcp'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `yt_playlist_code_unique` ON `yt_playlist` (`code`);--> statement-breakpoint
CREATE INDEX `yt_playlist_order_idx` ON `yt_playlist` (`sort_order`);--> statement-breakpoint
CREATE TABLE `yt_playlist_item` (
	`playlist_id` text NOT NULL,
	`video_id` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`playlist_id`, `video_id`),
	FOREIGN KEY (`playlist_id`) REFERENCES `yt_playlist`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `yt_video`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `yt_playlist_item_video_idx` ON `yt_playlist_item` (`video_id`);--> statement-breakpoint
CREATE TABLE `yt_video` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_by` text,
	`updated_via` text DEFAULT 'app' NOT NULL,
	`code` text NOT NULL,
	`title` text NOT NULL,
	`url` text,
	`youtube_id` text,
	`status` text DEFAULT 'planned' NOT NULL,
	`publish_date` text,
	`duration_seconds` integer,
	`source_asset_id` text,
	`description` text,
	`notes` text,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`source_asset_id`) REFERENCES `content_asset`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "yt_video_status_check" CHECK("status" IN ('planned', 'scripted', 'recorded', 'uploaded', 'published')),
	CONSTRAINT "yt_video_via_check" CHECK("updated_via" IN ('app', 'mcp'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `yt_video_code_unique` ON `yt_video` (`code`);--> statement-breakpoint
CREATE INDEX `yt_video_source_idx` ON `yt_video` (`source_asset_id`);