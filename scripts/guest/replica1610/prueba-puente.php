<?php
declare(strict_types=1);
require __DIR__.'/puente.php';
$huella = bin2hex(random_bytes(32));
$sesion = bin2hex(random_bytes(32));
$servicio = new class($sesion) {
    public int $calls = 0;
    public function __construct(private string $sesion) {}
    public function operar(string $route,array $body,string $token): array {
        if ($token !== $this->sesion) throw new RuntimeException();
        $this->calls++;
        if ($route==='cuenta') return ['signedIn'=>true];
        return isset($body['accepted']) ? ['orderId'=>100,'repeated'=>false] : ['orderId'=>100,'recovered'=>true];
    }
};
$resolve = function(string $hash) use ($servicio,$huella,$sesion): array {
    if ($hash !== $huella) throw new RuntimeException();
    return ['isolated'=>true,'customerId'=>100,'purchase'=>'repeat','session'=>$sesion,'service'=>$servicio];
};
function probar(string $route,array $body,int $id=100,bool $valid=true): void {
    global $resolve,$huella,$sesion;
    $input = json_encode(['customerId'=>$id,'session'=>$huella,'route'=>$route,'body'=>$body],JSON_THROW_ON_ERROR);
    try { $out = procesarReplica1610($input,$resolve); }
    catch (Throwable $e) { if ($valid) throw $e; return; }
    $r = json_decode($out,true,12,JSON_THROW_ON_ERROR);
    if (!$valid || str_contains($out,$sesion) || str_contains($out,$huella) ||
        ($route==='cuenta' ? $r['result']['signedIn']!==true : $r['result']['orderId']!==100)) throw new RuntimeException();
}
$web = ['cartId'=>bin2hex(random_bytes(16)),'items'=>[['sku'=>'TEST0001','cantidad'=>1]]];
$wa = ['ref'=>bin2hex(random_bytes(32)),'version'=>1];
$accept = ['accepted'=>true,'proof'=>bin2hex(random_bytes(32)),'expires'=>(int)(microtime(true)*1000)+30000];
probar('cuenta',['action'=>'status']);
probar('revisar',$web);
probar('confirmar',$web+$accept);
probar('seleccion',$wa+['action'=>'review']);
probar('seleccion',$wa+['action'=>'confirm']+$accept);
probar('cuenta',['action'=>'login'],100,false);
probar('revisar',$web,101,false);
probar('confirmar',$web+['accepted'=>false]+$accept,100,false);
probar('seleccion',$wa+['action'=>'confirm']+$accept+['items'=>[]],100,false);
if ($servicio->calls!==5) throw new RuntimeException();
echo "PASS · PHP · 5 solicitudes válidas y 4 rechazos antes de operar. Servicio simulado.\n";
