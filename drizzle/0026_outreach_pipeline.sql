CREATE TABLE `outreach_target` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`target` integer NOT NULL,
	`persona_id` text,
	`account_filter_id` text,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`persona_id`) REFERENCES `persona`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`account_filter_id`) REFERENCES `account_filter`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "outreach_target_target_check" CHECK("outreach_target"."target" BETWEEN 0 AND 500)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outreach_target_user_day_idx` ON `outreach_target` (`user_id`,`day`);--> statement-breakpoint
ALTER TABLE `plan_enrolment` ADD `check_in_note` text;