-- Read-only projection. No addresses, URLs, IPs, user agents or tracking IDs exposed.
-- Mautic can mark a click as a read. Never infer an extra opening from that click.
CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_search_mail_metrics AS
SELECT s.id AS stat_id, s.lead_id AS contact_id, s.date_sent AS sent_at,
       s.is_failed AS failed,
       IF(s.is_read=1 AND s.date_read BETWEEN s.date_sent AND LEAST(UTC_TIMESTAMP(), s.date_sent+INTERVAL 14 DAY),1,0) AS raw_open,
       IF(s.is_read=1 AND s.date_read BETWEEN s.date_sent+INTERVAL 121 SECOND AND LEAST(UTC_TIMESTAMP(), s.date_sent+INTERVAL 14 DAY)
          AND s.viewed_in_browser=0
          AND s.open_details REGEXP 'useragent";s:[0-9]+:"Mozilla/5[.]0 [(]'
          AND LOWER(s.open_details) NOT REGEXP 'useragent";s:(0|11):"|bot|preview|spider|crawler|scan|prefetch|proxy|mailprivacy|outlook-ios|barracuda|proofpoint|mimecast|safelinks|headless|curl/|wget/|python-requests'
          AND (MIN(h.date_hit) IS NULL OR MIN(h.date_hit)>s.date_read+INTERVAL 5 SECOND),1,0) AS possible_open,
       IF(COUNT(h.id)>0,1,0) AS raw_click,
       IF(MIN(h.date_hit)>s.date_sent+INTERVAL 120 SECOND
          AND MAX(IF(h.user_agent REGEXP '^Mozilla/5[.]0 [(]' AND LOWER(h.user_agent) NOT REGEXP 'bot|preview|spider|crawler|scan|prefetch|proxy|mailprivacy|barracuda|proofpoint|mimecast|safelinks|headless|curl/|wget/|python-requests',0,1))=0
          AND NOT (COUNT(DISTINCT h.redirect_id)>1 AND TIMESTAMPDIFF(SECOND,MIN(h.date_hit),MAX(h.date_hit))<=10),1,0) AS possible_click
FROM DeVreeMakelaardij_mautic.email_stats s
LEFT JOIN DeVreeMakelaardij_mautic.page_hits h ON h.lead_id=s.lead_id AND h.email_id=s.email_id
  AND h.redirect_id IS NOT NULL AND h.source='email' AND h.source_id=s.email_id
  AND h.date_hit BETWEEN s.date_sent AND LEAST(UTC_TIMESTAMP(),s.date_sent+INTERVAL 14 DAY)
  AND LOCATE(BINARY CONCAT('"stat";s:',LENGTH(s.tracking_hash),':"',s.tracking_hash,'";'), BINARY h.query)>0
WHERE s.email_id=21 AND s.date_sent BETWEEN UTC_TIMESTAMP()-INTERVAL 86 DAY AND UTC_TIMESTAMP()
  AND s.tracking_hash REGEXP '^[A-Za-z0-9_-]{22}$'
GROUP BY s.id,s.lead_id,s.date_sent,s.is_failed,s.is_read,s.date_read,s.viewed_in_browser,s.open_details;
