<?php
declare(strict_types=1);

namespace MauticPlugin\MauticDeVreeCallsBundle\Controller;

use Doctrine\DBAL\Connection;
use Mautic\CoreBundle\Helper\IpLookupHelper;
use Mautic\PointBundle\Controller\Api\PointApiController;
use MauticPlugin\MauticDeVreeCallsBundle\CallTransaction;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

final class CallPointsController extends PointApiController
{
    public function applyAction(Request $request, IpLookupHelper $ipLookupHelper, CallTransaction $transaction, string $callId, int $leadId, int $delta): Response
    {
        if (!in_array($delta, [1, 2, 5], true)) {
            return new JsonResponse(['error' => 'Onbekende hoeveelheid gesprekspunten'], 400);
        }
        return $transaction->run($callId, $leadId, function (Connection $db) use ($callId, $leadId, $delta, $ipLookupHelper, $request): Response {
            $lead = $this->checkLeadAccess($leadId, 'edit');
            if ($lead instanceof Response) {
                return $lead;
            }
            $marker = 'Voys Call ID: '.$callId;
            $entries = $db->fetchAllAssociative('SELECT lead_id, delta FROM '.MAUTIC_TABLE_PREFIX."lead_points_change_log WHERE type = 'API' AND action_name = ?", [$marker]);
            if ($entries) {
                if (1 !== count($entries) || (int) $entries[0]['lead_id'] !== $leadId || (int) $entries[0]['delta'] !== $delta) {
                    return new JsonResponse(['error' => 'Bestaande puntboeking wijkt af'], 409);
                }
                return new JsonResponse(['success' => 1, 'existing' => true]);
            }
            $request->request->set('eventName', 'Telefoongesprek');
            $request->request->set('actionName', $marker);
            return parent::adjustPointsAction($request, $ipLookupHelper, $leadId, 'plus', $delta);
        });
    }
}
