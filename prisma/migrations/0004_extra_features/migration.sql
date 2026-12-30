-- AlterTable
ALTER TABLE `user_settings`
    ADD COLUMN `dashboard_layout_json` JSON NULL;

-- CreateTable
CREATE TABLE `investments` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `investment_type` VARCHAR(24) NOT NULL,
    `invested_amount` DECIMAL(15, 2) NOT NULL,
    `current_value` DECIMAL(15, 2) NOT NULL,
    `monthly_sip_amount` DECIMAL(15, 2) NULL,
    `next_sip_date` DATETIME(3) NULL,
    `maturity_date` DATETIME(3) NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    INDEX `investments_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`),
    CONSTRAINT `investments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shared_ledgers` (
    `id` CHAR(36) NOT NULL,
    `owner_user_id` CHAR(36) NOT NULL,
    `shared_with_email` VARCHAR(255) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `category_id` CHAR(36) NULL,
    `monthly_limit` DECIMAL(15, 2) NULL,
    `permission` VARCHAR(24) NOT NULL DEFAULT 'READ_ONLY',
    `status` VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `shared_ledgers_owner_user_id_idx`(`owner_user_id`),
    INDEX `shared_ledgers_shared_with_email_idx`(`shared_with_email`),
    PRIMARY KEY (`id`),
    CONSTRAINT `shared_ledgers_owner_user_id_fkey` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
