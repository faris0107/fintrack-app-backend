-- AlterTable
ALTER TABLE `salary_records`
    ADD COLUMN `gross_amount` DECIMAL(15, 2) NULL,
    ADD COLUMN `tax_deduction` DECIMAL(15, 2) NULL,
    ADD COLUMN `pf_deduction` DECIMAL(15, 2) NULL,
    ADD COLUMN `other_deductions` DECIMAL(15, 2) NULL;

-- CreateTable
CREATE TABLE `savings_goals` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `target_amount` DECIMAL(15, 2) NOT NULL,
    `current_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `target_date` DATETIME(3) NULL,
    `auto_allocate_amount` DECIMAL(15, 2) NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    INDEX `savings_goals_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`),
    CONSTRAINT `savings_goals_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `savings_contributions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `goal_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `contributed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `savings_contributions_user_id_goal_id_idx`(`user_id`, `goal_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `savings_contributions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `savings_contributions_goal_id_fkey` FOREIGN KEY (`goal_id`) REFERENCES `savings_goals`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `split_expenses` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `total_amount` DECIMAL(15, 2) NOT NULL,
    `paid_by_user` BOOLEAN NOT NULL DEFAULT true,
    `split_date` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `split_expenses_user_id_split_date_idx`(`user_id`, `split_date`),
    PRIMARY KEY (`id`),
    CONSTRAINT `split_expenses_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `split_participants` (
    `id` CHAR(36) NOT NULL,
    `split_expense_id` CHAR(36) NOT NULL,
    `person_name` VARCHAR(120) NOT NULL,
    `share_amount` DECIMAL(15, 2) NOT NULL,
    `direction` VARCHAR(24) NOT NULL,
    `linked_record_id` CHAR(36) NULL,
    `settled` BOOLEAN NOT NULL DEFAULT false,
    INDEX `split_participants_split_expense_id_idx`(`split_expense_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `split_participants_split_expense_id_fkey` FOREIGN KEY (`split_expense_id`) REFERENCES `split_expenses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attachments` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `entity_type` VARCHAR(32) NOT NULL,
    `entity_id` CHAR(36) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(128) NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `storage_path` VARCHAR(512) NOT NULL,
    `ocr_extracted_json` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `attachments_user_id_entity_type_entity_id_idx`(`user_id`, `entity_type`, `entity_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `attachments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `transaction_drafts` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `source` VARCHAR(24) NOT NULL,
    `draft_type` VARCHAR(24) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `merchant_or_title` VARCHAR(160) NOT NULL,
    `suggested_category_id` CHAR(36) NULL,
    `transaction_date` DATETIME(3) NOT NULL,
    `raw_masked_snippet` VARCHAR(255) NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `transaction_drafts_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`),
    CONSTRAINT `transaction_drafts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `currency_rates` (
    `id` CHAR(36) NOT NULL,
    `base_code` VARCHAR(8) NOT NULL,
    `target_code` VARCHAR(8) NOT NULL,
    `rate` DECIMAL(18, 6) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `currency_rates_base_code_target_code_key`(`base_code`, `target_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
