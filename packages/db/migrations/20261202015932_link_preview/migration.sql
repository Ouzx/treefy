CREATE TABLE `link_preview` (
	`document_id` text NOT NULL,
	`locale` text NOT NULL,
	`hash` text,
	`key` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	CONSTRAINT `link_preview_pk` PRIMARY KEY(`document_id`, `locale`)
);
