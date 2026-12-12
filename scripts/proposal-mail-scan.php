<?php
// CLI only. The default mode never writes. Report only counts, never addresses or link data.
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit(1);
ini_set('display_errors', '0');
ini_set('log_errors', '0');
date_default_timezone_set('UTC');
set_error_handler(static function () { throw new RuntimeException('Scan onvolledig'); });
const HOME_DIR='/home/DeVreeMakelaardij';
const OPTIONS=[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false,PDO::ATTR_TIMEOUT=>5];

function addresses(array $ids): array {
    if (!$ids) return [];
    require HOME_DIR.'/web/connect.devreemakelaardij.nl/public_html/config/local.php';
    $c=$parameters;
    $dsn='mysql:host='.$c['db_host'].';port='.($c['db_port']?:3306).';dbname='.$c['db_name'].';charset=utf8mb4';
    $db=new PDO($dsn,$c['db_user'],$c['db_password'],OPTIONS);
    $db->exec('START TRANSACTION READ ONLY');
    $st=$db->prepare('SELECT id,email FROM leads WHERE id IN ('.implode(',',array_fill(0,count($ids),'?')).')');
    $st->execute(array_values($ids));
    $emails=$st->fetchAll(PDO::FETCH_KEY_PAIR);
    $db->rollBack();
    return $emails;
}

function readOffers(PDO $db, bool $closed): array {
    $filter=$closed
      ? "p.projectStatus='GEANNULEERD' AND p.cancelledAt>=UTC_TIMESTAMP()-INTERVAL 14 DAY AND r.status='REVOKED' AND p.cancellationReason LIKE 'Gekozen voor een andere makelaar%'"
      : "p.projectStatus='OFFERTE_VERSTUURD' AND p.cancelledAt IS NULL AND r.status='OPEN' AND r.revokedAt IS NULL";
    $db->exec('START TRANSACTION READ ONLY');
    $q=$db->query("SELECT p.woningAdres,p.contactEmail,c.mauticContactId,r.id,r.tokenHash,r.createdAt
      FROM projects p JOIN project_proposals r ON r.projectId=p.id
      LEFT JOIN project_contacts c ON c.projectId=p.id AND c.role='opdrachtgever'
      WHERE p.type='VERKOOP' AND $filter AND NOT EXISTS (
        SELECT 1 FROM project_proposals n WHERE n.projectId=p.id
          AND (n.createdAt>r.createdAt OR (n.createdAt=r.createdAt AND n.id>r.id)))
      ORDER BY r.id");
    $rows=$q->fetchAll(PDO::FETCH_ASSOC);
    $db->rollBack();
    $contacts=addresses(array_unique(array_filter(array_column($rows,'mauticContactId'))));
    $items=[];
    foreach ($rows as $row) {
        $id=$row['id'];
        $items[$id]??=['proposalId'=>$id,'createdAt'=>(new DateTimeImmutable($row['createdAt']))->format('Y-m-d\TH:i:s.v\Z'),
            'address'=>trim(explode(',',$row['woningAdres']??'')[0]),'emails'=>[],'tokenHash'=>$row['tokenHash']];
        foreach ([$row['contactEmail'],$contacts[$row['mauticContactId']]??null] as $addr) {
            if ($addr && !in_array($addr,$items[$id]['emails'],true)) $items[$id]['emails'][]=$addr;
        }
    }
    return $items;
}

try {
    if (count($argv)>2 || !in_array($argv[1]??'', ['', '--check-closed','--publish'],true)) exit(2);
    $closed=($argv[1]??'')==='--check-closed';
    $publish=($argv[1]??'')==='--publish';
    $cfg=parse_ini_file(HOME_DIR.'/stacks/devree-platform/.env',false,INI_SCANNER_RAW);
    $url=parse_url($cfg['DATABASE_URL']);
    $db=new PDO('mysql:host='.$url['host'].';port='.($url['port']??3306).';dbname='.ltrim($url['path'],'/').';charset=utf8mb4',
        rawurldecode($url['user']),rawurldecode($url['pass']),OPTIONS);
    unset($cfg,$url);
    $db->exec('SET SESSION max_statement_time=8');
    $items=readOffers($db,$closed);
    $proc=proc_open(['/usr/bin/python3','-IB',__DIR__.'/proposal_mail_watch.py'],
        [['pipe','r'],['pipe','w'],['file','/dev/null','a']],$pipes,null,['PATH'=>'/usr/bin:/bin','LANG'=>'C.UTF-8']);
    $input=json_encode(['items'=>array_values($items)],JSON_THROW_ON_ERROR);
    if (strlen($input)>524288 || fwrite($pipes[0],$input)!==strlen($input)) throw new RuntimeException();
    fclose($pipes[0]);
    $result=stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    if (proc_close($proc)!==0) throw new RuntimeException();
    $signals=json_decode($result,true,16,JSON_THROW_ON_ERROR)['signals'];
    if (!is_array($signals) || count($signals)>count($items)) throw new RuntimeException();
    $clean=[];
    foreach ($signals as $hit) {
        $id=$hit['proposalId'];
        $at=new DateTimeImmutable($hit['receivedAt']);
        if (!isset($items[$id]) || !in_array($hit['kind'],['other_broker','verify_sender'],true)
          || $at<=new DateTimeImmutable($items[$id]['createdAt']) || $at>new DateTimeImmutable()) throw new RuntimeException();
        $clean[]=['proposalId'=>$id,'receivedAt'=>$at->format('Y-m-d\TH:i:s.v\Z'),'kind'=>$hit['kind']];
    }
    if ($publish) {
        // Replace a single derived snapshot. Nothing from the message itself is stored.
        if ($items!==readOffers($db,false)) throw new RuntimeException();
        $snapshot=json_encode(['checkedAt'=>gmdate('Y-m-d\TH:i:s\Z'),'checkedIds'=>array_keys($items),'signals'=>$clean],JSON_THROW_ON_ERROR);
        $st=$db->prepare("INSERT INTO app_settings (id, \x60key\x60, value, updatedAt) VALUES(UUID(),'proposal_mail_watch_v1',?,UTC_TIMESTAMP(3))
             ON DUPLICATE KEY UPDATE value=VALUES(value),updatedAt=UTC_TIMESTAMP(3)");
        $st->execute([$snapshot]);
    }
    echo json_encode(['checked'=>count($items),'signals'=>count($clean),'kinds'=>array_count_values(array_column($clean,'kind')),
        'published'=>$publish],JSON_THROW_ON_ERROR).PHP_EOL;
} catch(Throwable $e) {
    fwrite(STDERR,"Mailcontrole mislukt bij regel ".$e->getLine().". Geen volledige uitlezing bevestigd.\n");
    exit(1);
}
