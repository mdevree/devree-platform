<?php
declare(strict_types=1);

namespace MauticPlugin\MauticDeVreeCallsBundle;

use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Response;

final class CallTransaction
{
    public function __construct(private Connection $db)
    {
    }

    public function run(string $callId, int $contactId, callable $work): Response
    {
        if (!preg_match('/^[A-Za-z0-9._:-]{1,150}$/D', $callId) || $contactId <= 0) {
            return new JsonResponse(['error' => 'Ongeldige gespreks- of klantreferentie'], 400);
        }

        $key = 'voys:'.substr(hash('sha256', $callId), 0, 58);
        if (1 !== (int) $this->db->fetchOne('SELECT GET_LOCK(?, 8)', [$key])) {
            return new JsonResponse(['error' => 'Gesprek wordt al verwerkt'], 503);
        }
        try {
            $this->db->beginTransaction();
            try {
                // A contact can receive points for two different calls at the same time.
                $this->db->fetchOne('SELECT id FROM '.MAUTIC_TABLE_PREFIX.'leads WHERE id = ? FOR UPDATE', [$contactId]);
                $response = $work($this->db);
                if ($response->isSuccessful()) {
                    $this->db->commit();
                } else {
                    $this->db->rollBack();
                }
                return $response;
            } catch (\Throwable $error) {
                if ($this->db->isTransactionActive()) {
                    $this->db->rollBack();
                }
                throw $error;
            }
        } finally {
            $this->db->fetchOne('SELECT RELEASE_LOCK(?)', [$key]);
        }
    }

    public static function noteText(string $text): string
    {
        return trim(str_replace("\r\n", "\n", html_entity_decode(strip_tags(preg_replace('~<br\s*/?>~i', "\n", $text)), ENT_QUOTES | ENT_HTML5, 'UTF-8')));
    }

    public static function hasCallId(string $text, string $callId): bool
    {
        preg_match_all('/\bCall ID:\h*([^\s<>]+)/i', self::noteText($text), $matches);
        return [$callId] === $matches[1];
    }
}
