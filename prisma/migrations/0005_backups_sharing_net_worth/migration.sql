-- Email verification
ALTER TABLE `users`
    ADD COLUMN `email_verified_at` DATETIME(3) NULL,
    ADD COLUMN `email_verify_token` CHAR(64) NULL,
    ADD COLUMN `email_verify_expiry` DATETIME(3) NULL;

-- Money the user had (or owed) outside the records kept in the app
ALTER TABLE `user_settings`
    ADD COLUMN `opening_balance` DECIMAL(15, 2) NOT NULL DEFAULT 0;

-- Shared ledgers are joined with a one-time invite code
ALTER TABLE `shared_ledgers`
    ADD COLUMN `member_user_id` CHAR(36) NULL,
    ADD COLUMN `invite_code_hash` CHAR(64) NULL,
    ADD COLUMN `invite_expires_at` DATETIME(3) NULL,
    ADD UNIQUE INDEX `shared_ledgers_invite_code_hash_key`(`invite_code_hash`),
    ADD INDEX `shared_ledgers_member_user_id_idx`(`member_user_id`),
    ADD CONSTRAINT `shared_ledgers_member_user_id_fkey` FOREIGN KEY (`member_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
