ALTER TABLE `post` ADD `project_id` text REFERENCES project(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `post_project_idx` ON `post` (`project_id`);