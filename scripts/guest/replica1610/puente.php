<?php
declare(strict_types=1);
// Para copiar fuera de la raíz web en laboratorio. No incorpora ningún módulo del ERP.
// El resolvedor privado busca la sesión en su registro revocable, nunca por ID de cliente.
function procesarReplica1610(string $raw, callable $resolver): string {
    if (strlen($raw) > 32768) throw new InvalidArgumentException();
    $input = json_decode($raw, true, 12, JSON_THROW_ON_ERROR);
    $body = $input['body'] ?? null;
    $route = $input['route'] ?? null;
    $fingerprint = $input['session'] ?? null;
    if (!is_array($input) || count($input) !== 4 || !is_array($body)
        || !is_string($fingerprint) || !preg_match('/^[a-f0-9]{64}$/D', $fingerprint)
        || !is_int($input['customerId'] ?? null) || $input['customerId'] <= 0) throw new InvalidArgumentException();
    $fields = match ($route) {
        'cuenta' => ($body['action'] ?? '') === 'status' ? ['action'] : [],
        'revisar' => ['cartId','items',...(array_key_exists('previousCents',$body) ? ['previousCents'] : [])],
        'confirmar' => ['cartId','items','accepted','proof','expires'],
        'seleccion' => match ($body['action'] ?? '') {
            'review' => ['ref','version','action'],
            'confirm' => ['ref','version','action','accepted','proof','expires'],
            default => []
        },
        default => []
    };
    if (!$fields || count($fields) !== count($body) || array_diff($fields,array_keys($body))
        || (in_array('accepted',$fields,true) && $body['accepted'] !== true)) throw new InvalidArgumentException();
    $ctx = $resolver($fingerprint);
    if (($ctx['isolated'] ?? false) !== true || ($ctx['customerId'] ?? null) !== $input['customerId']
        || !in_array($ctx['purchase'] ?? '', ['first','repeat'],true)
        || !is_string($ctx['session'] ?? null) || !preg_match('/^[a-f0-9]{64}$/D',$ctx['session'])
        || !is_callable([$ctx['service'] ?? null,'operar'])) throw new RuntimeException();
    $result = $ctx['service']->operar($route,$body,$ctx['session']);
    if (!is_array($result)) throw new RuntimeException();
    $safe = array_intersect_key($result,array_flip(['signedIn','code','differences','canConfirm','lines',
        'totalCents','proof','expires','orderId','recovered','repeated']));
    if (count($safe) !== count($result)) throw new RuntimeException();
    return json_encode(['customerId'=>$ctx['customerId'],'purchase'=>$ctx['purchase'],'result'=>$safe],JSON_THROW_ON_ERROR);
}

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    ini_set('display_errors','0');
    ini_set('log_errors','0');
    ob_start();
    try {
        $resolver = require __DIR__.'/resolver.local.php';
        $output = procesarReplica1610(stream_get_contents(STDIN,32769),$resolver);
        if (ob_get_clean() !== '') exit(1);
        fwrite(STDOUT,$output);
    } catch (Throwable) {
        if (ob_get_level()) ob_end_clean();
        exit(1);
    }
}
