CREATE TABLE `roster_change_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rosterPeriodId` int NOT NULL,
	`rosterShiftId` int NOT NULL,
	`requestedById` int NOT NULL,
	`reason` varchar(500) NOT NULL,
	`originalShift` text NOT NULL,
	`proposedShift` text NOT NULL,
	`status` enum('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
	`reviewerNote` varchar(500),
	`reviewedById` int,
	`reviewedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `roster_change_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `roster_special_hours` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rosterPeriodId` int NOT NULL,
	`scheduledFor` date NOT NULL,
	`fixedShift` varchar(40) NOT NULL,
	`designation` varchar(50),
	`timeIn` varchar(5) NOT NULL,
	`timeOut` varchar(5) NOT NULL,
	`note` varchar(500) NOT NULL,
	`createdById` int NOT NULL,
	`updatedById` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `roster_special_hours_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
DROP TABLE `leave_requests`;--> statement-breakpoint
ALTER TABLE `roster_shifts` ADD `kind` enum('duty','day_off','leave') DEFAULT 'duty' NOT NULL;--> statement-breakpoint
ALTER TABLE `roster_shifts` ADD `fixedShift` varchar(40);--> statement-breakpoint
ALTER TABLE `roster_shifts` ADD `specialHoursId` int;--> statement-breakpoint
ALTER TABLE `roster_shifts` ADD `specialHoursReviewRequired` boolean DEFAULT false NOT NULL;