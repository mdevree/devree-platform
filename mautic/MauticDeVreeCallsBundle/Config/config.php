<?php
declare(strict_types=1);

use MauticPlugin\MauticDeVreeCallsBundle\Controller\CallNoteController;
use MauticPlugin\MauticDeVreeCallsBundle\Controller\CallPointsController;

return [
    'name' => 'De Vree Voys gespreksregistratie',
    'description' => 'Verwerk een gespreksnotitie en puntentoekenning eenmaal per Voys-gesprek.',
    'author' => 'De Vree Makelaardij',
    'version' => '1.0.0',
    'routes' => ['api' => [
        'mautic_api_devree_call_note' => [
            'path' => '/devree/calls/{callId}/note',
            'method' => 'POST',
            'requirements' => ['callId' => '[A-Za-z0-9._:-]{1,150}'],
            'controller' => CallNoteController::class.'::saveAction',
        ],
        'mautic_api_devree_call_points' => [
            'path' => '/devree/calls/{callId}/contacts/{leadId}/points/{delta}',
            'method' => 'POST',
            'requirements' => ['callId' => '[A-Za-z0-9._:-]{1,150}'],
            'controller' => CallPointsController::class.'::applyAction',
        ],
    ]],
];
