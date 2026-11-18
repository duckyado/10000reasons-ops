ALTER TABLE `leave_requests` MODIFY COLUMN `leaveType` enum('regular','emergency','sick','overtime','undertime','early_out','others') NOT NULL;--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `timeIn` varchar(5);--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `timeOut` varchar(5);--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `adjustmentHours` decimal(5,2);