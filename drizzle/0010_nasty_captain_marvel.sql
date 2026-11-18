CREATE TABLE `inventory_reconciliation_locks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`isLocked` int NOT NULL DEFAULT 0,
	`lockedAt` timestamp,
	`lockedById` int,
	`unlockedAt` timestamp,
	`unlockedById` int,
	`note` text,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `inventory_reconciliation_locks_id` PRIMARY KEY(`id`)
);
