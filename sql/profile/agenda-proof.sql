-- Do not expose customer data to the platform through the comparison view.
CREATE ALGORITHM=MERGE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_agenda_card AS
SELECT l.id contact_id, SHA2(NULLIF(TRIM(l.systemid),''),256) sid_key,
 SHA2(NULLIF(TRIM(l.realworks_code),''),256) code_key,
 SHA2(NULLIF(LOWER(TRIM(l.email)),''),256) email_key,
 SHA2(NULLIF(RIGHT(REGEXP_REPLACE(l.mobile,'[^0-9]',''),9),''),256) mobile_key,
 SHA2(NULLIF(RIGHT(REGEXP_REPLACE(l.phone,'[^0-9]',''),9),''),256) phone_key,
 SHA2(NULLIF(LOWER(TRIM(l.lastname)),''),256) last_key,
 SHA2(NULLIF(LOWER(TRIM(l.firstname)),''),256) first_key,
 SHA2(JSON_ARRAY(l.id,l.systemid,l.realworks_code,l.email,l.mobile,l.phone,l.firstname,l.lastname,l.company,l.address1,l.zipcode),256) stamp,
 (l.is_published=1 AND NOT EXISTS (SELECT 1 FROM DeVreeMakelaardij_mautic.lead_donotcontact d WHERE d.lead_id=l.id)) permitted
FROM DeVreeMakelaardij_mautic.leads l;

-- Proof is scoped to one appointment, not a second primary identity.
CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_kantoor'@'localhost' SQL SECURITY DEFINER
VIEW dv_agenda_checked AS
SELECT a.id appointment_id, c.contact_id,c.email_key
FROM app_settings s
JOIN agenda_afspraken a ON s.`key`=CONCAT('agenda.ical.proof.',a.systemid)
 AND a.id=JSON_VALUE(s.value,'$.appointment') AND a.employeeEmployeeid=756270
 AND a.agrcode=JSON_VALUE(s.value,'$.code') AND a.relationRelationid=JSON_VALUE(s.value,'$.sid')
 AND a.agtype=JSON_VALUE(s.value,'$.type')
 AND TIMESTAMPDIFF(SECOND,'1970-01-01',a.agbegin)=JSON_VALUE(s.value,'$.start')
 AND TIMESTAMPDIFF(SECOND,'1970-01-01',a.agend)=JSON_VALUE(s.value,'$.end')
JOIN dv_agenda_card c ON c.contact_id=CAST(JSON_VALUE(s.value,'$.contact') AS UNSIGNED)
 AND c.stamp=JSON_VALUE(s.value,'$.stamp') AND c.permitted=1 AND c.email_key IS NOT NULL
WHERE s.`key` LIKE 'agenda.ical.proof.%' AND a.aginactive=0 AND a.agstatus='Definitief'
 AND NOT EXISTS (SELECT 1 FROM dv_agenda_card other WHERE other.contact_id<>c.contact_id AND
   (other.email_key=c.email_key OR other.sid_key IN (SHA2(a.relationRelationid,256),SHA2(a.agrcode,256),c.sid_key)
    OR other.code_key IN (SHA2(a.agrcode,256),SHA2(a.relationRelationid,256),c.code_key)
    OR (JSON_VALUE(s.value,'$.kind')='P' AND
         (other.mobile_key IN (c.mobile_key,c.phone_key) OR other.phone_key IN (c.mobile_key,c.phone_key)))))
 AND NOT EXISTS (SELECT 1 FROM realworks_tasks t WHERE t.realworksRelationId=a.relationRelationid
  AND t.fieldName='field1' AND NOT (t.fieldValue <=> CAST(c.contact_id AS CHAR)));
