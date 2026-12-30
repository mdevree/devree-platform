-- Run in DeVreeMakelaardij_mautic. Removing the email stat removes its minimal audit.
CREATE TABLE dv_mail_checks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  stat_id BIGINT UNSIGNED NOT NULL,
  happened DATETIME NOT NULL,
  kind ENUM('open','click') NOT NULL,
  reason VARCHAR(24) NOT NULL,
  link_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  KEY by_stat (stat_id,kind,happened),
  CONSTRAINT dv_mail_stat FOREIGN KEY (stat_id) REFERENCES email_stats(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Each positive signal requires both a pass at the source and native persistence.
-- Never count a read created only by clicking. Quarantine both ends of a sweep.
CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_mail_metrics AS
SELECT s.id AS stat_id,s.lead_id AS contact_id,s.email_id,s.date_sent AS sent_at,s.is_failed AS failed,
 MAX(IF((s.is_read=1 AND s.date_read BETWEEN s.date_sent AND LEAST(UTC_TIMESTAMP(),s.date_sent+INTERVAL 14 DAY)) OR c.kind='open',1,0)) AS raw_open,
 MAX(IF(c.kind='open' AND c.reason='pass' AND s.is_read=1 AND s.is_failed=0
        AND LOCATE(BINARY CONCAT('"datetime";s:19:"',c.happened,'";'), BINARY s.open_details)>0,1,0)) AS possible_open,
 MAX(IF(h.id IS NOT NULL OR c.kind='click',1,0)) AS raw_click,
 MAX(IF(r.id IS NOT NULL,1,0)) AS possible_click,
 MIN(IF(r.url REGEXP '^https://(www[.])?devreemakelaardij[.]nl/(vragen|verkoop|woning|aanbod|aankoopmakelaar|woonwensen|gratis-waardebepaling)(/|[?]|$)',h.date_hit,NULL)) AS first_content,
 MAX(IF(r.url REGEXP '^https://(www[.])?devreemakelaardij[.]nl/(vragen|verkoop|woning|aanbod|aankoopmakelaar|woonwensen|gratis-waardebepaling)(/|[?]|$)',h.date_hit,NULL)) AS last_content
FROM email_stats s
LEFT JOIN dv_mail_checks c ON c.stat_id=s.id AND c.happened BETWEEN s.date_sent AND LEAST(UTC_TIMESTAMP(),s.date_sent+INTERVAL 14 DAY)
LEFT JOIN page_hits h ON h.lead_id=s.lead_id AND h.email_id=s.email_id AND h.redirect_id IS NOT NULL
 AND h.date_hit BETWEEN s.date_sent AND LEAST(UTC_TIMESTAMP(),s.date_sent+INTERVAL 14 DAY)
 AND LOCATE(BINARY CONCAT('"stat";s:',LENGTH(s.tracking_hash),':"',s.tracking_hash,'";'), BINARY h.query)>0
LEFT JOIN page_redirects r ON r.id=h.redirect_id AND c.kind='click' AND c.reason='pass' AND s.is_failed=0
 AND c.link_key=BINARY SHA2(r.redirect_id,256) AND ABS(TIMESTAMPDIFF(SECOND,c.happened,h.date_hit))<=3
 AND NOT EXISTS (SELECT 1 FROM dv_mail_checks other_click WHERE other_click.stat_id=s.id
   AND other_click.kind='click' AND other_click.link_key<>c.link_key
   AND other_click.happened BETWEEN c.happened-INTERVAL 10 SECOND AND c.happened+INTERVAL 10 SECOND)
WHERE s.lead_id IS NOT NULL AND s.email_id IS NOT NULL
 AND s.date_sent BETWEEN UTC_TIMESTAMP()-INTERVAL 90 DAY AND UTC_TIMESTAMP()
 AND s.tracking_hash REGEXP '^[A-Za-z0-9_-]{22}$'
 AND NOT EXISTS (SELECT 1 FROM lead_tracking_preferences p WHERE p.lead_id=s.lead_id AND p.purpose='activity' AND p.allowed=0)
GROUP BY s.id,s.lead_id,s.email_id,s.date_sent,s.is_failed;

CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_mail_followup AS
SELECT contact_id,COUNT(*) AS sent,SUM(possible_open) AS possible_open,SUM(possible_click) AS possible_click,
 SUM(IF((raw_open OR raw_click) AND NOT (possible_open OR possible_click),1,0)) AS uncertain,
 IF(TIMESTAMPDIFF(SECOND,MIN(first_content),MAX(last_content))>=86400,1,0) AS repeated_content
FROM dv_mail_metrics WHERE failed=0 GROUP BY contact_id;
