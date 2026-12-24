<?php
declare(strict_types=1);
// Run with production-compatible vendor libraries, only a session-local fixture table.
use Doctrine\DBAL\DriverManager;
use Symfony\Component\HttpFoundation\{Request,JsonResponse,Response};
use Symfony\Component\HttpKernel\Event\ControllerArgumentsEvent;
use Symfony\Component\HttpKernel\HttpKernelInterface;
use MauticPlugin\MauticDeVreeCallsBundle\ProfileGuard;
require $argv[1].'/vendor/autoload.php';
require $argv[2];
define('MAUTIC_TABLE_PREFIX','dv_test_24_');
$db=DriverManager::getConnection(['driver'=>'pdo_mysql','unix_socket'=>'/run/mysqld/mysqld.sock','user'=>'root','dbname'=>'information_schema']);
$db->executeStatement('USE DeVreeMakelaardij_platform');
$db->executeStatement('CREATE TEMPORARY TABLE dv_test_24_leads (id int primary key, ai_profiel_data longtext, zoeker_data longtext, ai_current_situation text, ai_budget_indication text, ai_timeline text, ai_family_status text, ai_lifestyle_preference text, ai__housing_motivation text) ENGINE=InnoDB');
$guard=new ProfileGuard($db);
$old='{"situatie":{"tijdlijn":"later"},"eigen":false,"actuele_woonvoorkeuren":[1,2,3],"beloftes":[{"actie":"mail"}]}';
$db->insert('dv_test_24_leads',['id'=>1,'ai_profiel_data'=>$old,'zoeker_data'=>'{"own":true}']);
$read=fn()=>$db->fetchOne('SELECT ai_profiel_data FROM dv_test_24_leads WHERE id=1');
$kernel=new class implements HttpKernelInterface {
 public function handle(Request $request,int $type=1,bool $catch=true): Response { throw new Exception(); }
};
$run=function (array $input,?string $base=null,string $mode='ok')use($kernel,$db,$guard){
 $r=Request::create('/api/contacts/1/edit','PATCH',$input);
 if($base!==null)$r->headers->set('X-DV-Base-AI',hash('sha256',$base));
 $fn=function(Request $req,int $id)use($db,$mode){
   if($req->request->has('ai_profiel_data'))$db->update('dv_test_24_leads',['ai_profiel_data'=>$mode==='truncated'?'{}':$req->request->get('ai_profiel_data')],['id'=>$id]);
   if($mode==='exception')throw new RuntimeException('fixture');
   return new JsonResponse([], $mode==='reject'?403:200);
 };
 $e=new ControllerArgumentsEvent($kernel,$fn,[$r,1],$r,1);
 $guard->wrap($e);
 return $e->getController()(...$e->getArguments())->getStatusCode();
};
function check(bool $ok):void{if(!$ok)throw new RuntimeException('Test mislukt');}
$mail=['ai_profiel_data'=>'{"situatie":{"tijdlijn":null,"extra":1},"actuele_woonvoorkeuren":[],"beloftes":[{"actie":"mail"},{"actie":"bel"}]}','task_ops'=>[],'contactId'=>1,'last_active'=>'2026-12-24'];
check($run(array_replace($mail,['contactId'=>2]))===409&&$read()===$old);
check($run($mail)===200);
$after=$read();
$parsed=json_decode($after,true);
check($parsed['actuele_woonvoorkeuren']===[1,2,3]&&count($parsed['beloftes'])===2&&$parsed['eigen']===false&&$parsed['situatie']===['tijdlijn'=>'later','extra'=>1]);
check($run($mail)===200&&$read()===$after);
$editor=['ai_profiel_data'=>'{"edited":true}'];
check($run($editor,$old)===409&&$read()===$after);
check($run($editor,$after,'truncated')===409&&$read()===$after);
check($run($editor,$after,'reject')===403&&$read()===$after);
try{$run($editor,$after,'exception');throw new Exception('Expected exception');}catch(RuntimeException $e){check($e->getMessage()==='fixture');}
check($read()===$after&&!$db->isTransactionActive());
check($run($editor,$after)===200&&$read()===$editor['ai_profiel_data']);
echo "OK: merge repeat stale truncated rejected exception edit\n";
