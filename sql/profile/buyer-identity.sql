-- Platform. Resolve codes on read, including relationships created after a sale.
-- Only a keyed comparison is needed here, never a name, email or phone.
CREATE ALGORITHM=MERGE DEFINER='DeVreeMakelaardij_mautic'@'localhost' SQL SECURITY DEFINER
VIEW dv_sale_buyer_identity AS
SELECT l.id AS contact_id, SHA2(CONCAT('rw-buyer/v1/',l.realworks_code),256) AS code_key,
  NOT EXISTS (SELECT 1 FROM DeVreeMakelaardij_mautic.leads other
              WHERE other.realworks_code=l.realworks_code AND other.id<>l.id) AS unique_code
FROM DeVreeMakelaardij_mautic.leads l WHERE l.is_published=1 AND l.realworks_code REGEXP '^[1-9][0-9]{0,17}$';
