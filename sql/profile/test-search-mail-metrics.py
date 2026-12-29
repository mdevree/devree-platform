"""Print a SELECT-only fixture for MariaDB. No real mail or tracking links required."""
from pathlib import Path

view = Path(__file__).with_name("search-mail-metrics.sql").read_text()
query = view.split("VIEW dv_search_mail_metrics AS\n")[1].strip().removesuffix(";")
query = query.replace("DeVreeMakelaardij_mautic.email_stats", "stats").replace(
    "DeVreeMakelaardij_mautic.page_hits", "hits"
)
assert "DeVreeMakelaardij_" not in query
print("""-- Injected before SELECT of search-mail-metrics.sql in a read-only test.
WITH inputs AS (
 SELECT 1 AS n,300 AS delay,'Mozilla/5.0 (desktop)' AS agent,NULL AS click_delay
 UNION ALL SELECT 2,10,'Mozilla/5.0 (desktop)',10
 UNION ALL SELECT 3,600,'Mozilla/5.0 (GoogleImageProxy)',600
 UNION ALL SELECT 4,340,'Mozilla/5.0 (desktop)',340
 UNION ALL SELECT 5,340,'Mozilla/5.0 (desktop)',390
 UNION ALL SELECT 6,340,'Mozilla/5.0 (scanner)',390
 UNION ALL SELECT 7,340,'Mozilla/5.0',390
 UNION ALL SELECT 8,340,'Mozilla/5.0 (desktop)',390
 UNION ALL SELECT 9,340,'Mozilla/5.0 (desktop)',390
 UNION ALL SELECT 10,1300000,'Mozilla/5.0 (desktop)',1300000
 UNION ALL SELECT 11,300,'Mozilla/5.0 (desktop)',390
),
sample AS (
 SELECT *,UTC_TIMESTAMP()-INTERVAL 16 DAY AS start_at,'0123456789012345678901' AS track FROM inputs
),
stats AS (
 SELECT n AS id,n AS lead_id,21 AS email_id,start_at AS date_sent,0 AS is_failed,1 AS is_read,
 start_at+INTERVAL delay SECOND AS date_read,0 AS viewed_in_browser,track AS tracking_hash,
 CONCAT('s:9:"useragent";s:',LENGTH(agent),':"',agent,'";') AS open_details FROM sample
),
clicks AS (
 SELECT n AS id,n AS lead_id,21 AS email_id,start_at+INTERVAL click_delay SECOND AS date_hit,
 83 AS redirect_id,'email' AS source,21 AS source_id,agent AS user_agent,
 CONCAT('"stat";s:22:"',IF(n=8,'bad',track),'";') AS query FROM sample WHERE click_delay IS NOT NULL
),
hits AS (
 SELECT * FROM clicks UNION ALL
 SELECT id,lead_id,email_id,date_hit+INTERVAL 1 SECOND,IF(id=9,82,83),source,source_id,user_agent,query FROM clicks WHERE id IN (9,11)
),
actual AS (""")
print(query)
print(""")
-- ordinary, early, proxy, click-induced, both, scanner, generic, wrong hash,
-- link sweep, too late, and repeated single link. One row per sent message.
SELECT IF(COUNT(*)=11 AND COUNT(DISTINCT stat_id)=11
 AND SUM(possible_open != (stat_id IN (1,5,8,9,11)))=0
 AND SUM(possible_click != (stat_id IN (4,5,11)))=0
 AND SUM(raw_click != (stat_id NOT IN (1,8,10)))=0
 AND SUM(raw_open != (stat_id != 10))=0,'OK','FAIL') AS mail_test
FROM actual;
""")
