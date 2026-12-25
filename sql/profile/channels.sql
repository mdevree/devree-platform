-- Only the most recent date per contact. Do not copy bodies, addresses, quotes or titles.
CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_profile_mail AS
SELECT lead_id AS contact_id, MAX(date_time) AS happened
FROM DeVreeMakelaardij_mautic.lead_notes
WHERE type='email' AND is_published=1 AND date_time BETWEEN UTC_TIMESTAMP()-INTERVAL 30 DAY AND UTC_TIMESTAMP()
GROUP BY lead_id;

CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_kantoor'@'localhost' SQL SECURITY DEFINER
VIEW dv_profile_wa AS
WITH verified AS (
SELECT w.contact_id, MAX(w.happened) AS happened
FROM (
 SELECT c.mauticContactId AS contact_id, SHA2(SUBSTRING(c.waPhone,3,9),256) AS ph, MAX(m.createdAt) AS happened
 FROM wa_conversations c JOIN wa_messages m ON m.conversationId=c.id
 WHERE c.waPhone REGEXP '^31[1-9][0-9]{8}@s[.]whatsapp[.]net$'
 AND m.direction='INBOUND' AND m.evolutionMsgId IS NOT NULL AND m.evolutionMsgId<>''
 AND m.createdAt BETWEEN UTC_TIMESTAMP(3)-INTERVAL 30 DAY AND UTC_TIMESTAMP(3)
 GROUP BY c.mauticContactId,c.waPhone
) w
JOIN dv_profile_identity i ON (i.phone_key=w.ph OR i.mobile_key=w.ph)
GROUP BY w.contact_id,w.ph
HAVING COUNT(*)=1 AND MAX(i.contact_id)=w.contact_id
 AND MAX(IF((i.mobile_key=w.ph AND i.mobile_valid=1) OR (i.phone_key=w.ph AND i.phone_valid=1),1,0))=1
)
SELECT contact_id,MAX(happened) AS happened FROM verified GROUP BY contact_id;

GRANT SELECT(contact_id,happened,topic,needs_check) ON DeVreeMakelaardij_platform.dv_reviewed_calls TO 'DeVreeMakelaardij_mautic'@'localhost';
GRANT SELECT(contact_id,happened) ON DeVreeMakelaardij_platform.dv_profile_wa TO 'DeVreeMakelaardij_mautic'@'localhost';
GRANT SELECT(contact_id,happened) ON DeVreeMakelaardij_platform.dv_profile_mail TO 'DeVreeMakelaardij_mautic'@'localhost';
