'use strict';
// Verificador de una corrida cruzada en réplica. Usar observaciones de prueba,
// nunca credenciales, valores de sesión ni datos personales. No conecta al ERP.
const {conciliar}=require('./conciliar.cjs');
const check=(ok,reason)=>{if(!ok)throw Error(reason)};
function verificarLote(casos){
  check(Array.isArray(casos)&&casos.length===4,'CUATRO_RECOMPRAS');
  const totales=conciliar(casos);
  const combinaciones=new Set(), cuentas=new Map();
  let informe;
  for(const [i,{esperado,evidencia}] of casos.entries()){
    const {tecnico,canal,cliente,vendedor}=esperado;
    const {codigos,unidades,centavosUSD}=totales[i];
    check(codigos===20&&unidades===83&&centavosUSD===20500,'MUESTRA');
    const clave=canal+(tecnico?'-arm':'-persona');
    check(!combinaciones.has(clave),'CANAL_REPETIDO');
    combinaciones.add(clave);
    const previo=cuentas.get(cliente);
    if(previo)check(previo.tecnico===tecnico&&previo.vendedor===vendedor,'CAMBIO_TITULAR');
    cuentas.set(cliente,{tecnico,vendedor});
    if(tecnico){
      const {informesAntes,informesDespues}=evidencia;
      check([0,1].includes(informesAntes)&&informesAntes===informesDespues&&
        (informe===undefined||informe===informesAntes),'CAMBIO_INFORMES');
      informe=informesAntes;
    }
  }
  const arm=casos.filter(x=>x.esperado.tecnico).map(x=>x.esperado);
  check(arm[0].cliente===arm[1].cliente&&arm[0].vendedor===arm[1].vendedor&&
    casos.every(x=>x.esperado.tecnico||x.esperado.vendedor!==arm[0].vendedor),'IDENTIDAD_ARM');
  return {preliminares:casos.length,acuses:casos.length,avisos:casos.reduce((n,c)=>n+c.evidencia.avisos.length,0),informe};
}
module.exports={verificarLote};
