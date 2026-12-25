"""Emit SQL only for a new empty isolated test database. Use a disposable MariaDB schema."""
from pathlib import Path
import re
source=Path(__file__).with_name('search-flow.sql').read_text()
views=source.split('GRANT SELECT(')[0]
views=re.sub(r"DEFINER='DeVreeMakelaardij_(?:mautic|kantoor)'@'localhost' SQL SECURITY DEFINER","SQL SECURITY INVOKER",views)
views=views.replace("DeVreeMakelaardij_mautic.","")
print("""DELIMITER //
BEGIN NOT ATOMIC
 IF DATABASE() IS NULL OR DATABASE() NOT REGEXP '^dv25test_[0-9]+$' OR EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE()) THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Use an empty disposable dv25test_NUMBER schema';
 END IF;
END//
DELIMITER ;
CREATE TABLE checks(label varchar(64) PRIMARY KEY,ok int NOT NULL CHECK(ok=1));
CREATE TABLE leads(id INT PRIMARY KEY,email varchar(100),systemid varchar(25),realworks_code varchar(20),is_published int);
CREATE TABLE lead_donotcontact(lead_id int);
CREATE TABLE lead_notes(lead_id int, date_time datetime,type varchar(25),is_published int,text longtext);
CREATE TABLE calls(id varchar(50),mauticContactId int,projectId varchar(25),direction varchar(10),timestamp datetime,callerNumber varchar(20),destinationNumber varchar(20),status varchar(20),reason varchar(30));
CREATE TABLE pbx_events(id varchar(150),callId varchar(70),createdAt datetime);
CREATE TABLE call_notes(id varchar(70),callId varchar(70),note longtext);
CREATE TABLE dv_reviewed_calls(contact_id int,call_ref varchar(50),happened datetime);
CREATE TABLE realworks_searchers(id varchar(10),status varchar(20),type varchar(12),mauticContactId int,searcherId varchar(20),raw JSON,lastSyncedAt datetime,createdAt datetime);
CREATE TABLE app_settings(`key` varchar(200), value JSON,id int,updatedAt datetime);
CREATE TABLE wa_conversations(id int,mauticContactId int,waPhone varchar(50));
CREATE TABLE wa_messages(conversationId int,direction varchar(10),createdAt datetime,evolutionMsgId varchar(20),mediaType varchar(30),body text);""")
print(views)
print("""SET @t=utc_date()-interval 2 day+interval 11 hour;
INSERT INTO leads VALUES (1,'test@example.invalid','S1','C1',1);
INSERT INTO dv_reviewed_calls VALUES (1,'c',@t);
INSERT INTO calls VALUES ('c',1,NULL,'outbound',@t,'201','0611111111','ended','completed');
INSERT INTO pbx_events VALUES ('spraak/201/v1/c','p',@t),('spraak/bron201/v1/p','p',@t+interval 3 minute);
SET @core=CONCAT('Codex · rechtstreeks beluisterd',char(10),'Onderwerp — Woonwensen',char(10),char(10),'De klant zoekt zonder haast verder in dezelfde omgeving.');
SET @note=CONCAT(@core,char(10),char(10),'Vervolg — De klant mailt de woonwensen. Na ontvangst verwerkt het kantoor de inschrijving. Als de verkoop niet doorgaat, informeert de makelaar de klant als eerste. Hij neemt ook contact op zodra hij iets vergelijkbaars heeft.');
INSERT INTO call_notes VALUES ('p-note','p',@note);
INSERT INTO checks SELECT 'start',IF(COUNT(*)=1 AND MAX(stage)='waiting' AND MAX(relaxed+same_area+priority_promise+similar)=4,1,0) FROM dv_search_flow;
SET @msg='Hierbij stuur ik mijn woonwensen: een appartement met lift.';
SET @head=CONCAT('📧 Email ontvangen - 12-12-2026, 11:10',char(10),char(10),'Van: test@example.invalid',char(10),'Aan: kantoor@example.invalid',char(10),'Onderwerp: Woonwensen',char(10),char(10));
INSERT INTO lead_notes VALUES (1,@t+interval 1 minute,'email',1,CONCAT(@head,@msg)),(1,@t+interval 4 minute,'email',1,REPLACE(CONCAT(@head,@msg),'ontvangen','verzonden'));
INSERT INTO checks SELECT 'outgoing_and_early',IF(COUNT(*)=1 AND MAX(stage)='waiting',1,0) FROM dv_search_flow;
INSERT INTO lead_notes VALUES(1,@t+interval 5 minute,'email',1,CONCAT(@head,'Ik stuur later mijn woonwensen. Van: kantoor',@msg));
INSERT INTO checks SELECT 'quote',IF(COUNT(*)=1 AND MAX(stage)='verify_reply',1,0) FROM dv_search_flow;
INSERT INTO lead_notes VALUES(1,@t+interval 330 second,'email',1,CONCAT(@head,'Mijn woonwensen volgen nog. Een appartement is een optie.'));
INSERT INTO checks SELECT 'future',IF(COUNT(*)=1 AND MAX(stage)='verify_reply',1,0) FROM dv_search_flow;
INSERT INTO lead_notes VALUES(1,@t+interval 6 minute,'email',1,CONCAT(@head,@msg));
INSERT INTO checks SELECT 'mail',IF(COUNT(*)=1 AND MAX(stage)='received' AND MAX(received_via)='mail',1,0) FROM dv_search_flow;
INSERT INTO leads VALUES(2,'test@example.invalid','S2','C2',1);
INSERT INTO checks SELECT 'shared_mail',IF(COUNT(*)=1 AND MAX(stage)='verify_reply',1,0) FROM dv_search_flow;
INSERT INTO wa_conversations VALUES (1,1,'31611111111@s.whatsapp.net');
INSERT INTO wa_messages VALUES (1,'INBOUND',@t+interval 10 minute,'wa-1',NULL,'Dankjewel');
INSERT INTO checks SELECT 'thanks',IF(COUNT(*)=1 AND MAX(stage)='verify_reply',1,0) FROM dv_search_flow;
INSERT INTO wa_messages VALUES (1,'INBOUND',@t+interval 11 minute,'wa-2',NULL,'Onze woonwensen zijn een tuin en een garage.');
INSERT INTO checks SELECT 'wa',IF(COUNT(*)=1 AND MAX(stage)='received' AND MAX(received_via)='whatsapp',1,0) FROM dv_search_flow;
UPDATE wa_conversations SET waPhone='31611111111@lid';
INSERT INTO checks SELECT 'lid',IF(COUNT(*)=1 AND MAX(stage)='verify_reply',1,0) FROM dv_search_flow;
UPDATE wa_conversations SET waPhone='31611111111@s.whatsapp.net';
INSERT INTO wa_messages VALUES (1,'INBOUND',@t+interval 11 minute,'wa-3',NULL,'Laat maar');
INSERT INTO checks SELECT 'tie',IF(COUNT(*)=1 AND MAX(stage)='verify_reply',1,0) FROM dv_search_flow;
INSERT INTO wa_messages VALUES (1,'INBOUND',@t+interval 12 minute,'wa-4',NULL,@msg);
INSERT INTO realworks_searchers VALUES('row','LOPEND','BUYING',1,'x','{"clients":[{"code":"C1","id":"S1"}]}',utc_timestamp()-interval 10 minute,@t+interval 1 day);
INSERT INTO checks SELECT 'no_sweep',IF(COUNT(*)=1 AND MAX(stage)='verify_registration',1,0) FROM dv_search_flow;
INSERT INTO app_settings VALUES('realworks_searchers_sweep_43746','{"lastActiveIds":["x"],"lastReviewIds":[],"reviewIds":[]}',1,UTC_TIMESTAMP());
INSERT INTO checks SELECT 'no_date',IF(COUNT(*)=1 AND MAX(stage)='active_review',1,0) FROM dv_search_flow;
UPDATE realworks_searchers SET raw=JSON_SET(raw,'$.dateIn',DATE(@t-INTERVAL 1 DAY));
INSERT INTO checks SELECT 'existing',IF(COUNT(*)=1 AND MAX(stage)='active_review',1,0) FROM dv_search_flow;
UPDATE realworks_searchers SET raw=JSON_SET(raw,'$.dateIn',DATE(@t+INTERVAL 1 DAY));
INSERT INTO checks SELECT 'confirmed',IF(COUNT(*)=1 AND MAX(stage)='registered',1,0) FROM dv_search_flow;
UPDATE app_settings SET value=JSON_REMOVE(value,'$.reviewIds');
INSERT INTO checks SELECT 'completed_sweep',IF(COUNT(*)=1 AND MAX(stage)='registered',1,0) FROM dv_search_flow;
UPDATE app_settings SET value=JSON_SET(value,'$.reviewIds',JSON_ARRAY('x'));
INSERT INTO checks SELECT 'review_open',IF(COUNT(*)=1 AND MAX(stage)='verify_registration',1,0) FROM dv_search_flow;
UPDATE app_settings SET value=JSON_REMOVE(value,'$.reviewIds');
INSERT INTO wa_messages VALUES (1,'INBOUND',@t+interval 14 minute,'wa-5',NULL,'Ik wil mij afmelden');
INSERT INTO checks SELECT 'withdrawn',IF(COUNT(*)=1 AND MAX(stage)='verify_reply',1,0) FROM dv_search_flow;
INSERT INTO wa_messages VALUES (1,'INBOUND',@t+interval 15 minute,'wa-6',NULL,@msg);
UPDATE realworks_searchers SET lastSyncedAt=utc_timestamp()-interval 25 hour;
INSERT INTO checks SELECT 'stale',IF(COUNT(*)=1 AND MAX(stage)='verify_registration',1,0) FROM dv_search_flow;
UPDATE realworks_searchers SET lastSyncedAt=utc_timestamp()-interval 10 minute;
UPDATE leads SET systemid='mismatch' WHERE id=1;
INSERT INTO checks SELECT 'conflict',IF(COUNT(*)=1 AND MAX(stage)='verify_registration',1,0) FROM dv_search_flow;
UPDATE leads SET systemid='S1' WHERE id=1;
INSERT INTO app_settings VALUES('rw-link-review:row','{}',2,UTC_TIMESTAMP());
INSERT INTO checks SELECT 'rw_check',IF(COUNT(*)=1 AND MAX(stage)='verify_registration',1,0) FROM dv_search_flow;
INSERT INTO calls VALUES ('later',1,NULL,'inbound',@t+interval 1 day,'0611111111','201','ended','answered');
INSERT INTO checks SELECT 'later',IF(COUNT(*)=1 AND MAX(stage)='recheck',1,0) FROM dv_search_flow;
INSERT INTO lead_donotcontact VALUES (1);
INSERT INTO checks SELECT 'dnc',IF(COUNT(*)=1 AND MAX(stage)='restriction',1,0) FROM dv_search_flow;
UPDATE call_notes SET note=CONCAT(@core,char(10),char(10),'—— Eerdere notitie ——',char(10),@note);
INSERT INTO checks SELECT 'old',IF(COUNT(*)=0,1,0) FROM dv_search_flow;
UPDATE call_notes SET note=REPLACE(@note,'mailt de','mailt misschien de');
INSERT INTO checks SELECT 'ambiguous',IF(COUNT(*)=0,1,0) FROM dv_search_flow;
UPDATE call_notes SET note=REPLACE(@note,'mailt de woonwensen.','mailt de woonwensen niet.');
INSERT INTO checks SELECT 'negative',IF(COUNT(*)=0,1,0) FROM dv_search_flow;
UPDATE call_notes SET note=REPLACE(@note,'de inschrijving.','de inschrijving niet.');
INSERT INTO checks SELECT 'negative_registration',IF(COUNT(*)=0,1,0) FROM dv_search_flow;
UPDATE call_notes SET note=@note;
DELETE FROM dv_reviewed_calls WHERE contact_id=1;
INSERT INTO checks SELECT 'revoked',IF(COUNT(*)=0,1,0) FROM dv_search_flow;
SELECT COUNT(*) AS passed FROM checks;""")
