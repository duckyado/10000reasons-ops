CREATE TABLE `lab_student_promo_claim_audit_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`claimId` int NOT NULL,
	`action` enum('created','edited','voided') NOT NULL,
	`beforeValue` text,
	`afterValue` text,
	`reason` text,
	`performedById` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `lab_student_promo_claim_audit_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `lab_student_promo_claims` (
	`id` int AUTO_INCREMENT NOT NULL,
	`slipNumber` varchar(128) NOT NULL,
	`normalizedSlipNumber` varchar(128) NOT NULL,
	`studentInitials` varchar(32) NOT NULL,
	`slipDate` date NOT NULL,
	`slipAmount` decimal(12,2) NOT NULL,
	`school` varchar(255) NOT NULL,
	`cafeReceiptNumber` varchar(128) NOT NULL,
	`discountAmount` decimal(10,2) NOT NULL,
	`status` enum('active','voided') NOT NULL DEFAULT 'active',
	`claimedById` int NOT NULL,
	`claimedAt` timestamp NOT NULL DEFAULT (now()),
	`voidedById` int,
	`voidedAt` timestamp,
	`voidReason` text,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `lab_student_promo_claims_id` PRIMARY KEY(`id`),
	CONSTRAINT `lab_student_promo_claims_normalizedSlipNumber_unique` UNIQUE(`normalizedSlipNumber`)
);
--> statement-breakpoint
CREATE TABLE `lab_student_promo_settings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`promoStartDate` date NOT NULL,
	`promoEndDate` date NOT NULL,
	`discountAmount` decimal(10,2) NOT NULL DEFAULT '25',
	`minimumSlipAmount` decimal(12,2) NOT NULL DEFAULT '1000',
	`validityDays` int NOT NULL DEFAULT 7,
	`updatedById` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `lab_student_promo_settings_id` PRIMARY KEY(`id`)
);
