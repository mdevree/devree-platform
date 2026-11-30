CREATE TABLE `wa_personal_contacts` (
    `ownerUserId` VARCHAR(191) NOT NULL,
    `chatHash` CHAR(64) NOT NULL,
    `contactId` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `since` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`ownerUserId`, `chatHash`),
    UNIQUE INDEX `wa_personal_contacts_ownerUserId_contactId_key` (`ownerUserId`, `contactId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
