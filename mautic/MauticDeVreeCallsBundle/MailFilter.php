<?php
declare(strict_types=1);

namespace MauticPlugin\MauticDeVreeCallsBundle;

use Doctrine\DBAL\Connection;
use Mautic\CoreBundle\Entity\IpAddress;
use Mautic\EmailBundle\Entity\Stat;
use Mautic\EmailBundle\Helper\BotRatioHelper;
use Mautic\LeadBundle\Helper\ContactTrackingPreferenceHelper;
use Symfony\Component\HttpFoundation\RequestStack;

/** Called by the Mautic email and page models before dispatching open/click events.
 * Keep the original detector, opt-outs, link resolution and native sender intact.
 */
final class MailFilter extends BotRatioHelper
{
    private const PROOF = '/home/DeVreeMakelaardij/web/connect.devreemakelaardij.nl/private/mail-bcc/';

    public function __construct(
        private readonly BotRatioHelper $native,
        private readonly RequestStack $requests,
        private readonly Connection $db,
        private readonly ContactTrackingPreferenceHelper $privacy,
    ) {}

    public static function reason(string $agent, int $seconds, bool $hasCopy, bool $clean, bool $native): string
    {
        if ($native) return 'native';
        if ($hasCopy && !$clean) return 'copy';
        if ($seconds <= 120) return 'early';
        if (preg_match('~bot|preview|spider|crawler|scan|prefetch|proxy|mailprivacy|outlook-ios|barracuda|proofpoint|mimecast|safelinks|headless|curl/|wget/|python-requests~i', $agent)) return 'automatic';
        if (!str_starts_with($agent, 'Mozilla/5.0 (') || strlen($agent) > 1024) return 'unknown';
        return 'pass';
    }

    public function isHitByBot(Stat $emailStat, \DateTimeInterface $emailHitDateTime, IpAddress $ipAddress, string $userAgent): bool
    {
        $blocked = $this->native->isHitByBot($emailStat, $emailHitDateTime, $ipAddress, $userAgent);
        $request = $this->requests->getCurrentRequest();
        if (!$request) return $blocked;
        $route = $request->attributes->get('_route');
        $kind = match ($route) {
            'mautic_email_tracker', 'mautic_email_webview' => 'open',
            'mautic_url_redirect', 'mautic_page_redirect' => 'click',
            default => null,
        };
        if (null === $kind) return $blocked;
        $id = (int) $emailStat->getId();
        $sent = $emailStat->getDateSent();
        if (!$id || !$sent || $emailStat->isFailed() || !$request->isMethod('GET')) return true;
        // A single redirect can re-enter hitEmail via PageSubscriber. Do not
        // turn this same click into an additional opening, point or campaign.
        $key = '_devree_mail_checked_'.$id;
        if ($request->attributes->has($key)) return true;
        $request->attributes->set($key, true);
        try {
            $lead = $emailStat->getLead();
            if (!$lead || !$lead->getId() || !$this->privacy->allowsActivityTracking($lead)) return true;
            if ('1' === trim((string)$request->headers->get('DNT')) ||
                '1' === trim((string)$request->headers->get('Sec-GPC')) ||
                $request->cookies->get('Blocked-Tracking')) return true;
            $email = $emailStat->getEmail();
            $bcc = strtolower(trim((string)$email?->getBccAddress()));
            $token = (string) $emailStat->getTrackingHash();
            $proof = self::PROOF.hash('sha256', $token);
            // After a template edit an empty BCC field cannot prove it was empty at send time.
            // 2026-12-29 21:50:33 UTC was the first working pixel + internal scrubber.
            $needsProof = !$email || '' !== $bcc || $email->getDateModified()?->getTimestamp() > $sent->getTimestamp()
                || $sent->getTimestamp() < 1798581033;
            $clean = in_array($bcc, ['', 'info@devreemakelaardij.nl'], true) && '' !== $token &&
                is_file($proof.'.info') && is_file($proof.'.track');
            $time = $emailHitDateTime->getTimestamp();
            $reason = self::reason($userAgent, $time - $sent->getTimestamp(), $needsProof, $clean, $blocked);
            $link = null;
            if ('click' === $kind) {
                $redirect = (string)$request->attributes->get('redirectId');
                $link = hash('sha256', $redirect);
                if ('pass' === $reason) {
                    if (!$email || !$this->db->fetchOne(
                        "SELECT 1 FROM page_redirects r JOIN channel_url_trackables t ON r.id=t.redirect_id WHERE t.channel='email' AND t.channel_id=? AND r.redirect_id=? LIMIT 1",
                        [$email->getId(), $redirect]
                    )) {
                        $reason = 'unlinked';
                    } elseif ($this->db->fetchOne(
                        "SELECT 1 FROM dv_mail_checks WHERE stat_id=? AND kind='click' AND link_key<>? AND happened BETWEEN ? AND ? LIMIT 1",
                        [$id, $link, gmdate('Y-m-d H:i:s', $time-10), gmdate('Y-m-d H:i:s', $time+10)]
                    )) {
                        $reason = 'sweep';
                    }
                }
            }
            // No content, addresses, IPs, browser strings or tracking tokens.
            $this->db->insert('dv_mail_checks', [
                'stat_id'=>$id, 'happened'=>gmdate('Y-m-d H:i:s',$time),
                'kind'=>$kind, 'reason'=>$reason, 'link_key'=>$link,
            ]);
            return 'pass' !== $reason;
        } catch (\Throwable) {
            // A measurement failure must never break the GIF or destination.
            error_log('Mautic mailcontrole niet beschikbaar. Signaal overgeslagen.');
            return true;
        }
    }
}
