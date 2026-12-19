/**
 * Al Mukmin Therapy — simpan tempahan dari web booking ke Google Sheet.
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
 * Setiap tempahan akan masuk sebagai satu baris baru dalam tab SHEET_NAME.
 * Tab dan baris tajuk dibuat automatik jika belum ada.
 */

const SHEET_NAME = 'Tempahan';

// Susunan lajur. Ubah susunan / nama di sini supaya sama dengan sheet anda.
const COLUMNS = [
  ['Masa Tempahan',  d => new Date()],
  ['Tarikh Rawatan', d => d.tarikh],
  ['Masa',           d => d.masa],
  ['Nama',           d => d.nama],
  ['No. Telefon',    d => "'" + (d.telefon || '')],   // ' kekalkan 0 di depan
  ['Jantina',        d => d.jantina],
  ['Kategori',       d => d.kategori],
  ['Rawatan',        d => d.rawatan],
  ['Rawatan Utama',  d => d.rawatanUtama],
  ['Add-on',         d => d.addon],
  ['Jumlah (RM)',    d => d.jumlah],
  ['Pilihan Terapis',d => d.terapis],
  ['Catatan',        d => d.catatan],
  ['Status',         d => 'Baru'],
  ['ID',             d => d.id],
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

    // Elak baris berganda jika butang ditekan dua kali
    if (d.id) {
      const idCol = COLUMNS.findIndex(c => c[0] === 'ID') + 1;
      const last = sh.getLastRow();
      if (idCol > 0 && last > 1) {
        const ids = sh.getRange(2, idCol, last - 1, 1).getValues().flat();
        if (ids.indexOf(d.id) !== -1) return json({ ok: true, duplicate: true });
      }
    }

    sh.appendRow(COLUMNS.map(c => c[1](d) ?? ''));
    return json({ ok: true });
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
