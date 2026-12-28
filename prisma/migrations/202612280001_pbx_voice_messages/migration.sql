CREATE TABLE `pbx_voice_messages` (
    `requestId` VARCHAR(191) NOT NULL,
    `recordingHash` CHAR(64) NOT NULL,
    `topic` VARCHAR(24) NOT NULL,
    `opportunity` VARCHAR(24) NOT NULL,
    `evidence` TEXT NOT NULL,
    `transcript` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`requestId`),
    CONSTRAINT `pbx_voice_messages_requestId_fkey` FOREIGN KEY (`requestId`)
        REFERENCES `pbx_requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
