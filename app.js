"use strict";
const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tgl = v => v ? new Date(v).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";
const tglRingkas = v => v ? new Date(v).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";
const durasi = s => `${Math.floor(s / 3600)}j ${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}m`;
const hariIni = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
const WARNA = { "Done": "ok", "Open": "warn", "In Progress": "info", "Sesuai SLA": "ok", "Berjalan": "warn", "Melebihi SLA": "bad", "Lewat SLA": "bad" };
const badge = (t, c = WARNA[t]) => `<span class="badge ${c}">${esc(t)}</span>`;
const ROLES = { admin: "Administrator", teknisi: "Teknisi IT", user: "Pelapor" };
const options = (list, sel) => list.map(([v, n]) => `<option value="${esc(v)}"${String(v) === String(sel ?? "") ? " selected" : ""}>${esc(n)}</option>`).join("");

let sb, me, view = "home", state = {};

function toast(msg, err) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "show" + (err ? " err" : "");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.className = "", 4000);
}

/* Jalankan query Supabase, lempar error agar ditangani satu tempat. */
async function q(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

/* Ambil semua baris (Supabase membatasi 1000 per permintaan). */
async function semua(buat) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const d = await q(buat().range(i, i + 999));
    out.push(...d);
    if (d.length < 1000) return out;
  }
}

const tiketSemua = () => semua(() => sb.from("hd_v_tiket").select("*").order("id", { ascending: false }));

/* Tabel berhalaman: jumlah baris menyesuaikan tinggi layar, jadi halaman tidak perlu digulir. */
function tabel(box, head, rows, cells, onRow) {
  let page = 0;
  box.innerHTML = `<div class="body"></div><div class="pager"><span></span><button type="button">Sebelumnya</button><button type="button">Berikutnya</button></div>`;
  box.style.cssText = "flex:1;min-height:0;display:flex;flex-direction:column;gap:8px";
  const [body, pager] = box.children, [info, prev, next] = pager.children;
  const draw = () => {
    const n = window.cetak ? Math.max(1, rows.length) : Math.max(3, Math.floor((body.clientHeight - 40) / 39));
    if (window.cetak) page = 0;
    const pages = Math.max(1, Math.ceil(rows.length / n));
    page = Math.min(page, pages - 1);
    body.innerHTML = rows.length
      ? `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.slice(page * n, page * n + n).map(r =>
          `<tr${onRow ? ` data-id="${esc(r.id)}" tabindex="0"` : ""}>${cells(r).map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`
      : "<p>Belum ada data.</p>";
    info.textContent = `${rows.length} data, halaman ${page + 1}/${pages}`;
    prev.disabled = page === 0;
    next.disabled = page >= pages - 1;
    if (onRow) body.querySelectorAll("tr[data-id]").forEach(tr => {
      tr.onclick = () => onRow(rows.find(r => String(r.id) === tr.dataset.id));
      tr.onkeydown = e => { if (e.key === "Enter") tr.click(); };
    });
  };
  prev.onclick = () => { page--; draw(); };
  next.onclick = () => { page++; draw(); };
  draw();
  box.redraw = draw;
}
const gambarUlang = () => document.querySelectorAll("#app [data-tabel]").forEach(b => b.redraw?.());
addEventListener("beforeprint", () => { window.cetak = true; gambarUlang(); });
addEventListener("afterprint", () => { window.cetak = false; gambarUlang(); });
addEventListener("resize", () => document.querySelectorAll("#app [data-tabel]").forEach(b => b.redraw?.()));

const hero = (title, sub, right = "") => `<div class="hero"><div><h1>${title}</h1><p>${sub}</p></div>${right}</div>`;

/* Pasang handler submit dengan pesan error dan cegah klik ganda. */
function onSubmit(form, fn) {
  form.onsubmit = async e => {
    e.preventDefault();
    const btn = e.submitter || $("button", form);
    btn.disabled = true;
    try { await fn(Object.fromEntries(new FormData(form))); }
    catch (err) { toast(err.message, true); }
    btn.disabled = false;
  };
}

function nav() {
  const items = me.role === "user"
    ? [["tiket", "Tambah Tiket"]]
    : [["home", "Home"], ["tiket", "Tiket"]];
  if (me.role === "admin") items.push(["master", "Master Data"], ["users", "User"]);
  if (me.role !== "user") items.push(["report", "Report"]);
  const h = $("#nav");
  h.hidden = false;
  h.innerHTML = `<span class="logo"><img src="assets/logo.png" alt="HasFoods"></span><span class="brand">IT Helpdesk</span>`
    + items.map(([v, n]) => `<button data-v="${v}" class="${v === view ? "on" : ""}">${n}</button>`).join("")
    + `<span class="sp"></span><button class="pill" data-v="password" title="Ganti password">${esc(me.nama)}</button><button data-out>Keluar</button>`;
  h.querySelectorAll("[data-v]").forEach(b => b.onclick = () => go(b.dataset.v));
  $("[data-out]", h).onclick = async () => { await sb.auth.signOut(); location.reload(); };
}

async function go(v, extra = {}) {
  // Pelapor (user) hanya boleh membuka halaman tambah tiket & ganti password
  if (me.role === "user" && v !== "tiket" && v !== "password") {
    v = "tiket";
    extra = { baru: true };
  }
  view = v; state = extra;
  const token = go.token = Symbol();
  nav();
  const el = document.createElement("div");
  el.style.display = "contents";
  try {
    $("#app").replaceChildren(el);
    el.innerHTML = "<p>Memuat...</p>";
    await VIEWS[v](el, () => go.token === token);
  } catch (err) {
    el.innerHTML = `<div class="card">Gagal memuat data: ${esc(err.message)}</div>`;
  }
}

const VIEWS = {
  async home(el, aktif) {
    const ts = await tiketSemua();
    if (!aktif()) return;
    const done = ts.filter(t => t.selesai), ok = done.filter(t => t.status_sla === "Sesuai SLA").length;
    el.innerHTML = hero("Home", `Selamat datang, ${esc(me.nama)}.`, `<div class="seg"><button class="on" data-new>+ Buat Tiket</button></div>`)
      + stats([["Total tiket", ts.length], ["Belum selesai", ts.length - done.length], ["Lewat SLA (belum selesai)", ts.filter(t => t.status_sla === "Lewat SLA").length], ["Kepatuhan SLA", done.length ? Math.round(ok / done.length * 100) + "%" : "-"]])
      + `<div class="cols full"><div class="card"><h2>Tiket terbaru</h2><div data-tabel></div></div></div>`;
    $("[data-new]", el).onclick = () => go("tiket", { baru: true });
    daftarTiket($("[data-tabel]", el), ts, id => go("tiket", { id }));
  },

  /* Satu layar: user hanya form tambah tiket; admin/teknisi kiri form/rincian, kanan daftar tiket. */
  async tiket(el, aktif) {
    if (me.role === "user") {
      const kat = await q(sb.from("hd_kategori").select("*").order("nama"));
      if (!aktif()) return;
      el.innerHTML = hero("Tambah Tiket", `Selamat datang, ${esc(me.nama)}. Silakan laporkan kendala IT Anda.`)
        + `<div class="cols full"><div class="card form"><h2>Buat tiket baru</h2><form class="stack">
          <label>Kategori<select name="kategori_id" required>${options([["", "Pilih kategori"], ...kat.filter(k => k.aktif).map(k => [k.id, `${k.nama} (SLA ${k.sla_jam} jam)`])])}</select></label>
          <label>Prioritas<select name="prioritas">${options([["Rendah", "Rendah"], ["Sedang", "Sedang"], ["Tinggi", "Tinggi"]], "Sedang")}</select></label>
          <label>Judul<input name="judul" maxlength="150" required></label>
          <label>Deskripsi<textarea name="deskripsi" maxlength="5000"></textarea></label>
          <button class="primary">Kirim Tiket</button></form></div></div>`;
      onSubmit($("form", el), async f => {
        await q(sb.from("hd_tiket").insert({ ...f, pelapor_id: me.id }));
        toast("Tiket berhasil dibuat.");
        go("tiket", { baru: true });
      });
      return;
    }

    const [ts, kat, orang] = await Promise.all([
      tiketSemua(),
      q(sb.from("hd_kategori").select("*").order("nama")),
      q(sb.from("hd_profiles").select("id,nama,role,aktif").order("nama"))]);
    if (!aktif()) return;
    el.innerHTML = hero("Tiket IT Support", "Buat, pantau, dan selesaikan tiket. SLA dihitung otomatis.",
        `<div class="seg"><button data-baru>Tiket Baru</button><button data-daftar>Semua Status</button><button data-open>Belum Selesai</button></div>`)
      + `<div class="cols"><div class="card form" data-side></div><div class="card"><h2>Daftar tiket</h2><div data-tabel></div></div></div>`;
    const side = $("[data-side]", el), box = $("[data-tabel]", el);
    const seg = [...el.querySelectorAll(".seg button")];
    const mark = i => seg.forEach((b, j) => b.classList.toggle("on", i === j));
    const form = () => {
      mark(0);
      side.innerHTML = `<h2>Buat tiket</h2><form class="stack">
        <label>Pelapor<select name="pelapor_id">${options(orang.filter(o => o.aktif).map(o => [o.id, o.nama]), me.id)}</select></label>
        <label>Kategori<select name="kategori_id" required>${options([["", "Pilih kategori"], ...kat.filter(k => k.aktif).map(k => [k.id, `${k.nama} (SLA ${k.sla_jam} jam)`])])}</select></label>
        <label>Prioritas<select name="prioritas">${options([["Rendah", "Rendah"], ["Sedang", "Sedang"], ["Tinggi", "Tinggi"]], "Sedang")}</select></label>
        <label>Judul<input name="judul" maxlength="150" required></label>
        <label>Deskripsi<textarea name="deskripsi" maxlength="5000"></textarea></label>
        <button class="primary">Kirim Tiket</button></form>`;
      onSubmit($("form", side), async f => {
        await q(sb.from("hd_tiket").insert({ ...f, pelapor_id: f.pelapor_id || me.id }));
        toast("Tiket berhasil dibuat.");
        go("tiket");
      });
    };
    const detail = async t => {
      const logs = await q(sb.from("hd_tiket_log").select("*").eq("tiket_id", t.id).order("id"));
      const nama = id => orang.find(o => o.id === id)?.nama || "Pengguna";
      mark(-1);
      side.innerHTML = `<h2>#${t.id} ${esc(t.judul)}</h2><div class="chips">${badge(t.status)}${badge(t.status_sla)}</div>
        <dl class="kv">${[["Pelapor", `${t.pelapor} (${t.departemen || "-"})`], ["Kategori", t.kategori], ["Prioritas", t.prioritas], ["Teknisi", t.teknisi || "-"],
          ["Dibuat", tgl(t.dibuat)], ["Batas", tgl(t.batas)], ["Selesai", tgl(t.selesai)], ["SLA", `${t.sla_jam} jam, terpakai ${durasi(t.terpakai)}`]]
          .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
        <div style="white-space:pre-wrap">${esc(t.deskripsi)}</div>
        <form class="stack">
          <label>Status<select name="status">${options([["Open", "Open"], ["In Progress", "In Progress"], ["Done", "Done"]], t.status)}</select></label>
          <label>Teknisi<select name="teknisi_id">${options([["", "-"], ...orang.filter(o => o.role !== "user" && o.aktif).map(o => [o.id, o.nama])], t.teknisi_id)}</select></label>
          <label>Catatan / solusi<textarea name="catatan" maxlength="2000"></textarea></label><button class="primary">Simpan</button></form>
        <div>${logs.map(l => `<div class="log"><small>${tgl(l.waktu)} - ${esc(nama(l.user_id))}</small>${esc(l.catatan)}</div>`).join("")}</div>`;
      onSubmit($("form", side), async f => {
        await q(sb.from("hd_tiket").update({ status: f.status, teknisi_id: f.teknisi_id || null }).eq("id", t.id));
        if (f.catatan.trim()) await q(sb.from("hd_tiket_log").insert({ tiket_id: t.id, catatan: f.catatan.trim() }));
        toast("Tiket diperbarui.");
        go("tiket", { id: t.id });
      });
      side.scrollTop = 0;
    };
    const list = rows => daftarTiket(box, rows, id => detail(ts.find(t => t.id === id)).catch(e => toast(e.message, true)));
    seg[0].onclick = form;
    seg[1].onclick = () => list(ts);
    seg[2].onclick = () => list(ts.filter(t => t.status !== "Done"));
    list(ts);
    const t = ts.find(t => t.id === state.id);
    t ? await detail(t) : form();
  },

  async report(el, aktif) {
    const [ts, kat] = await Promise.all([tiketSemua(), q(sb.from("hd_kategori").select("*").order("nama"))]);
    if (!aktif()) return;
    el.innerHTML = hero("Report SLA", "Cek tiket selesai yang sesuai atau melebihi SLA.")
      + `<div data-stats></div><div class="cols"><div class="card form noprint"><h2>Filter</h2><form class="stack">
        <label>Dari<input type="date" name="dari" value="${hariIni().slice(0, 8)}01" required></label>
        <label>Sampai<input type="date" name="sampai" value="${hariIni()}" required></label>
        <label>Kategori<select name="kategori">${options([["", "Semua"], ...kat.map(k => [k.id, k.nama])])}</select></label>
        <label>Tampilkan<select name="hasil">${options([["selesai", "Sudah selesai"], ["Sesuai SLA", "Selesai sesuai SLA"], ["Melebihi SLA", "Selesai melebihi SLA"], ["belum", "Belum selesai"], ["semua", "Semua tiket"]])}</select></label>
        <button class="primary">Tarik Report</button><button type="button" data-csv>Unduh Excel (CSV)</button><button type="button" onclick="print()">Cetak / PDF</button></form></div>
        <div class="card"><h2>Detail tiket</h2><div data-tabel></div></div></div>`;
    const form = $("form", el);
    let rows = [];
    const tarik = f => {
      const dasar = ts.filter(t => {
        const d = new Date(t.dibuat).toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
        return d >= f.dari && d <= f.sampai && (!f.kategori || String(t.kategori_id) === f.kategori);
      });
      const done = dasar.filter(t => t.selesai), ok = done.filter(t => t.status_sla === "Sesuai SLA").length;
      rows = f.hasil === "semua" ? dasar : f.hasil === "belum" ? dasar.filter(t => !t.selesai) : f.hasil === "selesai" ? done : done.filter(t => t.status_sla === f.hasil);
      $("[data-stats]", el).outerHTML = `<div data-stats>${stats([["Tiket selesai", done.length], ["Sesuai SLA", ok], ["Melebihi SLA", done.length - ok], ["Kepatuhan SLA", done.length ? Math.round(ok / done.length * 100) + "%" : "-"]])}</div>`;
      tabel($("[data-tabel]", el), ["No", "Dibuat", "Pelapor", "Judul", "Target", "Selesai", "Terpakai", "Lebih", "Hasil"], rows, t =>
        [`#${t.id}`, tglRingkas(t.dibuat), esc(t.pelapor), esc(t.judul), `${t.sla_jam} jam`, tglRingkas(t.selesai), durasi(t.terpakai),
          t.terpakai > t.sla_jam * 3600 ? durasi(t.terpakai - t.sla_jam * 3600) : "-", badge(t.status_sla)]);
    };
    onSubmit(form, async f => tarik(f));
    $("[data-csv]", el).onclick = () => {
      tarik(Object.fromEntries(new FormData(form)));
      /* Awalan tanda kutip mencegah isi tiket dijalankan sebagai rumus Excel. */
      const sel = v => { const s = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
      const csv = [["No", "Dibuat", "Pelapor", "Departemen", "Kategori", "Judul", "Prioritas", "Teknisi", "Status", "Target SLA (jam)", "Batas", "Selesai", "Terpakai", "Kelebihan", "Status SLA"],
        ...rows.map(t => [t.id, tgl(t.dibuat), t.pelapor, t.departemen, t.kategori, t.judul, t.prioritas, t.teknisi, t.status, t.sla_jam, tgl(t.batas), tgl(t.selesai),
          durasi(t.terpakai), t.terpakai > t.sla_jam * 3600 ? durasi(t.terpakai - t.sla_jam * 3600) : "", t.status_sla])].map(r => r.map(sel).join(";")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
      a.download = "report-sla.csv";
      a.click();
      URL.revokeObjectURL(a.href);
    };
    tarik(Object.fromEntries(new FormData(form)));
  },

  async master(el, aktif) {
    const [kat, dep, [set]] = await Promise.all([
      q(sb.from("hd_kategori").select("*").order("nama")), q(sb.from("hd_departemen").select("*").order("nama")), q(sb.from("hd_setting").select("*"))]);
    if (!aktif()) return;
    const tab = state.tab || "kategori";
    el.innerHTML = hero("Master Data", "Kategori, departemen, dan aturan SLA.",
        `<div class="seg">${[["kategori", "Kategori & SLA"], ["departemen", "Departemen"], ["aturan", "Aturan SLA"]].map(([v, n]) => `<button data-tab="${v}" class="${v === tab ? "on" : ""}">${n}</button>`).join("")}</div>`)
      + `<div class="cols"><div class="card form" data-side></div><div class="card"><h2>Data</h2><div data-tabel></div></div></div>`;
    el.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => go("master", { tab: b.dataset.tab }));
    const side = $("[data-side]", el), box = $("[data-tabel]", el);
    if (tab === "aturan") {
      side.innerHTML = `<h2>Cara hitung SLA</h2><form class="stack"><label>Mode<select name="sla_mode">${options([["kalender", "24 jam / 7 hari"], ["kerja", "Senin-Jumat 08.00-17.00"]], set.sla_mode)}</select></label>
        <label>Hari libur (satu tanggal per baris)<textarea name="libur" rows="6" placeholder="2026-12-25">${esc(set.libur.join("\n"))}</textarea></label><button class="primary">Simpan</button></form>
        <small>Mode baru berlaku untuk tiket baru. Hari libur memengaruhi semua tiket bermode jam kerja.</small>`;
      onSubmit($("form", side), async f => {
        await q(sb.from("hd_setting").update({ sla_mode: f.sla_mode, libur: f.libur.split(/\s+/).filter(Boolean) }).eq("id", 1));
        toast("Tersimpan."); go("master", { tab });
      });
      tabel(box, ["Hari libur"], set.libur.map(d => ({ d })), r => [esc(r.d)]);
      return;
    }
    const isKat = tab === "kategori";
    const form = r => {
      side.innerHTML = `<h2>${r ? "Ubah" : "Tambah"} ${tab}</h2><form class="stack"><label>Nama<input name="nama" value="${esc(r?.nama)}" required></label>
        ${isKat ? `<label>Target SLA (jam)<input type="number" name="sla_jam" min="1" max="720" value="${esc(r?.sla_jam)}" required></label>` : ""}
        <label>Status<select name="aktif">${options([[true, "Aktif"], [false, "Nonaktif"]], r ? r.aktif : true)}</select></label>
        <button class="primary">Simpan</button>${r ? `<button type="button" data-batal>Batal</button>` : ""}</form>`;
      $("[data-batal]", side)?.addEventListener("click", () => form());
      onSubmit($("form", side), async f => {
        await q(r ? sb.from("hd_" + tab).update(f).eq("id", r.id) : sb.from("hd_" + tab).insert(f));
        toast("Tersimpan."); go("master", { tab });
      });
    };
    form();
    tabel(box, isKat ? ["Nama", "Target SLA", "Status"] : ["Nama", "Status"], isKat ? kat : dep,
      r => [esc(r.nama), ...(isKat ? [`${r.sla_jam} jam`] : []), r.aktif ? badge("Aktif", "ok") : badge("Nonaktif", "bad")], form);
  },

  async users(el, aktif) {
    const [users, dep] = await Promise.all([
      q(sb.from("hd_profiles").select("*").order("nama")),
      q(sb.from("hd_departemen").select("*").order("nama"))
    ]);
    if (!aktif()) return;
    el.innerHTML = hero(
      "User",
      "Buat akun baru di sini atau klik user untuk mengubah nama, role, dan departemen.",
      `<div class="seg"><button class="on" data-add>+ Tambah User</button></div>`
    ) + `<div class="cols"><div class="card form" data-side></div><div class="card"><h2>Daftar user</h2><div data-tabel></div></div></div>`;

    const side = $("[data-side]", el);
    const showAddForm = () => {
      side.innerHTML = `<h2>Tambah user baru</h2><form class="stack">
        <label>Nama<input name="nama" required></label>
        <label>Email<input type="email" name="email" required></label>
        <label>Password (min. 8 karakter)<input type="password" name="password" minlength="8" autocomplete="new-password" required></label>
        <label>Role<select name="role">${options(Object.entries(ROLES), "user")}</select></label>
        <label>Departemen<select name="departemen_id">${options([["", "-"], ...dep.map(d => [d.id, d.nama])], "")}</select></label>
        <button class="primary">Buat User</button></form>`;
      onSubmit($("form", side), async f => {
        const c = window.HELPDESK_CONFIG;
        const tempSb = window.supabase.createClient(c.url, c.key, {
          auth: { persistSession: false, autoRefreshToken: false }
        });
        const { data, error } = await tempSb.auth.signUp({
          email: f.email.trim(),
          password: f.password
        });
        if (error) throw error;
        if (!data.user?.id) throw new Error("User belum terbuat. Cek pengaturan Sign Up / Email Confirmation di Supabase.");
        await q(sb.from("hd_profiles").update({
          nama: f.nama.trim(),
          role: f.role,
          departemen_id: f.departemen_id || null,
          aktif: true
        }).eq("id", data.user.id));
        toast("User baru berhasil dibuat.");
        go("users");
      });
    };

    $("[data-add]", el).onclick = showAddForm;
    showAddForm();

    tabel($("[data-tabel]", el), ["Nama", "Email", "Role", "Departemen", "Status"], users,
      u => [esc(u.nama), esc(u.email), ROLES[u.role], esc(dep.find(d => d.id === u.departemen_id)?.nama || "-"), u.aktif ? badge("Aktif", "ok") : badge("Nonaktif", "bad")],
      u => {
        const self = u.id === me.id ? "disabled" : "";
        side.innerHTML = `<h2>${esc(u.email)}</h2><form class="stack"><label>Nama<input name="nama" value="${esc(u.nama)}" required></label>
          <label>Role<select name="role" ${self}>${options(Object.entries(ROLES), u.role)}</select></label>
          <label>Departemen<select name="departemen_id">${options([["", "-"], ...dep.map(d => [d.id, d.nama])], u.departemen_id)}</select></label>
          <label>Status<select name="aktif" ${self}>${options([[true, "Aktif"], [false, "Nonaktif"]], u.aktif)}</select></label>
          <button class="primary">Simpan</button></form>`;
        onSubmit($("form", side), async f => {
          await q(sb.from("hd_profiles").update({ ...f, departemen_id: f.departemen_id || null }).eq("id", u.id));
          if (u.id === me.id) me.nama = f.nama;
          toast("User tersimpan."); go("users");
        });
      });
  },

  async password(el) {
    el.innerHTML = hero("Ganti Password", esc(me.email))
      + `<div class="cols"><div class="card form"><form class="stack"><label>Password baru<input type="password" name="baru" minlength="8" autocomplete="new-password" required></label>
        <label>Ulangi password<input type="password" name="ulang" autocomplete="new-password" required></label><button class="primary">Simpan</button></form></div></div>`;
    onSubmit($("form", el), async f => {
      if (f.baru !== f.ulang) throw new Error("Konfirmasi password tidak sama.");
      const { error } = await sb.auth.updateUser({ password: f.baru });
      if (error) throw error;
      toast("Password berhasil diganti."); go(me.role === "user" ? "tiket" : "home");
    });
  }
};

function stats(list) {
  return `<div class="stats">${list.map(([n, v]) => `<div class="stat">${n}<b>${v}</b></div>`).join("")}</div>`;
}

function daftarTiket(box, rows, buka) {
  tabel(box, ["No", "Tanggal", "Pelapor", "Kategori", "Judul", "Prioritas", "SLA", "Status", "Status SLA"], rows,
    t => [`#${t.id}`, tglRingkas(t.dibuat), esc(t.pelapor), esc(t.kategori), esc(t.judul), esc(t.prioritas), `${t.sla_jam} jam`, badge(t.status), badge(t.status_sla)],
    t => buka(t.id));
}

function login(pesan) {
  $("#nav").hidden = true;
  $("#app").innerHTML = `<div class="masuk"><div class="masuk-brand"><span class="logo"><img src="assets/logo.png" alt="HasFoods"></span>
      <h1>IT Helpdesk</h1><p>Laporkan kendala IT dan pantau penyelesaiannya.</p></div>
    <div class="masuk-form"><h2>Masuk</h2><form class="stack"><label>Email<input type="email" name="email" autocomplete="username" required></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
      <button class="primary">Masuk</button></form></div></div>`;
  if (pesan) toast(pesan, true);
  onSubmit($("#app form"), async f => {
    const { error } = await sb.auth.signInWithPassword(f);
    if (error) throw new Error("Email atau password salah, atau server tidak terjangkau.");
    await mulai();
  });
}

async function mulai() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return login();
  const { data, error } = await sb.from("hd_profiles").select("*").eq("id", session.user.id).maybeSingle();
  if (error || !data || !data.aktif) {
    await sb.auth.signOut();
    return login(error ? error.message : "Akun belum aktif. Hubungi IT.");
  }
  me = data;
  await go(me.role === "user" ? "tiket" : "home", me.role === "user" ? { baru: true } : {});
}

(function () {
  const c = window.HELPDESK_CONFIG;
  if (!window.supabase || !c || c.url.includes("GANTI")) {
    $("#app").innerHTML = `<div class="card login"><h2>Belum terhubung</h2><p>Isi alamat dan kunci Supabase di <b>config.js</b>, lalu muat ulang. Langkahnya ada di README.md.</p></div>`;
    return;
  }
  sb = window.supabase.createClient(c.url, c.key);
  mulai().catch(e => login(e.message));
})();