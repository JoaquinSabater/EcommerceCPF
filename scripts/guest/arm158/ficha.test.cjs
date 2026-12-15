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
const {normalizeGuestProfile:normalize,guestInvalidFields:errors,guestLimits,guestProvinces}=registration;
const example={business:'Tienda de ensayo',cuit:'30'+'00000001'+'5',contact:'Contacto de prueba',phone:'1100000041',
  email:'tienda@example.invalid',address:'Calle de prueba 123',city:'Localidad de ensayo',province:'Buenos Aires',zip:'8000'};
const check=changes=>normalize({...example,...changes});
test('Ficha manual sin clave. Formatos equivalentes producen la misma ficha',()=>{
  const input={...example,business:' Tienda  de ensayo ',email:'TIENDA@EXAMPLE.INVALID',province:'buenos aires',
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
test('Provincias, localidad y códigos postales argentinos',()=>{
  assert.equal(guestProvinces.length,24);
  for(const province of guestProvinces)assert.equal(check({province}).province,province);
  assert.equal(check({province:'Cordoba'}).province,'Córdoba');
  assert.equal(check({province:'CABA'}).province,'Ciudad Autónoma de Buenos Aires');
  assert.equal(check({zip:'b8000 xyz'}).zip,'B8000XYZ');
  for(const value of [{province:'Desconocida'},{zip:'800'},{zip:'0000'},{zip:'8000XYZ'},{city:'23'}])
    assert.equal(check(value),null);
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
