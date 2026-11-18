CREATE TABLE `inventory_count_session_contributors` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sessionId` int NOT NULL,
	`inventoryItemId` int NOT NULL,
	`userId` int NOT NULL,
	`contributedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `inventory_count_session_contributors_id` PRIMARY KEY(`id`)
);
