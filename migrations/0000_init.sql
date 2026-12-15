CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_name` text NOT NULL,
	`row_id` text NOT NULL,
	`action` text NOT NULL,
	`before` text,
	`after` text,
	`by` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `clarifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`sale_line` integer NOT NULL,
	`asked_at` integer NOT NULL,
	`image_id` integer,
	`options` text DEFAULT '[]' NOT NULL,
	`answered_at` integer,
	`answer` text,
	`escalated_at` integer,
	FOREIGN KEY (`sale_line`) REFERENCES `sale_lines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`image_id`) REFERENCES `images`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `daily_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_date` text NOT NULL,
	`status` text DEFAULT 'received' NOT NULL,
	`closed_flag` integer DEFAULT false NOT NULL,
	`written_total` integer,
	`written_wage` integer,
	`written_net` integer,
	`parse_attempts` integer DEFAULT 0 NOT NULL,
	`confirmed_at` integer,
	`confirmed_by` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `daily_reports_business_date_unique` ON `daily_reports` (`business_date`);--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`date` text,
	`category` text NOT NULL,
	`amount` integer NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE TABLE `images` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`storage_path` text NOT NULL,
	`sha256` text NOT NULL,
	`width` integer,
	`height` integer,
	`bytes` integer,
	`taken_or_received_at` integer NOT NULL,
	`uploaded_by` text,
	`report_id` integer,
	`bill_id` integer,
	`product_id` integer,
	`ai_label` text,
	FOREIGN KEY (`report_id`) REFERENCES `daily_reports`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bill_id`) REFERENCES `purchase_bills`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `images_sha256_unique` ON `images` (`sha256`);--> statement-breakpoint
CREATE TABLE `month_closings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`closed_at` integer NOT NULL,
	`reopened_at` integer,
	`reopen_reason` text,
	`snapshot` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `month_closings_month_unique` ON `month_closings` (`month`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`category` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text,
	`aliases` text DEFAULT '[]' NOT NULL,
	`price` integer,
	`unit_cost` integer,
	`cost_status` text DEFAULT 'unknown' NOT NULL,
	`supplier` text,
	`old_codes` text,
	`active` integer DEFAULT true NOT NULL,
	`sample_image_ids` text DEFAULT '[]' NOT NULL,
	`completeness` text DEFAULT 'minimal' NOT NULL,
	`note` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`category`) REFERENCES `categories`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supplier`) REFERENCES `suppliers`(`code`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_code_unique` ON `products` (`code`);--> statement-breakpoint
CREATE TABLE `purchase_bills` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bill_date` text NOT NULL,
	`paid_month` text NOT NULL,
	`vendor` text NOT NULL,
	`total` integer NOT NULL,
	`has_receipt` integer DEFAULT true NOT NULL,
	`image_ids` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`note` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `purchase_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bill` integer NOT NULL,
	`line_no` integer NOT NULL,
	`product` integer,
	`text_on_bill` text,
	`qty_units` integer NOT NULL,
	`units_per_pack` integer DEFAULT 1 NOT NULL,
	`unit_cost` integer,
	`amount` integer NOT NULL,
	FOREIGN KEY (`bill`) REFERENCES `purchase_bills`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_lines_bill_line_idx` ON `purchase_lines` (`bill`,`line_no`);--> statement-breakpoint
CREATE TABLE `rate_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`effective_from_month` text NOT NULL,
	`months` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rate_settings_kind_from_months_idx` ON `rate_settings` (`kind`,`effective_from_month`,`months`);--> statement-breakpoint
CREATE TABLE `report_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`report` integer NOT NULL,
	`line_message_id` text NOT NULL,
	`type` text NOT NULL,
	`text` text,
	`image_id` integer,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`report`) REFERENCES `daily_reports`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`image_id`) REFERENCES `images`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `report_messages_line_message_id_unique` ON `report_messages` (`line_message_id`);--> statement-breakpoint
CREATE TABLE `sale_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`report` integer NOT NULL,
	`product` integer,
	`raw_text` text NOT NULL,
	`qty` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`line_total` integer NOT NULL,
	`payment_method` text DEFAULT 'cash' NOT NULL,
	`confidence_pct` integer DEFAULT 0 NOT NULL,
	`candidates` text DEFAULT '[]' NOT NULL,
	`resolved_by` text,
	`needs_review` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`report`) REFERENCES `daily_reports`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sale_lines_report_idx` ON `sale_lines` (`report`);--> statement-breakpoint
CREATE TABLE `self_made_costs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`maker` text NOT NULL,
	`product` integer NOT NULL,
	`material_spend` integer NOT NULL,
	`qty_made` integer NOT NULL,
	`unit_cost` integer NOT NULL,
	FOREIGN KEY (`maker`) REFERENCES `suppliers`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `staff` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`line_user_id` text NOT NULL,
	`name` text NOT NULL,
	`role` text DEFAULT 'staff' NOT NULL,
	`active` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_line_user_id_unique` ON `staff` (`line_user_id`);--> statement-breakpoint
CREATE TABLE `stock_counts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product` integer NOT NULL,
	`counted_at` integer NOT NULL,
	`qty` integer NOT NULL,
	`is_initial` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`product`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`product` integer NOT NULL,
	`date` text NOT NULL,
	`qty` integer NOT NULL,
	`reason` text NOT NULL,
	`ref` text,
	FOREIGN KEY (`product`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `stock_movements_product_idx` ON `stock_movements` (`product`,`date`);--> statement-breakpoint
CREATE TABLE `suppliers` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`has_bill` integer DEFAULT true NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE TABLE `wage_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_date` text NOT NULL,
	`amount` integer NOT NULL,
	`source` text DEFAULT 'deducted_from_drawer' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wage_entries_business_date_unique` ON `wage_entries` (`business_date`);