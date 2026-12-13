#!/usr/bin/env bash
# No argument runs the platform's preview. --export emits validated NDJSON only.
set -euo pipefail
umask 077
export PATH=/usr/local/bin:/usr/bin:/bin
export LC_ALL=C.UTF-8
if (( $# > 1 )); then exit 64; fi
case "${1-}" in
    ""|--export|--apply) ;;
    *) echo "Onbekende optie voor verkoopstatus." >&2; exit 64 ;;
esac
if [[ "$(id -un)" != DeVreeMakelaardij ]]; then
    echo "Gebruik de applicatiegebruiker DeVreeMakelaardij." >&2
    exit 77
fi

query_listings() {
    cd /home/DeVreeMakelaardij/web/devreemakelaardij.nl/public_html || return 1
    /usr/local/bin/wp db query --skip-column-names --batch --raw <<'SQL'
START TRANSACTION READ ONLY;
SELECT CONCAT('BEGIN:',COUNT(*)) FROM UCUml_posts
 WHERE post_type='woning' AND post_status='publish';
SELECT JSON_OBJECT(
    'id', p.ID,
    'code', COALESCE(MAX(CASE WHEN m.meta_key='realworks_id' THEN m.meta_value END),''),
    'status', COALESCE(MAX(CASE WHEN m.meta_key='status' THEN m.meta_value END),''),
    'street', COALESCE(MAX(CASE WHEN m.meta_key='straat' THEN m.meta_value END),''),
    'number', COALESCE(MAX(CASE WHEN m.meta_key='huisnummer' THEN m.meta_value END),''),
    'postcode', COALESCE(MAX(CASE WHEN m.meta_key='postcode' THEN m.meta_value END),''),
    'city', COALESCE(MAX(CASE WHEN m.meta_key='plaats' THEN m.meta_value END),''),
    'condition', COALESCE(MAX(CASE WHEN m.meta_key='koopconditie' THEN m.meta_value END),''),
    'published', DATE_FORMAT(p.post_date_gmt,'%Y-%m-%dT%H:%i:%sZ'),
    'modified', DATE_FORMAT(p.post_modified_gmt,'%Y-%m-%dT%H:%i:%sZ'),
    'ambiguous', IF(COUNT(m.meta_key)>COUNT(DISTINCT m.meta_key)
       OR MAX(CASE WHEN m.meta_key NOT IN
           ('realworks_id','status','straat','huisnummer','postcode','plaats','koopconditie')
           AND TRIM(COALESCE(m.meta_value,''))<>'' THEN 1 ELSE 0 END)=1,1,0)
) FROM UCUml_posts p
LEFT JOIN UCUml_postmeta m ON m.post_id=p.ID AND m.meta_key IN
    ('realworks_id','status','straat','huisnummer','postcode','plaats','koopconditie',
     'huisnummertoevoeging','huisnummer_toevoeging','huisnummer-toevoeging','huisnummer toevoeging',
     'huisletter','huis_letter','huisnummerletter','huisnummer_letter','toevoeging',
     'huisnummer_extra','huisnummer_suffix')
WHERE p.post_type='woning' AND p.post_status='publish'
GROUP BY p.ID,p.post_date_gmt,p.post_modified_gmt
ORDER BY p.ID;
SELECT 'END:woningen';
ROLLBACK;
SQL
}

validate_listings() {
    /usr/bin/python3 -IB -c '
import datetime, json, sys

def validate():
    limit = 8 * 1024 * 1024
    raw = sys.stdin.buffer.read(limit + 1)
    if len(raw) > limit:
        raise ValueError()
    lines = raw.decode("utf-8").rstrip("\r\n").split("\n")
    rows = lines[1:-1]
    if (not rows or len(rows) > 10000 or lines[0] != "BEGIN:" + str(len(rows))
            or lines[-1] != "END:woningen"):
        raise ValueError()
    strings = {"code","status","street","number","postcode","city","condition","published","modified"}
    last = 0
    validated = []
    for line in rows:
        row = json.loads(line)
        if (not isinstance(row,dict) or set(row) != strings | {"id","ambiguous"}
                or type(row["id"]) is not int or not last < row["id"] <= 9007199254740991
                or type(row["ambiguous"]) not in (int,bool) or row["ambiguous"] not in (0,1)
                or any(not isinstance(row[k],str) or len(row[k]) > 500 for k in strings)):
            raise ValueError()
        for field in ("published","modified"):
            if len(row[field]) != 20:
                raise ValueError()
            datetime.datetime.strptime(row[field],"%Y-%m-%dT%H:%M:%SZ")
        last = row["id"]
        validated.append(json.dumps(row,separators=(",",":"),allow_nan=False))
    return "\n".join(validated)

try:
    output = validate()
except Exception:
    sys.exit("Onvolledige of ongeldige WordPress-export. Verwerking gestopt.")
print(output)
'
}

# Buffer and check both exit codes before starting the process inside Docker.
# This also blocks a source that exits unsuccessfully after printing every row.
records="$(query_listings | validate_listings)"
case "${1-}" in
    --export) printf '%s\n' "$records" ;;
    *) printf '%s\n' "$records" | /usr/bin/docker exec -i devree-platform node /app/sale-sync.cjs "$@" ;;
esac
