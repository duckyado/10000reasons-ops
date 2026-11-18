ALTER TABLE `pack_allocations` ADD `allocationUnit` varchar(50) DEFAULT 'g' NOT NULL;--> statement-breakpoint
ALTER TABLE `pack_allocations` ADD `normalizedAmount` decimal(12,3);--> statement-breakpoint
ALTER TABLE `stock_requests` ADD `remainingUnit` varchar(50);