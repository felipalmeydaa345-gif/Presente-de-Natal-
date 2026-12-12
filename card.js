'use strict';
const by=id=>document.getElementById(id), g=by('greeting'), gift=by('gift'), form=by('pixform'), status=by('pixstatus');
const id=new URLSearchParams(location.hash.slice(1)).get('t');
const brl=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const message=(s)=>{const p=document.createElement('p');p.setAttribute('role','status');p.textContent=s;gift.append(p);};
async function post(path,data){const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw Error(result.error||'Não foi possível salvar.');return result;}
async function load(){
  if(!id){g.textContent='Abra o link individual que você recebeu para descobrir sua surpresa.';return;}
  let card;try{card=await post('/api/card',{t:id});}catch(e){g.textContent=e.message;return;}
  g.textContent=card.name+', preparei uma surpresa especialmente para você. Que seu Natal seja cheio de paz, amor e alegria!';
  gift.hidden=false;by('amount').textContent=brl.format(card.cents/100);
  if(card.cents===0){by('note').hidden=true;by('countdown').hidden=true;}
  else {const target=new Date('2026-12-23T00:00:00-04:00').getTime();function tick(){const t=Math.max(0,Math.ceil((target-Date.now())/1000));const nums=[Math.floor(t/86400),Math.floor(t%86400/3600),Math.floor(t%3600/60),t%60];['days','hours','minutes','seconds'].forEach((id,i)=>document.getElementById(id).textContent=String(nums[i]).padStart(2,'0'));if(t===0)document.getElementById('clocklabel').textContent='Chegou o dia previsto para seu PIX!';}tick();setInterval(tick,1000);}
  let shown=false;
  function showPix(){
    if(shown)return;shown=true;
    if(card.cents===0)return;
    if(card.paid)return message('Felip marcou este presente como pago.');
    if(card.received)return message('Sua chave PIX já foi salva. Não precisa enviar novamente.');
    form.hidden=false;
  }
  const c=document.querySelector('canvas'),ctx=c.getContext('2d'),r=c.getBoundingClientRect();c.width=Math.round(r.width*2);c.height=Math.round(r.height*2);const grad=ctx.createLinearGradient(0,0,c.width,c.height);grad.addColorStop(0,'#9c742c');grad.addColorStop(.5,'#f9e2a2');grad.addColorStop(1,'#bc8e38');ctx.fillStyle=grad;ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#65101d';ctx.font='bold 34px Georgia';ctx.textAlign='center';ctx.fillText('✦ RASPE AQUI ✦',c.width/2,c.height/2);let down=false,last=null;function reveal(){showPix();c.hidden=true;document.querySelector('#reveal').hidden=true}function scratch(e){const a=c.getBoundingClientRect(),x=(e.clientX-a.left)*c.width/a.width,y=(e.clientY-a.top)*c.height/a.height;ctx.globalCompositeOperation='destination-out';ctx.lineWidth=68;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(last?last[0]:x,last?last[1]:y);ctx.lineTo(x+.1,y+.1);ctx.stroke();last=[x,y]}c.addEventListener('pointerdown',e=>{down=true;last=null;c.setPointerCapture(e.pointerId);scratch(e)});c.addEventListener('pointermove',e=>{if(down)scratch(e)});c.addEventListener('pointerup',()=>{down=false;last=null;const d=ctx.getImageData(0,0,c.width,c.height).data;let z=0,t=0;for(let i=3;i<d.length;i+=64){t++;if(d[i]<64)z++}if(z/t>.42)reveal()});c.addEventListener('pointercancel',()=>{down=false;last=null});document.querySelector('#reveal').onclick=reveal
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('button');button.disabled=true;
    status.textContent='Salvando…';
    try{await post('/api/pix',{t:id,kind:by('pixtype').value,pix:by('pixkey').value,holder:by('holder').value});form.reset();form.hidden=true;message('Chave PIX salva. O Felip já pode acessar pelo painel.');}
    catch(e){status.textContent=e.message;button.disabled=false;}
  });
}
load();