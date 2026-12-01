-- Uitvoeren als databasebeheerder. Het platform krijgt alleen SELECT op de view.
CREATE USER IF NOT EXISTS 'devree_callnames'@'localhost' ACCOUNT LOCK;
GRANT SELECT (id, firstname, lastname) ON DeVreeMakelaardij_mautic.leads
    TO 'devree_callnames'@'localhost';
GRANT SELECT (mauticContactId) ON DeVreeMakelaardij_platform.calls
    TO 'devree_callnames'@'localhost';

CREATE OR REPLACE ALGORITHM=MERGE DEFINER='devree_callnames'@'localhost' SQL SECURITY DEFINER
VIEW DeVreeMakelaardij_mautic.devree_telefonie_contactnamen AS
SELECT l.id, l.firstname, l.lastname
FROM DeVreeMakelaardij_mautic.leads AS l
WHERE EXISTS (
    SELECT 1 FROM DeVreeMakelaardij_platform.calls AS c WHERE c.mauticContactId = l.id
);

GRANT SELECT ON DeVreeMakelaardij_mautic.devree_telefonie_contactnamen
    TO 'DeVreeMakelaardij_kantoor'@'localhost';
