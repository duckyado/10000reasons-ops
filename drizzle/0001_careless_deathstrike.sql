CREATE TABLE `ingredient_packs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ingredientName` varchar(255) NOT NULL,
	`totalWeight` decimal(10,3) NOT NULL,
	`unit` varchar(50) NOT NULL DEFAULT 'kg',
	`purchaseDate` date,
	`status` enum('available','in_use','depleted') NOT NULL DEFAULT 'available',
	`notes` text,
	`loggedById` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `ingredient_packs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `inventory_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`quantity` decimal(10,3) NOT NULL DEFAULT '0',
	`unit` varchar(50) NOT NULL,
	`category` varchar(100),
	`expiryDate` date,
	`lowStockThreshold` decimal(10,3) DEFAULT '0',
	`notes` text,
	`createdById` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `inventory_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `inventory_usage_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`inventoryItemId` int NOT NULL,
	`quantityUsed` decimal(10,3) NOT NULL,
	`usedById` int,
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `inventory_usage_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `leave_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`submittedById` int NOT NULL,
	`leaveType` enum('regular','emergency','sick','others') NOT NULL,
	`startDate` date NOT NULL,
	`endDate` date NOT NULL,
	`reason` text,
	`status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
	`reviewedById` int,
	`reviewedAt` timestamp,
	`reviewerRemarks` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `leave_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `pack_allocations` (
	`id` int AUTO_INCREMENT NOT NULL,
	`packId` int NOT NULL,
	`menuItem` varchar(255) NOT NULL,
	`weightAllocated` decimal(10,3) NOT NULL,
	`servingCount` int NOT NULL DEFAULT 0,
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `pack_allocations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `stock_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`itemName` varchar(255) NOT NULL,
	`quantityNeeded` decimal(10,3) NOT NULL,
	`unit` varchar(50) NOT NULL,
	`quantityRemaining` decimal(10,3),
	`remarks` text,
	`status` enum('pending','chef_approved','chef_rejected','manager_approved','manager_rejected') NOT NULL DEFAULT 'pending',
	`submittedById` int NOT NULL,
	`chefReviewedById` int,
	`chefReviewedAt` timestamp,
	`chefRemarks` text,
	`managerReviewedById` int,
	`managerReviewedAt` timestamp,
	`managerRemarks` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `stock_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `users` MODIFY COLUMN `role` enum('staff','head_chef','manager') NOT NULL DEFAULT 'staff';