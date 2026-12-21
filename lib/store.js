import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

export function openStore(root, { memory = false } = {}) {
  if (!memory) mkdirSync(path.join(root, 'data'), {recursive:true});
  const db = new DatabaseSync(memory ? ':memory:' : path.join(root,'data','resumetric.sqlite'));
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS partners (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS promos (code TEXT PRIMARY KEY, partner_id INTEGER REFERENCES partners(id), discount INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY, user_id TEXT, date TEXT NOT NULL, promo TEXT, amount INTEGER NOT NULL, partner_id INTEGER, commission INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, payout_status TEXT NOT NULL DEFAULT 'начислено');`);
  if (!db.prepare('SELECT count(*) n FROM partners').get().n) db.prepare('INSERT INTO partners(name) VALUES(?)').run('Демо-партнёр');
  db.prepare('INSERT OR IGNORE INTO promos(code,partner_id,discount) VALUES(?,?,?)').run(config.promo,1,config.discountPercent);
  function quote(rawPromo) {
    const promo=String(rawPromo||'').trim().toUpperCase();
    const found=promo ? db.prepare('SELECT * FROM promos WHERE code=?').get(promo) : null;
    if (promo && !found) throw Error('Промокод не найден.');
    const discount=found?.discount || 0;
    return {promo,discount,amount:Math.round(config.price*(100-discount)/100),partnerId:found?.partner_id || null,commission:found ? Math.round(config.price*config.partnerPercent/100) : 0};
  }
  return {
    user(id,name) { db.prepare('INSERT OR IGNORE INTO users VALUES(?,?,?)').run(String(id).slice(0,100),String(name).slice(0,80),new Date().toISOString()); },
    quote(rawPromo) { const result=quote(rawPromo); return {promo:result.promo,discount:result.discount,amount:result.amount}; },
    paymentStatus(userId) { return Boolean(db.prepare("SELECT id FROM payments WHERE user_id=? AND status='demo' LIMIT 1").get(String(userId||''))); },
    pay(userId,rawPromo) {
      if (!db.prepare('SELECT id FROM users WHERE id=?').get(String(userId||''))) throw Error('Сначала войдите в демо-профиль.');
      const previous=db.prepare("SELECT id,amount,commission FROM payments WHERE user_id=? AND status='demo' ORDER BY id LIMIT 1").get(String(userId));
      if(previous)return {id:previous.id,amount:previous.amount,commission:previous.commission,alreadyPaid:true};
      const price=quote(rawPromo);
      const result=db.prepare('INSERT INTO payments(user_id,date,promo,amount,partner_id,commission,status) VALUES(?,?,?,?,?,?,?)').run(String(userId||'').slice(0,100),new Date().toISOString(),price.promo,price.amount,price.partnerId,price.commission,'demo');
      return {id:Number(result.lastInsertRowid),amount:price.amount,commission:price.commission,alreadyPaid:false};
    },
    list() { return { users:db.prepare('SELECT * FROM users ORDER BY created_at DESC').all(), partners:db.prepare('SELECT * FROM partners ORDER BY id').all(), promos:db.prepare('SELECT promos.*,partners.name partner FROM promos LEFT JOIN partners ON partners.id=promos.partner_id ORDER BY code').all(), payments:db.prepare('SELECT payments.*,partners.name partner FROM payments LEFT JOIN partners ON partners.id=payments.partner_id ORDER BY payments.id DESC').all() }; },
    addPartner(name) { const n=String(name||'').trim(); if(!n || n.length>100) throw Error('Укажите имя партнёра.'); db.prepare('INSERT INTO partners(name) VALUES(?)').run(n); },
    addPromo(code,partnerId,discount) { const c=String(code||'').trim().toUpperCase(); const d=Number(discount); if(!/^[A-Z0-9_-]{2,30}$/.test(c)|| !Number.isInteger(d)||d<0||d>100 || !db.prepare('SELECT id FROM partners WHERE id=?').get(Number(partnerId))) throw Error('Проверьте код, партнёра и скидку от 0 до 100.'); db.prepare('INSERT INTO promos(code,partner_id,discount) VALUES(?,?,?)').run(c,Number(partnerId),d); },
    markPaid(id) { db.prepare("UPDATE payments SET payout_status='выплачено' WHERE id=? AND partner_id IS NOT NULL").run(Number(id)); },
    close() {db.close();}
  };
}
