CREATE TABLE office_changes (
 id INTEGER NOT NULL AUTO_INCREMENT PRIMARY KEY,
 domain VARCHAR(40) NOT NULL, recordId VARCHAR(191) NOT NULL,
 actor VARCHAR(191) NOT NULL, action VARCHAR(64) NOT NULL, source VARCHAR(191),
 changes JSON NOT NULL, createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX office_changes_domain_recordId_id_idx(domain,recordId,id),
 INDEX office_changes_createdAt_idx(createdAt)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE office_reviews (
 id VARCHAR(191) NOT NULL PRIMARY KEY, sourceKey VARCHAR(191) NOT NULL,
 kind VARCHAR(191) NOT NULL, appointmentId VARCHAR(191), projectId VARCHAR(191),
 contactId INTEGER, taskId VARCHAR(191), ownerId VARCHAR(191) NOT NULL,
 state VARCHAR(191) NOT NULL, title VARCHAR(191) NOT NULL, body TEXT NOT NULL,
 evidence VARCHAR(191) NOT NULL, version INTEGER NOT NULL DEFAULT 1,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), updatedAt DATETIME(3) NOT NULL,
 UNIQUE INDEX office_reviews_sourceKey_key(sourceKey),
 UNIQUE INDEX office_reviews_taskId_key(taskId),
 INDEX office_reviews_appointmentId_idx(appointmentId),
 INDEX office_reviews_projectId_kind_idx(projectId,kind),
 INDEX office_reviews_state_updatedAt_idx(state,updatedAt)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
