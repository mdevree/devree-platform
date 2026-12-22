CREATE TABLE `realworks_bid_observations` (
    `id` CHAR(64) NOT NULL,
    `bidId` CHAR(36) NOT NULL,
    `observedAt` DATETIME(3) NOT NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `source` VARCHAR(24) NOT NULL,
    `status` VARCHAR(40) NOT NULL,
    `kind` VARCHAR(30) NOT NULL,
    `priceCents` INTEGER NOT NULL,
    `bidLocal` VARCHAR(16) NOT NULL,
    `extraLocal` VARCHAR(16) NULL,
    `address` VARCHAR(191) NULL,
    `projectId` VARCHAR(191) NULL,
    `objectCode` VARCHAR(191) NULL,
    `linkState` VARCHAR(32) NOT NULL,
    `finance` VARCHAR(24) NULL,
    `inspection` VARCHAR(24) NULL,

    INDEX `realworks_bid_observations_projectId_observedAt_idx`(`projectId`, `observedAt`),
    INDEX `realworks_bid_observations_receivedAt_idx`(`receivedAt`),
    UNIQUE INDEX `realworks_bid_observations_bidId_observedAt_key`(`bidId`, `observedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
