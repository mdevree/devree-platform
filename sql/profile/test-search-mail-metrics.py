"""Run locally in SQLite only. Translate the MariaDB time functions to epoch seconds."""
from pathlib import Path

source = Path(__file__).with_name('mail-evidence.sql').read_text()
metrics = source.split('VIEW dv_mail_metrics AS\n')[1].split(';\n')[0]
summary = source.split('VIEW dv_mail_followup AS\n')[1].split(';\n')[0]
projection = Path(__file__).with_name('search-mail-metrics.sql').read_text().split(
    'VIEW dv_search_mail_metrics AS\n')[1].split(';\n')[0].replace('DeVreeMakelaardij_mautic.', '')
sql = "".join(map(str, ("""
WITH numbers(n) AS (VALUES (1),(2),(3),(4),(5),(6),(7),(8),(9),(10),(11),(12),(13),(14),(15),(16)),
sample AS (
 SELECT n,UTC_TIMESTAMP()-INTERVAL 16 DAY AS start_at,'0123456789012345678901' AS track FROM numbers
),
email_stats AS (
 SELECT n AS id,n AS lead_id,IF(n=16,22,21) AS email_id,start_at AS date_sent,n=12 AS is_failed,1 AS is_read,
 start_at+INTERVAL 300 SECOND AS date_read,track AS tracking_hash,
 CONCAT('"datetime";s:19:"',start_at+INTERVAL IF(n=14,301,300) SECOND,'";') AS open_details FROM sample
),
lead_tracking_preferences AS (SELECT 13 lead_id,'activity' purpose,0 allowed),
page_redirects AS (
 SELECT 83 id,'a' redirect_id,'https://www.devreemakelaardij.nl/vragen/' url
 UNION ALL SELECT 84,'b','https://www.devreemakelaardij.nl/'
),
dv_mail_checks AS (
 SELECT n stat_id,start_at+INTERVAL 300 SECOND happened,'open' kind,
 CASE n WHEN 2 THEN 'early' WHEN 3 THEN 'automatic' WHEN 6 THEN 'copy' WHEN 7 THEN 'unknown' ELSE 'pass' END reason,
 NULL link_key FROM sample WHERE n NOT IN (4,10,15)
 UNION ALL SELECT n,start_at+INTERVAL 390 SECOND,'click',IF(n=3,'automatic','pass'),SHA2(IF(n=11,'b','a'),256)
 FROM sample WHERE n IN (3,4,5,8,9,11,12,13,16)
 UNION ALL SELECT 9,start_at+INTERVAL 397 SECOND,'click','sweep',SHA2('b',256) FROM sample WHERE n=9
 UNION ALL SELECT n,start_at+INTERVAL 90390 SECOND,'click','pass',SHA2(IF(n=11,'b','a'),256) FROM sample WHERE n IN (5,11)
 UNION ALL SELECT 10,start_at+INTERVAL 15 DAY,'open','pass',NULL FROM sample WHERE n=10
),
page_hits AS (
 SELECT s.id,s.lead_id,s.email_id,c.happened date_hit,IF(s.id=11,84,83) redirect_id,
 CONCAT('"stat";s:22:"',IF(s.id=8,'bad',s.tracking_hash),'";') query
 FROM email_stats s JOIN dv_mail_checks c ON c.stat_id=s.id AND c.kind='click' AND c.reason='pass'
),
dv_mail_metrics AS (""",metrics,"""),
followup AS (""",summary,"""),
actual AS (""",projection,""")
SELECT IF(COUNT(*)=14 AND COUNT(DISTINCT stat_id)=14
 AND SUM(possible_open != (stat_id IN (1,5,8,9,11)))=0
 AND SUM(possible_click != (stat_id IN (4,5,11)))=0
 AND SUM(raw_click != (stat_id IN (3,4,5,8,9,11,12)))=0
 AND SUM(raw_open)=14 AND (SELECT COUNT(*) FROM followup)=14
 AND (SELECT SUM(repeated_content) FROM followup)=1
 AND (SELECT repeated_content FROM followup WHERE contact_id=5)=1
 AND (SELECT possible_click FROM followup WHERE contact_id=16)=1,'OK','FAIL') AS mail_test
FROM actual;
""")))

import sqlite3
import re
import hashlib

db = sqlite3.connect(':memory:')
db.create_function('IF', 3, lambda test, yes, no: yes if test else no)
db.create_function('SHA2', 2, lambda value, bits: hashlib.sha256(value.encode()).hexdigest() if value else None)
db.create_function('CONCAT', -1, lambda *args: ''.join(map(str,args)))
db.create_function('LEAST', 2, min)
db.create_function('LOCATE', 2, lambda needle, text: (text or '').find(needle)+1)
db.create_function('REGEXP', 2, lambda pattern, value: bool(re.search(pattern,value or '')))
db.create_function('SECONDS_BETWEEN', 2, lambda a,b: b-a if a and b else None)
sql = sql.replace('UTC_TIMESTAMP()', '1800000000').replace('BINARY ', '')
sql = sql.replace('TIMESTAMPDIFF(SECOND,', 'SECONDS_BETWEEN(')
sql = re.sub(r'INTERVAL (\d+) DAY', lambda m:str(int(m[1])*86400),sql)
sql = re.sub(r' SECOND\b','',sql.replace('INTERVAL ', ''))
result = db.execute(sql).fetchone()
assert result == ('OK',), result
print("OK · 16 gevallen, alleen in lokaal geheugen")
