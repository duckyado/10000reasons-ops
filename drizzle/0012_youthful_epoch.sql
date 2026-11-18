CREATE TABLE `reconcile_discrepancy_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`reconcileRowId` int NOT NULL,
	`sessionId` int NOT NULL,
	`inventoryItemId` int,
	`itemName` varchar(255) NOT NULL,
	`systemQty` varchar(64),
	`systemUnit` varchar(64),
	`countedQty` varchar(64),
	`countedUnit` varchar(64),
	`qtyDiff` varchar(64),
	`pctDiff` varchar(64),
	`direction` enum('over','short','missing','unit_review') NOT NULL,
	`action` enum('apply_utak_count','dismissed') NOT NULL,
	`resolutionNote` text,
	`resolvedById` int NOT NULL,
	`resolvedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `reconcile_discrepancy_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `reconcile_rows` ADD `settlementStatus` enum('open','settled','dismissed') DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE `reconcile_rows` ADD `settlementAction` enum('apply_utak_count','dismissed');--> statement-breakpoint
ALTER TABLE `reconcile_rows` ADD `settlementNote` text;--> statement-breakpoint
ALTER TABLE `reconcile_rows` ADD `settledById` int;--> statement-breakpoint
ALTER TABLE `reconcile_rows` ADD `settledAt` timestamp;