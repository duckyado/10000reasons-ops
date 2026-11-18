ALTER TABLE `inventory_count_session_items` MODIFY COLUMN `status` enum('not_started','in_progress','completed') NOT NULL DEFAULT 'not_started';--> statement-breakpoint
ALTER TABLE `inventory_count_session_items` MODIFY COLUMN `completedById` int;--> statement-breakpoint
ALTER TABLE `inventory_count_session_items` MODIFY COLUMN `completedAt` timestamp;--> statement-breakpoint
ALTER TABLE `inventory_count_session_items` ADD `startedById` int;--> statement-breakpoint
ALTER TABLE `inventory_count_session_items` ADD `startedAt` timestamp;--> statement-breakpoint
ALTER TABLE `inventory_count_session_items` ADD `updatedAt` timestamp DEFAULT (now()) NOT NULL ON UPDATE CURRENT_TIMESTAMP;