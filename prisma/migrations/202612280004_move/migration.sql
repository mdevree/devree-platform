-- CreateTable
CREATE TABLE `move_sources` (
    `fingerprint` VARCHAR(191) NOT NULL,
    `caseId` VARCHAR(191) NOT NULL,
    `sourceKey` VARCHAR(191) NOT NULL,
    `address` VARCHAR(191) NOT NULL,
    `city` VARCHAR(191) NOT NULL,
    `moments` JSON NOT NULL,
    `received` DATETIME(3) NOT NULL,
    `due` DATETIME(3) NOT NULL,
    `emailHash` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `move_sources_caseId_createdAt_idx`(`caseId`, `createdAt`),
    INDEX `move_sources_sourceKey_idx`(`sourceKey`),
    PRIMARY KEY (`fingerprint`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `move_cases` (
    `notBefore` DATETIME(3) NULL,
    `id` VARCHAR(191) NOT NULL,
    `contactId` INTEGER NULL,
    `state` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `due` DATETIME(3) NOT NULL,
    `reason` TEXT NOT NULL,
    `subject` VARCHAR(191) NULL,
    `body` TEXT NULL,
    `feedback` TEXT NULL,
    `contextHash` VARCHAR(191) NULL,
    `until` DATETIME(3) NULL,
    `notice` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `move_cases_contactId_key`(`contactId`),
    INDEX `move_cases_state_due_idx`(`state`, `due`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `move_changes` (
    `caseId` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL,
    `actor` VARCHAR(191) NOT NULL,
    `action` VARCHAR(191) NOT NULL,
    `snapshot` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`caseId`, `version`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
