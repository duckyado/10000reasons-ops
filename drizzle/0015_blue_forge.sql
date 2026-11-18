CREATE TABLE `owner_notifications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`type` enum('recurring_discrepancy') NOT NULL,
	`title` varchar(255) NOT NULL,
	`content` text NOT NULL,
	`itemName` varchar(255),
	`readAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `owner_notifications_id` PRIMARY KEY(`id`)
);
