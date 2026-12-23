/* Al Mukmin Therapy — dashboard admin.
   Dimuat hanya dalam mod admin (/admin). Semua data dibaca dari Google Sheet
   melalui Apps Script dan dilindungi PIN admin. */
{
const A = { pin: "", rows: [], at: 0, stamp: "", tab: "dash", period: "month", month: "", slotMonth: "", day: "", q: "", sort: "last", busy: false };
const STATUS = ["Baru", "Disahkan", "Selesai", "Batal"];
const MONTHS_FULL = ["Januari", "Februari", "Mac", "April", "Mei", "Jun", "Julai", "Ogos", "September", "Oktober", "November", "Disember"];
const views = $("adminViews"), tabs = $("atabs");

/* ---------- Bantuan ---------- */
const todayKey = () => dateKey(new Date());
function addDays(k, n) { const [y, m, d] = k.split("-").map(Number); const t = new Date(y, m - 1, d + n); return dateKey(t); }
function dow(k) { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d).getDay(); }
function monthEnd(ym) { const [y, m] = ym.split("-").map(Number); return dateKey(new Date(y, m, 0)); }
function shortDate(k) { const [y, m, d] = k.split("-").map(Number); return DAYS[dow(k)].slice(0, 3) + " " + d + " " + MONTHS[m - 1]; }
function monthLabel(ym) { const [y, m] = ym.split("-").map(Number); return MONTHS_FULL[m - 1] + " " + y; }
function shiftMonth(ym, n) { const [y, m] = ym.split("-").map(Number); const t = new Date(y, m - 1 + n, 1); return t.getFullYear() + "-" + pad2(t.getMonth() + 1); }
function slotMin(s) {
  const m = String(s || "").trim().match(/^(\d{1,2}):(\d{2})\s*(pg|ptg|mlm|am|pm)?/i);
  if (!m) return null;
  let h = +m[1] % 12; if (m[3] && /ptg|mlm|pm/i.test(m[3])) h += 12;
  return h * 60 + +m[2];
}
const digits = (t) => String(t || "").replace(/\D/g, "");
function waLink(t, text) { let d = digits(t); if (d.startsWith("0")) d = "6" + d; return "https://wa.me/" + d + (text ? "?text=" + encodeURIComponent(text) : ""); }
const money = (n) => "RM" + Math.round(n).toLocaleString("en-MY");

function norm(r) {
  const tarikh = String(r["Tarikh rawatan"] || "").trim();
  return {
    kod: String(r["Kod tempahan"] || ""), masa: String(r["Masa hantar"] || ""),
    nama: String(r["Nama penuh"] || r["Nama"] || "").trim(), telefon: String(r["Telefon"] || "").replace(/^'/, ""),
    rawatan: String(r["Rawatan"] || ""), tarikh, slot: String(r["Slot masa"] || ""), start: slotMin(r["Slot masa"]),
    tempoh: Number(r["Tempoh (minit)"]) || 60, jumlah: Number(r["Jumlah (RM)"]) || 0, deposit: String(r["Deposit"] || ""),
    status: STATUS.includes(String(r["Status"])) ? String(r["Status"]) : "Baru", sumber: String(r["Sumber"] || "Web"),
    oleh: String(r["Dimasukkan oleh"] || ""), jantina: String(r["Jantina"] || ""), catatan: String(r["Catatan"] || "")
  };
}
const live = (r) => r.status !== "Batal";
const kindOfRow = (r) => /gasgas/i.test(r.rawatan) ? "gasgas" : /ruqyah/i.test(r.rawatan) ? "ruqyah" : "";

function csv(name, head, rows) {
  const q = (v) => { const s = String(v ?? ""); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const text = "\ufeff" + [head, ...rows].map(r => r.map(q).join(",")).join("\r\n");
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ---------- Data ---------- */
async function load(force) {
  if (!force && A.rows.length && Date.now() - A.at < 30000) return true;
  A.busy = true; renderStatusLine();
  try {
    const r = await fetch(CONFIG.sheetUrl + "?action=data&pin=" + encodeURIComponent(A.pin));
    const j = await r.json();
    if (!j.ok) { A.busy = false; return j.error || "Gagal"; }
    A.rows = (j.rows || []).map(norm); A.at = Date.now(); A.stamp = j.at || "";
    A.busy = false; return true;
  } catch { A.busy = false; return "Tiada sambungan ke Google Sheet. Semak internet dan cuba lagi."; }
}
async function setStatus(r, status) {
  const old = r.status; r.status = status; render();
  try {
    await fetch(CONFIG.sheetUrl, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "status", pin: A.pin, kod: r.kod, telefon: r.telefon, status }) });
    await new Promise(res => setTimeout(res, 1200));
    const ok = await load(true);
    const now = A.rows.find(x => x.kod === r.kod && digits(x.telefon) === digits(r.telefon));
    if (ok !== true || !now || now.status !== status) throw 0;
    toast("Status " + r.kod + " ditukar kepada " + status + ".");
  } catch { r.status = old; toast("Status tidak dapat ditukar. Cuba lagi.", true); }
  render();
}
let toastT;
function toast(msg, bad) {
  let t = $("aToast"); if (!t) { t = el("div", { id: "aToast", class: "a-toast", role: "status" }); document.body.append(t); }
  t.textContent = msg; t.className = "a-toast show" + (bad ? " bad" : "");
  clearTimeout(toastT); toastT = setTimeout(() => { t.className = "a-toast"; }, 3200);
}

/* ---------- Kerangka ---------- */
function showTab(t) {
  A.tab = t;
  [...tabs.querySelectorAll("button")].forEach(b => b.setAttribute("aria-selected", String(b.dataset.t === t)));
  const book = t === "book";
  document.querySelector("main.layout").hidden = !book; $("bar").hidden = !book; views.hidden = book;
  document.querySelector(".progress-wrap").hidden = !book;
  if (book) return;
  render();
  load(false).then(ok => {
    if (ok !== true && /PIN|cubaan/.test(ok)) { A.pin = ""; try { sessionStorage.removeItem("amPin"); } catch {} return renderLogin(ok); }
    if (ok !== true) toast(ok, true);
    render();
  });
}
function renderStatusLine() {
  const s = $("aStamp"); if (!s) return;
  s.textContent = A.busy ? "Mengemas kini…" : A.stamp ? "Data dikemas kini " + A.stamp : "";
}
function toolbar(...kids) {
  return el("div", { class: "a-tools" }, kids, el("span", { class: "a-stamp", id: "aStamp" }),
    el("button", { class: "a-btn", type: "button", onclick: async () => { const ok = await load(true); if (ok !== true) toast(ok, true); render(); } }, "Muat semula"));
}
function render() {
  if (!A.pin) return renderLogin();
  if (A.tab === "dash") renderDash(); else if (A.tab === "slot") renderSlots(); else if (A.tab === "cust") renderCust();
  renderStatusLine();
}

/* ---------- Log masuk ---------- */
function renderLogin(err) {
  tabs.hidden = true; document.querySelector("main.layout").hidden = true; $("bar").hidden = true; views.hidden = false;
  document.querySelector(".progress-wrap").hidden = true;
  const pin = el("input", { id: "aLoginPin", type: "password", inputmode: "numeric", autocomplete: "current-password", placeholder: "PIN admin" });
  const msg = el("p", { class: "a-err", role: "alert" }, err || "");
  const go = async () => {
    if (!pin.value.trim()) return;
    A.pin = pin.value.trim(); btn.disabled = true; btn.textContent = "Menyemak…";
    const ok = await load(true);
    if (ok !== true) { A.pin = ""; btn.disabled = false; btn.textContent = "Masuk"; msg.textContent = ok; return; }
    try { sessionStorage.setItem("amPin", A.pin); } catch {}
    $("aPin").value = A.pin; tabs.hidden = false; showTab("dash");
  };
  const btn = el("button", { class: "btn btn-primary", type: "button", onclick: go }, "Masuk");
  pin.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  views.replaceChildren(el("div", { class: "a-login panel" },
    el("h2", {}, "Log masuk admin"), el("p", {}, "Masukkan PIN admin untuk melihat tempahan, jualan dan data pelanggan."),
    el("div", { class: "field" }, el("label", { for: "aLoginPin" }, "PIN admin"), pin), msg, btn));
  pin.focus();
}

/* ---------- Dashboard ---------- */
function periodRange() {
  const t = todayKey(), ym = t.slice(0, 7);
  if (A.period === "today") return [t, t, "Hari ini"];
  if (A.period === "week") { const a = addDays(t, -((dow(t) + 6) % 7)); return [a, addDays(a, 6), "Minggu ini"]; }
  if (A.period === "prev") { const p = shiftMonth(ym, -1); return [p + "-01", monthEnd(p), monthLabel(p)]; }
  if (A.period === "pick" && A.month) return [A.month + "-01", monthEnd(A.month), monthLabel(A.month)];
  return [ym + "-01", monthEnd(ym), monthLabel(ym)];
}
function kpi(label, value, sub) { return el("div", { class: "a-kpi" }, el("span", { class: "k" }, label), el("strong", { class: "num" }, value), sub ? el("span", { class: "s" }, sub) : null); }
function bars(items, fmt) {
  const max = Math.max(1, ...items.map(i => i.v));
  return el("div", { class: "a-bars" }, items.map(i => el("div", { class: "a-bar" },
    el("span", { class: "l" }, i.l), el("span", { class: "t" }, el("i", { style: "width:" + (i.v / max * 100).toFixed(1) + "%" })), el("span", { class: "v" }, fmt(i)))));
}
function statusSelect(r) {
  const s = el("select", { class: "a-status s-" + r.status.toLowerCase(), "aria-label": "Status " + r.kod,
    onchange: (e) => setStatus(r, e.target.value) }, STATUS.map(x => { const o = el("option", {}, x); o.selected = x === r.status; return o; }));
  return s;
}
function bookingList(list) {
  if (!list.length) return el("p", { class: "a-empty" }, "Tiada tempahan dalam tempoh ini.");
  return el("div", { class: "a-list" }, list.map(r => el("div", { class: "a-item" + (r.status === "Batal" ? " batal" : "") },
    el("div", { class: "a-when" }, el("b", {}, shortDate(r.tarikh)), el("span", {}, r.slot)),
    el("div", { class: "a-who" }, el("b", {}, r.nama || "-"),
      el("a", { href: waLink(r.telefon), target: "_blank", rel: "noopener" }, r.telefon),
      el("span", { class: "a-meta" }, r.rawatan),
      el("span", { class: "a-meta" }, [r.kod, r.deposit && "Deposit: " + r.deposit, r.sumber === "Admin" ? "Admin: " + r.oleh : "Web"].filter(Boolean).join(" · "))),
    el("div", { class: "a-amt" }, el("b", { class: "num" }, money(r.jumlah)), statusSelect(r)))));
}
function renderDash() {
  const [a, b, label] = periodRange();
  const inP = A.rows.filter(r => r.tarikh >= a && r.tarikh <= b);
  const ok = inP.filter(live), batal = inP.length - ok.length;
  const sales = ok.reduce((s, r) => s + r.jumlah, 0);
  const cust = new Set(ok.map(r => digits(r.telefon) || r.nama)).size;

  const chips = [["today", "Hari ini"], ["week", "Minggu ini"], ["month", "Bulan ini"], ["prev", "Bulan lepas"]].map(([k, t]) =>
    el("button", { class: "chip", type: "button", role: "radio", "aria-checked": String(A.period === k), onclick: () => { A.period = k; render(); } }, t));
  const pick = el("input", { type: "month", class: "a-month", "aria-label": "Pilih bulan", value: A.period === "pick" ? A.month : "",
    onchange: (e) => { if (e.target.value) { A.period = "pick"; A.month = e.target.value; render(); } } });

  const days = [];
  if (a !== b) for (let k = a; k <= b; k = addDays(k, 1)) {
    const d = ok.filter(r => r.tarikh === k);
    days.push({ k, n: d.length, v: d.reduce((s, r) => s + r.jumlah, 0) });
  }
  const maxV = Math.max(1, ...days.map(d => d.v));
  const chart = days.length ? el("div", { class: "a-chart", role: "img", "aria-label": "Jualan harian " + label },
    days.map(d => el("div", { class: "c" + (d.k === todayKey() ? " today" : ""), title: shortDate(d.k) + ": " + d.n + " tempahan, " + money(d.v) },
      el("span", { class: "n" }, d.n ? String(d.n) : ""), el("i", { style: "height:" + Math.max(d.v ? 4 : 0, d.v / maxV * 100).toFixed(1) + "%" }),
      el("span", { class: "d" }, String(+d.k.slice(8)))))) : null;

  const byT = {}; ok.forEach(r => { const k = r.rawatan.split(" - ")[0].replace(/ \+ .*/, "") || "-"; (byT[k] ||= { n: 0, v: 0 }); byT[k].n++; byT[k].v += r.jumlah; });
  const top = Object.entries(byT).sort((x, y) => y[1].v - x[1].v).slice(0, 8).map(([l, o]) => ({ l, v: o.v, n: o.n }));
  const split = (f, keys) => keys.map(k => ({ l: k, v: ok.filter(r => f(r) === k).length }));

  const list = [...inP].sort((x, y) => (x.tarikh + pad2(Math.floor((x.start ?? 0) / 60)) + pad2((x.start ?? 0) % 60)).localeCompare(y.tarikh + pad2(Math.floor((y.start ?? 0) / 60)) + pad2((y.start ?? 0) % 60)));

  views.replaceChildren(
    toolbar(el("div", { class: "chips", role: "radiogroup", "aria-label": "Tempoh" }, chips), pick),
    el("h2", { class: "a-h" }, label, el("small", {}, a === b ? shortDate(a) : shortDate(a) + " – " + shortDate(b))),
    el("div", { class: "a-kpis" },
      kpi("Jumlah jualan", money(sales), "tidak termasuk batal"),
      kpi("Tempahan", String(ok.length), batal ? batal + " batal" : "tiada batal"),
      kpi("Purata", ok.length ? money(sales / ok.length) : "RM0", "setiap tempahan"),
      kpi("Pelanggan", String(cust), "nombor telefon unik")),
    chart ? el("section", { class: "a-card" }, el("h3", {}, "Jualan harian"), chart) : null,
    el("div", { class: "a-grid" },
      el("section", { class: "a-card" }, el("h3", {}, "Rawatan paling laku"), top.length ? bars(top, i => i.n + "× · " + money(i.v)) : el("p", { class: "a-empty" }, "Tiada data.")),
      el("section", { class: "a-card" }, el("h3", {}, "Pecahan"),
        el("p", { class: "a-sub" }, "Sumber tempahan"), bars(split(r => r.sumber === "Admin" ? "Admin" : "Web", ["Web", "Admin"]), i => String(i.v)),
        el("p", { class: "a-sub" }, "Jantina"), bars(split(r => r.jantina || "Tiada", ["Lelaki", "Perempuan"]), i => String(i.v)),
        el("p", { class: "a-sub" }, "Status"), bars(STATUS.map(s => ({ l: s, v: inP.filter(r => r.status === s).length })), i => String(i.v)))),
    el("section", { class: "a-card" },
      el("div", { class: "a-card-h" }, el("h3", {}, "Senarai tempahan (" + inP.length + ")"),
        el("button", { class: "a-btn", type: "button", disabled: !inP.length, onclick: () => csv("tempahan-" + a + "-hingga-" + b + ".csv",
          ["Kod", "Tarikh", "Slot", "Tempoh (minit)", "Nama", "Telefon", "Jantina", "Rawatan", "Jumlah (RM)", "Deposit", "Status", "Sumber", "Dimasukkan oleh", "Catatan", "Masa hantar"],
          list.map(r => [r.kod, r.tarikh, r.slot, r.tempoh, r.nama, r.telefon, r.jantina, r.rawatan, r.jumlah, r.deposit, r.status, r.sumber, r.oleh, r.catatan, r.masa])) }, "Muat turun CSV")),
      bookingList(list)));
}

/* ---------- Slot sebulan ---------- */
function daySlots(k) {
  const open = CONFIG.openHour * 60, close = closeMin(k), out = [];
  for (let m = open; m < close; m += CONFIG.slotStep) if (!CONFIG.breaks.some(([x, y]) => m >= x && m < y)) out.push(m);
  return out;
}
function usage(k) {
  const bk = A.rows.filter(r => r.tarikh === k && live(r) && r.start != null);
  return daySlots(k).map(m => {
    const on = bk.filter(r => m >= r.start && m < r.start + r.tempoh);
    const L = on.filter(r => r.jantina === "Lelaki").length, P = on.filter(r => r.jantina === "Perempuan").length;
    return { m, on, L, P, n: on.length, g: on.filter(r => kindOfRow(r) === "gasgas").length, q: on.filter(r => kindOfRow(r) === "ruqyah").length };
  });
}
function renderSlots() {
  const t = todayKey();
  if (!A.slotMonth) A.slotMonth = t.slice(0, 7);
  const ym = A.slotMonth, first = ym + "-01", last = monthEnd(ym);
  if (!A.day || A.day.slice(0, 7) !== ym) A.day = t.slice(0, 7) === ym ? t : first;
  const cap = CONFIG.capacity;
  const cells = [];
  for (let i = 0; i < (dow(first) + 6) % 7; i++) cells.push(el("span", { class: "a-cal-pad" }));
  for (let k = first; k <= last; k = addDays(k, 1)) {
    const closed = CONFIG.closedDays.includes(dow(k));
    if (closed) { cells.push(el("div", { class: "a-day closed" }, el("b", {}, String(+k.slice(8))), el("span", {}, "Cuti"))); continue; }
    const u = usage(k), used = u.reduce((s, x) => s + x.n, 0), total = u.length * cap.total;
    const pct = total ? used / total : 0, count = A.rows.filter(r => r.tarikh === k && live(r)).length;
    const full = u.length && u.every(x => x.n >= cap.total);
    const key = k;
    cells.push(el("button", { type: "button", class: "a-day" + (k < t ? " past" : "") + (k === A.day ? " sel" : "") + (full ? " full" : pct >= .6 ? " busy" : ""),
      "aria-pressed": String(k === A.day), "aria-label": shortDate(k) + ", " + count + " tempahan", onclick: () => { A.day = key; render(); } },
      el("b", {}, String(+k.slice(8))), el("span", { class: "long" }, count ? count + " tempahan" : "Kosong"),
      el("span", { class: "short" }, count ? String(count) : ""),
      el("span", { class: "meter" }, el("i", { style: "width:" + Math.min(100, pct * 100).toFixed(0) + "%" }))));
  }
  const closedSel = CONFIG.closedDays.includes(dow(A.day));
  const rows = closedSel ? [] : usage(A.day);
  const detail = el("section", { class: "a-card" },
    el("h3", {}, shortDate(A.day) + " " + A.day.slice(0, 4)),
    closedSel ? el("p", { class: "a-empty" }, "Hari cuti.") :
    el("div", { class: "a-slots" },
      el("div", { class: "a-slot head" }, el("span", {}, "Masa"), el("span", {}, "Lelaki"), el("span", {}, "Perempuan"), el("span", {}, "Kosong"), el("span", {}, "Pelanggan")),
      rows.map(x => {
        const free = Math.max(0, cap.total - x.n);
        const past = A.day < t || (A.day === t && x.m <= nowMin());
        return el("div", { class: "a-slot" + (free === 0 ? " full" : x.n ? " part" : "") + (past ? " past" : "") },
          el("span", { class: "tm" }, fmtMin(x.m)),
          el("span", {}, x.L + "/" + cap.Lelaki), el("span", {}, x.P + "/" + cap.Perempuan),
          el("span", { class: "fr" }, free ? free + " kosong" : "Penuh"),
          el("span", { class: "nm" }, x.on.length ? x.on.map(r => r.nama.split(" ")[0] + " (" + r.rawatan.split(" - ")[0].replace(/ \+ .*/, "") + ")").join(", ") : "-"));
      })),
    el("p", { class: "a-sub" }, "Had serentak: " + cap.total + " pelanggan (" + cap.Lelaki + " lelaki, " + cap.Perempuan + " perempuan). Gasgas dan Ruqyah: 1 setiap slot. Rehat 1–2 ptg."),
    el("button", { class: "btn btn-ghost", type: "button", onclick: () => { showTab("book"); } }, "Tambah tempahan"));

  views.replaceChildren(
    toolbar(el("div", { class: "a-monthnav" },
      el("button", { class: "a-btn", type: "button", "aria-label": "Bulan sebelum", onclick: () => { A.slotMonth = shiftMonth(ym, -1); render(); } }, "‹"),
      el("strong", {}, monthLabel(ym)),
      el("button", { class: "a-btn", type: "button", "aria-label": "Bulan seterusnya", onclick: () => { A.slotMonth = shiftMonth(ym, 1); render(); } }, "›"))),
    el("div", { class: "a-split" },
      el("section", { class: "a-card" }, el("h3", {}, "Slot sebulan"),
        el("div", { class: "a-cal" }, ["Isn", "Sel", "Rab", "Kha", "Jum", "Sab", "Ahd"].map(d => el("span", { class: "a-cal-h" }, d)), cells),
        el("p", { class: "a-legend" }, el("span", { class: "lg free" }, "Lapang"), el("span", { class: "lg busy" }, "Sibuk (60%+)"), el("span", { class: "lg full" }, "Penuh"))),
      detail));
}

/* ---------- Pelanggan ---------- */
function customers() {
  const map = new Map();
  for (const r of A.rows) {
    const id = digits(r.telefon) || r.nama.toLowerCase(); if (!id) continue;
    let c = map.get(id);
    if (!c) map.set(id, c = { nama: r.nama, telefon: r.telefon, jantina: r.jantina, n: 0, batal: 0, v: 0, first: r.tarikh, last: r.tarikh, rawatan: r.rawatan, catatan: "" });
    if (live(r)) { c.n++; c.v += r.jumlah; } else c.batal++;
    if (r.tarikh < c.first) c.first = r.tarikh;
    if (r.tarikh >= c.last) { c.last = r.tarikh; c.rawatan = r.rawatan; c.nama = r.nama || c.nama; if (r.jantina) c.jantina = r.jantina; }
    if (r.catatan) c.catatan = r.catatan;
  }
  return [...map.values()];
}
function renderCust() {
  const all = customers(), q = A.q.trim().toLowerCase();
  let list = all.filter(c => !q || c.nama.toLowerCase().includes(q) || digits(c.telefon).includes(digits(q) || "\u0000"));
  const sorts = { last: (x, y) => y.last.localeCompare(x.last), spend: (x, y) => y.v - x.v, often: (x, y) => y.n - x.n, name: (x, y) => x.nama.localeCompare(y.nama) };
  list.sort(sorts[A.sort]);
  const search = el("input", { type: "search", class: "a-search", placeholder: "Cari nama atau no. telefon", value: A.q, "aria-label": "Cari pelanggan",
    oninput: (e) => { A.q = e.target.value; const pos = e.target.selectionStart; renderCust(); const s = views.querySelector(".a-search"); s.focus(); s.setSelectionRange(pos, pos); } });
  const sort = el("select", { class: "a-sort", "aria-label": "Susunan", onchange: (e) => { A.sort = e.target.value; renderCust(); } },
    [["last", "Datang terkini"], ["spend", "Belanja tertinggi"], ["often", "Paling kerap"], ["name", "Nama A–Z"]].map(([v, t]) => { const o = el("option", { value: v }, t); o.selected = A.sort === v; return o; }));
  const repeat = all.filter(c => c.n > 1).length;
  views.replaceChildren(
    toolbar(search, sort),
    el("div", { class: "a-kpis" },
      kpi("Jumlah pelanggan", String(all.length)),
      kpi("Pelanggan ulang", String(repeat), all.length ? Math.round(repeat / all.length * 100) + "% datang lebih sekali" : ""),
      kpi("Jumlah belanja", money(all.reduce((s, c) => s + c.v, 0)), "semua masa")),
    el("section", { class: "a-card" },
      el("div", { class: "a-card-h" }, el("h3", {}, (q ? "Hasil carian" : "Semua pelanggan") + " (" + list.length + ")"),
        el("button", { class: "a-btn", type: "button", disabled: !list.length, onclick: () => csv("pelanggan-al-mukmin-" + todayKey() + ".csv",
          ["Nama", "Telefon", "Jantina", "Bilangan tempahan", "Batal", "Jumlah belanja (RM)", "Tempahan pertama", "Tempahan terakhir", "Rawatan terakhir", "Catatan terakhir"],
          list.map(c => [c.nama, c.telefon, c.jantina, c.n, c.batal, c.v, c.first, c.last, c.rawatan, c.catatan])) }, "Muat turun CSV")),
      list.length ? el("div", { class: "a-list" }, list.map(c => el("div", { class: "a-item" },
        el("div", { class: "a-who" }, el("b", {}, c.nama || "-"),
          el("a", { href: waLink(c.telefon, "Assalamualaikum " + (c.nama.split(" ")[0] || "") + ", "), target: "_blank", rel: "noopener" }, c.telefon || "-"),
          el("span", { class: "a-meta" }, "Terakhir: " + (c.last ? shortDate(c.last) + " " + c.last.slice(0, 4) : "-") + " · " + c.rawatan),
          c.catatan ? el("span", { class: "a-meta" }, "Catatan: " + c.catatan) : null),
        el("div", { class: "a-amt" }, el("b", { class: "num" }, money(c.v)), el("span", { class: "a-meta" }, c.n + " tempahan" + (c.batal ? " · " + c.batal + " batal" : "")))))) :
        el("p", { class: "a-empty" }, q ? "Tiada pelanggan sepadan." : "Belum ada pelanggan.")));
}

/* ---------- Mula ---------- */
tabs.replaceChildren(...[["dash", "Dashboard"], ["slot", "Slot"], ["cust", "Pelanggan"], ["book", "+ Tempahan"]].map(([t, l]) =>
  el("button", { type: "button", role: "tab", "data-t": t, "aria-selected": "false", onclick: () => showTab(t) }, l)));
window.amOnSaved = () => { A.at = 0; };
document.querySelector(".top h1").textContent = "Dashboard Admin";
document.querySelector(".top-txt p").textContent = "Tempahan, jualan, slot dan data pelanggan Al Mukmin Therapy.";
try { A.pin = sessionStorage.getItem("amPin") || ""; } catch {}
if (A.pin) { $("aPin").value = A.pin; tabs.hidden = false; showTab("dash"); } else renderLogin();
}
