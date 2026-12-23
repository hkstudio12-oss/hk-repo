/**
 * Al Mukmin Therapy — simpan tempahan dari web booking ke Google Sheet.
 * Format lajur ikut sheet "Bekam Sports - Tempahan".
 *
 * Fail ini TIDAK perlu dimuat naik ke Netlify (ada PIN admin).
 *
 * Cara pasang (sekali sahaja):
 * 1. Buka Google Sheet tempahan > Extensions > Apps Script.
 * 2. Padam kod asal, tampal SEMUA kod dalam fail ini, tekan Save.
 * 3. Deploy > New deployment > pilih jenis "Web app".
 *      Execute as: Me
 *      Who has access: Anyone
 *    Tekan Deploy dan benarkan akses (Authorize).
 * 4. Salin "Web app URL" (berakhir dengan /exec) dan masukkan dalam
 *    CONFIG.sheetUrl dalam index.html.
 *
 * Bila kod ini dikemas kini: Deploy > Manage deployments > (pensel) Edit >
 * Version: New version > Deploy. URL /exec kekal sama.
 *
 * Web booking juga membaca slot yang sudah ditempah (GET ?date=yyyy-mm-dd)
 * supaya slot penuh tidak boleh dipilih. Hanya masa dan tempoh dihantar,
 * tiada nama atau nombor telefon. Tukar Status kepada "Batal" untuk
 * membuka semula slot.
 *
 * Setiap tempahan masuk sebagai satu baris baru dalam tab pertama sheet.
 * Baris tajuk dibuat automatik jika sheet masih kosong.
 */

const TZ = 'Asia/Kuala_Lumpur';

// KOD DAFTAR admin TIDAK disimpan dalam kod ini (repo GitHub boleh dilihat orang).
// Tetapkan dalam Apps Script: Project Settings (ikon gear) > Script Properties >
// Add script property:  ADMIN_PIN  =  kod daftar (sekurang-kurangnya 6 digit).
// Kod ini hanya untuk MENDAFTAR akaun admin baru. Admin log masuk dengan
// no. telefon + kata laluan sendiri. Akaun pertama yang didaftar = Pemilik.
// Akaun admin disimpan dalam tab "Admin" (kata laluan disimpan dalam bentuk hash).
const ADMIN_PIN = String(PropertiesService.getScriptProperties().getProperty('ADMIN_PIN') || '').trim();
const SESSION_SECONDS = 21600;   // log masuk sah 6 jam

// Susunan lajur: 9 lajur pertama sama seperti sheet Bekam Sports.
const COLUMNS = [
  ['Masa hantar',     d => Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss')],
  ['Nama',            d => d.namaPendek],
  ['Rawatan',         d => d.rawatan],
  ['Tarikh rawatan',  d => d.tarikh],          // yyyy-mm-dd
  ['Slot masa',       d => d.slot],            // cth. 3:00 ptg
  ['Jumlah (RM)',     d => Number(d.jumlah) || 0],
  ['Nama penuh',      d => d.nama],
  ['Telefon',         d => "'" + (d.telefon || '')],   // ' kekalkan 0 di depan
  ['Kod tempahan',    d => d.kod],             // cth. AM2112-1500A
  // Lajur tambahan (boleh buang jika tak perlu)
  ['Jantina',         d => d.jantina],
  ['Pilihan terapis', d => d.terapis],
  ['Catatan',         d => d.catatan],
  ['Tempoh (minit)',  d => Number(d.tempoh) || 60],
  ['Deposit',         d => d.deposit],
  ['Status',          d => d.sumber === 'Admin' ? 'Disahkan' : 'Baru'],  // tukar kepada "Batal" untuk buka semula slot
  ['Sumber',          d => d.sumber || 'Web'],
  ['Dimasukkan oleh', d => d.sumber === 'Admin' ? (d.adminNama || '') : 'Pelanggan (web)'],
  ['Dikemas kini oleh', d => ''],      // diisi bila admin ubah tempahan dari dashboard
];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.action === 'register') return reply(d.nonce, register(d));
    if (d.action === 'login') return reply(d.nonce, login(d));
    if (d.action === 'logout') { CacheService.getScriptCache().remove('tok:' + d.token); return json({ ok: true }); }
    if (d.action === 'user') return setUser(d);
    if (d.action === 'status') return setStatus(d);
    if (d.action === 'edit') return editBooking(d);
    if (d.action === 'delete') return deleteBooking(d);
    if (d.sumber === 'Admin') {
      const u = auth(d.token || d.admin);
      if (u.error) return json({ ok: false, error: u.error });
      d.adminNama = u.nama;
    }
    if (d.sumber !== 'Admin') d.sumber = 'Web';
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheets()[0];

    ensureHeader(sh);

    const row = COLUMNS.map(c => { const v = c[1](d); return v == null ? '' : v; });
    sh.appendRow(row);
    // Simpan tarikh rawatan sebagai teks supaya kekal format yyyy-mm-dd
    sh.getRange(sh.getLastRow(), 4).setNumberFormat('@').setValue(d.tarikh || '');
    return json({ ok: true, kod: d.kod });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function ensureHeader(sh) {
  const names = COLUMNS.map(c => c[0]);
  if (sh.getLastRow() === 0) sh.appendRow(names);
  else if (sh.getLastColumn() < names.length || sh.getRange(1, 1).getValue() !== names[0]) {
    sh.getRange(1, 1, 1, names.length).setValues([names]);
  }
  sh.getRange(1, 1, 1, names.length).setFontWeight('bold');
  sh.setFrozenRows(1);
}

// GET ?date=yyyy-mm-dd  ->  { ok, booked: [{ start: "15:30", dur: 60, g: "Lelaki", k: "gasgas" }] }
function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'data') return adminData(e.parameter);
  if (e && e.parameter && e.parameter.action === 'result') return result(e.parameter.nonce);
  if (e && e.parameter && e.parameter.action === 'users') return listUsers(e.parameter);
  const check = e && e.parameter && e.parameter.check;
  if (check) return json({ ok: true, found: hasBooking(check, e.parameter.tel || '') });
  const date = e && e.parameter && e.parameter.date;
  if (!date) return json({ ok: true, info: 'Al Mukmin Therapy booking endpoint' });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const v = sh.getDataRange().getValues();
  if (v.length < 2) return json({ ok: true, booked: [] });
  const h = v[0].map(String);
  const iD = h.indexOf('Tarikh rawatan'), iS = h.indexOf('Slot masa');
  const iT = h.indexOf('Tempoh (minit)'), iSt = h.indexOf('Status');
  const iJ = h.indexOf('Jantina'), iR = h.indexOf('Rawatan');
  if (iD < 0 || iS < 0) return json({ ok: true, booked: [] });
  const booked = [];
  for (let r = 1; r < v.length; r++) {
    const row = v[r];
    let d = row[iD];
    if (d instanceof Date) d = Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
    if (String(d).trim() !== date) continue;
    if (iSt >= 0 && /batal/i.test(String(row[iSt]))) continue;
    const m = parseSlot(row[iS]);
    if (m == null) continue;
    const rawatan = iR >= 0 ? String(row[iR]) : '';
    const g = iJ >= 0 && /^(Lelaki|Perempuan)$/.test(String(row[iJ])) ? String(row[iJ]) : '';
    const k = /gasgas/i.test(rawatan) ? 'gasgas' : /ruqyah/i.test(rawatan) ? 'ruqyah' : '';
    booked.push({ start: pad(Math.floor(m / 60)) + ':' + pad(m % 60), dur: (iT >= 0 && Number(row[iT])) || 60, g: g, k: k });
  }
  return json({ ok: true, booked: booked });
}

/* ===== Dashboard admin ===== */

/* ===== Akaun admin ===== */

function adminSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('Admin');
  if (!sh) {
    sh = ss.insertSheet('Admin');
    sh.appendRow(['Nama', 'Telefon', 'Hash', 'Salt', 'Peranan', 'Aktif', 'Didaftar', 'Log masuk terakhir']);
    sh.getRange(1, 1, 1, 8).setFontWeight('bold'); sh.setFrozenRows(1);
  }
  return sh;
}
function normPhone(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.indexOf('60') === 0) d = d.slice(1);
  return /^01\d{8,9}$/.test(d) ? d : '';
}
function hashPw(pw, salt) {
  let h = salt + '|' + pw;
  for (let i = 0; i < 300; i++) {
    h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8)
      .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
  }
  return h;
}
function findUser(sh, tel) {
  const v = sh.getDataRange().getValues();
  for (let r = 1; r < v.length; r++) if (String(v[r][1]).replace(/^'/, '') === tel) return { row: r + 1, v: v[r] };
  return null;
}
// Hasil register/login disimpan sekejap (60 saat) supaya web boleh membacanya dengan selamat.
function reply(nonce, obj) {
  if (/^[a-z0-9]{24,64}$/i.test(String(nonce || ''))) CacheService.getScriptCache().put('res:' + nonce, JSON.stringify(obj), 60);
  return json(obj);
}
function result(nonce) {
  const c = CacheService.getScriptCache(), k = 'res:' + nonce, v = c.get(k);
  if (!v) return json({ ok: false, pending: true });
  c.remove(k);
  return ContentService.createTextOutput(v).setMimeType(ContentService.MimeType.JSON);
}
function register(d) {
  const lock = checkPin(d.kod);
  if (lock) return { ok: false, error: lock === 'PIN admin salah' ? 'Kod daftar salah' : lock };
  const nama = String(d.nama || '').trim(), tel = normPhone(d.telefon), pw = String(d.password || '');
  if (nama.length < 2) return { ok: false, error: 'Isi nama penuh.' };
  if (!tel) return { ok: false, error: 'No. telefon tidak sah (cth. 012-345 6789).' };
  if (pw.length < 6) return { ok: false, error: 'Kata laluan sekurang-kurangnya 6 aksara.' };
  const sh = adminSheet();
  if (findUser(sh, tel)) return { ok: false, error: 'No. telefon ini sudah didaftar. Sila log masuk.' };
  const salt = Utilities.getUuid(), role = sh.getLastRow() < 2 ? 'Pemilik' : 'Admin';
  sh.appendRow([nama, "'" + tel, hashPw(pw, salt), salt, role, 'Ya', Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm'), '']);
  return login({ telefon: tel, password: pw });
}
function login(d) {
  const tel = normPhone(d.telefon), c = CacheService.getScriptCache();
  if (!tel) return { ok: false, error: 'No. telefon tidak sah.' };
  const fk = 'lf:' + tel, fails = Number(c.get(fk) || 0);
  if (fails >= 5) return { ok: false, error: 'Terlalu banyak cubaan salah. Cuba lagi selepas 15 minit.' };
  const sh = adminSheet(), u = findUser(sh, tel);
  if (!u || hashPw(String(d.password || ''), String(u.v[3])) !== String(u.v[2])) {
    c.put(fk, String(fails + 1), 900);
    return { ok: false, error: 'No. telefon atau kata laluan salah.' };
  }
  if (String(u.v[5]) !== 'Ya') return { ok: false, error: 'Akaun ini telah dinyahaktifkan. Hubungi pemilik.' };
  c.remove(fk);
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  c.put('tok:' + token, tel, SESSION_SECONDS);
  sh.getRange(u.row, 8).setValue(Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm'));
  return { ok: true, token: token, nama: String(u.v[0]), telefon: tel, peranan: String(u.v[4]), sah: SESSION_SECONDS };
}
// Semak token log masuk. Pulangkan { nama, telefon, peranan } atau { error }.
function auth(token) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ''))) return { error: 'Sila log masuk semula.' };
  const tel = CacheService.getScriptCache().get('tok:' + token);
  if (!tel) return { error: 'Sesi tamat. Sila log masuk semula.' };
  const u = findUser(adminSheet(), tel);
  if (!u || String(u.v[5]) !== 'Ya') return { error: 'Akaun tidak aktif. Sila log masuk semula.' };
  return { nama: String(u.v[0]), telefon: tel, peranan: String(u.v[4]) };
}
// GET ?action=users&token=  ->  senarai admin (tanpa kata laluan)
function listUsers(p) {
  const me = auth(p.token);
  if (me.error) return json({ ok: false, error: me.error, auth: true });
  const v = adminSheet().getDataRange().getValues();
  const users = v.slice(1).map(r => ({ nama: String(r[0]), telefon: String(r[1]).replace(/^'/, ''), peranan: String(r[4]), aktif: String(r[5]) === 'Ya', didaftar: String(r[6]), terakhir: String(r[7]) }));
  return json({ ok: true, users: users, me: me });
}
// POST { action: 'user', token, telefon, aktif | padam }  ->  Pemilik sahaja
function setUser(d) {
  const me = auth(d.token);
  if (me.error) return json({ ok: false, error: me.error });
  if (me.peranan !== 'Pemilik') return json({ ok: false, error: 'Hanya pemilik boleh mengurus admin.' });
  const tel = normPhone(d.telefon);
  if (!tel || tel === me.telefon) return json({ ok: false, error: 'Tidak boleh mengubah akaun sendiri.' });
  const sh = adminSheet(), u = findUser(sh, tel);
  if (!u) return json({ ok: false, error: 'Admin tidak dijumpai.' });
  if (d.padam) sh.deleteRow(u.row); else sh.getRange(u.row, 6).setValue(d.aktif ? 'Ya' : 'Tidak');
  return json({ ok: true });
}

// Semak kod daftar. Selepas 5 cubaan salah, semua cubaan disekat 15 minit.
function checkPin(pin) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('pinFails') || 0);
  if (fails >= 5) return 'Terlalu banyak cubaan PIN salah. Cuba lagi selepas 15 minit.';
  if (!ADMIN_PIN) return 'Kod daftar belum ditetapkan dalam Script Properties (ADMIN_PIN).';
  if (String(pin || '') !== ADMIN_PIN) { cache.put('pinFails', String(fails + 1), 900); return 'PIN admin salah'; }
  return '';
}

// GET ?action=data&pin=....  ->  semua tempahan (untuk dashboard admin sahaja)
function adminData(p) {
  const u = auth(p.token);
  if (u.error) return json({ ok: false, error: u.error, auth: true });
  const v = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0].getDataRange().getValues();
  if (v.length < 2) return json({ ok: true, rows: [] });
  const h = v[0].map(String);
  const rows = [];
  for (let r = 1; r < v.length; r++) {
    const o = {};
    h.forEach((k, i) => {
      let x = v[r][i];
      if (x instanceof Date) {
        x = k === 'Tarikh rawatan' ? Utilities.formatDate(x, TZ, 'yyyy-MM-dd')
          : k === 'Slot masa' ? Utilities.formatDate(x, TZ, 'h:mm a')
          : Utilities.formatDate(x, TZ, 'dd/MM/yyyy HH:mm:ss');
      }
      o[k] = x;
    });
    if (String(o['Kod tempahan'] || o['Nama penuh'] || '').trim()) rows.push(o);
  }
  return json({ ok: true, rows: rows, at: Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm') });
}

// Cari baris tempahan ikut kod + nombor telefon. Pulangkan nombor baris (1 = tajuk) atau -1.
function findRow(v, kod, tel) {
  const h = v[0].map(String), iK = h.indexOf('Kod tempahan'), iP = h.indexOf('Telefon');
  const digits = String(tel || '').replace(/\D/g, '');
  for (let r = v.length - 1; r >= 1; r--) {
    if (String(v[r][iK]) === String(kod) && String(v[r][iP]).replace(/\D/g, '') === digits) return r + 1;
  }
  return -1;
}
function stamp(d) { return String(d.adminNama || '').trim() + ' · ' + Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm'); }
function adminCheck(d) {
  const u = auth(d.token);
  if (u.error) return u.error;
  d.adminNama = u.nama;
  return '';
}

// POST { action: 'status', pin, adminNama, kod, telefon, status }
function setStatus(d) {
  const bad = adminCheck(d);
  if (bad) return json({ ok: false, error: bad });
  if (!/^(Baru|Disahkan|Selesai|Batal)$/.test(String(d.status))) return json({ ok: false, error: 'Status tidak sah' });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  ensureHeader(sh);
  const v = sh.getDataRange().getValues(), h = v[0].map(String);
  const row = findRow(v, d.kod, d.telefon);
  if (row < 0) return json({ ok: false, error: 'Tempahan tidak dijumpai' });
  sh.getRange(row, h.indexOf('Status') + 1).setValue(d.status);
  sh.getRange(row, h.indexOf('Dikemas kini oleh') + 1).setValue(stamp(d) + ' (status: ' + d.status + ')');
  return json({ ok: true });
}

// POST { action: 'edit', pin, adminNama, kod, telefon (asal), data: { nama, telefon, jantina, rawatan, tarikh, slot, tempoh, jumlah, deposit, status, catatan } }
function editBooking(d) {
  const bad = adminCheck(d);
  if (bad) return json({ ok: false, error: bad });
  const x = d.data || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x.tarikh)) || parseSlot(x.slot) == null) return json({ ok: false, error: 'Tarikh atau masa tidak sah' });
  if (!String(x.nama || '').trim() || String(x.telefon || '').replace(/\D/g, '').length < 9) return json({ ok: false, error: 'Nama atau telefon tidak sah' });
  if (x.status && !/^(Baru|Disahkan|Selesai|Batal)$/.test(String(x.status))) return json({ ok: false, error: 'Status tidak sah' });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  ensureHeader(sh);
  const v = sh.getDataRange().getValues(), h = v[0].map(String);
  const row = findRow(v, d.kod, d.telefon);
  if (row < 0) return json({ ok: false, error: 'Tempahan tidak dijumpai' });
  const nama = String(x.nama).trim(), w = nama.split(/\s+/);
  const set = {
    'Nama': w[1] ? w[0] + ' ' + w[1][0].toUpperCase() + '.' : w[0],
    'Nama penuh': nama,
    'Telefon': "'" + String(x.telefon).trim(),
    'Rawatan': String(x.rawatan || ''),
    'Slot masa': String(x.slot),
    'Tempoh (minit)': Number(x.tempoh) || 60,
    'Jumlah (RM)': Number(x.jumlah) || 0,
    'Jantina': String(x.jantina || ''),
    'Pilihan terapis': x.jantina === 'Perempuan' ? 'Terapis perempuan' : x.jantina === 'Lelaki' ? 'Terapis lelaki' : '',
    'Deposit': String(x.deposit || ''),
    'Catatan': String(x.catatan || ''),
    'Dikemas kini oleh': stamp(d)
  };
  if (x.status) set['Status'] = String(x.status);
  Object.keys(set).forEach(k => { const i = h.indexOf(k); if (i >= 0) sh.getRange(row, i + 1).setValue(set[k]); });
  const iD = h.indexOf('Tarikh rawatan');
  if (iD >= 0) sh.getRange(row, iD + 1).setNumberFormat('@').setValue(String(x.tarikh));
  return json({ ok: true });
}

// POST { action: 'delete', pin, adminNama, kod, telefon }
function deleteBooking(d) {
  const bad = adminCheck(d);
  if (bad) return json({ ok: false, error: bad });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const v = sh.getDataRange().getValues();
  const row = findRow(v, d.kod, d.telefon);
  if (row < 0) return json({ ok: false, error: 'Tempahan tidak dijumpai' });
  sh.deleteRow(row);
  return json({ ok: true });
}

// Ada tak tempahan dengan kod ini dan nombor telefon ini? (hanya jawab ya/tidak)
function hasBooking(kod, tel) {
  const v = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0].getDataRange().getValues();
  if (v.length < 2) return false;
  const h = v[0].map(String), iK = h.indexOf('Kod tempahan'), iP = h.indexOf('Telefon');
  const digits = String(tel).replace(/\D/g, '');
  for (let r = v.length - 1; r >= 1; r--) {
    if (String(v[r][iK]) === kod && String(v[r][iP]).replace(/\D/g, '') === digits) return true;
  }
  return false;
}

// "3:30 ptg" -> 930 (minit dari tengah malam)
function parseSlot(s) {
  if (s instanceof Date) return s.getHours() * 60 + s.getMinutes();
  const m = String(s).trim().match(/^(\d{1,2}):(\d{2})\s*(pg|ptg|mlm)?/i);
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (m[3] && /ptg|mlm/i.test(m[3])) h += 12;
  return h * 60 + Number(m[2]);
}

function pad(n) { return (n < 10 ? '0' : '') + n; }

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
