-- Supply these CTEs before "sources AS" from reviewed.sql instead of using live tables.
WITH samples AS (
 SELECT 'demo' AS ref,'Bieding' AS topic,'ok' AS rating
 UNION ALL SELECT 'alt','Overig','ok'
 UNION ALL SELECT 'multi','Meerdere dossiers','ok'
 UNION ALL SELECT 'corrected','Bieding','wrong'
 UNION ALL SELECT 'changed','Taxatie','ok'
 UNION ALL SELECT 'removed','Overdracht','ok'
 UNION ALL SELECT 'unknown','Notaris','ok'
), fixture AS (
 SELECT ref,topic,rating,CONCAT('pbxspraak-',MD5(ref)) pbx, CONCAT('Codex · rechtstreeks beluisterd',CHAR(10),'Onderwerp — ',topic,CHAR(10),CHAR(10),'Het kantoor spreekt over een bod.',CHAR(10),CHAR(10),'—— Eerdere notitie ——',CHAR(10),'Eerdere taxatie') note FROM samples
), users AS (SELECT 'tester' id,1 active),
calls AS (
 SELECT pbx id,pbx callId,'PBX 201 · eigen centrale' contactName,CONCAT('pbx-owner-',SHA2('tester',256)) destinationUser,'pbx-201' reason,'ended' status,0 mauticContactId,'outbound' direction,utc_timestamp()-interval 2 hour timestamp,'201' callerNumber,'0612345678' destinationNumber,NULL projectId FROM fixture
 UNION ALL
 SELECT ref,ref,NULL,NULL,'answered','ended',if(ref='unknown',2,1),'outbound',utc_timestamp()-interval 2 hour,'0181611919','0612345678',NULL FROM fixture
), call_notes AS (
 SELECT CONCAT(pbx,'-note') id,pbx callId,'Umbrel · 201' createdBy,IF(ref='changed',CONCAT(note,'!'),note) note FROM fixture
), pbx_events AS (
 SELECT CONCAT('spraak/201/v1/',ref) id,pbx callId FROM fixture where ref<>'removed'
), app_settings AS (
 SELECT CONCAT('profile_review:',SHA2(pbx,256)) AS `key`, JSON_OBJECT('reviewer',SHA2('tester',256),'rating',rating,'direction','outbound','uncertain',true,'version',SHA2(JSON_COMPACT(JSON_ARRAY(pbx,ref,if(ref='unknown',2,1),NULL,note)),256)) value FROM fixture
), dv_profile_identity AS (
 SELECT 1 contact_id,SHA2('612345678',256) mobile_key, NULL phone_key,1 mobile_valid,0 phone_valid
 UNION ALL SELECT 2,SHA2('612345678',256),NULL,1,0 WHERE @duplicate=1
),
