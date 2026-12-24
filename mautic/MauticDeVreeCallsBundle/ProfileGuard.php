<?php
declare(strict_types=1);
namespace MauticPlugin\MauticDeVreeCallsBundle;

use Doctrine\DBAL\Connection;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpFoundation\{JsonResponse,Request,Response};
use Symfony\Component\HttpKernel\Event\ControllerArgumentsEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/** Keep Mautic authorization, validation and audit. Only wrap the known single-contact writers. */
final class ProfileGuard implements EventSubscriberInterface
{
    private const AI = 'ai_profiel_data';
    private const SEARCH = 'zoeker_data';
    private const BASE = [self::AI => 'X-DV-Base-AI', self::SEARCH => 'X-DV-Base-Search'];
    private const WA = ['zoekvoorkeuren_uit_gesprekken', 'actuele_woonvoorkeuren'];
    private const FLAGS = ['ai_current_situation','ai_budget_indication',
        'ai_timeline','ai_family_status','ai_lifestyle_preference','ai__housing_motivation'];
    private const JSON = JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION;

    public function __construct(private Connection $db) {}

    public static function getSubscribedEvents(): array
    {
        return [KernelEvents::CONTROLLER_ARGUMENTS => ['wrap', -100]];
    }

    private static function decode(?string $value): \stdClass
    {
        $obj = json_decode(trim((string)$value) === '' ? '{}' : $value, false, 64, JSON_THROW_ON_ERROR);
        if (!$obj instanceof \stdClass) throw new \UnexpectedValueException();
        return $obj;
    }

    private static function sorted(mixed $v): mixed
    {
        if ($v instanceof \stdClass) {
            $values=(array)$v;
            ksort($values);
            return (object)array_map(self::sorted(...),$values);
        }
        return is_array($v) ? array_map(self::sorted(...),$v) : $v;
    }

    // Only fill missing information. Mail has no authority over the WhatsApp mirror.
    private static function add(\stdClass $old, \stdClass $proposed): void
    {
        foreach ($proposed as $k => $v) {
            if (in_array($k, ['__proto__','constructor','prototype'], true) || $v === null || $v === '') continue;
            if (!isset($old->$k) || $old->$k === '') {
                $old->$k = $v;
            } elseif ($old->$k instanceof \stdClass && $v instanceof \stdClass) {
                self::add($old->$k, $v);
            } elseif (is_array($old->$k) && is_array($v)) {
                // A shortened or rephrased list must never replace prior items.
                $known=[];
                foreach ($old->$k as $item) $known[json_encode(self::sorted($item),self::JSON)]=true;
                foreach ($v as $item) {
                    $key=json_encode(self::sorted($item),self::JSON);
                    if (!isset($known[$key])) {
                        $old->{$k}[]=$item;
                        $known[$key]=true;
                    }
                }
            }
        }
    }

    public static function mail(?string $current, string $next): string
    {
        $old=self::decode($current);
        $proposed=self::decode($next);
        if (trim((string)$current)!=='' && preg_match('/(?<![0-9])[0-9]{16,}/',(string)$current)) {
            // Avoid losing precision if a legacy record contains a large numeric ID.
            $safe=json_decode($current,false,64,JSON_THROW_ON_ERROR | JSON_BIGINT_AS_STRING);
            if ($old!=$safe || json_encode($old,self::JSON)!==json_encode($safe,self::JSON)) throw new \UnexpectedValueException();
        }
        foreach (self::WA as $field) unset($proposed->$field);
        self::add($old,$proposed);
        return json_encode($old,self::JSON);
    }

    public function wrap(ControllerArgumentsEvent $event): void
    {
        $r=$event->getRequest();
        if (!$event->isMainRequest() || !$r->isMethod('PATCH') ||
            !preg_match('~^/api/contacts/([1-9][0-9]*)/edit/?$~D',$r->getPathInfo(),$m)) return;
        $params=$r->request->all();
        $mail=array_key_exists('task_ops',$params) && array_key_exists(self::AI,$params);
        if ($mail && (!is_scalar($params['contactId']??null) || (string)$params['contactId']!==$m[1])) {
            $event->setController(static fn()=>new JsonResponse(['error'=>'Afwijkende klantkoppeling'],409));
            return;
        }
        if (!$mail && !$r->headers->has('X-DV-Base-AI') && !$r->headers->has('X-DV-Base-Search')) return;
        $original=$event->getController();
        $event->setController(function (...$args) use ($original,$r,$m,$mail) {
            return $this->apply($r,(int)$m[1],$mail,fn()=>$original(...$args));
        });
    }

    public function apply(Request $r,int $id,bool $mail,callable $work): Response
    {
        $table=MAUTIC_TABLE_PREFIX.'leads';
        $sql='SELECT ai_profiel_data,zoeker_data,'.implode(',',self::FLAGS).' FROM '.$table.' WHERE id=? FOR UPDATE';
        $this->db->beginTransaction();
        $done=false;
        try {
            $before=$this->db->fetchAssociative($sql,[$id]);
            if (!$before) return new JsonResponse(['error'=>'Contact ontbreekt'],404);
            $params=$r->request->all();
            $expected=[];
            if ($mail) {
                try {
                    $new=self::mail($before[self::AI],$params[self::AI]);
                    if (strlen($new)>262144) throw new \UnexpectedValueException();
                    $r->request->set(self::AI,$new);
                    $expected[self::AI]=$new;
                } catch (\JsonException|\UnexpectedValueException|\TypeError) {
                    // Preserve contact logging and points even for unusable AI output.
                    $r->request->remove(self::AI);
                    error_log('DV profile: mailwijziging overgeslagen wegens ongeldig profiel');
                }
                $r->request->remove(self::SEARCH);
                // n8n uses a legacy alias with one underscore. Never treat an empty
                // extraction as a deletion or let the mail worker override an existing value.
                $r->request->remove('ai_housing_motivation');
                foreach(self::FLAGS as $field) {
                    if(isset($expected[self::AI]) && in_array($before[$field],[null,''],true) &&
                       isset($params[$field]) && is_string($params[$field]) && trim($params[$field])!=='') continue;
                    $r->request->remove($field);
                }
            } else {
                foreach(self::BASE as $field=>$header) {
                    if(!array_key_exists($field,$params)) continue;
                    if(!hash_equals(hash('sha256',trim((string)$before[$field])),(string)$r->headers->get($header)))
                        return new JsonResponse(['error'=>'Profielversie gewijzigd'],409);
                    try {
                        self::decode($params[$field]);
                        if (trim((string)$params[$field])==='') throw new \UnexpectedValueException();
                    } catch (\JsonException|\UnexpectedValueException|\TypeError) {
                        return new JsonResponse(['error'=>'Ongeldig profiel'],422);
                    }
                    $expected[$field]=$params[$field];
                }
            }
            $response=$work();
            if (!$response->isSuccessful()) return $response;
            $actual=$this->db->fetchAssociative($sql,[$id]);
            foreach (self::BASE as $field=>$_) {
                if(!$actual || $actual[$field]!==($expected[$field]??$before[$field]))
                    return new JsonResponse(['error'=>'Profielcontrole mislukt'],409);
            }
            $this->db->commit();
            $done=true;
            return $response;
        } finally {
            if (!$done && $this->db->isTransactionActive()) $this->db->rollBack();
        }
    }
}
