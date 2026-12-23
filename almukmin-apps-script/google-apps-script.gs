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

// PIN admin TIDAK disimpan dalam kod ini (repo GitHub boleh dilihat orang).
// Tetapkan dalam Apps Script: Project Settings (ikon gear) > Script Properties >
// Add script property:  ADMIN_PIN  =  PIN baru anda (sekurang-kurangnya 6 digit).
// Selagi ADMIN_PIN belum ditetapkan, mod admin dan dashboard tidak boleh dibuka.
const ADMIN_PIN = String(PropertiesService.getScriptProperties().getProperty('ADMIN_PIN') || '').trim();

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
];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.action === 'status') return setStatus(d);
    if (d.sumber === 'Admin') { const bad = checkPin(d.admin); if (bad) return json({ ok: false, error: bad }); }
    if (d.sumber === 'Admin' && !String(d.adminNama || '').trim()) return json({ ok: false, error: 'Nama admin kosong' });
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

// Semak PIN. Selepas 5 cubaan salah, semua cubaan disekat 15 minit.
function checkPin(pin) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('pinFails') || 0);
  if (fails >= 5) return 'Terlalu banyak cubaan PIN salah. Cuba lagi selepas 15 minit.';
  if (!ADMIN_PIN) return 'PIN admin belum ditetapkan dalam Script Properties.';
  if (String(pin || '') !== ADMIN_PIN) { cache.put('pinFails', String(fails + 1), 900); return 'PIN admin salah'; }
  return '';
}

// GET ?action=data&pin=....  ->  semua tempahan (untuk dashboard admin sahaja)
function adminData(p) {
  const bad = checkPin(p.pin);
  if (bad) return json({ ok: false, error: bad });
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

// POST { action: 'status', pin, kod, telefon, status }  ->  tukar Status tempahan
function setStatus(d) {
  const bad = checkPin(d.pin);
  if (bad) return json({ ok: false, error: bad });
  if (!/^(Baru|Disahkan|Selesai|Batal)$/.test(String(d.status))) return json({ ok: false, error: 'Status tidak sah' });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  ensureHeader(sh);
  const v = sh.getDataRange().getValues(), h = v[0].map(String);
  const iK = h.indexOf('Kod tempahan'), iP = h.indexOf('Telefon'), iS = h.indexOf('Status');
  const digits = String(d.telefon || '').replace(/\D/g, '');
  for (let r = v.length - 1; r >= 1; r--) {
    if (String(v[r][iK]) === d.kod && String(v[r][iP]).replace(/\D/g, '') === digits) {
      sh.getRange(r + 1, iS + 1).setValue(d.status);
      return json({ ok: true });
    }
  }
  return json({ ok: false, error: 'Tempahan tidak dijumpai' });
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
