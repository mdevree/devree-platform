-- Additive, after identity.sql. Use the same time zone independent UTC cutoffs on both readers.
CREATE TABLE dv_call_cards (
 source_id VARCHAR(191) PRIMARY KEY,
 contact_id INT NOT NULL,
 phone_key CHAR(64) NOT NULL,
 note_sha CHAR(64) NOT NULL,
 gist VARCHAR(180) NOT NULL,
 occasion VARCHAR(85) NULL,
 event_day DATE NULL,
 tip_from DATETIME(3) NULL,
 expires DATETIME(3) NOT NULL,
 INDEX dv_cards_contact (contact_id,expires),
 INDEX dv_cards_expiry (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE ALGORITHM=MERGE DEFINER='DeVreeMakelaardij_kantoor'@'localhost' SQL SECURITY DEFINER
VIEW dv_live_cards AS
SELECT k.contact_id,v.id AS call_ref,c.destinationUser AS owner_key,v.timestamp AS happened,k.gist,
       k.event_day,k.occasion,IF(UTC_TIMESTAMP(3)>=k.tip_from,1,0) AS ask_now,k.expires
FROM dv_call_cards k
JOIN calls c ON c.id=k.source_id AND c.callId=c.id
JOIN call_notes n ON n.id=CONCAT(c.id,'-note') AND n.callId=c.id AND n.createdBy='Umbrel · 201'
JOIN users u ON c.destinationUser=CONCAT('pbx-owner-',SHA2(u.id,256)) AND u.active=1
JOIN pbx_events p ON p.callId=c.id AND p.id LIKE 'spraak/201/v1/%'
JOIN calls v ON v.id=SUBSTRING(p.id,CHAR_LENGTH('spraak/201/v1/')+1) AND v.mauticContactId=k.contact_id
LEFT JOIN app_settings a ON a.key=CONCAT('profile_review:',SHA2(c.id,256))
WHERE c.id REGEXP '^pbxspraak-[a-f0-9]{32}$' AND c.contactName='PBX 201 · eigen centrale'
 AND c.reason='pbx-201' AND c.status='ended' AND c.direction IN ('inbound','outbound')
 AND v.status='ended' AND v.reason IN ('completed','answered') AND v.direction=c.direction
 AND v.id NOT LIKE 'pbxspraak-%' AND c.timestamp BETWEEN v.timestamp-INTERVAL 2 SECOND AND v.timestamp+INTERVAL 45 SECOND
 AND v.timestamp<=UTC_TIMESTAMP(3) AND k.expires>UTC_TIMESTAMP(3)
 AND IF(c.direction='inbound',c.destinationNumber,c.callerNumber)='201'
 AND REGEXP_REPLACE(IF(v.direction='inbound',v.destinationNumber,v.callerNumber),'[ ()-]','') REGEXP '^(0|0031|[+]?31)(181611919|103076134)$'
 AND REGEXP_REPLACE(IF(v.direction='inbound',v.callerNumber,v.destinationNumber),'[ ().-]','') REGEXP '^(0|0031|[+]?31)[1-9][0-9]{8}$'
 AND k.phone_key=SHA2(RIGHT(REGEXP_REPLACE(IF(v.direction='inbound',v.callerNumber,v.destinationNumber),'[^0-9]',''),9),256)
 AND k.phone_key=SHA2(RIGHT(REGEXP_REPLACE(IF(c.direction='inbound',c.callerNumber,c.destinationNumber),'[^0-9]',''),9),256)
 AND k.note_sha=SHA2(n.note,256) AND n.note LIKE CONCAT('Codex · rechtstreeks beluisterd',CHAR(10),'%')
 AND (a.key IS NULL
      -- A "missing" review may concern only the preserved earlier version, never a different identity.
      OR (JSON_VALUE(a.value,'$.rating')='missing'
          AND INSTR(n.note,CONCAT(CHAR(10),CHAR(10),'—— Eerdere notitie ——',CHAR(10)))>0
          AND JSON_VALUE(a.value,'$.version')=SHA2(JSON_COMPACT(JSON_ARRAY(c.id,v.id,v.mauticContactId,v.projectId,
              SUBSTRING_INDEX(n.note,CONCAT(CHAR(10),CHAR(10),'—— Eerdere notitie ——',CHAR(10)),-1))),256))
      OR (JSON_VALUE(a.value,'$.rating')='ok' AND JSON_VALUE(a.value,'$.version')=SHA2(JSON_COMPACT(JSON_ARRAY(c.id,v.id,v.mauticContactId,v.projectId,n.note)),256)))
 AND NOT EXISTS (SELECT 1 FROM pbx_events q WHERE q.callId=c.id AND q.id LIKE 'spraak/201/v1/%' AND q.id<>p.id)
 AND NOT EXISTS (SELECT 1 FROM calls later WHERE later.mauticContactId=k.contact_id AND later.status='ended' AND later.reason IN ('completed','answered') AND later.timestamp>=v.timestamp AND later.id<>v.id)
 AND EXISTS (SELECT 1 FROM dv_profile_identity i WHERE i.contact_id=k.contact_id AND i.restricted=0
             AND ((i.mobile_valid=1 AND i.mobile_key=k.phone_key) OR (i.phone_valid=1 AND i.phone_key=k.phone_key)))
 AND NOT EXISTS (SELECT 1 FROM dv_profile_identity i WHERE i.contact_id<>k.contact_id AND (i.mobile_key=k.phone_key OR i.phone_key=k.phone_key));
GRANT SELECT (contact_id,happened,gist,event_day,occasion,ask_now,expires) ON DeVreeMakelaardij_platform.dv_live_cards TO 'DeVreeMakelaardij_mautic'@'localhost';
