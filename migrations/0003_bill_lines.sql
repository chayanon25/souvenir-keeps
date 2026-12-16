CREATE TABLE `bill_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bill` integer NOT NULL,
	`product` integer,
	`raw_text` text NOT NULL,
	`qty` integer NOT NULL,
	`unit_cost` integer NOT NULL,
	FOREIGN KEY (`bill`) REFERENCES `purchase_bills`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `bill_lines_bill_idx` ON `bill_lines` (`bill`);