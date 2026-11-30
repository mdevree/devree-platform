<?php
declare(strict_types=1);

namespace MauticPlugin\MauticDeVreeCallsBundle\Controller;

use Doctrine\DBAL\Connection;
use Mautic\LeadBundle\Controller\Api\NoteApiController;
use MauticPlugin\MauticDeVreeCallsBundle\CallTransaction;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

final class CallNoteController extends NoteApiController
{
    public function saveAction(Request $request, CallTransaction $transaction, string $callId): Response
    {
        $parameters = $request->request->all();
        $contactId = (int) ($parameters['lead'] ?? 0);
        $text = $parameters['text'] ?? null;
        if (array_diff(array_keys($parameters), ['lead', 'text', 'type']) || !is_string($text) || 'general' !== ($parameters['type'] ?? null) || !CallTransaction::hasCallId($text, $callId)) {
            return new JsonResponse(['error' => 'Notitie en gespreks-ID komen niet overeen'], 400);
        }

        $stamp = $request->headers->get('X-Voys-Event-At');
        if (!$stamp || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/D', $stamp)) {
            return new JsonResponse(['error' => 'Tijdstip van de eindmelding ontbreekt'], 400);
        }
        try {
            $eventTime = new \DateTime($stamp);
            $eventTime->setTimezone(new \DateTimeZone('UTC'));
        } catch (\Exception) {
            return new JsonResponse(['error' => 'Ongeldig tijdstip van de eindmelding'], 400);
        }

        return $transaction->run($callId, $contactId, function (Connection $db) use ($request, $parameters, $contactId, $text, $callId, $eventTime): Response {
            if (!$this->checkEntityAccess($this->getNewEntity($parameters), 'create')) {
                return $this->accessDenied();
            }
            $lead = $this->checkLeadAccess($contactId, 'new');
            if ($lead instanceof Response) {
                return $lead;
            }
            $found = null;
            foreach ($db->iterateAssociative('SELECT id, lead_id, text FROM '.MAUTIC_TABLE_PREFIX.'lead_notes WHERE LOCATE(?, text) > 0', [$callId]) as $note) {
                if (!CallTransaction::hasCallId($note['text'], $callId)) {
                    continue;
                }
                if (null !== $found || $contactId !== (int) $note['lead_id'] || CallTransaction::noteText($note['text']) !== CallTransaction::noteText($text)) {
                    return new JsonResponse(['error' => 'Bestaande gespreksnotitie wijkt af'], 409);
                }
                $found = (int) $note['id'];
            }
            if (null !== $found) {
                return new JsonResponse(['note' => ['id' => $found], 'existing' => true]);
            }
            $response = parent::newEntityAction($request);
            if ($response->isSuccessful() && (!$lead->getLastActive() || $lead->getLastActive() < $eventTime)) {
                $lead->setLastActive($eventTime);
                $this->getModel('lead')->saveEntity($lead, false);
            }
            return $response;
        });
    }
}
