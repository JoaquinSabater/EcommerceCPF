'use strict';
// Ensayo local. El identificador se calcula para una serie ficticia de laboratorio.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript');
const {join}=require('node:path');
const {readFileSync}=require('node:fs');
const {compileFunction}=require('node:vm');
const file=join(__dirname,'../../../src/lib/guestRegistration.ts');
const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
const registration={};
compileFunction(code.outputText,['exports'],{filename:file})(registration);
const {normalizeGuestProfile:normalize,guestInvalidFields:errors,guestLimits}=registration;
const example={business:'Tienda de ensayo',cuit:'30'+'00000001'+'5',contact:'Contacto de prueba',phone:'1100000041',
  email:'tienda@example.invalid',address:'Calle de prueba 123',city:'Localidad de ensayo',province:'Buenos Aires',zip:'8000',
  nombre:'Nombre de prueba',apellido:'Apellido de prueba',provincia_id:101,localidad_id:501,condicion_iva_id:71};
const check=changes=>normalize({...example,...changes});
test('Ficha manual sin clave. Formatos equivalentes producen la misma ficha',()=>{
  const input={...example,business:' Tienda  de ensayo ',email:'TIENDA@EXAMPLE.INVALID',nombre:' Nombre de prueba ',apellido:' Apellido de prueba ',
    phone:'(11) 0000-0041',cuit:'30-00000001-5'};
  assert.deepEqual(normalize(input),example);
  assert.deepEqual(normalize(normalize(input)),example);
  assert.equal(input.business,' Tienda  de ensayo ');
  assert.deepEqual(errors(input),[]);
});
test('Cada dato es obligatorio. No se admiten objetos, campos extra ni valores heredados',()=>{
  for(const key of Object.keys(example)){
    const copy={...example};delete copy[key];
    assert.equal(normalize(copy),null);
    for(const value of [null,0,false,'   ',{},['demo'],'a'.repeat(guestLimits[key]+1)])
      assert.equal(check({[key]:value}),null);
    assert.deepEqual(errors({...example,[key]:''}),[key]);
  }
  for(const extra of ['password','id','vendedor','authorized','totalCents','proof','__proto__'])
    assert.equal(check({[extra]:'extra'}),null);
  for(const value of [null,[],{},Object.create(example),Object.assign(Object.create({extra:true}),example)])
    assert.equal(normalize(value),null);
  const clone={...example};
  Object.defineProperty(clone,'contact',{get(){throw Error('acceso inesperado')}});
  assert.equal(normalize(clone),null);
});
test('CUIT con prefijo, longitud y dígito de control correctos',()=>{
  for(const cuit of ['0'.repeat(11),'1'.repeat(11),'000000001','30-00000001-6','30/00000001/5','00-00000001-9'])
    assert.equal(check({cuit}),null);
  assert.equal(check({cuit:'30 00000001 5'}).cuit,example.cuit);
});
test('Nombres de catálogo sin traducción local y código postal argentino como texto',()=>{
  for(const province of ['CABA','CORDOBA','Prueba  de padrón'])assert.equal(check({province}).province,province);
  for(const city of ['PRUEBA','Ciudad  de ensayo'])assert.equal(check({city}).city,city);
  assert.equal(check({zip:'b8000 xyz'}).zip,'B8000XYZ');
  for(const zip of ['800','0000','8000XYZ',8000])assert.equal(check({zip}),null);
});
test('Catorce claves en orden estable, identificadores numéricos explícitos y sin valores fiscales implícitos',()=>{
  assert.equal(Object.keys(example).length,14);
  const reversed=Object.fromEntries(Object.entries(example).reverse());
  assert.equal(JSON.stringify(normalize(reversed)),JSON.stringify(example));
  for(const key of ['provincia_id','localidad_id','condicion_iva_id']){
    for(const value of ['1',true,0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])
      assert.equal(check({[key]:value}),null);
    assert.equal(check({[key]:1})[key],1);
  }
  const old=Object.fromEntries(Object.entries(example).slice(0,9));
  assert.equal(normalize(old),null);
});
test('Nombre y apellido independientes del contacto, de uno a cien caracteres después del recorte',()=>{
  for(const key of ['nombre','apellido']){
    for(const value of ['A','Á'.repeat(100),'Nombre  de ensayo']){
      const answer=check({[key]:'  '+value+'  '});
      assert.equal(answer[key],value);
      assert.equal(answer.contact,example.contact);
    }
    for(const bad of ['','  ','a'.repeat(101),'Prueba\n','<prueba>'])assert.equal(check({[key]:bad}),null);
  }
});
test('Correo y teléfono con formato válido. Campos de texto acotados y sin caracteres de control',()=>{
  assert.equal(check({phone:'+54 9 11 0000 0041'}).phone,'5491100000041');
  for(const value of [{phone:'11 1234'},{phone:'0'.repeat(10)},{phone:'11x00000041'},
    {email:'error@local'},{email:'error@dominio..invalid'},{email:'@example.invalid'},
    {contact:'Prueba\nComercio'},{address:'Prueba\u202e123'},{business:'<local>'}])
    assert.equal(check(value),null);
  assert.equal(check({business:'A'.repeat(80)}).business.length,80);
  assert.equal(check({business:'A'.repeat(81)}),null);
});
