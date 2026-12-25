-- Approved, dated topics only. No raw text, recommendations, financial facts or phone numbers.
-- SQL identities are local to server2. No privileges on underlying tables for the Mautic account.
CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_kantoor'@'localhost' SQL SECURITY DEFINER
VIEW dv_reviewed_calls AS
WITH sources AS (
 SELECT v.mauticContactId AS contact_id,v.id AS call_ref,v.timestamp AS happened,
        RIGHT(REGEXP_REPLACE(IF(v.direction='inbound',v.callerNumber,v.destinationNumber),'[^0-9]',''),9) AS peer,
        SUBSTRING_INDEX(SUBSTRING_INDEX(n.note,CONCAT(CHAR(10),CHAR(10),'—— Eerdere notitie ——',CHAR(10)),1),CONCAT(CHAR(10),CHAR(10),'Te controleren — '),1) AS spoken,
        IF(JSON_UNQUOTE(JSON_EXTRACT(a.value,'$.uncertain'))='true',1,0) AS needs_check
 FROM pbx_events p
 JOIN calls c ON c.id=p.callId AND c.callId=c.id AND c.id REGEXP '^pbxspraak-[a-f0-9]{32}$'
 JOIN calls v ON v.id=SUBSTRING(p.id,CHAR_LENGTH('spraak/201/v1/')+1)
 JOIN call_notes n ON n.id=CONCAT(c.id,'-note') AND n.callId=c.id AND n.createdBy='Umbrel · 201'
 JOIN app_settings a ON a.key=CONCAT('profile_review:',SHA2(c.id,256))
 JOIN users u ON SHA2(u.id,256)=JSON_VALUE(a.value,'$.reviewer') AND u.active=1
 WHERE p.id LIKE 'spraak/201/v1/%'
 AND NOT EXISTS (SELECT 1 FROM pbx_events other WHERE other.callId=p.callId AND other.id LIKE 'spraak/201/v1/%' AND other.id<>p.id)
 AND c.contactName='PBX 201 · eigen centrale' AND c.destinationUser=CONCAT('pbx-owner-',SHA2(u.id,256))
 AND c.reason='pbx-201' AND c.status='ended' AND v.status='ended' AND v.reason IN ('completed','answered')
 AND v.mauticContactId>0 AND v.id NOT LIKE 'pbxspraak-%' AND v.direction=c.direction AND v.direction IN ('inbound','outbound')
 AND v.timestamp BETWEEN UTC_TIMESTAMP(3)-INTERVAL 30 DAY AND UTC_TIMESTAMP(3)
 AND c.timestamp BETWEEN v.timestamp-INTERVAL 2 SECOND AND v.timestamp+INTERVAL 45 SECOND
 AND IF(c.direction='inbound',c.destinationNumber,c.callerNumber)='201'
 AND REGEXP_REPLACE(IF(v.direction='inbound',v.destinationNumber,v.callerNumber),'[ ()-]','') REGEXP '^(0|0031|[+]?31)(181611919|103076134)$'
 AND REGEXP_REPLACE(IF(v.direction='inbound',v.callerNumber,v.destinationNumber),'[ ()-]','') REGEXP '^(0|0031|[+]?31)[1-9][0-9]{8}$'
 AND REGEXP_REPLACE(IF(c.direction='inbound',c.callerNumber,c.destinationNumber),'[ ()-]','') REGEXP '^(0|0031|[+]?31)[1-9][0-9]{8}$'
 AND RIGHT(REGEXP_REPLACE(IF(v.direction='inbound',v.callerNumber,v.destinationNumber),'[^0-9]',''),9)
   = RIGHT(REGEXP_REPLACE(IF(c.direction='inbound',c.callerNumber,c.destinationNumber),'[^0-9]',''),9)
 AND JSON_VALUE(a.value,'$.rating')='ok' AND JSON_VALUE(a.value,'$.direction')=c.direction
 AND JSON_VALUE(a.value,'$.version')=SHA2(JSON_COMPACT(JSON_ARRAY(c.id,v.id,v.mauticContactId,v.projectId,n.note)),256)
 AND n.note LIKE CONCAT('Codex · rechtstreeks beluisterd',CHAR(10),'%')
)
SELECT s.contact_id,s.call_ref,s.happened,s.needs_check,
 MAX(CASE
 WHEN SUBSTRING_INDEX(SUBSTRING_INDEX(s.spoken,CHAR(10),2),CHAR(10),-1) LIKE 'Onderwerp — %'
 THEN CASE BINARY SUBSTRING_INDEX(SUBSTRING_INDEX(s.spoken,CHAR(10),2),CHAR(10),-1)
  WHEN 'Onderwerp — Bieding' THEN 'Bieding'
  WHEN 'Onderwerp — Bezichtiging' THEN 'Bezichtiging'
  WHEN 'Onderwerp — Taxatie' THEN 'Taxatie'
  WHEN 'Onderwerp — Waardebepaling' THEN 'Waardebepaling'
  WHEN 'Onderwerp — Verkoopgesprek' THEN 'Verkoopgesprek'
  WHEN 'Onderwerp — Woonwensen' THEN 'Woonwensen'
  WHEN 'Onderwerp — Oplevering' THEN 'Oplevering'
  WHEN 'Onderwerp — Overdracht' THEN 'Overdracht'
  WHEN 'Onderwerp — Koopovereenkomst' THEN 'Koopovereenkomst'
  WHEN 'Onderwerp — Notaris' THEN 'Notaris'
  ELSE 'Telefoongesprek' END
 ELSE 'Telefoongesprek' END) AS topic
FROM sources s
JOIN dv_profile_identity i ON i.mobile_key=SHA2(s.peer,256) OR i.phone_key=SHA2(s.peer,256)
WHERE SUBSTRING_INDEX(SUBSTRING_INDEX(s.spoken,CHAR(10),2),CHAR(10),-1)<>'Onderwerp — Meerdere dossiers'
GROUP BY s.contact_id,s.call_ref,s.happened,s.needs_check
HAVING COUNT(*)=1 AND MAX(i.contact_id)=s.contact_id
AND MAX(IF((i.mobile_key=SHA2(s.peer,256) AND i.mobile_valid=1) OR (i.phone_key=SHA2(s.peer,256) AND i.phone_valid=1),1,0))=1;
