<?php
declare(strict_types=1);

use MauticPlugin\MauticDeVreeCallsBundle\CallTransaction;
use MauticPlugin\MauticDeVreeCallsBundle\MailFilter;
use Mautic\EmailBundle\Helper\BotRatioHelper;
use function Symfony\Component\DependencyInjection\Loader\Configurator\service;
use MauticPlugin\MauticDeVreeCallsBundle\Controller\CallNoteController;
use MauticPlugin\MauticDeVreeCallsBundle\Controller\CallPointsController;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;

return function (ContainerConfigurator $configurator): void {
    $services = $configurator->services()->defaults()->autowire()->autoconfigure();
    $services->set(\MauticPlugin\MauticDeVreeCallsBundle\ProfileGuard::class);
    $services->set(\MauticPlugin\MauticDeVreeCallsBundle\ConversationPanel::class);
    $services->set(MailFilter::class)->decorate(BotRatioHelper::class)
        ->arg('$native', service('.inner'));
    $services->set(CallTransaction::class);
    $services->set(CallNoteController::class)->public()->tag('controller.service_arguments');
    $services->set(CallPointsController::class)->public()->tag('controller.service_arguments');
};
