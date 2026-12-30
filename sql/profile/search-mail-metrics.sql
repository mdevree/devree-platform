-- Run in DeVreeMakelaardij_platform after mail-evidence.sql. Project only required fields.
CREATE OR REPLACE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_search_mail_metrics AS
SELECT stat_id,contact_id,sent_at,failed,raw_open,possible_open,raw_click,possible_click
FROM DeVreeMakelaardij_mautic.dv_mail_metrics
WHERE email_id=21 AND sent_at>=UTC_TIMESTAMP()-INTERVAL 86 DAY;

CREATE ALGORITHM=TEMPTABLE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_mail_followup AS
SELECT contact_id,repeated_content FROM DeVreeMakelaardij_mautic.dv_mail_followup;
