-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(255) NOT NULL,
    `username` VARCHAR(64) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `full_name` VARCHAR(120) NOT NULL,
    `role` ENUM('USER', 'ADMIN') NOT NULL DEFAULT 'USER',
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `password_reset_token` VARCHAR(255) NULL,
    `password_reset_expiry` DATETIME(3) NULL,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    UNIQUE INDEX `users_username_key`(`username`),
    INDEX `users_email_idx`(`email`),
    INDEX `users_username_idx`(`username`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_settings` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `currency_code` VARCHAR(8) NOT NULL DEFAULT 'INR',
    `currency_symbol` VARCHAR(8) NOT NULL DEFAULT '₹',
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    `language` VARCHAR(16) NOT NULL DEFAULT 'en',
    `theme_mode` VARCHAR(16) NOT NULL DEFAULT 'system',
    `biometric_enabled` BOOLEAN NOT NULL DEFAULT false,
    `face_id_enabled` BOOLEAN NOT NULL DEFAULT false,
    `require_auth_on_reopen` BOOLEAN NOT NULL DEFAULT true,
    `hide_notification_previews` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `user_settings_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_devices` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `device_id` VARCHAR(128) NOT NULL,
    `device_name` VARCHAR(128) NULL,
    `platform` VARCHAR(16) NOT NULL,
    `fcm_token` VARCHAR(512) NULL,
    `app_version` VARCHAR(32) NULL,
    `is_rooted` BOOLEAN NOT NULL DEFAULT false,
    `last_seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `user_devices_user_id_idx`(`user_id`),
    UNIQUE INDEX `user_devices_user_id_device_id_key`(`user_id`, `device_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refresh_tokens` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` VARCHAR(255) NOT NULL,
    `family_id` CHAR(36) NOT NULL,
    `device_id` VARCHAR(128) NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `replaced_by` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `refresh_tokens_user_id_idx`(`user_id`),
    INDEX `refresh_tokens_family_id_idx`(`family_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NULL,
    `action` VARCHAR(64) NOT NULL,
    `resource` VARCHAR(64) NOT NULL,
    `resource_id` CHAR(36) NULL,
    `ip_address` VARCHAR(64) NULL,
    `user_agent` VARCHAR(255) NULL,
    `metadata` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `audit_logs_action_idx`(`action`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `salary_records` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(120) NOT NULL DEFAULT 'Monthly Salary',
    `expected_amount` DECIMAL(15, 2) NOT NULL,
    `received_amount` DECIMAL(15, 2) NULL,
    `expected_date` DATETIME(3) NOT NULL,
    `received_date` DATETIME(3) NULL,
    `is_recurring` BOOLEAN NOT NULL DEFAULT true,
    `recurring_day` INTEGER NULL,
    `status` ENUM('PENDING', 'RECEIVED', 'SKIPPED') NOT NULL DEFAULT 'PENDING',
    `notes` TEXT NULL,
    `idempotency_key` VARCHAR(128) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `salary_records_idempotency_key_key`(`idempotency_key`),
    INDEX `salary_records_user_id_expected_date_idx`(`user_id`, `expected_date`),
    INDEX `salary_records_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `income_records` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `income_type` VARCHAR(32) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `received_date` DATETIME(3) NOT NULL,
    `notes` TEXT NULL,
    `idempotency_key` VARCHAR(128) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `income_records_idempotency_key_key`(`idempotency_key`),
    INDEX `income_records_user_id_received_date_idx`(`user_id`, `received_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `expense_categories` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NULL,
    `name` VARCHAR(64) NOT NULL,
    `icon` VARCHAR(64) NULL,
    `color` VARCHAR(16) NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `expense_categories_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `expenses` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `category_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `transaction_date` DATETIME(3) NOT NULL,
    `description` VARCHAR(255) NOT NULL,
    `notes` TEXT NULL,
    `payment_method` VARCHAR(32) NULL,
    `recurring_occurrence_id` CHAR(36) NULL,
    `idempotency_key` VARCHAR(128) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `expenses_recurring_occurrence_id_key`(`recurring_occurrence_id`),
    UNIQUE INDEX `expenses_idempotency_key_key`(`idempotency_key`),
    INDEX `expenses_user_id_transaction_date_idx`(`user_id`, `transaction_date`),
    INDEX `expenses_user_id_category_id_idx`(`user_id`, `category_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `monthly_budgets` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `year` INTEGER NOT NULL,
    `month` INTEGER NOT NULL,
    `overall_limit` DECIMAL(15, 2) NOT NULL,
    `alert_thresholds` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `monthly_budgets_user_id_year_month_key`(`user_id`, `year`, `month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `category_budgets` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `monthly_budget_id` CHAR(36) NOT NULL,
    `category_id` CHAR(36) NOT NULL,
    `limit_amount` DECIMAL(15, 2) NOT NULL,
    `alert_thresholds` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `category_budgets_user_id_idx`(`user_id`),
    UNIQUE INDEX `category_budgets_monthly_budget_id_category_id_key`(`monthly_budget_id`, `category_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `budget_alert_history` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `monthly_budget_id` CHAR(36) NOT NULL,
    `category_budget_id` CHAR(36) NULL,
    `threshold_percent` INTEGER NOT NULL,
    `spent_amount` DECIMAL(15, 2) NOT NULL,
    `limit_amount` DECIMAL(15, 2) NOT NULL,
    `triggered_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `budget_alert_history_user_id_triggered_at_idx`(`user_id`, `triggered_at`),
    UNIQUE INDEX `budget_alert_history_monthly_budget_id_category_budget_id_th_key`(`monthly_budget_id`, `category_budget_id`, `threshold_percent`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `borrowed_loans` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `person_name` VARCHAR(120) NOT NULL,
    `contact_info` VARCHAR(120) NULL,
    `original_amount` DECIMAL(15, 2) NOT NULL,
    `total_repaid` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `outstanding_balance` DECIMAL(15, 2) NOT NULL,
    `interest_type` VARCHAR(16) NULL,
    `interest_value` DECIMAL(10, 2) NULL,
    `borrowed_date` DATETIME(3) NOT NULL,
    `expected_repayment_date` DATETIME(3) NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `notes` TEXT NULL,
    `status` ENUM('ACTIVE', 'PARTIALLY_SETTLED', 'SETTLED', 'OVERDUE') NOT NULL DEFAULT 'ACTIVE',
    `reminder_enabled` BOOLEAN NOT NULL DEFAULT true,
    `idempotency_key` VARCHAR(128) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `borrowed_loans_idempotency_key_key`(`idempotency_key`),
    INDEX `borrowed_loans_user_id_status_idx`(`user_id`, `status`),
    INDEX `borrowed_loans_user_id_expected_repayment_date_idx`(`user_id`, `expected_repayment_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `borrowed_repayments` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `borrowed_loan_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `repayment_date` DATETIME(3) NOT NULL,
    `payment_method` VARCHAR(32) NULL,
    `notes` TEXT NULL,
    `is_reversal` BOOLEAN NOT NULL DEFAULT false,
    `reverses_id` CHAR(36) NULL,
    `idempotency_key` VARCHAR(128) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `borrowed_repayments_idempotency_key_key`(`idempotency_key`),
    INDEX `borrowed_repayments_user_id_borrowed_loan_id_idx`(`user_id`, `borrowed_loan_id`),
    INDEX `borrowed_repayments_repayment_date_idx`(`repayment_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lent_records` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `person_name` VARCHAR(120) NOT NULL,
    `contact_info` VARCHAR(120) NULL,
    `original_amount` DECIMAL(15, 2) NOT NULL,
    `total_collected` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `remaining_balance` DECIMAL(15, 2) NOT NULL,
    `lent_date` DATETIME(3) NOT NULL,
    `expected_return_date` DATETIME(3) NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `notes` TEXT NULL,
    `status` ENUM('ACTIVE', 'PARTIALLY_SETTLED', 'SETTLED', 'OVERDUE') NOT NULL DEFAULT 'ACTIVE',
    `reminder_enabled` BOOLEAN NOT NULL DEFAULT true,
    `idempotency_key` VARCHAR(128) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    UNIQUE INDEX `lent_records_idempotency_key_key`(`idempotency_key`),
    INDEX `lent_records_user_id_status_idx`(`user_id`, `status`),
    INDEX `lent_records_user_id_expected_return_date_idx`(`user_id`, `expected_return_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lent_collections` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `lent_record_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `collection_date` DATETIME(3) NOT NULL,
    `payment_method` VARCHAR(32) NULL,
    `notes` TEXT NULL,
    `is_reversal` BOOLEAN NOT NULL DEFAULT false,
    `reverses_id` CHAR(36) NULL,
    `idempotency_key` VARCHAR(128) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `lent_collections_idempotency_key_key`(`idempotency_key`),
    INDEX `lent_collections_user_id_lent_record_id_idx`(`user_id`, `lent_record_id`),
    INDEX `lent_collections_collection_date_idx`(`collection_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recurring_expenses` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `category_id` CHAR(36) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `amount` DECIMAL(15, 2) NOT NULL,
    `frequency` ENUM('DAILY', 'WEEKLY', 'MONTHLY', 'BI_MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'CUSTOM') NOT NULL,
    `custom_interval` INTEGER NULL,
    `start_date` DATETIME(3) NOT NULL,
    `next_due_date` DATETIME(3) NOT NULL,
    `end_date` DATETIME(3) NULL,
    `payment_method` VARCHAR(32) NULL,
    `description` VARCHAR(255) NULL,
    `reminder_enabled` BOOLEAN NOT NULL DEFAULT true,
    `status` ENUM('ACTIVE', 'PAUSED', 'CANCELLED') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `recurring_expenses_user_id_status_next_due_date_idx`(`user_id`, `status`, `next_due_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recurring_expense_occurrences` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `recurring_expense_id` CHAR(36) NOT NULL,
    `scheduled_amount` DECIMAL(15, 2) NOT NULL,
    `paid_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0,
    `due_date` DATETIME(3) NOT NULL,
    `paid_date` DATETIME(3) NULL,
    `status` ENUM('SCHEDULED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'SKIPPED') NOT NULL DEFAULT 'SCHEDULED',
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `recurring_expense_occurrences_user_id_due_date_status_idx`(`user_id`, `due_date`, `status`),
    UNIQUE INDEX `recurring_expense_occurrences_recurring_expense_id_due_date_key`(`recurring_expense_id`, `due_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscriptions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `recurring_expense_id` CHAR(36) NOT NULL,
    `provider_name` VARCHAR(120) NOT NULL,
    `plan_name` VARCHAR(120) NULL,
    `auto_renew` BOOLEAN NOT NULL DEFAULT true,
    `renewal_url` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscriptions_recurring_expense_id_key`(`recurring_expense_id`),
    INDEX `subscriptions_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `financial_activity_history` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `entity_type` VARCHAR(48) NOT NULL,
    `entity_id` CHAR(36) NOT NULL,
    `action` VARCHAR(32) NOT NULL,
    `field_name` VARCHAR(64) NULL,
    `previous_value` TEXT NULL,
    `new_value` TEXT NULL,
    `change_reason` VARCHAR(500) NOT NULL,
    `changed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `financial_activity_history_user_id_entity_type_entity_id_idx`(`user_id`, `entity_type`, `entity_id`),
    INDEX `financial_activity_history_user_id_changed_at_idx`(`user_id`, `changed_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `financial_calendar_events` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `event_type` ENUM('SALARY_EXPECTED', 'SALARY_RECEIVED', 'LOAN_REPAYMENT', 'LENT_COLLECTION', 'RECURRING_EXPENSE', 'SUBSCRIPTION_RENEWAL', 'CUSTOM_REMINDER', 'OVERDUE') NOT NULL,
    `reference_id` CHAR(36) NULL,
    `title` VARCHAR(160) NOT NULL,
    `description` TEXT NULL,
    `event_date` DATETIME(3) NOT NULL,
    `amount` DECIMAL(15, 2) NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'UPCOMING',
    `color_hex` VARCHAR(16) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `financial_calendar_events_user_id_event_date_idx`(`user_id`, `event_date`),
    INDEX `financial_calendar_events_reference_id_idx`(`reference_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notes` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `content` TEXT NOT NULL,
    `note_date` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `is_pinned` BOOLEAN NOT NULL DEFAULT false,
    `entity_type` VARCHAR(32) NULL,
    `entity_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `notes_user_id_is_pinned_note_date_idx`(`user_id`, `is_pinned`, `note_date`),
    INDEX `notes_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `reminders` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `reminder_type` ENUM('SALARY', 'BORROWED_REPAYMENT', 'LENT_COLLECTION', 'BUDGET_ALERT', 'RECURRING_EXPENSE', 'OVERDUE', 'CUSTOM') NOT NULL,
    `entity_type` VARCHAR(32) NULL,
    `entity_id` CHAR(36) NULL,
    `title` VARCHAR(160) NOT NULL,
    `description` TEXT NULL,
    `scheduled_at` DATETIME(3) NOT NULL,
    `offset_days` INTEGER NULL,
    `is_recurring` BOOLEAN NOT NULL DEFAULT false,
    `recurrence_rule` VARCHAR(64) NULL,
    `snoozed_until` DATETIME(3) NULL,
    `status` ENUM('PENDING', 'SENT', 'SNOOZED', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `local_notif_id` VARCHAR(128) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `reminders_user_id_scheduled_at_status_idx`(`user_id`, `scheduled_at`, `status`),
    INDEX `reminders_entity_type_entity_id_idx`(`entity_type`, `entity_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_preferences` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `sound_enabled` BOOLEAN NOT NULL DEFAULT true,
    `vibration_enabled` BOOLEAN NOT NULL DEFAULT true,
    `default_sound` VARCHAR(128) NOT NULL DEFAULT 'chime_default',
    `salary_sound` VARCHAR(128) NOT NULL DEFAULT 'salary_chime',
    `borrowed_sound` VARCHAR(128) NOT NULL DEFAULT 'loan_alert',
    `lent_sound` VARCHAR(128) NOT NULL DEFAULT 'collection_ping',
    `custom_sound` VARCHAR(128) NOT NULL DEFAULT 'chime_default',
    `overdue_sound` VARCHAR(128) NOT NULL DEFAULT 'urgent_alarm',
    `enabled_offsets_json` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `notification_preferences_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_logs` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `reminder_id` CHAR(36) NULL,
    `channel` VARCHAR(16) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `body` TEXT NOT NULL,
    `status` VARCHAR(24) NOT NULL,
    `sent_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notification_logs_user_id_sent_at_idx`(`user_id`, `sent_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `backup_configurations` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `frequency` ENUM('DAILY', 'WEEKLY', 'MONTHLY', 'MANUAL') NOT NULL DEFAULT 'WEEKLY',
    `cloud_enabled` BOOLEAN NOT NULL DEFAULT true,
    `last_backup_at` DATETIME(3) NULL,
    `last_backup_state` VARCHAR(24) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `backup_configurations_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `backup_history` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `version` VARCHAR(16) NOT NULL DEFAULT '1.0',
    `file_name` VARCHAR(255) NOT NULL,
    `file_size_bytes` INTEGER NOT NULL,
    `checksum_sha256` CHAR(64) NOT NULL,
    `encryption_alg` VARCHAR(32) NOT NULL DEFAULT 'aes-256-gcm',
    `storage_type` VARCHAR(16) NOT NULL DEFAULT 'SERVER',
    `status` VARCHAR(24) NOT NULL,
    `error_message` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `backup_history_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `report_generation_history` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `report_type` VARCHAR(64) NOT NULL,
    `format` VARCHAR(16) NOT NULL,
    `start_date` DATETIME(3) NOT NULL,
    `end_date` DATETIME(3) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `generated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `report_generation_history_user_id_generated_at_idx`(`user_id`, `generated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `user_settings` ADD CONSTRAINT `user_settings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_devices` ADD CONSTRAINT `user_devices_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `refresh_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `salary_records` ADD CONSTRAINT `salary_records_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `income_records` ADD CONSTRAINT `income_records_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expense_categories` ADD CONSTRAINT `expense_categories_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `expense_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_recurring_occurrence_id_fkey` FOREIGN KEY (`recurring_occurrence_id`) REFERENCES `recurring_expense_occurrences`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `monthly_budgets` ADD CONSTRAINT `monthly_budgets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `category_budgets` ADD CONSTRAINT `category_budgets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `category_budgets` ADD CONSTRAINT `category_budgets_monthly_budget_id_fkey` FOREIGN KEY (`monthly_budget_id`) REFERENCES `monthly_budgets`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `category_budgets` ADD CONSTRAINT `category_budgets_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `expense_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `budget_alert_history` ADD CONSTRAINT `budget_alert_history_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `budget_alert_history` ADD CONSTRAINT `budget_alert_history_monthly_budget_id_fkey` FOREIGN KEY (`monthly_budget_id`) REFERENCES `monthly_budgets`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `budget_alert_history` ADD CONSTRAINT `budget_alert_history_category_budget_id_fkey` FOREIGN KEY (`category_budget_id`) REFERENCES `category_budgets`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `borrowed_loans` ADD CONSTRAINT `borrowed_loans_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `borrowed_repayments` ADD CONSTRAINT `borrowed_repayments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `borrowed_repayments` ADD CONSTRAINT `borrowed_repayments_borrowed_loan_id_fkey` FOREIGN KEY (`borrowed_loan_id`) REFERENCES `borrowed_loans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lent_records` ADD CONSTRAINT `lent_records_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lent_collections` ADD CONSTRAINT `lent_collections_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lent_collections` ADD CONSTRAINT `lent_collections_lent_record_id_fkey` FOREIGN KEY (`lent_record_id`) REFERENCES `lent_records`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_expenses` ADD CONSTRAINT `recurring_expenses_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_expenses` ADD CONSTRAINT `recurring_expenses_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `expense_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_expense_occurrences` ADD CONSTRAINT `recurring_expense_occurrences_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurring_expense_occurrences` ADD CONSTRAINT `recurring_expense_occurrences_recurring_expense_id_fkey` FOREIGN KEY (`recurring_expense_id`) REFERENCES `recurring_expenses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_recurring_expense_id_fkey` FOREIGN KEY (`recurring_expense_id`) REFERENCES `recurring_expenses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `financial_activity_history` ADD CONSTRAINT `financial_activity_history_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `financial_calendar_events` ADD CONSTRAINT `financial_calendar_events_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notes` ADD CONSTRAINT `notes_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reminders` ADD CONSTRAINT `reminders_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_preferences` ADD CONSTRAINT `notification_preferences_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_logs` ADD CONSTRAINT `notification_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `backup_configurations` ADD CONSTRAINT `backup_configurations_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `backup_history` ADD CONSTRAINT `backup_history_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `report_generation_history` ADD CONSTRAINT `report_generation_history_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

