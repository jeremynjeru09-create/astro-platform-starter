const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {createApp}=require('../server');
const PW=crypto.randomBytes(12).toString('hex'),AE='boss@test.local',dbFile=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'ea-')),'t.db');
process.env.ADMIN_EMAIL=AE;process.env.ADMIN_PASSWORD=PW;
let app,srv,base,ck={};
const start=()=>new Promise(r=>{app=createApp(dbFile);srv=app.listen(0,()=>{base='http://127.0.0.1:'+srv.address().port;r()})});
const stop=()=>new Promise(r=>srv.close(()=>{app.close();r()}));
const call=async(m,u,b,c)=>{const r=await fetch(base+u,{method:m,redirect:'manual',headers:{'Content-Type':'application/json','X-Requested-With':'fetch',...(c?{Cookie:c}:{})},body:b?JSON.stringify(b):undefined});
  return {s:r.status,h:r.headers,set:r.headers.get('set-cookie'),j:await r.json().catch(()=>null)}};
const login=async(e,p)=>{const r=await call('POST','/api/admin/login',{email:e,password:p});return r.set?r.set.split(';')[0]:null};
before(start);after(stop);

test('public catalogue is served from the database',async()=>{const r=await call('GET','/api/products');assert.equal(r.s,200);assert.ok(r.j.length>=40);assert.ok(r.j.every(p=>p.name&&p.category));assert.ok((await call('GET','/api/branches')).j.length>=1)});
test('ordering, customer and sales endpoints no longer exist',async()=>{
  for(const [m,u] of [['POST','/api/orders'],['GET','/api/orders/track?ref=EA1&phone=0700000000'],['GET','/api/admin/orders'],['GET','/api/admin/customers'],['GET','/api/admin/reports/sales']])assert.equal((await call(m,u,m==='POST'?{}:undefined)).s,404,u)});
test('admin API and dashboard are closed to the public',async()=>{for(const u of ['/api/admin/products','/api/admin/branches','/api/admin/users'])assert.equal((await call('GET',u)).s,401);
  const d=await call('GET','/admin');assert.equal(d.s,302);assert.match(d.h.get('location'),/admin-login/);assert.equal((await call('POST','/api/admin/products',{name:'x',category:'seeds'})).s,401)});
test('login: wrong password refused, cookie is HttpOnly+SameSite, brute force limited',async()=>{
  assert.equal((await call('POST','/api/admin/login',{email:AE,password:'wrong-password'})).s,401);assert.equal((await call('POST','/api/admin/login',{email:'nobody@x.com',password:'whatever123'})).s,401);
  const r=await call('POST','/api/admin/login',{email:AE,password:PW});assert.equal(r.s,200);assert.match(r.set,/HttpOnly/);assert.match(r.set,/SameSite=Strict/);ck.admin=r.set.split(';')[0];
  let last;for(let i=0;i<7;i++)last=await call('POST','/api/admin/login',{email:'victim@x.com',password:'bad-pass-'+i});assert.equal(last.s,429)});
test('admin creates manager and staff accounts; weak passwords refused',async()=>{
  assert.equal((await call('POST','/api/admin/users',{email:'w@x.com',role:'staff',password:'short'},ck.admin)).s,400);
  assert.equal((await call('POST','/api/admin/users',{email:'mgr@test.local',name:'Mgr',role:'manager',password:'manager-pass-1'},ck.admin)).s,201);
  assert.equal((await call('POST','/api/admin/users',{email:'staff@test.local',name:'Staff',role:'staff',password:'staff-pass-123'},ck.admin)).s,201);
  ck.mgr=await login('mgr@test.local','manager-pass-1');ck.staff=await login('staff@test.local','staff-pass-123');assert.ok(ck.mgr&&ck.staff)});
test('role-based access control',async()=>{
  for(const [m,u,b] of [['GET','/api/admin/products'],['POST','/api/admin/products',{name:'x',category:'seeds'}],['POST','/api/admin/branches',{name:'B'}],['GET','/api/admin/users']])assert.equal((await call(m,u,b,ck.staff)).s,403,'staff '+u);
  assert.equal((await call('GET','/api/admin/branches',null,ck.staff)).s,200);
  assert.equal((await call('GET','/api/admin/users',null,ck.mgr)).s,403);assert.equal((await call('GET','/api/admin/products',null,ck.mgr)).s,200);assert.equal((await call('GET','/admin',null,ck.staff)).s,200);
  assert.equal((await fetch(base+'/api/admin/products',{method:'POST',headers:{'Content-Type':'application/json',Cookie:ck.admin},body:'{"name":"csrf","category":"seeds"}'})).status,403)});
let pid;
test('product add, edit, delete (manager) with validation',async()=>{
  const c=await call('POST','/api/admin/products',{name:'Test Seed 1kg',category:'seeds',price:500,stock:5,description:'t'},ck.mgr);assert.equal(c.s,201);pid=c.j.id;
  assert.equal((await call('POST','/api/admin/products',{name:'',category:'seeds'},ck.mgr)).s,400);assert.equal((await call('POST','/api/admin/products',{name:'a',category:'bad'},ck.mgr)).s,400);
  assert.equal((await call('PUT','/api/admin/products/'+pid,{name:'Test Seed 1kg',category:'seeds',price:600,stock:5},ck.mgr)).j.changed,1);
  assert.equal((await call('GET','/api/products')).j.find(p=>p.id===pid).price,600);
  assert.equal((await call('PUT','/api/admin/products/'+pid,{name:'Test Seed 1kg',category:'seeds',price:600,active:false},ck.mgr)).j.changed,1);
  assert.ok(!(await call('GET','/api/products')).j.some(p=>p.id===pid),'inactive product hidden from shop')});
test('branch CRUD',async()=>{const c=await call('POST','/api/admin/branches',{name:'Molo Branch',location:'Molo',phone:'0700000000'},ck.mgr);assert.equal(c.s,201);
  assert.equal((await call('PUT','/api/admin/branches/'+c.j.id,{name:'Molo Branch 2',active:true},ck.mgr)).j.changed,1);assert.equal((await call('DELETE','/api/admin/branches/'+c.j.id,null,ck.mgr)).j.changed,1)});
test('data survives a full server restart (stored in the database file)',async()=>{await stop();await start();
  const a=await login(AE,PW);assert.ok(a);assert.ok((await call('GET','/api/admin/products',null,a)).j.some(p=>p.id===pid));assert.equal((await call('GET','/api/admin/me',null,ck.admin)).s,200)});
test('product delete and logout',async()=>{const a=await login(AE,PW);assert.equal((await call('DELETE','/api/admin/products/'+pid,null,a)).j.changed,1);await call('POST','/api/admin/logout',{},a);assert.equal((await call('GET','/api/admin/me',null,a)).s,401)});
test('storefront has no cart/checkout and ships no secrets',async()=>{
  const idx=fs.readFileSync(path.join(__dirname,'..','public/index.html'),'utf8');assert.ok(!/Add to order/.test(idx.replace(/<script[\s\S]*?<\/script>/g,'')));assert.ok(!idx.includes('id="v-order"'));assert.ok(!idx.includes('/api/orders'));
  for(const f of ['public/index.html','public/admin-login.html','views/admin.html']){const t=fs.readFileSync(path.join(__dirname,'..',f),'utf8');assert.ok(!t.includes(PW));assert.ok(!/ADMIN_PASSWORD|admin123|password\s*[:=]\s*['"][^'"]{4,}/i.test(t),f)}});
