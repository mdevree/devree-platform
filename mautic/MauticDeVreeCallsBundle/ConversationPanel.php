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
            '<h4>Laatste dertig dagen</h4>'.$body.
            '<p class="text-muted">Maximaal vijf beoordeelde telefoongesprekken, de laatste ontvangen WhatsApp en de laatste e-mailregistratie. Controleer actuele afspraken in het dossier.</p></div>');
    }
}
