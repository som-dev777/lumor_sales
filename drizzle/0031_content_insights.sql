CREATE TABLE `content_milestone` (
	`id` text PRIMARY KEY NOT NULL,
	`link_id` text NOT NULL,
	`rule` text NOT NULL,
	`subject` text NOT NULL,
	`person_id` text,
	`session_id` text,
	`activity_id` text,
	`at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`link_id`) REFERENCES `content_share_link`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`session_id`) REFERENCES `content_view_session`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "content_milestone_rule_check" CHECK("rule" IN ('first_open', 'completed', 'form', 'response', 'download', 'lead'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_milestone_once_idx` ON `content_milestone` (`link_id`,`rule`,`subject`);--> statement-breakpoint
CREATE INDEX `content_milestone_at_idx` ON `content_milestone` (`at`);--> statement-breakpoint
CREATE INDEX `content_milestone_person_idx` ON `content_milestone` (`person_id`,`at`);--> statement-breakpoint
CREATE TABLE `content_suggestion_done` (
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict
);
