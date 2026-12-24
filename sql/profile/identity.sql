-- Run once with an administrative account. No raw phone numbers, profile or free text.
-- Do not change the definer to a database administrator.
CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW DeVreeMakelaardij_platform.dv_profile_identity AS
SELECT l.id AS contact_id,
  SHA2(RIGHT(REGEXP_REPLACE(l.phone, '[^0-9]', ''), 9),256) AS phone_key,
  SHA2(RIGHT(REGEXP_REPLACE(l.mobile, '[^0-9]', ''), 9),256) AS mobile_key,
  REGEXP_REPLACE(l.phone, '[ ().-]', '') REGEXP '^(0|0031|[+]?31)[1-9][0-9]{8}$' AS phone_valid,
  REGEXP_REPLACE(l.mobile, '[ ().-]', '') REGEXP '^(0|0031|[+]?31)[1-9][0-9]{8}$' AS mobile_valid,
  EXISTS (SELECT 1 FROM DeVreeMakelaardij_mautic.lead_donotcontact d WHERE d.lead_id=l.id) AS restricted
FROM DeVreeMakelaardij_mautic.leads l
WHERE l.is_published=1 AND (l.phone<>'' OR l.mobile<>'');
