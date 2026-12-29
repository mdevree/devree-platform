-- AlterTable
ALTER TABLE `move_cases` ADD COLUMN `adviceReason` TEXT NULL,
    ADD COLUMN `channelAdvice` VARCHAR(191) NULL,
    ADD COLUMN `outcome` VARCHAR(191) NULL,
    ADD COLUMN `preferenceAt` DATETIME(3) NULL,
    ADD COLUMN `preferredChannel` VARCHAR(191) NULL,
    ADD COLUMN `preferredWindow` VARCHAR(191) NULL,
    ADD COLUMN `viewingDraftId` VARCHAR(191) NULL,
    ADD COLUMN `viewingSupply` TEXT NULL,
    ADD COLUMN `viewingVersion` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `service_decisions` (
    `sourceKey` VARCHAR(191) NOT NULL,
    `hash` VARCHAR(191) NOT NULL,
    `token` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL,
    `nextCheck` DATETIME(3) NOT NULL,
    `marketQuery` JSON NULL,
    `marketHash` VARCHAR(191) NULL,
    `expires` DATETIME(3) NOT NULL,

    INDEX `service_decisions_expires_idx`(`expires`),
    PRIMARY KEY (`sourceKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `move_cases_viewingDraftId_key` ON `move_cases`(`viewingDraftId`);
