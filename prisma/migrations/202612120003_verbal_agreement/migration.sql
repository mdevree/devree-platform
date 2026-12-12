-- DeVree-platform stores projects.projectStatus as VARCHAR in production.
-- Support clean databases with the native Prisma enum too, keeping its current order.
SET @status_type = (SELECT COLUMN_TYPE FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='projects' AND COLUMN_NAME='projectStatus');
SET @extend_status = IF(LEFT(@status_type,5)='enum(' AND LOCATE('MONDELING_AKKOORD',@status_type)=0,
 CONCAT('ALTER TABLE `projects` MODIFY COLUMN `projectStatus` ',LEFT(@status_type,CHAR_LENGTH(@status_type)-1),',''MONDELING_AKKOORD'') NULL'), 'SELECT 1');
PREPARE extend_project_status FROM @extend_status;
EXECUTE extend_project_status;
DEALLOCATE PREPARE extend_project_status;
ALTER TABLE `projects` ADD COLUMN `verbalAgreementAt` DATETIME(3) NULL;
