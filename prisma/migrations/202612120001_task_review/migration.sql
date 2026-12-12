ALTER TABLE project_proposals ADD COLUMN revokedAt DATETIME(3) NULL, ADD COLUMN revokedBy VARCHAR(191) NULL;
ALTER TABLE tasks
 ADD COLUMN sourceKey VARCHAR(191) NULL,
 ADD COLUMN contactId INTEGER NULL,
 ADD COLUMN taskKind VARCHAR(191) NULL,
 ADD COLUMN subjectId VARCHAR(191) NULL,
 ADD COLUMN manualAt DATETIME(3) NULL,
 ADD COLUMN checkedAt DATETIME(3) NULL,
 ADD COLUMN reviewGroup VARCHAR(191) NULL,
 ADD COLUMN evidenceKey VARCHAR(191) NULL,
 ADD COLUMN explanation TEXT NULL,
 ADD UNIQUE INDEX tasks_sourceKey_key (sourceKey),
 ADD INDEX tasks_reviewGroup_status_idx (reviewGroup,status);
CREATE TABLE task_history (
 id VARCHAR(191) NOT NULL PRIMARY KEY, taskId VARCHAR(191) NOT NULL,
 previousStatus VARCHAR(191) NOT NULL, nextStatus VARCHAR(191) NOT NULL,
 actor VARCHAR(191) NOT NULL, evidenceKey VARCHAR(191) NULL, explanation TEXT NOT NULL,
 createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX task_history_taskId_createdAt_idx (taskId,createdAt),
 INDEX task_history_actor_createdAt_idx (actor,createdAt)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
