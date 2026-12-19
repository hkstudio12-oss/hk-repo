/**
 * Al Mukmin Therapy — simpan tempahan dari web booking ke Google Sheet.
 * Format lajur ikut sheet "Bekam Sports - Tempahan".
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
 * Setiap tempahan masuk sebagai satu baris baru dalam tab SHEET_NAME.
 * Tab dan baris tajuk dibuat automatik jika belum ada.
 */

const SHEET_NAME = 'Tempahan';
const TZ = 'Asia/Kuala_Lumpur';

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
];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const d = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);

    if (sh.getLastRow() === 0) {
      sh.appendRow(COLUMNS.map(c => c[0]));
      sh.getRange(1, 1, 1, COLUMNS.length).setFontWeight('bold');
      sh.setFrozenRows(1);
    }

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

function doGet() {
  return json({ ok: true, info: 'Al Mukmin Therapy booking endpoint' });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
