-- Downstream of the verified review. No raw e-mail, conversation or formal search criteria leave these views.
-- Each refresh derives the current state from retained evidence, with no mutable copy or outbound action.
CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_search_identity AS
SELECT l.id AS contact_id,
 CASE WHEN TRIM(l.systemid)<>'' AND TRIM(l.realworks_code)<>'' THEN
  SHA2(CONCAT(TRIM(l.systemid),'/',TRIM(l.realworks_code)),256) END AS relation_key,
 EXISTS(SELECT 1 FROM DeVreeMakelaardij_mautic.lead_donotcontact d WHERE d.lead_id=l.id) AS restricted
FROM DeVreeMakelaardij_mautic.leads l WHERE l.is_published=1;

CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_search_mail AS
WITH mail_input AS (
 SELECT n.lead_id AS contact_id,n.date_time AS happened,
   (n.text LIKE CONCAT('📧 Email ontvangen - %',CHAR(10),CHAR(10),'Van: ',l.email,CHAR(10),'Aan: %',CHAR(10),'Onderwerp: %',CHAR(10),CHAR(10),'%')
     AND l.email REGEXP '^[a-zA-Z0-9+.-]+@[a-zA-Z0-9.-]+$'
     AND NOT EXISTS (SELECT 1 FROM DeVreeMakelaardij_mautic.leads dupe WHERE dupe.email=l.email AND dupe.id<>l.id AND dupe.is_published=1)
     AND SUBSTRING_INDEX(SUBSTRING_INDEX(n.text,CHAR(10),5),CHAR(10),-1) NOT REGEXP '^Onderwerp: *(fw|fwd|doorgestuurd|automatisch|out of office|afwezig)'
   ) AS verified,
   TRIM(SUBSTRING(n.text,CHAR_LENGTH(SUBSTRING_INDEX(n.text,CHAR(10),6))+2)) AS body
 FROM DeVreeMakelaardij_mautic.lead_notes n JOIN DeVreeMakelaardij_mautic.leads l ON l.id=n.lead_id
 WHERE n.type='email' AND n.is_published=1 AND l.is_published=1
   AND n.date_time BETWEEN UTC_TIMESTAMP()-INTERVAL 30 DAY AND UTC_TIMESTAMP()
   AND n.text NOT LIKE '📧 Email verzonden - %'
)
SELECT contact_id,happened,
 MIN(IF(verified AND CHAR_LENGTH(body) BETWEEN 24 AND 2400
 AND body NOT REGEXP '([?<>]|(^|[[:space:]])(van:|from:|aan:|verzonden:|doorgestuurd|schreef:|original message|oorspronkelijk bericht|uitschrijven|afmelden|intrekken|intrekking|annuleren|stoppen|geen|niet|later|binnenkort|morgen|volgen|volgt|alsnog|misschien|voorlopig|straks|volgende week|voorbeeld|automatisch|test)([[:space:][:punct:]]|$))'
 AND REGEXP_REPLACE(LOWER(body),'[[:space:]]+',' ') REGEXP '^((hallo|hoi|beste|goedemorgen|goedemiddag|goedenavond)( [[:alpha:]-]+){0,4}[,!.] )?((zoals (telefonisch )?(besproken|afgesproken)[,:]? )?(hierbij (stuur|mail|deel) (ik|wij) (u |je )?)?(mijn|onze) (woonwensen|zoekcriteria|zoekwensen)( zijn[ :]+| voor de inschrijving:|:| - ))'
 AND body REGEXP '[[:<:]](woonwensen|zoekcriteria|zoekwensen)[[:>:]]'
 AND body REGEXP '[[:<:]](slaapkamer(s)?|tuin|garage|lift|appartement|eengezinswoning|hoekwoning|rijwoning|vrijstaand(e)?|begane grond|balkon|woonoppervlak(te)?)[[:>:]]',1,0)) AS wishes
FROM mail_input GROUP BY contact_id,happened;


CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_kantoor'@'localhost' SQL SECURITY DEFINER
VIEW dv_search_registration AS
SELECT s.mauticContactId AS contact_id, MAX(s.lastSyncedAt) AS checked_at,
 MAX(s.createdAt) AS first_seen, MAX(JSON_VALUE(s.raw,'$.dateIn')) AS start_day,
 MAX(SHA2(CONCAT(TRIM(JSON_VALUE(s.raw,'$.clients[0].id')),'/',TRIM(JSON_VALUE(s.raw,'$.clients[0].code'))),256)) AS relation_key,
 IF(COUNT(*)=1 AND MAX(s.status)='LOPEND' AND MAX(s.lastSyncedAt) BETWEEN UTC_TIMESTAMP()-INTERVAL 24 HOUR AND UTC_TIMESTAMP(3)
 AND MAX(JSON_LENGTH(s.raw,'$.clients'))=1
 AND MAX(ch.id) IS NULL AND MAX(sw.updatedAt) >= UTC_TIMESTAMP()-INTERVAL 24 HOUR
 AND MAX(JSON_CONTAINS(JSON_EXTRACT(sw.value,'$.lastActiveIds'),JSON_QUOTE(s.searcherId)))=1
 AND MAX(JSON_CONTAINS(JSON_EXTRACT(sw.value,'$.lastReviewIds'),JSON_QUOTE(s.searcherId)))=0
 AND MAX(JSON_TYPE(JSON_EXTRACT(sw.value,'$.lastActiveIds')))='ARRAY'
 AND MAX(JSON_TYPE(JSON_EXTRACT(sw.value,'$.lastReviewIds')))='ARRAY'
 AND MAX(IF(JSON_EXISTS(sw.value,'$.reviewIds')=0,1,
   JSON_TYPE(JSON_EXTRACT(sw.value,'$.reviewIds'))='ARRAY'
   AND JSON_CONTAINS(JSON_EXTRACT(sw.value,'$.reviewIds'),JSON_QUOTE(s.searcherId))=0))=1,1,0) AS confirmed
FROM realworks_searchers s
LEFT JOIN app_settings ch ON ch.key=CONCAT('rw-link-review:',s.id)
LEFT JOIN app_settings sw ON sw.key='realworks_searchers_sweep_43746'
WHERE s.type='BUYING' AND s.status IN ('LOPEND','WACHT')
GROUP BY s.mauticContactId;

CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_kantoor'@'localhost' SQL SECURITY DEFINER
VIEW dv_search_agreement AS
WITH linked AS (
 SELECT r.contact_id,r.call_ref,r.happened,e.createdAt AS ended,v.projectId AS project_id,
  SUBSTRING_INDEX(SUBSTRING_INDEX(n.note,CONCAT(CHAR(10),CHAR(10),'—— Eerdere notitie ——',CHAR(10)),1),CONCAT(CHAR(10),CHAR(10),'Te controleren — '),1) AS spoken
 FROM dv_reviewed_calls r
 STRAIGHT_JOIN calls v ON v.id=r.call_ref
 JOIN pbx_events p ON p.id=CONCAT('spraak/201/v1/',r.call_ref)
 JOIN pbx_events e ON e.id=CONCAT('spraak/bron201/v1/',p.callId) AND e.callId=p.callId
 JOIN call_notes n ON n.id=CONCAT(p.callId,'-note') AND n.callId=p.callId
 WHERE e.createdAt BETWEEN r.happened AND r.happened+INTERVAL 16 MINUTE
), parts AS (
 SELECT contact_id,call_ref,happened,ended,project_id,
  SUBSTRING_INDEX(spoken,CONCAT(CHAR(10),CHAR(10),'Vervolg — '),1) AS core,
  SUBSTRING_INDEX(spoken,CONCAT(CHAR(10),CHAR(10),'Vervolg — '),-1) AS followup
 FROM linked WHERE INSTR(spoken,CONCAT(CHAR(10),CHAR(10),'Vervolg — '))>0
)
SELECT contact_id,call_ref,happened,ended,project_id,
 IF(core REGEXP '[[:<:]](gesprekspartner|klant|woningzoekende|kandidaat) (blijft |zoekt )(zonder haast|zonder tijdsdruk)' OR core REGEXP 'Woonwens — (Zoekt )?(zonder haast|geen haast)[ .]',1,0) relaxed,
 IF(core REGEXP '[[:<:]](gesprekspartner|klant|woningzoekende|kandidaat) (blijft |zoekt )((zonder haast |zonder tijdsdruk )?(verder )?(zoeken )?)in dezelfde omgeving[ .]' OR core REGEXP 'Woonwens — (Zoekt )?(zonder haast )?(verder )?in dezelfde omgeving[ .]',1,0) same_area,
 IF(followup REGEXP '(^|[.!] )(als|indien|wanneer) de verkoop( aan de andere kandidaat)? niet doorgaat,? (informeert|belt|benadert) (de makelaar|het kantoor|kantoor) (de )?(gesprekspartner|klant|kandidaat) als eerste[ .]',1,0) priority_promise,
 IF(followup REGEXP '(neemt|nemen) (ook )?contact op (zodra|als) (hij|zij|het kantoor|er) (iets vergelijkbaars|vergelijkbaar aanbod)' OR followup REGEXP '(kantoor|makelaar) (belt|mailt) (bij|zodra er) vergelijkbaar aanbod',1,0) similar,
 IF(CONCAT(core,' ',followup) REGEXP '(niet (meer )?(bellen|benaderen|mailen|inschrijven)|geen (contact|inschrijving|opvolging)|afmelden|uitschrijven|geen berichten)',1,0) pause_contact
FROM parts
WHERE followup REGEXP '(^|[.!] )(de )?(gesprekspartner|klant|woningzoekende|kandidaat|koper) (stuurt|mailt|appt|zal) (eerst |nog |zelf |per mail |per e-mail )?(de |zijn |haar |hun )?(woonwensen|zoekwensen|zoekcriteria)([ .]|$)'
 AND followup REGEXP '(na ontvangst( van de (woonwensen|zoekwensen|zoekcriteria))? (verwerkt|regelt|verzorgt|doet|schrijft) (het kantoor|kantoor|de makelaar) (de inschrijving|de (klant|kandidaat|gesprekspartner|woningzoekende) in)|(kantoor|makelaar) (verwerkt|regelt|verzorgt) (na ontvangst de inschrijving|de inschrijving na ontvangst)|(kantoor|makelaar) schrijft (de )?(klant|gesprekspartner|kandidaat|woningzoekende) (daarna |vervolgens |na ontvangst )in)'
 AND followup NOT REGEXP '(mogelijk |wellicht |misschien |zou |overweegt |niet inschrijven|geen inschrijving|niet doorsturen|[?]|[[:<:]](woonwensen|zoekcriteria|zoekwensen|inschrijving|inschrijven|schrijft|registreert)[^.!?]{0,80}[[:<:]](niet|nooit|geen)[[:>:]]|[[:<:]](niet|nooit|geen)[^.!?]{0,60}(woonwensen|zoekcriteria|zoekwensen|inschrijving|inschrijven))';

CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_kantoor'@'localhost' SQL SECURITY DEFINER
VIEW dv_search_flow AS
WITH activity AS (
 SELECT a.contact_id,a.call_ref,a.happened,a.ended,a.project_id,a.relaxed,a.same_area,a.priority_promise,a.similar,a.pause_contact,
  i.restricted, IF(i.relation_key=reg.relation_key,reg.confirmed,0) AS confirmed,reg.checked_at,reg.first_seen,reg.start_day,
  EXISTS(SELECT 1 FROM calls newer WHERE newer.mauticContactId=a.contact_id AND newer.timestamp>a.happened AND newer.status='ended' AND newer.reason IN ('completed','answered')) AS later_call,
  MAX(m.happened) AS mail_at, MAX(IF(m.wishes=0,m.happened,NULL)) AS mail_unknown, MAX(IF(m.wishes=1,m.happened,NULL)) AS mail_wishes,
  MAX(w.createdAt) AS wa_at,
  MAX(IF(wc.waPhone=CONCAT('31',RIGHT(REGEXP_REPLACE(IF(source_call.direction='inbound',source_call.callerNumber,source_call.destinationNumber),'[^0-9]',''),9),'@s.whatsapp.net') AND w.evolutionMsgId<>'' AND w.mediaType IS NULL AND CHAR_LENGTH(w.body) BETWEEN 24 AND 2400
 AND w.body NOT REGEXP '([?<>]|(^|[[:space:]])(van:|from:|aan:|verzonden:|doorgestuurd|schreef:|original message|oorspronkelijk bericht|uitschrijven|afmelden|intrekken|intrekking|annuleren|stoppen|geen|niet|later|binnenkort|morgen|volgen|volgt|alsnog|misschien|voorlopig|straks|volgende week|voorbeeld|automatisch|test)([[:space:][:punct:]]|$))'
 AND REGEXP_REPLACE(LOWER(w.body),'[[:space:]]+',' ') REGEXP '^((hallo|hoi|beste|goedemorgen|goedemiddag|goedenavond)( [[:alpha:]-]+){0,4}[,!.] )?((zoals (telefonisch )?(besproken|afgesproken)[,:]? )?(hierbij (stuur|mail|deel) (ik|wij) (u |je )?)?(mijn|onze) (woonwensen|zoekcriteria|zoekwensen)( zijn[ :]+| voor de inschrijving:|:| - ))'
 AND w.body REGEXP '[[:<:]](woonwensen|zoekcriteria|zoekwensen)[[:>:]]'
 AND w.body REGEXP '[[:<:]](slaapkamer(s)?|tuin|garage|lift|appartement|eengezinswoning|hoekwoning|rijwoning|vrijstaand(e)?|begane grond|balkon|woonoppervlak(te)?)[[:>:]]',NULL,w.createdAt)) AS wa_unknown
 FROM dv_search_agreement a
 STRAIGHT_JOIN calls source_call ON source_call.id=a.call_ref
 JOIN dv_search_identity i ON i.contact_id=a.contact_id
 LEFT JOIN dv_search_registration reg ON reg.contact_id=a.contact_id
 LEFT JOIN dv_search_mail m ON m.contact_id=a.contact_id AND m.happened>=DATE_FORMAT(a.ended,'%Y-%m-%d %H:%i:00')
 LEFT JOIN wa_conversations wc ON wc.mauticContactId=a.contact_id
 LEFT JOIN wa_messages w ON w.conversationId=wc.id AND w.direction='INBOUND' AND w.createdAt>a.ended AND w.createdAt<=UTC_TIMESTAMP(3)
 GROUP BY a.contact_id,a.call_ref,a.happened,a.ended,a.project_id,a.relaxed,a.same_area,a.priority_promise,a.similar,a.pause_contact,i.restricted,i.relation_key,reg.relation_key,reg.confirmed,reg.checked_at,reg.first_seen,reg.start_day
), evidence AS (
 SELECT activity.*,
  GREATEST(ended,COALESCE(mail_at+INTERVAL 1 MINUTE,ended),COALESCE(wa_at,ended)) AS cutoff,
  CASE WHEN mail_at>ended AND (mail_unknown IS NULL OR mail_unknown<mail_at) AND mail_at=mail_wishes AND (wa_at IS NULL OR mail_at>wa_at) THEN 'mail'
       WHEN wa_at IS NOT NULL AND (wa_unknown IS NULL OR wa_unknown<wa_at) AND (mail_at IS NULL OR wa_at>=mail_at+INTERVAL 1 MINUTE) THEN 'whatsapp' END AS received_via
 FROM activity
)
SELECT contact_id,call_ref,happened,project_id,relaxed,same_area,priority_promise,similar,
 CASE WHEN pause_contact OR restricted THEN 'restriction'
      WHEN later_call THEN 'recheck'
      WHEN received_via IS NULL AND (mail_at IS NOT NULL OR wa_at IS NOT NULL) THEN 'verify_reply'
      -- Realworks only supplies a calendar day. UTC+2 bounds both Dutch offsets conservatively.
      WHEN confirmed=1 AND checked_at>=first_seen AND first_seen>cutoff
       AND start_day REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       AND start_day>DATE(cutoff+INTERVAL 2 HOUR) AND start_day<=DATE(first_seen+INTERVAL 1 HOUR)
       AND DAY(start_day) BETWEEN 1 AND DAY(LAST_DAY(start_day)) THEN 'registered'
      WHEN confirmed=1 AND checked_at>=cutoff THEN 'active_review'
      WHEN checked_at IS NOT NULL THEN 'verify_registration'
      WHEN received_via IS NOT NULL THEN 'received'
      ELSE 'waiting' END AS stage,
 received_via, GREATEST(COALESCE(mail_at,ended),COALESCE(wa_at,ended)) AS latest,checked_at
FROM evidence;

CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_kantoor'@'localhost' SQL SECURITY DEFINER
VIEW dv_search_summary AS
SELECT contact_id,happened,stage,received_via,latest,checked_at,relaxed,same_area,priority_promise,similar,(project_id IS NOT NULL) AS linked_project
FROM dv_search_flow;

GRANT SELECT(contact_id,happened,stage,received_via,latest,checked_at,relaxed,same_area,priority_promise,similar,linked_project)
ON DeVreeMakelaardij_platform.dv_search_summary TO 'DeVreeMakelaardij_mautic'@'localhost';
