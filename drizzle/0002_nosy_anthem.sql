CREATE TABLE `audit_log` (
	`id` int AUTO_INCREMENT NOT NULL,
	`action` enum('create','update','delete') NOT NULL,
	`entityType` varchar(64) NOT NULL DEFAULT 'inventory_item',
	`entityId` int,
	`entityName` varchar(255),
	`details` text,
	`performedById` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `audit_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `inventory_count_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`inventoryItemId` int NOT NULL,
	`count3f` decimal(10,3) NOT NULL DEFAULT '0',
	`count5f` decimal(10,3) NOT NULL DEFAULT '0',
	`totalCount` decimal(10,3) NOT NULL DEFAULT '0',
	`encodedById` int NOT NULL,
	`sessionLabel` varchar(128),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `inventory_count_history_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `reconcile_rows` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sessionId` int NOT NULL,
	`itemName` varchar(255) NOT NULL,
	`utakQty` varchar(64),
	`utakUnit` varchar(64),
	`siteQty` varchar(64),
	`siteUnit` varchar(64),
	`qtyDiff` varchar(64),
	`pctDiff` varchar(64),
	`status` enum('match','discrepancy','missing_site','missing_utak','unit_mismatch') NOT NULL,
	`correctedUnit` varchar(64),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `reconcile_rows_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `reconcile_sessions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sessionLabel` varchar(255),
	`uploadedById` int NOT NULL,
	`totalItems` int NOT NULL DEFAULT 0,
	`matchCount` int NOT NULL DEFAULT 0,
	`discrepancyCount` int NOT NULL DEFAULT 0,
	`missingInSiteCount` int NOT NULL DEFAULT 0,
	`missingInUtakCount` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `reconcile_sessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `count3f` decimal(10,3) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `count5f` decimal(10,3) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `lastEncodedById` int;--> statement-breakpoint
ALTER TABLE `inventory_items` ADD `lastCountedAt` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `isApproved` int DEFAULT 0 NOT NULL;