CREATE TABLE `recurring_discrepancy_reviews` (
	`id` int AUTO_INCREMENT NOT NULL,
	`itemName` varchar(255) NOT NULL,
	`inventoryItemId` int,
	`occurrenceCount` int NOT NULL,
	`action` enum('monitor','review','deleted') NOT NULL,
	`note` text,
	`reviewedById` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `recurring_discrepancy_reviews_id` PRIMARY KEY(`id`)
);
