CREATE TABLE `roster_audit_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rosterPeriodId` int NOT NULL,
	`rosterShiftId` int,
	`action` varchar(64) NOT NULL,
	`details` text,
	`beforeValue` text,
	`afterValue` text,
	`performedById` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `roster_audit_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `roster_coverage_rules` (
	`id` int AUTO_INCREMENT NOT NULL,
	`designation` varchar(50) NOT NULL,
	`minimumStaff` int NOT NULL DEFAULT 1,
	`maximumStaff` int NOT NULL DEFAULT 2,
	`updatedById` int NOT NULL,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `roster_coverage_rules_id` PRIMARY KEY(`id`),
	CONSTRAINT `roster_coverage_rules_designation_unique` UNIQUE(`designation`)
);
--> statement-breakpoint
CREATE TABLE `roster_periods` (
	`id` int AUTO_INCREMENT NOT NULL,
	`label` varchar(128) NOT NULL,
	`startDate` date NOT NULL,
	`endDate` date NOT NULL,
	`submissionDeadline` date NOT NULL,
	`status` enum('open','finalized','archived') NOT NULL DEFAULT 'open',
	`createdById` int NOT NULL,
	`finalizedById` int,
	`finalizedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `roster_periods_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `roster_shifts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rosterPeriodId` int NOT NULL,
	`staffUserId` int NOT NULL,
	`scheduledFor` date NOT NULL,
	`timeIn` varchar(5) NOT NULL,
	`timeOut` varchar(5) NOT NULL,
	`designation` varchar(50) NOT NULL,
	`otherDesignation` varchar(100),
	`status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
	`submittedById` int NOT NULL,
	`submittedAt` timestamp NOT NULL DEFAULT (now()),
	`reviewedById` int,
	`reviewedAt` timestamp,
	`reviewerNote` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `roster_shifts_id` PRIMARY KEY(`id`)
);
