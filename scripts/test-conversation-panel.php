<?php
declare(strict_types=1);
// Run with PHP 8.3 from Mautic's project root. Uses a stub connection and fictitious data.
use Doctrine\DBAL\Connection;
use Mautic\CoreBundle\Event\CustomContentEvent;
use Mautic\CoreBundle\Security\Permissions\CorePermissions;
use Mautic\LeadBundle\Entity\Lead;
use MauticPlugin\MauticDeVreeCallsBundle\ConversationPanel;
require 'vendor/autoload.php';
require getenv('DV_PANEL') ?: 'docroot/plugins/MauticDeVreeCallsBundle/ConversationPanel.php';
function ensure(bool $ok):void { if (!$ok) throw new Exception('controle mislukt'); }
$db=new class extends Connection {
    public array $rows=[];
    public int $calls=0;
    public array $progress=[];
    public array $cards=[];
    public bool $broken=false;
    public function __construct(){}
    public function fetchAllAssociative(string $query,array $params=[],array $types=[]):array {
        ++$this->calls;
        if (str_contains($query,'dv_live_cards')) {ensure($params===[98]);return $this->cards;}
        if (str_contains($query,'dv_search_summary')) {ensure($params===[98]);return $this->progress;}
        ensure($params===[98,98,98]);
        if ($this->broken) throw new Exception('fout in bron');
        return $this->rows;
    }
};
$perm=new class extends CorePermissions {
    public bool $admin=false;
    public function __construct(){}
    public function isAdmin(){return $this->admin;}
};
$lead=new class extends Lead {
    public bool $anon=false;
    public function __construct(){}
    public function getId():int{return 98;}
    public function isAnonymous():bool{return $this->anon;}
};
$panel=new ConversationPanel($db,$perm);
function show(string $slot='tabs.content',string $template='@MauticLead/Lead/lead.html.twig'):string {
    global $lead,$panel;
    $e=new CustomContentEvent($template,$slot,['lead'=>$lead]);
    $panel->inject($e);
    return implode('',$e->getContent());
}
ensure(show()==='' && show('tabs')==='');
$perm->admin=true;
ensure(show('tabs.content','other')==='');
$lead->anon=true;
ensure(show()==='');
$lead->anon=false;
ensure(str_contains(show('tabs'),'#dv-contacten') && $db->calls===0);
ensure(str_contains(show(),'Geen contactmomenten'));
$db->rows=[['topic'=>'Bieding','needs_check'=>1,'happened'=>'2026-12-24 23:30:00'],['topic'=>'<tag>','needs_check'=>0,'happened'=>'2026-12-24 12:00:00']];
$body=show();
ensure(str_contains($body,'25-12-2026 00:30') && str_contains($body,'destijds') && !str_contains($body,'<tag>'));
$db->progress=[['stage'=>'waiting','happened'=>'2026-12-24 23:30:00','relaxed'=>1,'same_area'=>1,'linked_project'=>0,'similar'=>1,'priority_promise'=>1]];
ensure(str_contains(show(),'zonder haast in dezelfde omgeving')&&str_contains(show(),'bij welke woning'));
$db->progress[0]['linked_project']=1;
ensure(str_contains(show(),'bij welke woning'));
$db->progress[0]['stage']='active_review';
ensure(str_contains(show(),'meest recente woonwensen'));
$db->progress[0]['stage']='registered';
$db->progress[0]['checked_at']='2026-12-25 01:00:00';
ensure(str_contains(show(),'Actieve inschrijving')&&!str_contains(show(),'nog niet bevestigd'));
$db->progress[0]['stage']='restriction';
ensure(!str_contains(show(),'vergelijkbaar aanbod')&&str_contains(show(),'contactbeperkingen'));
$today=new DateTimeImmutable('today',new DateTimeZone('Europe/Amsterdam'));
$card=['happened'=>gmdate('Y-m-d H:i:s',time()-7200),'gist'=>'<tag>','occasion'=>'Buurtborrel','event_day'=>$today->format('Y-m-d'),'ask_now'=>1,'expires'=>gmdate('Y-m-d H:i:s',time()+86400)];
$db->cards=[$card];
ensure(!str_contains(show(),'Buurtborrel') && !str_contains(show(),'Vraag eventueel') && !str_contains(show(),'<tag>'));
$db->cards[0]['event_day']=$today->modify('-1 day')->format('Y-m-d');
ensure(str_contains(show(),'Gesprekstip t/m'));
$db->cards[0]['event_day']=$today->modify('-15 days')->format('Y-m-d');
ensure(!str_contains(show(),'Buurtborrel'));
$db->cards[0]['expires']=gmdate('Y-m-d H:i:s',time()-1);
ensure(!str_contains(show(),'Persoonlijke aandachtspunten'));
$db->cards=[$card,$card];
ensure(!str_contains(show(),'Persoonlijke aandachtspunten'));
$db->broken=true;
ensure(str_contains(show(),'tijdelijk niet beschikbaar'));
echo "Geslaagd. Rechten, tijdzone, controlepunt, tekst en uitval.\n";
