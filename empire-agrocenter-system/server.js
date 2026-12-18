'use strict';
const express=require('express'),crypto=require('crypto'),path=require('path'),fs=require('fs'),{DatabaseSync}=require('node:sqlite');
const ROLES=['admin','manager','staff'];
const hashPw=pw=>{const s=crypto.randomBytes(16).toString('hex');return s+':'+crypto.scryptSync(pw,s,64).toString('hex')};
const okPw=(pw,h)=>{const[s,k]=h.split(':'),a=Buffer.from(k,'hex'),b=crypto.scryptSync(pw,s,64);return a.length===b.length&&crypto.timingSafeEqual(a,b)};
const DUMMY=hashPw('x');

function createApp(dbFile){
  const db=new DatabaseSync(dbFile);db.exec('PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;');
  const tx=fn=>(...a)=>{db.exec('BEGIN');try{const r=fn(...a);db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
  db.exec(`
  CREATE TABLE IF NOT EXISTS branches(id INTEGER PRIMARY KEY,name TEXT NOT NULL,location TEXT,phone TEXT,active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,category TEXT NOT NULL,name TEXT NOT NULL,description TEXT,price REAL DEFAULT 0,stock INTEGER,img TEXT,image_url TEXT,active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,name TEXT,role TEXT NOT NULL,pass TEXT NOT NULL,active INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY,user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,exp INTEGER);`);
  // first-run data: catalogue + one branch (edit both in the admin dashboard)
  if(!db.prepare('SELECT 1 FROM products').get()){
    const f=path.join(__dirname,'seed.json');
    if(fs.existsSync(f)){const ins=db.prepare('INSERT INTO products(category,name,price,stock,img) VALUES(?,?,?,?,?)');
      tx(l=>l.forEach(p=>ins.run(p.category,p.name,p.price,p.stock,p.img)))(JSON.parse(fs.readFileSync(f)))}}
  db.prepare("UPDATE products SET img='layers' WHERE name LIKE 'Layers Mash%' AND img='feed'").run(); // photo update for existing databases
  db.prepare("UPDATE products SET name='Layers Mash (Unga) 70kg' WHERE name='Layers Mash 70kg'").run(); // rename for existing databases
  db.prepare("UPDATE products SET name='Layers Mash (Unga) 50kg' WHERE name='Layers Mash (Unga) 70kg'").run();
  db.prepare("UPDATE products SET name='Chick Mash 50kg',img='chick' WHERE name='Chick Mash 70kg'").run();
  db.prepare("UPDATE products SET name='Pig Finisher 50kg',img='pig' WHERE name='Pig Finisher 70kg'").run();
  db.prepare("UPDATE products SET name='Mineral Lick Block (For Maziwa, Joto, Dry cow, Ndama)' WHERE name='Mineral Lick Block'").run();
  db.prepare("UPDATE products SET img='lick' WHERE name LIKE 'Mineral Lick Block%'").run();
  db.prepare("UPDATE products SET name='Starter Crumbs',img='crumbs' WHERE name='Broiler Starter 50kg'").run();
  if(!db.prepare('SELECT 1 FROM branches').get())db.prepare('INSERT INTO branches(name,location) VALUES(?,?)').run('Main Branch','Update in admin');
  // the first admin comes from environment variables, never from front-end code
  const {ADMIN_EMAIL:ae,ADMIN_PASSWORD:ap}=process.env;
  if(!db.prepare("SELECT 1 FROM users WHERE role='admin'").get()){
    if(ae&&ap&&ap.length>=10)db.prepare('INSERT INTO users(email,name,role,pass) VALUES(?,?,?,?)').run(ae.toLowerCase(),'Administrator','admin',hashPw(ap));
    else console.warn('No admin user yet: set ADMIN_EMAIL and ADMIN_PASSWORD (10+ chars) and restart.');}

  const app=express();app.disable('x-powered-by');app.use(express.json({limit:'100kb'}));
  app.use((q,s,n)=>{s.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin'});n()});
  const cookie=q=>Object.fromEntries((q.headers.cookie||'').split(';').map(c=>c.trim().split('=')).filter(x=>x[0]&&x[1]));
  const userOf=q=>{const sid=cookie(q).sid;return sid&&db.prepare('SELECT u.id,u.email,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.sid=? AND s.exp>? AND u.active=1').get(sid,Date.now())};
  const auth=(...roles)=>(q,s,n)=>{const u=userOf(q);if(!u)return s.status(401).json({error:'Login required'});if(roles.length&&!roles.includes(u.role))return s.status(403).json({error:'Not allowed for your role'});q.user=u;n()};
  const bad=(s,m,c=400)=>s.status(c).json({error:m});
  // state-changing admin calls need a custom header: cross-site pages cannot send it
  app.use('/api/admin',(q,s,n)=>(q.method!=='GET'&&q.path!=='/login'&&q.headers['x-requested-with']!=='fetch')?bad(s,'Missing header',403):n());

  /* ---------- public ---------- */
  const PUB='id,category,name,description,price,stock,img,image_url';
  app.get('/api/products',(q,s)=>s.json(db.prepare(`SELECT ${PUB} FROM products WHERE active=1 ORDER BY category,id`).all()));
  app.get('/api/branches',(q,s)=>s.json(db.prepare('SELECT id,name,location,phone FROM branches WHERE active=1').all()));
  /* ---------- admin auth ---------- */
  const fails=new Map();
  app.post('/api/admin/login',(q,s)=>{const email=String((q.body||{}).email||'').toLowerCase(),pw=String((q.body||{}).password||''),k=q.ip+'|'+email,f=fails.get(k)||{n:0,t:Date.now()};
    if(Date.now()-f.t>9e5){f.n=0;f.t=Date.now()}if(f.n>=5)return bad(s,'Too many attempts. Try again in 15 minutes.',429);
    const u=db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email),ok=okPw(pw,u?u.pass:DUMMY)&&u;
    if(!ok){f.n++;fails.set(k,f);return bad(s,'Wrong email or password',401)}
    fails.delete(k);const sid=crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(sid,u.id,Date.now()+8*36e5);
    s.set('Set-Cookie',`sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.NODE_ENV==='production'?'; Secure':''}`);
    s.json({name:u.name,role:u.role})});
  app.post('/api/admin/logout',(q,s)=>{const sid=cookie(q).sid;if(sid)db.prepare('DELETE FROM sessions WHERE sid=?').run(sid);s.set('Set-Cookie','sid=; Max-Age=0; Path=/');s.json({ok:1})});
  app.get('/api/admin/me',auth(),(q,s)=>s.json(q.user));
  app.get('/admin',(q,s)=>userOf(q)?s.sendFile(path.join(__dirname,'views','admin.html')):s.redirect('/admin-login.html'));

  /* ---------- admin data (role-based) ---------- */
  const ALL=auth('admin','manager','staff'),MGR=auth('admin','manager'),ADM=auth('admin');
  const CATS=['fertilizer','seeds','feeds','advice'];
  const prod=b=>{const n=String(b.name||'').trim(),p=+b.price||0,st=b.stock===''||b.stock==null?null:+b.stock;
    if(!n||!CATS.includes(b.category)||p<0||(st!==null&&(!Number.isInteger(st)||st<0)))return null;
    return [b.category,n,String(b.description||'').slice(0,500),p,st,b.image_url?String(b.image_url).slice(0,300):null,b.active===false||b.active===0?0:1]};
  app.get('/api/admin/products',MGR,(q,s)=>s.json(db.prepare('SELECT * FROM products ORDER BY category,id').all()));
  app.post('/api/admin/products',MGR,(q,s)=>{const v=prod(q.body||{});if(!v)return bad(s,'Invalid product');
    s.status(201).json({id:db.prepare('INSERT INTO products(category,name,description,price,stock,image_url,active) VALUES(?,?,?,?,?,?,?)').run(...v).lastInsertRowid})});
  app.put('/api/admin/products/:id',MGR,(q,s)=>{const v=prod(q.body||{});if(!v)return bad(s,'Invalid product');
    s.json({changed:db.prepare('UPDATE products SET category=?,name=?,description=?,price=?,stock=?,image_url=?,active=? WHERE id=?').run(...v,+q.params.id).changes})});
  app.delete('/api/admin/products/:id',MGR,(q,s)=>s.json({changed:db.prepare('DELETE FROM products WHERE id=?').run(+q.params.id).changes}));
  const brn=b=>{const n=String(b.name||'').trim();return n?[n,String(b.location||'').slice(0,200),String(b.phone||'').slice(0,30),b.active===false||b.active===0?0:1]:null};
  app.get('/api/admin/branches',ALL,(q,s)=>s.json(db.prepare('SELECT * FROM branches').all()));
  app.post('/api/admin/branches',MGR,(q,s)=>{const v=brn(q.body||{});if(!v)return bad(s,'Branch name required');s.status(201).json({id:db.prepare('INSERT INTO branches(name,location,phone,active) VALUES(?,?,?,?)').run(...v).lastInsertRowid})});
  app.put('/api/admin/branches/:id',MGR,(q,s)=>{const v=brn(q.body||{});if(!v)return bad(s,'Branch name required');s.json({changed:db.prepare('UPDATE branches SET name=?,location=?,phone=?,active=? WHERE id=?').run(...v,+q.params.id).changes})});
  app.delete('/api/admin/branches/:id',MGR,(q,s)=>{try{s.json({changed:db.prepare('DELETE FROM branches WHERE id=?').run(+q.params.id).changes})}catch(e){bad(s,'Branch has orders: mark it inactive instead',409)}});
  app.get('/api/admin/users',ADM,(q,s)=>s.json(db.prepare('SELECT id,email,name,role,active FROM users').all()));
  app.post('/api/admin/users',ADM,(q,s)=>{const b=q.body||{},e=String(b.email||'').toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)||!ROLES.includes(b.role)||String(b.password||'').length<10)return bad(s,'Need email, role and a 10+ character password');
    try{s.status(201).json({id:db.prepare('INSERT INTO users(email,name,role,pass) VALUES(?,?,?,?)').run(e,String(b.name||e).slice(0,80),b.role,hashPw(b.password)).lastInsertRowid})}catch(x){bad(s,'Email already used',409)}});
  app.put('/api/admin/users/:id',ADM,(q,s)=>{if(+q.params.id===q.user.id)return bad(s,'You cannot change your own account here');
    s.json({changed:db.prepare('UPDATE users SET active=? WHERE id=?').run((q.body||{}).active?1:0,+q.params.id).changes})});

  app.use(express.static(path.join(__dirname,'public')));
  app.close=()=>db.close();app.db=db;return app;
}
module.exports={createApp};
if(require.main===module){fs.mkdirSync('data',{recursive:true});
  const app=createApp(process.env.DB_FILE||'data/empire.db');
  app.listen(process.env.PORT||3000,()=>console.log('Empire Agrocenter running on port '+(process.env.PORT||3000)));}
