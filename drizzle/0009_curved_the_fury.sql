CREATE TABLE `inventory_edit_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`inventoryItemId` int NOT NULL,
	`requestedById` int NOT NULL,
	`reason` text NOT NULL,
	`status` enum('pending','approved','denied','cancelled') NOT NULL DEFAULT 'pending',
	`reviewedById` int,
	`reviewedAt` timestamp,
	`reviewerNote` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `inventory_edit_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `isEditLocked` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `editLockedAt` timestamp;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `editLockedById` int;