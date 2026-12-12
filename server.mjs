import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const dir=dirname(fileURLToPath(import.meta.url));
const dev=process.env.LOCAL_TEST==='1';
const pin=process.env.ADMIN_PIN;
const volume=process.env.RAILWAY_VOLUME_MOUNT_PATH;
const origin=new URL(process.env.PUBLIC_ORIGIN || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://'+process.env.RAILWAY_PUBLIC_DOMAIN : dev ? 'http://127.0.0.1:8080' : 'https://not-configured.invalid')).origin;
if (!/^\d{8,20}$/.test(pin||'') || new Set(pin).size<3) throw Error('Defina ADMIN_PIN com 8 a 20 dígitos e evite repetições.');
if (!dev && (!volume || !origin.startsWith('https:') || origin.endsWith('.invalid'))) throw Error('Configure um volume persistente e um domínio HTTPS.');
const dbPath=process.env.DB_PATH && dev ? process.env.DB_PATH : join(volume || '.', 'natal.sqlite');
if (!dev && !statSync(volume).isDirectory()) throw Error('Volume inválido.');
process.umask(0o077);
const db=new DatabaseSync(dbPath);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;
CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY, name TEXT NOT NULL, cents INTEGER NOT NULL, pix TEXT, kind TEXT, holder TEXT, received INTEGER, paid INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS limits(scope TEXT PRIMARY KEY, until INTEGER NOT NULL, count INTEGER NOT NULL);`);
const token=()=>randomBytes(24).toString('base64url');
const digest=s=>createHash('sha256').update(s).digest('hex');
const salt=randomBytes(32), pinDigest=scryptSync(pin,salt,32);
const ids=/^[A-Za-z0-9_-]{32}$/;
const typeOf={'/':'text/html; charset=utf-8','/admin':'text/html; charset=utf-8','/card.js':'text/javascript; charset=utf-8','/admin.js':'text/javascript; charset=utf-8','/admin.css':'text/css; charset=utf-8'};
const files=Object.fromEntries(Object.entries({'/':'index.html','/admin':'admin.html','/card.js':'card.js','/admin.js':'admin.js','/admin.css':'admin.css'}).map(([k,v])=>[k,readFileSync(join(dir,v))]));
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"};
if (!dev) headers['Strict-Transport-Security']='max-age=31536000';
const cookie='natal_admin=';
const send=(res,status,value,extra={})=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8',...extra});res.end(JSON.stringify(value));};
const err=(status,msg)=>Object.assign(new Error(msg),{status});
const body=async req=>{
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) throw err(415,'Formato inválido.');
  let n=0; const chunks=[];
  for await(const c of req){n+=c.length;if(n>8192) throw err(413,'Dados muito longos.');chunks.push(c);}
  let v;try{v=JSON.parse(Buffer.concat(chunks))}catch{throw err(400,'Dados inválidos.')}
  if (!v||typeof v!=='object'||Array.isArray(v)) throw err(400,'Dados inválidos.');
  return v;
};
const keyFrom=req=>(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie))?.slice(cookie.length);
const clean=(v,max)=>typeof v==='string' && v.length<=max && !/[\x00-\x1f\x7f]/.test(v) ? v.trim() : '';
function limit(scope,max,millis){
  const now=Date.now();
  const row=db.prepare('SELECT until,count FROM limits WHERE scope=?').get(scope);
  if (row && row.until>now && row.count>=max) return false;
  db.prepare('INSERT INTO limits VALUES(?,?,?) ON CONFLICT(scope) DO UPDATE SET until=excluded.until,count=excluded.count').run(scope,row && row.until>now?row.until:now+millis,row && row.until>now?row.count+1:1);
  return true;
}
const ck=(s,seconds)=>cookie+s+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+seconds+(dev?'':'; Secure');
const getOffer=id=>ids.test(id||'') && db.prepare('SELECT id,name,cents,received,paid FROM offers WHERE id=?').get(id);
const server=createServer(async (req,res)=>{
  try{
    const path=new URL(req.url,'http://local').pathname;
    if(req.method==='GET' && Object.hasOwn(files,path)){res.writeHead(200,{...headers,'Content-Type':typeOf[path]});return res.end(files[path]);}
    if(req.method==='GET' && path==='/health')return send(res,200,{ok:true});
    if(req.method==='POST' && req.headers.origin!==origin)throw err(403,'Origem inválida.');
    if(req.method==='POST' && path==='/api/login'){
      if(!limit('admin',6,15*60*1000))throw err(429,'Muitas tentativas. Aguarde 15 minutos.');
      const {pin:value}=await body(req);
      if(typeof value!=='string'||!/^\d{8,20}$/.test(value)||!timingSafeEqual(scryptSync(value,salt,32),pinDigest))throw err(401,'PIN incorreto.');
      const session=token(), expires=Date.now()+4*3600000;
      db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
      db.prepare("DELETE FROM limits WHERE scope='admin'").run();
      db.prepare('INSERT INTO sessions VALUES(?,?)').run(digest(session),expires);
      return send(res,200,{ok:true},{'Set-Cookie':ck(session,14400)});
    }
    if(req.method==='POST' && (path==='/api/card'||path==='/api/pix')){
      const b=await body(req), id=typeof b.t==='string'?b.t:'';
      const row=getOffer(id);
      if(!row)throw err(404,'Este link não está ativo.');
      if(path==='/api/card')return send(res,200,{name:row.name,cents:row.cents,received:!!row.received,paid:!!row.paid});
      if(row.cents===0||row.paid)throw err(409,'Este cartão não aceita chave PIX.');
      if(row.received)throw err(409,'A chave deste cartão já foi salva.');
      if(!limit('pix:'+id,5,15*60*1000))throw err(429,'Tente novamente mais tarde.');
      const pix=clean(b.pix,150), holder=clean(b.holder,120), kind=clean(b.kind,25);
      if(!pix||!holder||!['Chave aleatória','E-mail','Celular','CPF'].includes(kind))throw err(400,'Preencha o tipo de chave, a chave PIX e o nome do titular.');
      const result=db.prepare('UPDATE offers SET pix=?,kind=?,holder=?,received=? WHERE id=? AND paid=0 AND received IS NULL').run(pix,kind,holder,Date.now(),id);
      if(!result.changes)throw err(409,'A chave deste cartão já foi salva.');
      return send(res,200,{ok:true});
    }
    if(path.startsWith('/api/admin/')){
      const k=keyFrom(req);
      if(!ids.test(k||'')||!db.prepare('SELECT 1 FROM sessions WHERE id=? AND expires>?').get(digest(k),Date.now()))throw err(401,'Entre com seu PIN.');
      if(path==='/api/admin/list'&&req.method==='GET')return send(res,200,db.prepare('SELECT * FROM offers ORDER BY rowid').all());
      if(path==='/api/admin/logout'&&req.method==='POST'){
        db.prepare('DELETE FROM sessions WHERE id=?').run(digest(k));
        return send(res,200,{ok:true},{'Set-Cookie':ck('',0)});
      }
      if(path==='/api/admin/create'&&req.method==='POST'){
        const {name,cents}=await body(req), safe=clean(name,100);
        if(!safe||!Number.isSafeInteger(cents)||cents<0||cents>10000000)throw err(400,'Informe nome e valor válidos.');
        const id=token();db.prepare('INSERT INTO offers(id,name,cents) VALUES(?,?,?)').run(id,safe,cents);
        return send(res,201,{id});
      }
      if(path==='/api/admin/paid'&&req.method==='POST'){
        const {id,paid}=await body(req),row=getOffer(typeof id==='string'?id:'');
        if(!row||row.cents===0||typeof paid!=='boolean')throw err(400,'Cartão ou status inválido.');
        db.prepare('UPDATE offers SET paid=? WHERE id=?').run(+paid,id);
        return send(res,200,{ok:true});
      }
    }
    return send(res,404,{error:'Página não encontrada.'});
  }catch(e){
    if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Não foi possível concluir. Tente novamente.'});
  }
});
server.requestTimeout=12000;
server.listen(Number(process.env.PORT||8080), dev?'127.0.0.1':'0.0.0.0');
