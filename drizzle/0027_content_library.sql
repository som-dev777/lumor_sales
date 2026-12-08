CREATE TABLE `content_asset` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_by` text,
	`updated_via` text DEFAULT 'app' NOT NULL,
	`code` text NOT NULL,
	`type` text NOT NULL,
	`scope` text DEFAULT 'standard' NOT NULL,
	`company_id` text,
	`base_asset_id` text,
	`title` text NOT NULL,
	`description` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`current_version` integer,
	`default_mode` text,
	`default_form_config` text,
	`estimated_minutes` integer,
	`notes` text,
	`deck_download` text DEFAULT 'pdf' NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`base_asset_id`) REFERENCES `content_asset`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_asset_type_check" CHECK("type" IN ('tutorial', 'demo', 'deck')),
	CONSTRAINT "content_asset_scope_check" CHECK("scope" IN ('standard', 'client')),
	CONSTRAINT "content_asset_status_check" CHECK("status" IN ('draft', 'ready', 'retired')),
	CONSTRAINT "content_asset_mode_check" CHECK("default_mode" IS NULL OR "default_mode" IN ('guided', 'autoplay')),
	CONSTRAINT "content_asset_download_check" CHECK("deck_download" IN ('pdf', 'pptx')),
	CONSTRAINT "content_asset_via_check" CHECK("updated_via" IN ('app', 'mcp')),
	CONSTRAINT "content_asset_client_company_check" CHECK("content_asset"."scope" = 'standard' OR "content_asset"."company_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_asset_code_unique` ON `content_asset` (`code`);--> statement-breakpoint
CREATE INDEX `content_asset_type_idx` ON `content_asset` (`type`,`status`);--> statement-breakpoint
CREATE INDEX `content_asset_company_idx` ON `content_asset` (`company_id`);--> statement-breakpoint
CREATE TABLE `content_asset_version` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`asset_id` text NOT NULL,
	`version` integer NOT NULL,
	`change_note` text NOT NULL,
	`manifest` text,
	`step_count` integer,
	`files` text DEFAULT '[]' NOT NULL,
	`thumbnail_path` text,
	`package_path` text,
	`pdf_path` text,
	`pptx_path` text,
	`page_count` integer,
	`size_bytes` integer DEFAULT 0 NOT NULL,
	`warnings` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `content_asset`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_asset_version_unique` ON `content_asset_version` (`asset_id`,`version`);--> statement-breakpoint
CREATE TABLE `content_counter` (
	`prefix` text PRIMARY KEY NOT NULL,
	`last` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `content_settings` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_by` text,
	`updated_via` text DEFAULT 'app' NOT NULL,
	`privacy_policy_url` text,
	`booking_url` text,
	`tool_options` text DEFAULT '[]' NOT NULL,
	`feature_options` text DEFAULT '[]' NOT NULL,
	`other_tool_options` text DEFAULT '[]' NOT NULL,
	`default_form_config` text DEFAULT '{"name":"required","email":"required","company":"optional"}' NOT NULL,
	`default_mode` text DEFAULT 'guided' NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_settings_single_row" CHECK("content_settings"."id" = 1),
	CONSTRAINT "content_settings_mode_check" CHECK("default_mode" IN ('guided', 'autoplay'))
);
--> statement-breakpoint
CREATE TABLE `content_upload` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`asset_id` text NOT NULL,
	`kind` text NOT NULL,
	`file_name` text NOT NULL,
	`total_bytes` integer NOT NULL,
	`chunk_count` integer NOT NULL,
	`received` text DEFAULT '[]' NOT NULL,
	`change_note` text,
	`status` text DEFAULT 'open' NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `content_asset`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_upload_kind_check" CHECK("kind" IN ('package', 'pdf', 'pptx')),
	CONSTRAINT "content_upload_status_check" CHECK("status" IN ('open', 'finished', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `content_upload_asset_idx` ON `content_upload` (`asset_id`);--> statement-breakpoint
INSERT INTO `content_settings` (`id`, `tool_options`, `feature_options`, `other_tool_options`) VALUES (1, '["SurveyMonkey","Typeform","Google Forms","Qualtrics"]', '["Build a survey with AI","Visual Logic Map & branching","Quotas","A/B testing","Multi-language surveys","Cohorts","Intercepts (bring your own panel)","Panel access through our partners","Screen & audio recording with transcription","AI results & reports","Team collaboration & comments"]', '["Excel / Google Sheets","In-house tools","Research agency"]') ON CONFLICT (`id`) DO NOTHING;
