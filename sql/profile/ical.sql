-- Alleen leesbare sleutels. Ook een tweede, onvolledige kaart blokkeert de koppeling.
CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_ical_identity AS
SELECT x.id AS contact_id, SHA2(CONCAT(x.sid,'/',x.code),256) AS relation_key,
 SHA2(LOWER(TRIM(x.email)),256) AS email_key
FROM (
 SELECT l.id,l.email,l.is_published,TRIM(l.systemid) sid,TRIM(l.realworks_code) code,
 COUNT(*) OVER (PARTITION BY TRIM(l.systemid)) sid_count,
 COUNT(*) OVER (PARTITION BY TRIM(l.realworks_code)) code_count
 FROM DeVreeMakelaardij_mautic.leads l
 WHERE TRIM(l.systemid)<>'' OR TRIM(l.realworks_code)<>''
) x
WHERE x.is_published=1 AND x.sid_count=1 AND x.code_count=1
 AND x.sid REGEXP '^[1-9][0-9]*$' AND x.code REGEXP '^[1-9][0-9]*$'
 AND NOT EXISTS (SELECT 1 FROM DeVreeMakelaardij_mautic.lead_donotcontact d WHERE d.lead_id=x.id);
