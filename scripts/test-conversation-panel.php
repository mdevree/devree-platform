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
    public bool $broken=false;
    public function __construct(){}
    public function fetchAllAssociative(string $query,array $params=[],array $types=[]):array {
        ++$this->calls;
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
$db->broken=true;
ensure(str_contains(show(),'tijdelijk niet beschikbaar'));
echo "Geslaagd. Rechten, tijdzone, controlepunt, tekst en uitval.\n";
