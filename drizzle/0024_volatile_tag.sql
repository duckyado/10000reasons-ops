CREATE TABLE `inventory_reset_snapshots` (
	`id` int AUTO_INCREMENT NOT NULL,
	`requestId` varchar(64) NOT NULL,
	`performedById` int NOT NULL,
	`itemCount` int NOT NULL,
	`closedSharedSessions` int NOT NULL DEFAULT 0,
	`snapshotData` longtext NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `inventory_reset_snapshots_id` PRIMARY KEY(`id`),
	CONSTRAINT `inventory_reset_snapshots_requestId_unique` UNIQUE(`requestId`)
);
