CREATE TABLE `portioning_waste_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`packId` int NOT NULL,
	`quantity` decimal(10,3) NOT NULL,
	`unit` varchar(50) NOT NULL,
	`normalizedAmount` decimal(12,3),
	`reason` text,
	`recordedFor` date NOT NULL,
	`loggedById` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `portioning_waste_logs_id` PRIMARY KEY(`id`)
);
