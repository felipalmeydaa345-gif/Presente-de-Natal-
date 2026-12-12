'use strict';
const by=id=>document.getElementById(id), login=by('login'), panel=by('panel'), status=by('status');
const brl=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const say=s=>{status.textContent=s;};
async function api(path,data){
  const r=await fetch('/api/'+path,data===undefined?undefined:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const d=await r.json();
  if(!r.ok){if(r.status===401 && path!=='login'){panel.hidden=true;login.hidden=false;}throw Error(d.error||'Não foi possível concluir.');}
  return d;
}
function element(tag,text){const e=document.createElement(tag);e.textContent=text;return e;}
function action(label,run){const b=element('button',label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await run();}catch(e){say(e.message);}finally{b.disabled=false;}};return b;}
async function copy(value,success){
  if(navigator.clipboard){try{await navigator.clipboard.writeText(value);say(success);return;}catch{}}
  window.prompt('Copie o texto:',value);
}
async function load(){
 const cards=await api('admin/list');
 login.hidden=true;panel.hidden=false;
 const wrap=by('cards');wrap.replaceChildren();
 let total=0,paid=0;
 for(const card of cards){
   total+=card.cents;if(card.paid)paid+=card.cents;
   const box=element('article','');
   box.append(element('h3',card.name+' · '+brl.format(card.cents/100)));
   box.append(element('p',card.cents===0?'Sem pagamento previsto':card.paid?'Pago':card.received?'Chave recebida · pendente':'Aguardando chave PIX'));
   box.append(action('Copiar link',()=>copy(location.origin+'/#t='+card.id,'Link copiado. Compartilhe só com a pessoa do cartão.')));
   if(card.received){
     box.append(element('p',card.kind+' · '+card.holder),element('p',card.pix));
     box.append(action('Copiar chave PIX',()=>copy(card.pix,'Chave PIX copiada.')));
   }
   if(card.cents>0)box.append(action(card.paid?'Voltar para pendente':'Marcar como pago',async()=>{await api('admin/paid',{id:card.id,paid:!card.paid});await load();say('Status salvo.');}));
   wrap.append(box);
 }
 by('totals').textContent='Total: '+brl.format(total/100)+' | Pago: '+brl.format(paid/100)+' | Pendente: '+brl.format((total-paid)/100);
 if(!cards.length)wrap.append(element('p','Nenhum cartão cadastrado ainda.'));
}
login.onsubmit=async e=>{e.preventDefault();try{await api('login',{pin:by('pin').value});login.reset();await load();say('');}catch(e){login.reset();say(e.message);}};
by('logout').onclick=async()=>{try{await api('admin/logout',{});by('cards').replaceChildren();by('totals').textContent='';panel.hidden=true;login.hidden=false;say('Você saiu do painel.');}catch(e){say(e.message);}};
by('create').onsubmit=async e=>{
 e.preventDefault();const raw=by('value').value.trim();
 if(!/^\d+(?:[,.]\d{1,2})?$/.test(raw)){say('Digite o valor no formato 45,00.');return;}
 const [reais,centavos='']=raw.split(/[,.]/), cents=Number(reais)*100+Number(centavos.padEnd(2,'0'));
 try{await api('admin/create',{name:by('name').value,cents});e.target.reset();await load();say('Cartão criado. Use Copiar link para compartilhar.');}catch(e){say(e.message);}
};
load().catch(()=>{});
