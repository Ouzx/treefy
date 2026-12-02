-- Full-text search over every translation of posts and projects (ADR-046). Drizzle cannot model an
-- FTS5 table, so this migration is written by hand: one row per translation, kept in step by the
-- triggers below on every write (services, the cron, imports and scripts alike). Drafts are indexed
-- too; the search query only returns documents whose status is `published`.
CREATE VIRTUAL TABLE `search_index` USING fts5(
  `kind` UNINDEXED,
  `document_id` UNINDEXED,
  `locale` UNINDEXED,
  `title`,
  `summary`,
  `body`,
  tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TRIGGER `post_translation_search_insert` AFTER INSERT ON `post_translation` BEGIN
  INSERT INTO `search_index` (`kind`, `document_id`, `locale`, `title`, `summary`, `body`) VALUES ('post', new.`post_id`, new.`locale`, new.`title`, new.`summary`, new.`markdown`);
END;
--> statement-breakpoint
CREATE TRIGGER `post_translation_search_update` AFTER UPDATE OF `title`, `summary`, `markdown` ON `post_translation` BEGIN
  DELETE FROM `search_index` WHERE `kind` = 'post' AND `document_id` = old.`post_id` AND `locale` = old.`locale`;
  INSERT INTO `search_index` (`kind`, `document_id`, `locale`, `title`, `summary`, `body`) VALUES ('post', new.`post_id`, new.`locale`, new.`title`, new.`summary`, new.`markdown`);
END;
--> statement-breakpoint
CREATE TRIGGER `post_translation_search_delete` AFTER DELETE ON `post_translation` BEGIN
  DELETE FROM `search_index` WHERE `kind` = 'post' AND `document_id` = old.`post_id` AND `locale` = old.`locale`;
END;
--> statement-breakpoint
CREATE TRIGGER `project_translation_search_insert` AFTER INSERT ON `project_translation` BEGIN
  INSERT INTO `search_index` (`kind`, `document_id`, `locale`, `title`, `summary`, `body`) VALUES ('project', new.`project_id`, new.`locale`, new.`title`, new.`summary`, new.`markdown`);
END;
--> statement-breakpoint
CREATE TRIGGER `project_translation_search_update` AFTER UPDATE OF `title`, `summary`, `markdown` ON `project_translation` BEGIN
  DELETE FROM `search_index` WHERE `kind` = 'project' AND `document_id` = old.`project_id` AND `locale` = old.`locale`;
  INSERT INTO `search_index` (`kind`, `document_id`, `locale`, `title`, `summary`, `body`) VALUES ('project', new.`project_id`, new.`locale`, new.`title`, new.`summary`, new.`markdown`);
END;
--> statement-breakpoint
CREATE TRIGGER `project_translation_search_delete` AFTER DELETE ON `project_translation` BEGIN
  DELETE FROM `search_index` WHERE `kind` = 'project' AND `document_id` = old.`project_id` AND `locale` = old.`locale`;
END;
--> statement-breakpoint
INSERT INTO `search_index` (`kind`, `document_id`, `locale`, `title`, `summary`, `body`) SELECT 'post', `post_id`, `locale`, `title`, `summary`, `markdown` FROM `post_translation`;
--> statement-breakpoint
INSERT INTO `search_index` (`kind`, `document_id`, `locale`, `title`, `summary`, `body`) SELECT 'project', `project_id`, `locale`, `title`, `summary`, `markdown` FROM `project_translation`;
