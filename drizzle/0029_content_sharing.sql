CREATE TABLE `content_demo_lead` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`name` text,
	`email` text NOT NULL,
	`company` text,
	`link_id` text NOT NULL,
	`submission_id` text,
	`status` text DEFAULT 'new' NOT NULL,
	`person_id` text,
	`possible_duplicate_id` text,
	`resolved_by` text,
	`resolved_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`link_id`) REFERENCES `content_share_link`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`submission_id`) REFERENCES `content_form_submission`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`possible_duplicate_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`resolved_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_demo_lead_status_check" CHECK("status" IN ('new', 'promoted', 'linked', 'dismissed'))
);
--> statement-breakpoint
CREATE INDEX `content_demo_lead_status_idx` ON `content_demo_lead` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `content_demo_lead_email_idx` ON `content_demo_lead` (`email`,`link_id`);--> statement-breakpoint
CREATE TABLE `content_end_response` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`link_id` text NOT NULL,
	`rating` integer,
	`main_tool` text,
	`main_tool_other` text,
	`features` text DEFAULT '[]' NOT NULL,
	`other_tools` text DEFAULT '[]' NOT NULL,
	`other_tools_text` text,
	`next_step` text,
	`at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `content_view_session`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`link_id`) REFERENCES `content_share_link`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_end_response_rating_check" CHECK("content_end_response"."rating" IS NULL OR "content_end_response"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "content_end_response_next_check" CHECK("next_step" IS NULL OR "next_step" IN ('call', 'trial', 'exploring'))
);
--> statement-breakpoint
CREATE INDEX `content_end_response_link_idx` ON `content_end_response` (`link_id`);--> statement-breakpoint
CREATE TABLE `content_event_rate` (
	`key` text NOT NULL,
	`window_start` integer NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`key`, `window_start`)
);
--> statement-breakpoint
CREATE TABLE `content_form_submission` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`link_id` text NOT NULL,
	`viewer_id` text NOT NULL,
	`name` text,
	`email` text,
	`company` text,
	`person_id` text,
	`at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `content_view_session`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`link_id`) REFERENCES `content_share_link`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`viewer_id`) REFERENCES `content_viewer`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `content_form_submission_link_idx` ON `content_form_submission` (`link_id`);--> statement-breakpoint
CREATE TABLE `content_share_link` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`token` text NOT NULL,
	`asset_id` text NOT NULL,
	`person_id` text,
	`company_id` text,
	`is_public` integer DEFAULT false NOT NULL,
	`pinned_version` integer,
	`mode` text,
	`form_config` text NOT NULL,
	`expires_at` integer,
	`is_active` integer DEFAULT true NOT NULL,
	`deactivated_at` integer,
	`note` text,
	`created_via` text DEFAULT 'app' NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `content_asset`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_share_link_mode_check" CHECK("mode" IS NULL OR "mode" IN ('guided', 'autoplay')),
	CONSTRAINT "content_share_link_via_check" CHECK("created_via" IN ('app', 'mcp')),
	CONSTRAINT "content_share_link_target_check" CHECK("content_share_link"."is_public" = 1 OR "content_share_link"."person_id" IS NOT NULL OR "content_share_link"."company_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_share_link_token_unique` ON `content_share_link` (`token`);--> statement-breakpoint
CREATE INDEX `content_share_link_asset_idx` ON `content_share_link` (`asset_id`);--> statement-breakpoint
CREATE INDEX `content_share_link_person_idx` ON `content_share_link` (`person_id`);--> statement-breakpoint
CREATE INDEX `content_share_link_company_idx` ON `content_share_link` (`company_id`);--> statement-breakpoint
CREATE TABLE `content_view_event` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`type` text NOT NULL,
	`payload` text,
	`at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `content_view_session`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_view_event_type_check" CHECK("type" IN ('open', 'start', 'step_view', 'chapter_jump', 'mode_switch', 'pause', 'resume', 'restart', 'rotate', 'fullscreen', 'complete', 'form_submit', 'end_submit', 'cta_click', 'heartbeat', 'page_view', 'download'))
);
--> statement-breakpoint
CREATE INDEX `content_view_event_session_idx` ON `content_view_event` (`session_id`,`at`);--> statement-breakpoint
CREATE TABLE `content_view_session` (
	`id` text PRIMARY KEY NOT NULL,
	`link_id` text NOT NULL,
	`viewer_id` text NOT NULL,
	`version` integer NOT NULL,
	`started_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`last_event_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`opened` integer DEFAULT false NOT NULL,
	`active_seconds` integer DEFAULT 0 NOT NULL,
	`max_step` integer DEFAULT 0 NOT NULL,
	`step_count` integer,
	`completed` integer DEFAULT false NOT NULL,
	`mode` text,
	`device` text DEFAULT 'desktop' NOT NULL,
	`user_agent` text,
	`referrer` text,
	`is_internal` integer DEFAULT false NOT NULL,
	`person_id` text,
	FOREIGN KEY (`link_id`) REFERENCES `content_share_link`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`viewer_id`) REFERENCES `content_viewer`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_view_session_mode_check" CHECK("mode" IS NULL OR "mode" IN ('guided', 'autoplay')),
	CONSTRAINT "content_view_session_device_check" CHECK("device" IN ('desktop', 'mobile', 'tablet'))
);
--> statement-breakpoint
CREATE INDEX `content_view_session_link_idx` ON `content_view_session` (`link_id`,`last_event_at`);--> statement-breakpoint
CREATE INDEX `content_view_session_viewer_idx` ON `content_view_session` (`viewer_id`,`link_id`);--> statement-breakpoint
CREATE TABLE `content_viewer` (
	`id` text PRIMARY KEY NOT NULL,
	`first_seen` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`last_seen` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`name` text,
	`email` text,
	`company` text,
	`person_id` text,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `content_viewer_person_idx` ON `content_viewer` (`person_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`person_id` text NOT NULL,
	`company_id` text,
	`user_id` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`type` text NOT NULL,
	`channel` text DEFAULT 'LinkedIn' NOT NULL,
	`content` text,
	`reply_type` text,
	`template_id` text,
	`template_version` text,
	`ai_suggestion_used` integer DEFAULT false NOT NULL,
	`suggestion_approach` text,
	`edit_level` text,
	`call_outcome` text,
	`plan_enrolment_id` text,
	`plan_step_order` integer,
	`to_stage` text,
	`request_note` integer DEFAULT false NOT NULL,
	`direction` text,
	`plan_due_date` text,
	`desk_channel` text,
	`subject` text,
	`from_draft_id` text,
	`option_index` integer,
	`client_ref` text,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`template_id`) REFERENCES `template`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "activity_type_check" CHECK("type" IN ('Profile viewed', 'Post engaged', 'Request sent', 'Request accepted', 'Request withdrawn', 'Message sent', 'Reply received', 'InMail sent', 'Meeting booked', 'Meeting held', 'Meeting note', 'Stage change', 'Deal update', 'Call', 'Task done', 'Plan change', 'Content shared', 'Content opened', 'Content completed', 'Content form', 'Content response', 'Content downloaded')),
	CONSTRAINT "activity_channel_check" CHECK("channel" IN ('LinkedIn', 'InMail', 'Email', 'Call', 'WhatsApp', 'In person')),
	CONSTRAINT "activity_reply_type_check" CHECK("reply_type" IS NULL OR "reply_type" IN ('Interested', 'Asking for details', 'Not now', 'Objection', 'Using a competitor', 'Not interested')),
	CONSTRAINT "activity_reply_type_only_on_reply" CHECK("__new_activity"."reply_type" IS NULL OR "__new_activity"."type" = 'Reply received'),
	CONSTRAINT "activity_template_version_check" CHECK("template_version" IS NULL OR "template_version" IN ('A', 'B', 'C')),
	CONSTRAINT "activity_edit_level_check" CHECK("edit_level" IS NULL OR "edit_level" IN ('None', 'Light', 'Heavy')),
	CONSTRAINT "activity_ai_suggestion_used_check" CHECK("__new_activity"."ai_suggestion_used" IN (0, 1)),
	CONSTRAINT "activity_call_outcome_check" CHECK("call_outcome" IS NULL OR "call_outcome" IN ('Connected', 'No answer', 'Call back later', 'Wrong number', 'Not interested')),
	CONSTRAINT "activity_to_stage_check" CHECK("to_stage" IS NULL OR "to_stage" IN ('Prospect', 'Contacted', 'Connected', 'Replied', 'Meeting scheduled', 'Meeting done', 'Proposal sent', 'Trial', 'Paid', 'Active customer', 'Lost')),
	CONSTRAINT "activity_request_note_check" CHECK("__new_activity"."request_note" IN (0, 1)),
	CONSTRAINT "activity_direction_check" CHECK("direction" IS NULL OR "direction" IN ('out', 'in'))
);
--> statement-breakpoint
INSERT INTO `__new_activity`("id", "created_at", "created_by", "updated_at", "person_id", "company_id", "user_id", "occurred_at", "type", "channel", "content", "reply_type", "template_id", "template_version", "ai_suggestion_used", "suggestion_approach", "edit_level", "call_outcome", "plan_enrolment_id", "plan_step_order", "to_stage", "request_note", "direction", "plan_due_date", "desk_channel", "subject", "from_draft_id", "option_index", "client_ref") SELECT "id", "created_at", "created_by", "updated_at", "person_id", "company_id", "user_id", "occurred_at", "type", "channel", "content", "reply_type", "template_id", "template_version", "ai_suggestion_used", "suggestion_approach", "edit_level", "call_outcome", "plan_enrolment_id", "plan_step_order", "to_stage", "request_note", "direction", "plan_due_date", "desk_channel", "subject", "from_draft_id", "option_index", "client_ref" FROM `activity`;--> statement-breakpoint
DROP TABLE `activity`;--> statement-breakpoint
ALTER TABLE `__new_activity` RENAME TO `activity`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `activity_person_time_idx` ON `activity` (`person_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `activity_user_time_idx` ON `activity` (`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `activity_type_time_idx` ON `activity` (`type`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `activity_enrolment_idx` ON `activity` (`plan_enrolment_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `activity_client_ref_unique` ON `activity` (`created_by`,`client_ref`);--> statement-breakpoint
CREATE INDEX `activity_updated_at_idx` ON `activity` (`updated_at`);--> statement-breakpoint
CREATE TABLE `__new_notification` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`link` text,
	`booking_id` text,
	`read_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`booking_id`) REFERENCES `booking`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "notification_kind_check" CHECK("kind" IN ('booked', 'cancelled', 'rescheduled', 'added', 'removed', 'google', 'report', 'calendly', 'content'))
);
--> statement-breakpoint
INSERT INTO `__new_notification`("id", "created_at", "created_by", "updated_at", "user_id", "kind", "title", "body", "link", "booking_id", "read_at") SELECT "id", "created_at", "created_by", "updated_at", "user_id", "kind", "title", "body", "link", "booking_id", "read_at" FROM `notification`;--> statement-breakpoint
DROP TABLE `notification`;--> statement-breakpoint
ALTER TABLE `__new_notification` RENAME TO `notification`;--> statement-breakpoint
CREATE INDEX `notification_user_idx` ON `notification` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notification_unread_idx` ON `notification` (`user_id`) WHERE "notification"."read_at" IS NULL;