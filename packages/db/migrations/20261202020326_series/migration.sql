CREATE TABLE `series` (
	`id` text PRIMARY KEY,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `series_translation` (
	`series_id` text NOT NULL,
	`locale` text NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	CONSTRAINT `series_translation_pk` PRIMARY KEY(`series_id`, `locale`),
	CONSTRAINT `fk_series_translation_series_id_series_id_fk` FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `post` ADD `series_id` text REFERENCES series(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `post` ADD `series_position` integer;--> statement-breakpoint
CREATE INDEX `post_series_idx` ON `post` (`series_id`,`series_position`);--> statement-breakpoint
CREATE UNIQUE INDEX `series_translation_slug_idx` ON `series_translation` (`locale`,`slug`);