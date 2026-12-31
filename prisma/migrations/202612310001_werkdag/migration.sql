CREATE TABLE `workday_entries` (
  `owner` VARCHAR(96) NOT NULL,
  `ref` VARCHAR(160) NOT NULL,
  `day` CHAR(10) NOT NULL,
  `kind` VARCHAR(24) NOT NULL,
  `payload` JSON NOT NULL,
  PRIMARY KEY (`owner`, `ref`),
  INDEX `workday_entries_owner_day_kind_idx`(`owner`, `day`, `kind`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
