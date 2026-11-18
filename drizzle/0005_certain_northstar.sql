CREATE TABLE `inventory_count_session_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sessionId` int NOT NULL,
	`inventoryItemId` int NOT NULL,
	`status` enum('completed') NOT NULL DEFAULT 'completed',
	`completedById` int NOT NULL,
	`completedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `inventory_count_session_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `inventory_count_sessions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`label` varchar(128),
	`status` enum('active','handoff_pending','completed','cancelled') NOT NULL DEFAULT 'active',
	`handoffNote` text,
	`createdById` int NOT NULL,
	`handedOffById` int,
	`handedOffAt` timestamp,
	`verifiedById` int,
	`verifiedAt` timestamp,
	`completedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `inventory_count_sessions_id` PRIMARY KEY(`id`)
);
