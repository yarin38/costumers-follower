/**
 * CRM שיחות שלא נענו — Backend Server
 * הפעלה: npm install && node server.js
 * פורט ברירת מחדל: 3000
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'db.json');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── DB helpers ───
function load() {
  if (!fs.existsSync(DB_FILE)) {
    const init = {
      contacts: [],
      settings: {
        waTemplate: 'שלום {שם}! 😊\nראיתי שהתקשרתם ולא הספקתי לענות.\nאשמח לחזור אליכם בהקדם!\nתודה!',
        bizName: 'העסק שלי',
        blocklist: []
      }
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(init, null, 2));
    return init;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function save(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function isBlocked(phone, blocklist = []) {
  const clean = phone.replace(/\D/g, '');
  return blocklist.some(b => b.phone.replace(/\D/g, '') === clean);
}

// ─── ROUTES ───

// 📡 Webhook — מקבל שיחה שלא נענתה מהטלפון
// POST /api/missed-call  { phone, name? }
app.post('/api/missed-call', (req, res) => {
  const { phone, name } = req.body;
  if (!phone) return res.status(400).json({ error: 'phone required' });

  const db = load();
  const { contacts, settings } = db;

  // בדיקת חסימה
  if (isBlocked(phone, settings.blocklist || [])) {
    console.log(`[BLOCKED] ${phone}`);
    return res.json({ success: true, action: 'blocked', reason: 'number is in blocklist' });
  }

  // בדוק אם קיים כבר
  const existing = contacts.find(c => c.phone.replace(/\D/g, '') === phone.replace(/\D/g, ''));
  if (existing) {
    existing.logs.push({ type: 'call', text: 'שיחה נכנסת נוספת שלא נענתה', ts: Date.now() });
    if (existing.status === 'done') existing.status = 'new';
    save(db);
    console.log(`[REPEAT] ${phone} → updated existing contact`);
    return res.json({ success: true, action: 'updated', contact: existing });
  }

  // צור לקוח חדש
  const contact = {
    id: 'c_' + Date.now(),
    name: name || 'לא ידוע',
    phone,
    status: 'new',
    notes: '',
    topic: '',
    createdAt: Date.now(),
    waSent: false,
    logs: [{ type: 'call', text: 'שיחה נכנסת שלא נענתה — נוספה אוטומטית', ts: Date.now() }]
  };

  contacts.unshift(contact);
  save(db);
  console.log(`[NEW] ${phone} (${name || 'unknown'}) → added`);

  // החזר גם את הודעת WA המוכנה
  const waText = (settings.waTemplate || '')
    .replace('{שם}', contact.name === 'לא ידוע' ? 'שלום' : contact.name)
    .replace('{טלפון}', phone);

  res.json({
    success: true,
    action: 'created',
    contact,
    wa: { text: waText, phone: phone.replace(/[-\s]/g, '').replace(/^0/, '972') }
  });
});

// GET /api/contacts
app.get('/api/contacts', (req, res) => res.json(load().contacts));

// PUT /api/contacts/:id
app.put('/api/contacts/:id', (req, res) => {
  const db = load();
  const idx = db.contacts.findIndex(c => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  db.contacts[idx] = { ...db.contacts[idx], ...req.body };
  save(db);
  res.json(db.contacts[idx]);
});

// DELETE /api/contacts/:id
app.delete('/api/contacts/:id', (req, res) => {
  const db = load();
  db.contacts = db.contacts.filter(c => c.id !== req.params.id);
  save(db);
  res.json({ success: true });
});

// GET/PUT /api/settings
app.get('/api/settings', (req, res) => res.json(load().settings));
app.put('/api/settings', (req, res) => {
  const db = load();
  db.settings = { ...db.settings, ...req.body };
  save(db);
  res.json(db.settings);
});

// Health check
app.get('/health', (req, res) => res.json({ ok: true, contacts: load().contacts.length }));

app.listen(PORT, () => {
  console.log(`\n✅ CRM Server running → http://localhost:${PORT}`);
  console.log(`📡 Webhook endpoint   → POST http://localhost:${PORT}/api/missed-call`);
  console.log(`📋 Contacts API       → GET  http://localhost:${PORT}/api/contacts\n`);
});
