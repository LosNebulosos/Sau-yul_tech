const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../bovinos-core');
const D = require('../demo-datos');
const source = fs.readFileSync(path.join(__dirname, '../demo-unan.js'),'utf8');

function entorno(hash='#bovino/SYT-BOV-001') {
  const cls = () => { const c=new Set(); return {add:x=>c.add(x),remove:x=>c.delete(x),contains:x=>c.has(x)}; };
  const botones = Array.from({length:2}, () => ({focus(){document.activeElement=this;},addEventListener(){}}));
  let dialog;
  const document = {
    documentElement:{classList:cls()}, activeElement:null, readyState:'loading',
    addEventListener(){}, querySelectorAll:()=>[], body:{appendChild(el){dialog=el;}},
    getElementById:id=>id==='demoUnanFicha'?dialog:null,
    createElement:()=>({classList:cls(),dataset:{},addEventListener(){},querySelectorAll:()=>botones})
  };
  const location = {hash};
  const history={state:null, replaceState(state,title,url){location.hash=url;}};
  const state={activeView:'public-home',currentSession:null,cowsList:[{id:'PRIVADO-01',temp:40}]};
  const appRouter={navigate(view){location.hash='#'+view; state.activeView=view;}};
  const guardado={bovinos:[{id:'PRIVADO-01',nombre:'Registro privado'}]};
  const localStorage={getItem:key=>key==='sauyultech_bovinos_unan' ? JSON.stringify(guardado):null};
  // Evita el arranque del hato real: se inyecta el perfil después de cargar el módulo.
  const simpleStorage={getItem:()=>null};
  const window={SauBovinos:B,SauDatosDemo:D};
  const contexto={window,document,location,history,state,appRouter,localStorage:simpleStorage,console};
  vm.runInNewContext(source,contexto);
  contexto.localStorage=localStorage;
  window.demoUnan.datos=guardado;
  return {appRouter,location,state,document,botones,demo:window.demoUnan};
}

test('los cinco QR públicos abren solo el perfil sintético, sin perder el enlace',()=>{
  for (const id of D.QR_DEMO) {
    const e=entorno('#bovino/'+id);
    e.appRouter.navigate('bovino/'+id);
    const dialog=e.document.getElementById('demoUnanFicha');
    const nombre=D.crearPerfiles().find(p=>p.id===id).nombre;
    assert.match(dialog.innerHTML,new RegExp('Ficha de '+nombre));
    assert.match(dialog.innerHTML,/Datos de ejemplo/);
    assert.equal(e.location.hash,'#bovino/'+id);
    assert.equal(e.document.activeElement,e.botones[0]);
    e.demo.cerrarFicha();
    assert.equal(e.location.hash,'#public-home');
  }
});
test('la ruta pública no lee perfiles locales y maneja QR mal escrito',()=>{
  const e=entorno();
  for (const code of ['PRIVADO-01','%E0%A4%A']) {
    assert.doesNotThrow(()=>e.appRouter.navigate('bovino/'+code));
    const html=e.document.getElementById('demoUnanFicha').innerHTML;
    assert.match(html,/Ficha no disponible/);
    assert.doesNotMatch(html,/Registro privado|40 °C/);
  }
});
