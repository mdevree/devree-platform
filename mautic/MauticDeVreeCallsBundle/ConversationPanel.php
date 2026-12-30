<?php
declare(strict_types=1);

namespace MauticPlugin\MauticDeVreeCallsBundle;

use Doctrine\DBAL\Connection;
use Mautic\CoreBundle\CoreEvents;
use Mautic\CoreBundle\Event\CustomContentEvent;
use Mautic\CoreBundle\Security\Permissions\CorePermissions;
use Mautic\LeadBundle\Entity\Lead;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/** Read-only supplement to the contact. No writes, campaign changes or additional AI calls. */
final class ConversationPanel implements EventSubscriberInterface
{
    private const VIEW = '@MauticLead/Lead/lead.html.twig';
    private const SQL = <<<'SQL'
SET STATEMENT max_statement_time=0.8 FOR
SELECT happened,topic,needs_check FROM DeVreeMakelaardij_platform.dv_reviewed_calls WHERE contact_id=?
UNION ALL SELECT happened,'WhatsApp ontvangen',0 FROM DeVreeMakelaardij_platform.dv_profile_wa WHERE contact_id=?
UNION ALL SELECT happened,'E-mail geregistreerd',0 FROM DeVreeMakelaardij_platform.dv_profile_mail WHERE contact_id=?
ORDER BY happened DESC LIMIT 32
SQL;

    public function __construct(private Connection $db, private CorePermissions $permissions) {}

    public static function getSubscribedEvents(): array
    {
        return [CoreEvents::VIEW_INJECT_CUSTOM_CONTENT => ['inject', 0]];
    }

    private function mailSummary(int $id): string
    {
        try {
            $r=$this->db->fetchAssociative(
                'SET STATEMENT max_statement_time=0.9 FOR SELECT * FROM dv_mail_followup WHERE contact_id=?',
                [$id]
            );
            if (!$r) return '';
            return '<h4>E-mail · afgelopen 90 dagen</h4><p>Verzonden zonder gemelde fout <strong>'.(int)$r['sent'].
                '</strong> · mogelijke opening <strong>'.(int)$r['possible_open'].
                '</strong> · mogelijke klik <strong>'.(int)$r['possible_click'].
                '</strong> · alleen onzeker signaal <strong>'.(int)$r['uncertain'].
                '</strong></p><p class="text-muted">Per e-mail gedurende 14 dagen. Oude metingen en vermoedelijke automatisering tellen niet mee als interesse. '.
                'Een opening of klik geldt niet als persoonlijk contact.</p>';
        } catch (\Throwable) {
            return '<p class="text-muted">E-mailmeting tijdelijk niet beschikbaar.</p>';
        }
    }

    /** Display fixed labels only. The view drops stale and revoked evidence at read time. */
    private function searchProgress(int $id): string
    {
        try {
            $rows=$this->db->fetchAllAssociative(<<<'SQL'
SET STATEMENT max_statement_time=0.9 FOR
SELECT happened,stage,received_via,latest,checked_at,relaxed,same_area,priority_promise,similar,linked_project
FROM DeVreeMakelaardij_platform.dv_search_summary WHERE contact_id=? ORDER BY happened DESC LIMIT 2
SQL, [$id]);
            if (!$rows || (isset($rows[1]) && $rows[0]['happened']===$rows[1]['happened'])) return '';
            $r=$rows[0];
            $date=static fn(string $at):string=>(new \DateTimeImmutable($at,new \DateTimeZone('UTC')))
                ->setTimezone(new \DateTimeZone('Europe/Amsterdam'))->format('d-m-Y');
            $caption=match ($r['stage']) {
                'waiting'=>'Afgesproken dat de klant woonwensen stuurt. Ontvangst nog niet bevestigd. Kantoor verzorgt daarna de inschrijving.',
                'verify_reply'=>'Nieuw bericht op '.$date($r['latest']).'. Controleer eerst of de woonwensen binnen zijn.',
                'received'=>'Woonwensen ontvangen via '.($r['received_via']==='mail'?'e-mail':'WhatsApp').' op '.$date($r['latest']).'. Kantoor controleert de inschrijving.',
                'verify_registration'=>'Controleer de bestaande zoekopdracht en klantkoppeling in Realworks.',
                'active_review'=>'Al actief in Realworks. Controleer of de meest recente woonwensen in de bestaande zoekopdracht staan.',
                'registered'=>'Actieve inschrijving in Realworks bevestigd bij de synchronisatie van '.$date($r['checked_at']).'.',
                'restriction'=>'Controleer de contactbeperkingen en de laatste instructie van de klant.',
                'recheck'=>'Later gesprek gevonden. Controleer de afspraak vóór verdere opvolging.',
                default=>'',
            };
            if ($caption==='') return '';
            $lines=[$caption];
            if (!in_array($r['stage'],['recheck','restriction','verify_reply'],true)) {
                if ($r['relaxed'] || $r['same_area']) {
                    $lines[]='De klant zocht toen'.($r['relaxed']?' zonder haast':'').($r['same_area']?' in dezelfde omgeving':'').'.';
                }
                if ($r['priority_promise']) {
                    $lines[]='Als eerste informeren als de verkoop niet doorgaat. Controleer eerst bij welke woning dit is toegezegd.';
                }
                if ($r['similar']) $lines[]='Contact toegezegd bij vergelijkbaar aanbod.';
            }
            return '<h4>Zoekafspraak · '.$date($r['happened']).'</h4><p>'.implode('</p><p>',$lines).'</p>';
        } catch (\Throwable) {
            return '<p>Zoekafspraak tijdelijk niet beschikbaar.</p>';
        }
    }

    private function attention(int $id): string
    {
        try {
            $rows=$this->db->fetchAllAssociative(<<<'SQL'
SET STATEMENT max_statement_time=0.6 FOR
SELECT happened,gist,occasion,event_day,ask_now,expires
FROM DeVreeMakelaardij_platform.dv_live_cards WHERE contact_id=? LIMIT 2
SQL, [$id]);
            if (count($rows)!==1) return '';
            $r=$rows[0];
            $zone=new \DateTimeZone('Europe/Amsterdam');
            $local=static fn(string $at)=>(new \DateTimeImmutable($at,new \DateTimeZone('UTC')))->setTimezone($zone);
            $escape=static fn(string $s)=>htmlspecialchars($s,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');
            $end=$local($r['expires']);
            $now=new \DateTimeImmutable('now',$zone);
            if ($end<=$now || $local($r['happened'])>$now) return '';
            $out='<h4>Persoonlijke aandachtspunten</h4><p class="text-muted">Telefoongesprek van '.
                $local($r['happened'])->format('d-m-Y').' · Codex</p><p>'.$escape($r['gist']).'</p>';
            if ($r['event_day'] && $r['occasion']) {
                $event=new \DateTimeImmutable($r['event_day'],$zone);
                $label=$event->format('d-m-Y').' · '.$escape($r['occasion']);
                if ($now>=$event->modify('+1 day') && (int)$r['ask_now']===1 && $now<$event->modify('+15 days')) {
                    $out.='<p><strong>Gesprekstip t/m '.$end->modify('-1 second')->format('d-m-Y').'</strong><br>'.
                        $label.'. Vraag eventueel hoe het is gegaan.</p>';
                }
            }
            return $out;
        } catch (\Throwable) {
            return '';
        }
    }

    public function inject(CustomContentEvent $event): void
    {
        $tab=$event->checkContext(self::VIEW,'tabs');
        if (!$tab && !$event->checkContext(self::VIEW,'tabs.content')) return;
        $lead=$event->getVars()['lead'] ?? null;
        if (!$lead instanceof Lead || !$this->permissions->isAdmin() || $lead->isAnonymous()) return;
        $id=$lead->getId();
        if ($id<1) return;
        if ($tab) {
            $event->addContent('<li><a href="#dv-contacten" role="tab" data-bs-toggle="tab" class="nav-link">Laatste contact</a></li>');
            return;
        }
        try {
            $rows=$this->db->fetchAllAssociative(self::SQL,[$id,$id,$id]);
            $lines=[];
            $calls=0;
            foreach ($rows as $row) {
                $time=(new \DateTimeImmutable($row['happened'], new \DateTimeZone('UTC')))
                    ->setTimezone(new \DateTimeZone('Europe/Amsterdam'))->format('d-m-Y H:i');
                $label=$row['topic'];
                if (!in_array($label,['WhatsApp ontvangen','E-mail geregistreerd'],true)) {
                    if (++$calls>5) continue;
                    $label='Telefoon · '.$label.((int)$row['needs_check']===1?' · destijds nog te controleren':'');
                }
                $lines[]='<li class="mb-8"><strong>'.$time.'</strong> &nbsp; '.htmlspecialchars($label,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8').'</li>';
            }
            $body=$lines ? '<ul class="list-unstyled">'.implode('',$lines).'</ul>' :
                '<p>Geen contactmomenten voor dit overzicht in de afgelopen dertig dagen.</p>';
        } catch (\Throwable) {
            $body='<p>Contactoverzicht tijdelijk niet beschikbaar.</p>';
        }
        $event->addContent('<div class="tab-pane fade" id="dv-contacten" role="tabpanel">'.
            $this->attention($id).$this->searchProgress($id).$this->mailSummary($id).'<h4>Laatste dertig dagen</h4>'.$body.
            '<p class="text-muted">Maximaal vijf beoordeelde telefoongesprekken, de laatste ontvangen WhatsApp en de laatste e-mailregistratie. Controleer actuele afspraken in het dossier.</p></div>');
    }
}
