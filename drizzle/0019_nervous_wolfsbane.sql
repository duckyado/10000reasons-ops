CREATE TABLE `inventory_comparison_report_rows` (
	`id` int AUTO_INCREMENT NOT NULL,
	`reportId` int NOT NULL,
	`inventoryItemId` int,
	`itemName` varchar(255) NOT NULL,
	`itemCategory` varchar(100),
	`unit` varchar(50),
	`baselineCount3f` decimal(12,3),
	`baselineCount5f` decimal(12,3),
	`baselineTotal` decimal(12,3),
	`comparisonCount3f` decimal(12,3),
	`comparisonCount5f` decimal(12,3),
	`comparisonTotal` decimal(12,3),
	`delta3f` decimal(12,3),
	`delta5f` decimal(12,3),
	`deltaTotal` decimal(12,3),
	`dropPercent` decimal(8,2),
	`trend` enum('increased','decreased','unchanged','not_counted') NOT NULL,
	CONSTRAINT `inventory_comparison_report_rows_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `inventory_comparison_reports` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(160) NOT NULL,
	`baselineWeekStart` date NOT NULL,
	`comparisonWeekStart` date NOT NULL,
	`baselineLabel` varchar(128) NOT NULL,
	`comparisonLabel` varchar(128) NOT NULL,
	`summaryJson` text NOT NULL,
	`savedById` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `inventory_comparison_reports_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `inventory_high_value_watch_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`inventoryItemId` int NOT NULL,
	`sharpDropPercent` decimal(5,2) NOT NULL DEFAULT '30',
	`updatedById` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `inventory_high_value_watch_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `inventory_high_value_watch_items_inventoryItemId_unique` UNIQUE(`inventoryItemId`)
);
--> statement-breakpoint
ALTER TABLE `owner_notifications` MODIFY COLUMN `type` enum('recurring_discrepancy','high_value_inventory_drop') NOT NULL;--> statement-breakpoint
ALTER TABLE `owner_notifications` ADD `inventoryItemId` int;--> statement-breakpoint
ALTER TABLE `owner_notifications` ADD `comparisonReportId` int;--> statement-breakpoint
ALTER TABLE `owner_notifications` ADD `alertKey` varchar(255);