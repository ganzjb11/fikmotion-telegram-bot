"use strict";
// Stub config.js di require cache supaya test tidak tergantung isi config asli.
const configPath = require.resolve("./config.js");
require.cache[configPath] = {
  id: configPath, filename: configPath, loaded: true,
  exports: { BOT_TOKEN: "", ADMIN_IDS: ["111"], DSMOTION_API_KEY: "", DSMOTION_BASE_URL: "https://am.dapjisync.my.id", WEB_URL: "https://fikmotion.my.id", GITHUB_REPO: "", GITHUB_BRANCH: "main", GITHUB_TOKEN: "", AUTO_UPDATE: true, LOG_CHANNEL_ID: "", LOG_CHANNEL_URL: "", BOT_USERNAME: "fikmotionbot" },
};
const assert = require("assert");
const fs = require("fs");
const bot = require("./index.js");
const supervisor = require("./start.js");
const { esc, quotaOf, isAdmin, PROVIDERS, userMenuRows } = bot;
// Log console berwarna diuji khusus di bloknya; mock lain tidak perlu spam stdout test.
bot._setConsoleLogForTest(() => {});
// Parser tombol pill di dalam Rich Message (tg-button-row/tg-button).
// Body plain fallback tetap dibaca dari inline_keyboard.
const decodeEnt = (v) => String(v ?? "").replace(/&quot;/g, '"').replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">").replace(/&amp;/g, "&");
function richBtnRows(body) {
  if (body?.reply_markup?.inline_keyboard) return body.reply_markup.inline_keyboard;
  const html = typeof body === "string" ? body : String(body?.rich_message?.html || "");
  return [...html.matchAll(/<tg-button-row>([\s\S]*?)<\/tg-button-row>/g)].map((row) =>
    [...row[1].matchAll(/<tg-button\s+([^>]*)>([\s\S]*?)<\/tg-button>/g)].map((m) => {
      const attrs = {};
      for (const a of m[1].matchAll(/(\w+)="([^"]*)"/g)) attrs[a[1]] = decodeEnt(a[2]);
      const b = { text: decodeEnt(m[2].replace(/<[^>]+>/g, "")), style: attrs.style };
      if (attrs.type === "callback_data") b.callback_data = attrs.data;
      if (attrs.type === "url") b.url = attrs.url;
      if (attrs.type === "copy_text") b.copy_text = { text: attrs.text };
      return b;
    }));
}
const richBtns = (body) => richBtnRows(body).flat();
assert.strictEqual(esc("<b>&"), "&lt;b&gt;&amp;");
assert.strictEqual(isAdmin(111), true);
assert.strictEqual(isAdmin(222), false);
assert.strictEqual(isAdmin("111"), true, "admin id string cocok");
assert.deepStrictEqual(bot.parseAdminIds(["8647070655"]), [8647070655]);
assert.deepStrictEqual(bot.parseAdminIds("[8647070655, 123]"), [8647070655, 123]);
assert.deepStrictEqual(bot.parseAdminIds("8647070655,123"), [8647070655, 123]);
assert.deepStrictEqual(bot.parseAdminIds(8647070655), [8647070655]);
assert.strictEqual(quotaOf({ role: "user", bonus: 0, usedToday: 3 }).remaining, 7);
assert.strictEqual(quotaOf({ role: "reseller", bonus: 50, usedToday: 0 }).daily, 550);
assert.strictEqual(quotaOf({ role: "admin", bonus: 0, usedToday: 99 }).unlimited, true);
assert.strictEqual(PROVIDERS.length, 7);
const userRows = JSON.stringify(userMenuRows({ id: 222, role: "user" }));
const adminRows = JSON.stringify(userMenuRows({ id: 111, role: "admin" }));
assert.ok(!userRows.includes("Menu Admin"), "user tidak boleh melihat menu admin");
assert.ok(adminRows.includes("Menu Admin"), "admin harus melihat menu admin");

// --- Tombol berwarna resmi: primary biru, success hijau, danger merah ---
assert.strictEqual(bot.btn("Generate Akun Premium", "gen").style, "success");
assert.strictEqual(bot.btn("1", "gen:random:1").style, "success");
assert.strictEqual(bot.btn("Setujui", "adm:req:x:ok").style, "success");
assert.strictEqual(bot.btn("Tolak", "adm:req:x:no").style, "danger");
assert.strictEqual(bot.btn("Batal", "menu").style, "danger");
assert.strictEqual(bot.btn("Hapus Pengguna", "adm:del:1").style, "danger");
assert.strictEqual(bot.btn("Blokir", "adm:ban:1").style, "danger");
assert.strictEqual(bot.btn("Buka Blokir", "adm:ban:1").style, "success");
assert.strictEqual(bot.btn("Kembali", "menu").style, "primary");
assert.strictEqual(bot.btn("Menu Admin", "adm").style, "primary");
assert.strictEqual(bot.urlBtn("Buka Inbox 1", "https://example.com").style, "primary");
assert.strictEqual(bot.copyBtn("Salin Email 1", "a@b.com").style, "success");
for (const rows of [userMenuRows({ id: 222, role: "user" }), userMenuRows({ id: 111, role: "admin" })])
  for (const row of rows) for (const b of row)
    assert.ok(["primary", "success", "danger"].includes(b.style), `tombol tanpa warna: ${b.text}`);

// --- Rich Messages: heading/tabel/daftar/details/code + escape dinamis ---
const evil = '<script>alert(1)</script> & "x"';
const rich = bot.richDoc(
  bot.richTitle("Hasil <Generate>"),
  bot.richQuote(evil),
  bot.richTable(["No", "Email"], [["1", evil]], "Hasil & generate"),
  bot.richList(["satu <b>", "dua"], true),
  bot.richDetails("Detail <log>", bot.richCode(evil)),
  bot.richFooter("selesai"));
assert.ok(rich.includes("<h2>Hasil &lt;Generate&gt;</h2>"), "heading rich + escape");
assert.ok(rich.includes("<table bordered striped compact>"), "tabel rich");
assert.ok(rich.includes("<caption>Hasil &amp; generate</caption>"), "caption escape");
assert.ok(rich.includes("<ol><li>satu &lt;b&gt;</li>"), "daftar rich + escape");
assert.ok(rich.includes("<details><summary>Detail &lt;log&gt;</summary><pre><code>"), "details + code block");
assert.ok(!rich.includes("<script>"), "data dinamis tidak boleh jadi markup");
assert.deepStrictEqual(bot.richMessage(rich), { html: rich, skip_entity_detection: true });

// --- Mock payload sendRichMessage + tombol inline tetap ada ---
(async () => {
  const calls = [];
  const rows = [[{ text: "Kembali", callback_data: "menu" }]];
  const okApi = async (method, body) => { calls.push([method, body]); return { message_id: 7 }; };
  const noFallback = async () => { throw new Error("fallback tidak boleh jalan"); };
  const sent = await bot.sendRichUsing(okApi, noFallback, 999, rich, "fallback", rows);
  assert.strictEqual(sent.message_id, 7);
  assert.strictEqual(calls[0][0], "sendRichMessage");
  assert.strictEqual(calls[0][1].chat_id, 999);
  assert.strictEqual(calls[0][1].rich_message.html,
    '<img src="tg://photo?id=banner" alt="FIKMOTION PREMIUM">' + rich +
    '<tg-button-row><tg-button type="callback_data" style="primary" data="menu">Kembali</tg-button></tg-button-row>');
  assert.deepStrictEqual(calls[0][1].rich_message.media,
    [{ id: "banner", media: { type: "photo", media: bot.bannerMediaSource() } }],
    "semua layar rich membawa media binding banner");
  assert.ok(!("reply_markup" in calls[0][1]), "tombol rich di dalam pesan, tanpa inline keyboard bawah");

  // Mock editMessageText rich_message (tanpa text, saling eksklusif)
  calls.length = 0;
  await bot.editRichUsing(okApi, async () => { throw new Error("fallback edit tidak boleh jalan"); }, 999, 7, rich, "fallback", rows);
  assert.strictEqual(calls[0][0], "editMessageText");
  assert.strictEqual(calls[0][1].message_id, 7);
  assert.ok(calls[0][1].rich_message.html.includes('src="tg://photo?id=banner"'), "edit rich banner tetap nempel");
  assert.ok(Array.isArray(calls[0][1].rich_message.media), "edit rich media binding banner");
  assert.ok(calls[0][1].rich_message.html.includes("<tg-button-row>"), "edit rich tombol pill di dalam pesan");
  assert.ok(!("text" in calls[0][1]), "edit rich tidak boleh kirim text");
  assert.ok(!("reply_markup" in calls[0][1]), "edit rich tanpa inline keyboard bawah");

  // Fallback otomatis bila sendRichMessage gagal
  const failApi = async () => { throw new Error("Bad Request: rich ditolak"); };
  let fallbackArgs = null;
  const fb = await bot.sendRichUsing(failApi, async (...a) => { fallbackArgs = a; return { message_id: 8 }; }, 999, rich, "<b>Fallback</b>", rows);
  assert.strictEqual(fb.message_id, 8);
  assert.deepStrictEqual(fallbackArgs, [999, "<b>Fallback</b>", rows]);

  // Edit rich gagal menempelkan banner: hapus pesan lama, kirim rich
  // baru yang tetap ada banner + pill (bukan edit plain tanpa banner).
  const replaceCalls = [];
  const editFailApi = async (method, body) => {
    replaceCalls.push([method, body]);
    if (method === "editMessageText") throw new Error("Bad Request: media tidak bisa ditempel");
    return { message_id: 9 };
  };
  const replaced = await bot.editRichUsing(editFailApi,
    async () => { throw new Error("edit plain tidak boleh jalan"); }, 999, 7, rich, "<b>Fallback</b>", rows);
  assert.strictEqual(replaced.message_id, 9);
  assert.deepStrictEqual(replaceCalls.map(([m]) => m),
    ["editMessageText", "deleteMessage", "sendRichMessage"], "edit gagal -> ganti rich baru");
  assert.ok(replaceCalls[2][1].rich_message.html.includes('src="tg://photo?id=banner"') &&
    replaceCalls[2][1].rich_message.html.includes("<tg-button-row>") &&
    Array.isArray(replaceCalls[2][1].rich_message.media), "rich pengganti ada banner + pill");
  assert.ok(!("reply_markup" in replaceCalls[2][1]), "rich pengganti tanpa inline keyboard bawah");

  // --- Mock layanan upstream langsung: header, endpoint, body, error generik ---
  const dsCalls = [];
  const dsOk = async (url, opts) => {
    dsCalls.push([url, opts]);
    return { status: 200, json: async () => ({ success: true, successCount: 1,
      batch: [{ email: "uji@akunlama.com", provider: "akunlama", premium: true }] }) };
  };
  const bulk = await bot.upstreamCallUsing(dsOk, "KEY_UJI", "https://am.dapjisync.my.id", "POST", "/api/bulk", { total: 1, provider: "akunlama" });
  assert.strictEqual(dsCalls[0][0], "https://am.dapjisync.my.id/api/bulk");
  assert.strictEqual(dsCalls[0][1].headers["x-apikey"], "KEY_UJI");
  assert.deepStrictEqual(JSON.parse(dsCalls[0][1].body), { total: 1, provider: "akunlama" });
  assert.strictEqual(bulk.ok, true);
  const parsed = bot.parseBulk(bulk.status, bulk.data, "akunlama");
  assert.strictEqual(parsed.ok, true);
  assert.strictEqual(parsed.accounts[0].inbox_link, "https://akunlama.com/inbox/uji");
  assert.strictEqual(bot.parseBulk(200, { success: true, successCount: 0, batch: [] }, "random").ok, false,
    "HTTP 200 dengan successCount 0 harus gagal");
  for (const [status, body, needle] of [
    [401, { success: false }, "tidak diterima"],
    [402, { success: false }, "habis"],
    [429, { success: false, retry_after: 45 }, "45 detik"],
    [503, { success: false }, "maintenance"],
  ]) {
    const res = await bot.upstreamCallUsing(async () => ({ status, json: async () => body }),
      "KEY_UJI", "https://am.dapjisync.my.id", "GET", "/api/limit", null);
    assert.strictEqual(res.ok, false);
    assert.ok(res.error.includes(needle), `error ${status}: ${res.error}`);
  }
  assert.ok(bot.limitText({ username: "uji", limit: { unlimited: true } }).includes("tanpa batas"));

  // --- Tampilan bersih: tidak ada nama/istilah upstream di output ---
  assert.strictEqual(bot.cleanDisplay("DSMOTION x API y api"), "layanan x layanan y layanan");
  assert.strictEqual(bot.cleanDisplay("api@contoh.com"), "api@contoh.com", "email tidak diubah");
  assert.ok(!/dsmotion|(?<![\w@.-])api(?![\w@])/i.test(bot.GUIDE + bot.FAQ), "panduan/FAQ harus bersih");
  for (const [status, body] of [[401, { error: "DSMOTION API key salah" }], [402, { error: "limit API DSMOTION" }],
      [429, { error: "API DSMOTION sibuk", retry_after: 9 }], [503, { error: "DSMOTION API maintenance" }],
      [500, { error: "DSMOTION API error" }]]) {
    const e = bot.upstreamErrorMessage(status, body);
    assert.ok(!/dsmotion|(?<![\w@.-])api(?![\w@])/i.test(e), `error ${status} harus generik: ${e}`);
  }
  assert.ok(!/dsmotion|(?<![\w@.-])api(?![\w@])/i.test(bot.limitText({ username: "x", limit: { unlimited: true } })));

  // --- Edit satu pesan: not modified diam, tidak bisa diedit baru kirim ---
  let sendCount = 0;
  const countingSend = async () => { sendCount++; return { message_id: 99 }; };
  const notModifiedApi = async () => { throw new Error("editMessageText: Bad Request: message is not modified"); };
  const nm = await bot.editUsing(notModifiedApi, countingSend, 1, 42, "halo", null);
  assert.strictEqual(nm.not_modified, true); assert.strictEqual(sendCount, 0, "not modified tidak boleh kirim baru");
  const notEditableApi = async () => { throw new Error("editMessageText: Bad Request: message to edit not found"); };
  const ne = await bot.editUsing(notEditableApi, countingSend, 1, 42, "halo", null);
  assert.strictEqual(ne.message_id, 99); assert.strictEqual(sendCount, 1, "pesan tidak bisa diedit boleh kirim baru");
  const otherApi = async () => { throw new Error("editMessageText: Bad Request: chat not found"); };
  const other = await bot.editUsing(otherApi, countingSend, 1, 42, "halo", null);
  assert.strictEqual(other, null);
  assert.strictEqual(sendCount, 1, "error lain tidak boleh kirim pesan baru");
  let richFallback = 0;
  const rnm = await bot.editRichUsing(notModifiedApi, async () => { richFallback++; }, 1, 42, rich, "fb", rows);
  assert.strictEqual(rnm.not_modified, true); assert.strictEqual(richFallback, 0, "rich not modified tidak fallback");

  // --- Navigasi callback: bolak-balik menu hanya edit pesan yang sama ---
  const navCalls = [];
  bot._setTgForTest(async (method, body) => { navCalls.push([method, body]); return { message_id: 42 }; });
  const click = (data) => bot.handleCallback({ id: "cb-" + data, from: { id: 111, first_name: "Admin" },
    message: { chat: { id: 111 }, message_id: 42 }, data });
  await click("menu"); // buat user + notifikasi admin pertama
  await new Promise((r) => setTimeout(r, 250));
  navCalls.length = 0;
  const navSeq = ["gen", "genp:random", "gen", "menu", "guide", "faq", "profile", "history", "status",
    "adm", "adm:users", "adm:reqs", "adm:logs", "adm:providers", "adm:prov:random", "adm:prov:random",
    "adm:settings", "adm:set:maint", "adm:set:maint", "adm:set:reg", "adm:set:reg", "adm:export",
    "adm:del:999", "adm:users", "adm", "menu"];
  for (const d of navSeq) await click(d);
  const methods = navCalls.map(([m]) => m);
  assert.ok(!methods.includes("sendMessage") && !methods.includes("sendRichMessage"),
    `navigasi tidak boleh kirim pesan baru: ${methods.join(",")}`);
  assert.ok(methods.every((m) => m === "editMessageText" || m === "answerCallbackQuery"),
    `navigasi hanya edit + answer: ${methods.join(",")}`);
  assert.strictEqual(methods.filter((m) => m === "answerCallbackQuery").length, navSeq.length,
    "setiap klik dijawab tepat sekali");
  for (const [m, b] of navCalls) if (m === "editMessageText") assert.strictEqual(b.message_id, 42, "edit pesan yang sama");
  const navText = JSON.stringify(navCalls);
  // Label menu admin "Pengaturan API & Token" memang boleh untuk admin;
  // selain label itu payload navigasi tetap bersih istilah upstream.
  assert.ok(!/dsmotion|(?<![\w@.-])api(?![\w@])/i.test(navText.replace(/Pengaturan API &(?:amp;)? Token/g, "").replace(/adm:api/g, "")),
    "payload navigasi harus bersih");
  assert.ok(navText.includes("Server") && navText.includes("gangguan"), "status tanpa kunci = Server gangguan");

  // --- Status server normal: latensi terukur, format sederhana ---
  bot.cfg.serviceKey = "KEY_UJI";
  const realFetch = global.fetch;
  global.fetch = async () => { await new Promise((r) => setTimeout(r, 6));
    return { status: 200, json: async () => ({ success: true, limit: { unlimited: true } }) }; };
  navCalls.length = 0;
  await click("status");
  const statusHtml = navCalls.find(([m]) => m === "editMessageText")[1].rich_message.html;
  assert.ok(statusHtml.includes("Status Server") && statusHtml.includes("normal") &&
    /Up time<\/td><td>\d+ms/.test(statusHtml), `format status normal: ${statusHtml}`);
  assert.ok(!/dsmotion|(?<![\w@.-])api(?![\w@])/i.test(statusHtml), "status harus bersih");
  global.fetch = async () => { throw new Error("down"); };
  navCalls.length = 0;
  await click("status");
  const gangguanHtml = navCalls.find(([m]) => m === "editMessageText")[1].rich_message.html;
  assert.ok(gangguanHtml.includes("gangguan") && gangguanHtml.includes("Coba lagi nanti"), "status gagal sederhana");
  global.fetch = realFetch;
  bot.cfg.serviceKey = "";
  bot._setTgForTest(null);


  // --- Inbox langsung: parser tiap provider (fixture) ---
  assert.strictEqual(bot.inboxProviderOf("https://akunlama.com/inbox/uji", "uji@akunlama.com"), "akunlama");
  assert.strictEqual(bot.inboxProviderOf("", "uji@inboxkitten.com"), "inboxkitten");
  assert.strictEqual(bot.inboxProviderOf("https://generator.email/contoh.com/uji", "uji@contoh.com"), "generator");
  assert.strictEqual(bot.inboxProviderOf("https://emailnator.com/inbox#uji@gmail.com", "uji@gmail.com"), "emailnator");
  assert.strictEqual(bot.inboxProviderOf("", "uji@tmailcloud.my.id"), "tmailcloud");
  assert.strictEqual(bot.inboxProviderOf("https://emailqu.com/uji@contoh.com", "uji@contoh.com"), "emailqu");
  assert.strictEqual(bot.inboxProviderOf("", "uji@gmail.com"), null);
  const kitten = bot.parseKittenList([{ storage: { region: "us", key: "K_-1" }, timestamp: 1766500000,
    message: { headers: { from: "Alight Motion <noreply@alightmotion.com>", subject: "Kode masuk kamu" } } }]);
  assert.strictEqual(kitten[0].id, "us:K_-1"); assert.strictEqual(kitten[0].subject, "Kode masuk kamu");
  const jsonList = bot.parseJsonList({ messages: [{ id: 7, sender_name: "noreply",
    sender: "bounce-abc123456789012345678901234567890@bounces.example.com",
    subject: "Verifikasi", body_text: "Kode verifikasi 445566", received_at: "2026-12-23T16:00:00Z" }] });
  assert.strictEqual(jsonList[0].from, "noreply", "pengirim bounce dirapikan");
  const jsonDetail = bot.parseJsonDetail({ body_html: "<script>alert(1)</script><p>Kode OTP: 112233</p><a href='https://alightmotion.com/auth/magic?x=1'>Masuk</a>",
    subject: "Masuk", sender_name: "Alight Motion" }, "7");
  assert.ok(!jsonDetail.text.includes("alert"), "script email dibuang");
  assert.deepStrictEqual(jsonDetail.codes, ["112233"]);
  assert.strictEqual(jsonDetail.links[0], "https://alightmotion.com/auth/magic?x=1");
  const genHtml = `<div onclick="loadInboxClientSide('contoh.com/uji/abc123')" class="list-group-item x">` +
    `<div class="from_div">Alight Motion</div><div class="subj_div">Link masuk</div><div class="time_div">1 min ago</div></div>`;
  const genList = bot.parseGeneratorList(genHtml, "contoh.com", "uji");
  assert.strictEqual(genList[0].id, "abc123"); assert.strictEqual(genList[0].subject, "Link masuk");
  const genDetail = bot.parseGeneratorDetail(
    `<div class="mail-summary-head"><div class="from_div">Alight Motion</div><div class="subj_div">Link masuk</div></div>` +
    `<div class="mess_bodiyy"><p>Kode kamu 998877</p><a href="https://alightmotion.com/auth/verify?t=2">Verifikasi</a></div>`, "abc123");
  assert.deepStrictEqual(genDetail.codes, ["998877"]);
  assert.ok(genDetail.links[0].includes("/auth/verify"));
  assert.ok(!bot.htmlToText("<script>x()</script><b>halo</b>").includes("x()"), "sanitasi HTML email");

  // --- Inbox langsung: mock fetch daftar + detail tiap provider ---
  const jsonRes = (obj, status = 200) => ({ ok: status < 300, status,
    headers: { get: () => null, getSetCookie: () => [] },
    text: async () => JSON.stringify(obj), arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(obj)).buffer });
  const htmlRes = (html, status = 200, headers = {}) => ({ ok: status < 300, status,
    headers: { get: (k) => headers[k.toLowerCase()] || null, getSetCookie: () => headers["set-cookie"] || [] },
    text: async () => html, arrayBuffer: async () => new TextEncoder().encode(html).buffer });
  const inboxRoutes = [];
  const inboxFetch = async (url, opts) => {
    inboxRoutes.push(url);
    if (url.includes("akunlama.com/api/list")) return jsonRes([{ storage: { region: "us", key: "K1" },
      message: { headers: { from: "Alight Motion", subject: "Kode masuk" } } }]);
    if (url.includes("akunlama.com/api/getHtml")) return htmlRes("<p>Kode OTP 445566</p><a href='https://alightmotion.com/auth/magic'>Masuk</a>");
    if (url.includes("inboxkitten.com/api/v1/mail/list")) return jsonRes([{ storage: { region: "eu", key: "K2" },
      message: { headers: { from: "Alight Motion", subject: "Halo" } } }]);
    if (url.includes("inboxkitten.com/api/v1/mail/getHtml")) return htmlRes("<p>Kode 223344</p>");
    if (url.includes("tmailcloud.my.id")) return jsonRes({ messages: [{ id: "t1", sender_name: "Alight Motion",
      subject: "Verifikasi", body_text: "Kode verifikasi 334455", body_html: "<p>Kode verifikasi 334455</p>" }] });
    if (url.includes("emailqu.com")) return jsonRes([{ id: "q1", from: "noreply@alightmotion.com",
      subject: "Masuk", text: "Kode OTP: 556677" }]);
    if (url.includes("emailnator.com/api/message-list")) return jsonRes({ messages: [{ id: "n1", from: "Alight Motion", subject: "Kode" }] });
    if (url.includes("emailnator.com/api/message/")) return jsonRes({ message: { subject: "Kode", text: "Kode OTP 667788" } });
    if (url.includes("generator.email/contoh.com/uji")) return htmlRes(genHtml);
    if (url.includes("generator.email/inbox8/")) return htmlRes(
      `<div class="mail-summary-head"><div class="from_div">Alight Motion</div><div class="subj_div">Link masuk</div></div>` +
      `<div class="mess_bodiyy"><p>Kode kamu 998877</p></div>`);
    throw new Error("route tidak dikenal: " + url);
  };
  for (const [email, link, expectSubject] of [
    ["uji@akunlama.com", "https://akunlama.com/inbox/uji", "Kode masuk"],
    ["uji@inboxkitten.com", "https://inboxkitten.com/inbox/uji/list", "Halo"],
    ["uji@tmailcloud.my.id", "https://tmailcloud.my.id/uji@tmailcloud.my.id", "Verifikasi"],
    ["uji@contoh.com", "https://emailqu.com/uji@contoh.com", "Masuk"],
    ["uji@gmail.com", "https://emailnator.com/inbox#uji@gmail.com", "Kode"],
    ["uji@contoh.com", "https://generator.email/contoh.com/uji", "Link masuk"],
  ]) {
    const list = await bot.fetchInboxListUsing(inboxFetch, email, link);
    assert.strictEqual(list.ok, true, `daftar inbox ${email}`);
    assert.strictEqual(list.messages[0].subject, expectSubject, `subjek ${email}`);
    const detail = await bot.fetchInboxDetailUsing(inboxFetch, email, link, list.messages[0].id);
    assert.ok(detail.codes.length >= 1, `kode terbaca ${email}: ${JSON.stringify(detail)}`);
  }
  const unsupported = await bot.fetchInboxListUsing(inboxFetch, "uji@gmail.com", "");
  assert.strictEqual(unsupported.ok, false, "provider tak dikenal jujur gagal");

  // --- Navigasi inbox: edit satu pesan, button lengkap ---
  bot.db.users["222"] = { id: 222, name: "Pengguna Uji", username: "", role: "user", banned: false,
    bonus: 0, usedToday: 0, quotaDate: "2099-01-01", totalUsed: 1, lastGenerateAt: 0,
    history: [{ ts: Date.now(), email: "uji@akunlama.com", inbox: "https://akunlama.com/inbox/uji",
      provider: "akunlama", premium: true }], createdAt: Date.now(), lastSeen: Date.now() };
  const inboxCalls = [];
  bot._setTgForTest(async (method, body) => { inboxCalls.push([method, body]); return { message_id: 42 }; });
  global.fetch = inboxFetch;
  const clickUser = (data) => bot.handleCallback({ id: "cbu-" + data, from: { id: 222, first_name: "Pengguna" },
    message: { chat: { id: 222 }, message_id: 42 }, data });
  await clickUser("history");
  let payload = JSON.stringify(inboxCalls);
  for (const label of ["Buka Inbox di Bot 1", "Buka di Provider 1", "Salin Email 1", "Salin Link Inbox 1"])
    assert.ok(payload.includes(label), `riwayat wajib button ${label}`);
  inboxCalls.length = 0;
  await clickUser("inb:0:h");
  payload = JSON.stringify(inboxCalls);
  for (const label of ["Baca Pesan 1", "Refresh Inbox", "Buka di Provider", "Salin Email", "Salin Link Inbox", "Kembali ke Riwayat", "Menu Utama"])
    assert.ok(payload.includes(label), `daftar inbox wajib button ${label}`);
  assert.ok(payload.includes("FIKMOTION PREMIUM"), "template 2 dark premium eyebrow");
  inboxCalls.length = 0;
  await clickUser("inbd:0");
  payload = JSON.stringify(inboxCalls);
  for (const label of ["Salin Kode 445566", "Buka Link Aktivasi", "Salin Link Aktivasi", "Kembali ke Inbox", "Refresh Inbox", "Buka di Provider", "Salin Link Inbox", "Menu Utama"])
    assert.ok(payload.includes(label), `detail inbox wajib button ${label}`);
  await clickUser("inbr");
  await clickUser("history");
  const inboxMethods = inboxCalls.map(([m]) => m);
  assert.ok(!inboxMethods.includes("sendMessage") && !inboxMethods.includes("sendRichMessage"),
    `inbox tidak boleh kirim pesan baru: ${inboxMethods.join(",")}`);
  for (const [m, b] of inboxCalls) if (m === "editMessageText") assert.strictEqual(b.message_id, 42);
  assert.ok(!/dsmotion/i.test(JSON.stringify(inboxCalls)), "inbox tanpa nama upstream");
  global.fetch = realFetch;
  bot._setTgForTest(null);


  // --- Auto-update GitHub: mock fetch update/no-update/gagal/rollback/no-loop ---
  const os = require("os"), pathMod = require("path");
  const pad = "// " + "x".repeat(6000) + "\n";
  const newIndex = '"use strict";\n/* FIKMOTION Telegram Bot */\n' + pad + 'console.log("versi baru");\n';
  const newTest = '"use strict";\nconsole.log("test versi baru untuk auto-update");\n';
  const mkDir = () => {
    const dir = fs.mkdtempSync(pathMod.join(os.tmpdir(), "fikbot-upd-"));
    fs.writeFileSync(pathMod.join(dir, "index.js"), '"use strict";\n/* FIKMOTION Telegram Bot lama */\n');
    fs.writeFileSync(pathMod.join(dir, "test.js"), '"use strict";\nconsole.log("lama");\n');
    fs.writeFileSync(pathMod.join(dir, "config.js"), "CONFIG-RAHASIA-TETAP");
    fs.writeFileSync(pathMod.join(dir, "package.json"), "PACKAGE-TETAP");
    fs.writeFileSync(pathMod.join(dir, "data.json"), "DATA-TETAP");
    return dir;
  };
  const ghFetch = (indexBody, testBody, sha = "abc1234def5678", packageBody = null) => async (url, opts) => {
    assert.ok(!JSON.stringify(opts.headers).includes("undefined"));
    if (url.includes("/commits/")) return { ok: true, status: 200, text: async () => JSON.stringify({ sha }) };
    if (url.includes("/contents/index.js")) return { ok: true, status: 200, text: async () => indexBody };
    if (url.includes("/contents/test.js")) return { ok: true, status: 200, text: async () => testBody };
    if (url.includes("/contents/package.json")) {
      if (packageBody == null) return { ok: false, status: 404, text: async () => "not found" };
      return { ok: true, status: 200, text: async () => packageBody };
    }
    return { ok: false, status: 404, text: async () => "not found" };
  };
  const quiet = { log: () => {}, repo: "owner/repo", branch: "main", token: "", autoUpdate: true };
  { // update terpasang, config/package/data tidak ditimpa, backup+marker+versi ada
    const dir = mkDir();
    const res = await bot.checkForUpdateUsing(ghFetch(newIndex, newTest), { ...quiet, dir });
    assert.strictEqual(res.status, "updated"); assert.strictEqual(res.restart, true);
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "index.js"), "utf8"), newIndex);
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "test.js"), "utf8"), newTest);
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "config.js"), "utf8"), "CONFIG-RAHASIA-TETAP");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "package.json"), "utf8"), "PACKAGE-TETAP");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "data.json"), "utf8"), "DATA-TETAP");
    assert.ok(fs.existsSync(pathMod.join(dir, "index.js.bak")), "backup index wajib");
    assert.ok(fs.existsSync(pathMod.join(dir, ".autoupdate-marker.json")), "marker anti-loop wajib");
    const ver = JSON.parse(fs.readFileSync(pathMod.join(dir, ".bot-version.json"), "utf8"));
    assert.strictEqual(ver.commit, "abc1234def5678");
    // no-loop: start berikutnya marker membuat cek dilewati sekali lalu marker hilang
    const res2 = await bot.checkForUpdateUsing(ghFetch(newIndex, newTest), { ...quiet, dir });
    assert.strictEqual(res2.status, "skipped-after-update");
    assert.ok(!fs.existsSync(pathMod.join(dir, ".autoupdate-marker.json")));
    // sesudah itu hash sama = no-update
    const res3 = await bot.checkForUpdateUsing(ghFetch(newIndex, newTest), { ...quiet, dir });
    assert.strictEqual(res3.status, "no-update");
  }
  { // fetch gagal: file lama utuh
    const dir = mkDir(); const before = fs.readFileSync(pathMod.join(dir, "index.js"), "utf8");
    const res = await bot.checkForUpdateUsing(async () => { throw new Error("offline"); }, { ...quiet, dir });
    assert.strictEqual(res.status, "failed");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "index.js"), "utf8"), before);
  }
  { // file unduhan rusak: rollback, versi lama tetap
    const dir = mkDir(); const before = fs.readFileSync(pathMod.join(dir, "index.js"), "utf8");
    const rusak = '"use strict";\n/* FIKMOTION Telegram Bot */\n' + pad + "const x = ;\n";
    const res = await bot.checkForUpdateUsing(ghFetch(rusak, newTest), { ...quiet, dir });
    assert.strictEqual(res.status, "invalid");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "index.js"), "utf8"), before);
  }
  { // repo belum diisi / auto-update mati: skip, bot jalan versi lama
    const dir = mkDir();
    assert.strictEqual((await bot.checkForUpdateUsing(ghFetch(newIndex, newTest), { ...quiet, dir, repo: "" })).status, "skipped");
    assert.strictEqual((await bot.checkForUpdateUsing(ghFetch(newIndex, newTest), { ...quiet, dir, autoUpdate: false })).status, "skipped");
  }
  { // checkOnly: ada update tapi file TIDAK dipasang sebelum konfirmasi
    const dir = mkDir(); const before = fs.readFileSync(pathMod.join(dir, "index.js"), "utf8");
    const res = await bot.checkForUpdateUsing(ghFetch(newIndex, newTest), { ...quiet, dir, checkOnly: true });
    assert.strictEqual(res.status, "update-available");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "index.js"), "utf8"), before,
      "cek update tidak boleh memasang file");
    assert.ok(!fs.existsSync(pathMod.join(dir, ".autoupdate-marker.json")), "cek saja tanpa marker");
  }
  { // v1.25.2: update ikut package.json + npm install sebelum restart,
    // config/data tidak pernah ditimpa
    const dir = mkDir();
    const remotePkg = JSON.stringify({ name: "fikmotion-telegram-bot", version: "1.25.2",
      dependencies: { telegram: "^2.26.22" } }, null, 2);
    let installCalls = 0;
    const res = await bot.checkForUpdateUsing(
      ghFetch(newIndex, newTest, "abc1234def5678", remotePkg),
      { ...quiet, dir, installImpl: async (d, t) => {
          installCalls++;
          assert.strictEqual(d, dir);
          assert.ok(t > 0, "install wajib timeout");
          // package.json baru sudah terpasang sebelum install jalan
          assert.strictEqual(fs.readFileSync(pathMod.join(dir, "package.json"), "utf8"), remotePkg);
          return { ok: true };
        } });
    assert.strictEqual(res.status, "updated");
    assert.strictEqual(res.restart, true);
    assert.strictEqual(res.packageChanged, true);
    assert.strictEqual(res.depsChanged, true);
    assert.strictEqual(res.install.ok, true);
    assert.strictEqual(installCalls, 1, "npm install wajib jalan sekali sebelum restart");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "package.json"), "utf8"), remotePkg);
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "config.js"), "utf8"), "CONFIG-RAHASIA-TETAP");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "data.json"), "utf8"), "DATA-TETAP");
    assert.ok(fs.existsSync(pathMod.join(dir, "package.json.bak")), "backup package.json wajib");
    const ver = JSON.parse(fs.readFileSync(pathMod.join(dir, ".bot-version.json"), "utf8"));
    assert.strictEqual(ver.installOk, true);
  }
  { // v1.25.2: npm install GAGAL tetap update + restart (bot tidak mati)
    const dir = mkDir();
    const remotePkg = JSON.stringify({ name: "fikmotion-telegram-bot", version: "1.25.2",
      dependencies: { telegram: "^2.26.22" } }, null, 2);
    const res = await bot.checkForUpdateUsing(
      ghFetch(newIndex, newTest, "abc1234def5678", remotePkg),
      { ...quiet, dir, installImpl: async () => ({ ok: false, error: "npm install exit 1: network" }) });
    assert.strictEqual(res.status, "updated", "install gagal tidak membatalkan update");
    assert.strictEqual(res.restart, true, "install gagal tetap restart");
    assert.strictEqual(res.install.ok, false);
    const ver = JSON.parse(fs.readFileSync(pathMod.join(dir, ".bot-version.json"), "utf8"));
    assert.strictEqual(ver.installOk, false);
    assert.ok(ver.installError.includes("network"));
    // pesan sukses update ke admin menyebut install gagal
    const sentMsgs = [];
    fs.writeFileSync(pathMod.join(dir, ".update-notify.json"),
      JSON.stringify({ adminId: 111, chatId: 111, fromVersion: "lama", targetCommit: "abc1234def5678" }));
    const notified = await bot.notifyPendingUpdateUsing(async (m, b) => { sentMsgs.push([m, b]); return {}; }, dir);
    assert.strictEqual(notified.ok, true);
    assert.ok(JSON.stringify(sentMsgs).includes("npm install dependency gagal"),
      "pesan sukses wajib menyebut install gagal");
  }
  { // v1.25.2: checkOnly dengan package berubah = update tersedia, tanpa install/pasang
    const dir = mkDir();
    const remotePkg = JSON.stringify({ dependencies: { telegram: "^2.26.22" } });
    let installCalls = 0;
    const res = await bot.checkForUpdateUsing(
      ghFetch(newIndex, newTest, "abc1234def5678", remotePkg),
      { ...quiet, dir, checkOnly: true, installImpl: async () => { installCalls++; return { ok: true }; } });
    assert.strictEqual(res.status, "update-available");
    assert.strictEqual(res.packageChanged, true);
    assert.strictEqual(res.needsInstall, true);
    assert.strictEqual(installCalls, 0, "cek saja tidak boleh install");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "package.json"), "utf8"), "PACKAGE-TETAP");
  }
  { // v1.25.3: file sama persis tapi node_modules/telegram hilang =
    // Cek Update tetap menawarkan Update Sekarang (dependency-only),
    // apply memasang dependency lalu restart.
    const dir = mkDir();
    const pkg = JSON.stringify({ name: "fikmotion-telegram-bot", version: "1.25.3",
      dependencies: { telegram: "^2.26.22" } }, null, 2);
    fs.writeFileSync(pathMod.join(dir, "index.js"), newIndex);
    fs.writeFileSync(pathMod.join(dir, "test.js"), newTest);
    fs.writeFileSync(pathMod.join(dir, "package.json"), pkg);
    let installCalls = 0;
    const check = await bot.checkForUpdateUsing(
      ghFetch(newIndex, newTest, "abc1234def5678", pkg),
      { ...quiet, dir, force: true, checkOnly: true,
        installImpl: async () => { installCalls++; return { ok: true }; } });
    assert.strictEqual(check.status, "update-available", "telegram hilang = update tersedia");
    assert.strictEqual(check.dependencyOnly, true);
    assert.strictEqual(check.telegramMissing, true);
    assert.strictEqual(check.needsInstall, true);
    assert.strictEqual(installCalls, 0, "cek saja tidak install");
    const applied = await bot.checkForUpdateUsing(
      ghFetch(newIndex, newTest, "abc1234def5678", pkg),
      { ...quiet, dir, force: true,
        installImpl: async () => { installCalls++; return { ok: true }; } });
    assert.strictEqual(applied.status, "updated");
    assert.strictEqual(applied.restart, true);
    assert.strictEqual(installCalls, 1, "apply dependency-only install sekali");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "config.js"), "utf8"), "CONFIG-RAHASIA-TETAP");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "data.json"), "utf8"), "DATA-TETAP");
  }
  { // v1.25.3: auto-install paket Premium saat start (tanpa console).
    // Sukses: install sekali + restart sekali. Sudah terpasang: diam.
    const dir = mkDir();
    let present = false, installCalls = 0, restarts = 0;
    const opts = { dir, configPresent: true, log: () => {},
      packagePresentImpl: () => present,
      installImpl: async (d, t) => { installCalls++; assert.strictEqual(d, dir);
        assert.strictEqual(t, 180000, "install timeout 180 detik"); present = true; return { ok: true }; },
      restartImpl: async () => { restarts++; } };
    const res = await bot.ensureTelegramPackageInstalled(opts);
    assert.strictEqual(res.status, "installed");
    assert.strictEqual(res.restart, true);
    assert.strictEqual(installCalls, 1, "install hook sekali");
    assert.strictEqual(restarts, 1, "restart sekali setelah terpasang");
    assert.ok(!fs.existsSync(pathMod.join(dir, bot.PREMIUM_INSTALL_LOCK_FILE)), "lock dibersihkan");
    const again = await bot.ensureTelegramPackageInstalled(opts);
    assert.strictEqual(again.status, "already-installed");
    assert.strictEqual(installCalls, 1, "sudah terpasang tidak install lagi");
    assert.strictEqual(restarts, 1, "sudah terpasang tidak restart lagi");
  }
  { // v1.25.3: install gagal = bot tetap hidup, cooldown 1 jam anti-loop,
    // admin force boleh coba lagi.
    const dir = mkDir();
    let installCalls = 0, restarts = 0;
    const t0 = Date.now();
    const opts = { dir, configPresent: true, log: () => {}, now: t0,
      packagePresentImpl: () => false,
      installImpl: async () => { installCalls++; return { ok: false, error: "npm install exit 1: network" }; },
      restartImpl: async () => { restarts++; } };
    const res = await bot.ensureTelegramPackageInstalled(opts);
    assert.strictEqual(res.status, "failed");
    assert.strictEqual(res.restart, false, "install gagal tidak restart");
    assert.strictEqual(restarts, 0);
    const cooled = await bot.ensureTelegramPackageInstalled({ ...opts, now: t0 + 60000 });
    assert.strictEqual(cooled.status, "cooldown", "percobaan <1 jam dilewati");
    assert.strictEqual(installCalls, 1, "cooldown tidak install ulang");
    const forced = await bot.ensureTelegramPackageInstalled({ ...opts, now: t0 + 60000, force: true });
    assert.strictEqual(forced.status, "failed");
    assert.strictEqual(installCalls, 2, "force admin bypass cooldown");
    assert.strictEqual(restarts, 0, "gagal berulang tetap tidak loop restart");
    const noCfg = await bot.ensureTelegramPackageInstalled({ ...opts, dir: mkDir(), configPresent: false });
    assert.strictEqual(noCfg.status, "skipped-no-config", "tanpa config MTProto start tidak install");
  }
  assert.strictEqual(bot.dependenciesChanged('{"dependencies":{}}', '{"dependencies":{"telegram":"^2.26.22"}}'), true);
  assert.strictEqual(bot.dependenciesChanged('{"dependencies":{"telegram":"^2.26.22"}}', '{"dependencies":{"telegram":"^2.26.22"}}'), false);
  assert.strictEqual(bot.dependenciesChanged("bukan json", '{"dependencies":{"telegram":"^2.26.22"}}'), true);
  assert.strictEqual(bot.validGithubRepo("rofikk/fikmotion-telegram-bot"), true);
  assert.strictEqual(bot.validGithubRepo("bukan-repo"), false);
  assert.ok(bot.validateBotFile("index.js", newIndex) === "");
  assert.ok(bot.validateBotFile("index.js", "pendek") !== "");

  // --- Restart bersih single-instance: stop polling sebelum spawn ---
  {
    const { EventEmitter } = require("events");
    assert.strictEqual(bot.BOT_VERSION, "1.41.0-broadcast-progress-redeem-form");
    assert.strictEqual(bot.RESTART_EXIT_CODE, 75);
    assert.strictEqual(supervisor.RESTART_EXIT_CODE, bot.RESTART_EXIT_CODE);

    // Polling controller: getUpdates long-polling di-abort saat stop,
    // loop keluar dan tidak ada getUpdates kedua.
    {
      const order = [];
      let calls = 0;
      const controller = bot.createPollingController({
        tgFn: async (method, body, opts) => {
          calls++; order.push(method);
          assert.strictEqual(method, "getUpdates");
          return new Promise((resolve, reject) => {
            opts.signal.addEventListener("abort", () => {
              order.push("abort");
              const e = new Error("aborted"); e.name = "AbortError"; reject(e);
            }, { once: true });
          });
        },
        dispatchFn: () => order.push("dispatch"),
        logError: () => order.push("error"),
      });
      const loop = controller.start(0);
      await new Promise((r) => setTimeout(r, 10));
      const stopped = await controller.stop();
      await loop;
      assert.strictEqual(stopped.wasRunning, true);
      assert.strictEqual(calls, 1, "stop polling tidak boleh memicu getUpdates kedua");
      assert.deepStrictEqual(order, ["getUpdates", "abort"]);
      assert.strictEqual(controller.state.running, false);
    }

    // Terminal npm start (supervisor): index.js TIDAK spawn detached.
    // Urutan wajib flush -> stop polling -> release lock -> exit 75,
    // supervisor yang spawn ulang di terminal yang sama.
    {
      const order = [];
      const stages = [];
      const res = await bot.restartSelf({
        env: { FIKMOTION_BOT_SUPERVISOR: "1" }, reason: "uji update",
        flushSaveImpl: () => order.push("flush"),
        stopPollingImpl: async () => { order.push("stop-polling"); },
        spawnImpl: () => { order.push("spawn"); throw new Error("supervisor mode tidak boleh spawn detached"); },
        releaseLockImpl: () => order.push("release-lock"),
        exitImpl: (code) => order.push("exit:" + code),
        logStageImpl: (status, title) => stages.push(status + ":" + title),
      });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.mode, "supervisor");
      assert.strictEqual(res.exitCode, 75);
      assert.deepStrictEqual(order, ["flush", "stop-polling", "release-lock", "exit:75"],
        "polling lama wajib berhenti, lalu exit 75 tanpa spawn detached");
      assert.ok(stages.some((x) => x.startsWith("proses:Restart bot")));
      assert.ok(stages.some((x) => x.includes("supervisor spawn ulang di terminal sama")));
    }

    // Supervisor start.js: spawn index.js stdio inherit terminal sama,
    // exit 75 -> spawn ulang, exit normal -> berhenti. Log inherit.
    {
      const spawns = [];
      const logs = [];
      const exits = [75, 0];
      const code = await supervisor.runSupervisor({
        dir: "/tmp/fikbot-supervisor-uji",
        execPath: "/usr/bin/node-uji",
        env: {},
        args: [],
        signalTarget: new EventEmitter(),
        log: (m) => logs.push(m),
        logError: (m) => logs.push("ERR:" + m),
        spawnImpl: (execPath, args, opts) => {
          spawns.push({ execPath, args, opts });
          const child = new EventEmitter();
          child.pid = 5000 + spawns.length;
          child.kill = () => {};
          const exitCode = exits.shift();
          process.nextTick(() => child.emit("exit", exitCode, null));
          return child;
        },
      });
      assert.strictEqual(code, 0);
      assert.strictEqual(spawns.length, 2, "exit 75 wajib spawn ulang sekali");
      for (const spawn of spawns) {
        assert.strictEqual(spawn.execPath, "/usr/bin/node-uji");
        assert.ok(spawn.args[0].endsWith("index.js"));
        assert.strictEqual(spawn.opts.stdio, "inherit", "log wajib mengalir di terminal sama");
        assert.strictEqual(spawn.opts.detached, false, "supervisor tidak boleh detached");
        assert.strictEqual(spawn.opts.env.FIKMOTION_BOT_SUPERVISOR, "1");
      }
      assert.strictEqual(spawns[1].opts.env.FIKMOTION_BOT_RESTART_COUNT, "1");
      assert.ok(logs.some((x) => x.includes("terminal yang sama")));
    }

    // Supervisor Ctrl+C: sinyal diteruskan ke child, supervisor
    // berhenti 130 dan tidak spawn ulang walau child exit 75.
    {
      const signalTarget = new EventEmitter();
      const order = [];
      let childRef = null;
      const run = supervisor.runSupervisor({
        dir: "/tmp/fikbot-supervisor-uji", env: {}, args: [], signalTarget,
        log: () => {}, logError: () => {},
        spawnImpl: () => {
          order.push("spawn");
          const child = new EventEmitter();
          child.pid = 6001;
          child.kill = (signal) => {
            order.push("kill:" + signal);
            process.nextTick(() => child.emit("exit", 75, null));
          };
          childRef = child;
          return child;
        },
      });
      await new Promise((r) => setTimeout(r, 5));
      assert.ok(childRef, "child supervisor wajib jalan");
      signalTarget.emit("SIGINT");
      assert.strictEqual(await run, 130);
      assert.deepStrictEqual(order, ["spawn", "kill:SIGINT"], "Ctrl+C tidak boleh restart");
    }

    // Supervisor crash lain: berhenti dengan pesan, tidak loop.
    {
      let spawns = 0;
      const errors = [];
      const code = await supervisor.runSupervisor({
        dir: "/tmp/fikbot-supervisor-uji", env: {}, args: [],
        signalTarget: new EventEmitter(), log: () => {},
        logError: (m) => errors.push(m),
        spawnImpl: () => {
          spawns++;
          const child = new EventEmitter();
          child.pid = 6002; child.kill = () => {};
          process.nextTick(() => child.emit("exit", 1, null));
          return child;
        },
      });
      assert.strictEqual(code, 1);
      assert.strictEqual(spawns, 1, "crash tidak boleh restart loop");
      assert.ok(errors.some((x) => x.includes("npm run supervisor")));
    }

    // index.js langsung Windows tanpa supervisor: fallback jendela
    // terminal baru cmd start yang terlihat, bukan detached tanpa log.
    {
      const order = [];
      let spawnArgs = null;
      const child = new EventEmitter();
      child.pid = 424242;
      child.unref = () => order.push("unref");
      const res = await bot.restartSelf({
        env: {}, platform: "win32", dir: "C:\\Users\\Uji\\Documents\\on",
        execPath: "C:\\Program Files\\nodejs\\node.exe",
        flushSaveImpl: () => order.push("flush"),
        stopPollingImpl: async () => { order.push("stop-polling"); },
        spawnImpl: (execPath, args, opts) => {
          order.push("spawn"); spawnArgs = { execPath, args, opts };
          process.nextTick(() => child.emit("spawn"));
          return child;
        },
        releaseLockImpl: () => order.push("release-lock"),
        exitImpl: (code) => order.push("exit:" + code),
        logStageImpl: () => {},
      });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.mode, "terminal");
      assert.deepStrictEqual(order, ["flush", "stop-polling", "spawn", "unref", "release-lock", "exit:0"]);
      assert.strictEqual(spawnArgs.execPath, "cmd.exe");
      assert.deepStrictEqual(spawnArgs.args.slice(0, 4), ["/c", "start", "FIKMOTION Bot", "/D"]);
      assert.ok(spawnArgs.args.some((x) => String(x).endsWith("index.js")));
      assert.strictEqual(spawnArgs.opts.windowsHide, false, "jendela terminal fallback wajib terlihat");
      assert.strictEqual(spawnArgs.opts.env.FIKMOTION_BOT_SUPERVISOR, undefined);
    }

    // Fallback Windows gagal / platform lain: pesan npm start manual.
    {
      const order = [];
      const stages = [];
      const child = new EventEmitter();
      child.pid = 0; child.unref = () => order.push("unref");
      const res = await bot.restartSelf({
        env: {}, platform: "win32",
        flushSaveImpl: () => {},
        stopPollingImpl: async () => { order.push("stop-polling"); },
        spawnImpl: () => {
          order.push("spawn");
          process.nextTick(() => child.emit("error", new Error("spawn gagal uji")));
          return child;
        },
        releaseLockImpl: () => order.push("release-lock"),
        exitImpl: (code) => order.push("exit:" + code),
        logStageImpl: (status, title, rows) => stages.push({ status, title, rows }),
      });
      assert.strictEqual(res.ok, false);
      assert.deepStrictEqual(order, ["stop-polling", "spawn", "release-lock", "exit:1"]);
      assert.ok(stages.some((x) => x.status === "gagal" &&
        JSON.stringify(x.rows).includes("npm run supervisor manual")));

      const order2 = [];
      const res2 = await bot.restartSelf({
        env: {}, platform: "linux",
        flushSaveImpl: () => {},
        stopPollingImpl: async () => { order2.push("stop-polling"); },
        spawnImpl: () => { order2.push("spawn"); throw new Error("linux langsung tidak spawn"); },
        releaseLockImpl: () => order2.push("release-lock"),
        exitImpl: (code) => order2.push("exit:" + code),
        logStageImpl: () => {},
      });
      assert.strictEqual(res2.manual, true);
      assert.deepStrictEqual(order2, ["stop-polling", "release-lock", "exit:1"]);
    }

    // Panel Pterodactyl: deteksi env panel -> mode exit, tidak spawn
    // proses yatim; panel auto-restart proses utama sekali.
    {
      assert.strictEqual(bot.detectPanelRuntime({ P_SERVER_UUID: "uji" }), true);
      assert.strictEqual(bot.detectPanelRuntime({ SERVER_MEMORY: "1024", SERVER_IP: "127.0.0.1", SERVER_PORT: "1234" }), true);
      assert.strictEqual(bot.detectPanelRuntime({}), false);
      assert.strictEqual(bot.restartModeFor({ env: { P_SERVER_UUID: "uji" } }), "exit");
      assert.strictEqual(bot.restartModeFor({ env: {} }), "terminal");
      assert.strictEqual(bot.restartModeFor({ env: { FIKMOTION_BOT_SUPERVISOR: "1" } }), "supervisor");
      assert.strictEqual(bot.restartModeFor({ env: {}, mode: "spawn" }), "terminal", "config lama spawn tetap kompatibel");
      const order = [];
      const res = await bot.restartSelf({
        env: { P_SERVER_UUID: "uji" },
        flushSaveImpl: () => order.push("flush"),
        stopPollingImpl: async () => { order.push("stop-polling"); },
        spawnImpl: () => { order.push("spawn"); throw new Error("panel tidak boleh spawn"); },
        releaseLockImpl: () => order.push("release-lock"),
        exitImpl: (code) => order.push("exit:" + code),
        logStageImpl: () => {},
      });
      assert.strictEqual(res.ok, true); assert.strictEqual(res.mode, "exit");
      assert.deepStrictEqual(order, ["flush", "stop-polling", "release-lock", "exit:0"]);
    }

    // Lock PID: instance kedua folder sama ditolak saat PID aktif,
    // lock stale PID mati diganti, release hanya lock milik sendiri.
    {
      const dir = fs.mkdtempSync(pathMod.join(os.tmpdir(), "fikbot-lock-"));
      const alive = new Set([1111]);
      const aliveImpl = (pid) => alive.has(Number(pid));
      const first = bot.acquireInstanceLock({ dir, pid: 1111, instanceId: "satu", isPidAliveImpl: aliveImpl });
      assert.strictEqual(first.ok, true);
      const second = bot.acquireInstanceLock({ dir, pid: 2222, instanceId: "dua", isPidAliveImpl: aliveImpl });
      assert.strictEqual(second.ok, false, "instance kedua wajib berhenti, bukan rebutan polling");
      assert.strictEqual(second.existingPid, 1111);
      assert.strictEqual(bot.releaseInstanceLock({ lockFile: first.lockFile, instanceId: "bukan-milik" }), false);
      assert.ok(fs.existsSync(first.lockFile), "lock orang lain tidak boleh dihapus");
      assert.strictEqual(bot.releaseInstanceLock(first), true);
      // Lock stale: PID pemilik sudah mati.
      fs.writeFileSync(pathMod.join(dir, bot.INSTANCE_LOCK_FILE),
        JSON.stringify({ pid: 9999, instanceId: "stale", startedAt: 1 }));
      const third = bot.acquireInstanceLock({ dir, pid: 2222, instanceId: "tiga", isPidAliveImpl: aliveImpl });
      assert.strictEqual(third.ok, true, "lock stale wajib bisa diganti");
      assert.strictEqual(bot.releaseInstanceLock(third), true);
    }

    // Proses baru menunggu PID lama exit sebelum polling/lock.
    {
      let checks = 0;
      const waited = await bot.waitForParentExit({
        parentPid: 1111, pid: 2222, intervalMs: 1, timeoutMs: 1000,
        isPidAliveImpl: () => ++checks < 3,
        sleepImpl: async () => {},
      });
      assert.strictEqual(waited.waited, true);
      assert.strictEqual(waited.timeout, false);
      const timedOut = await bot.waitForParentExit({
        parentPid: 1111, pid: 2222, intervalMs: 1, timeoutMs: 0,
        isPidAliveImpl: () => true,
        sleepImpl: async () => {},
      });
      assert.strictEqual(timedOut.timeout, true, "proses lama belum exit = bot baru tidak boleh polling");
    }

    // Log restart berwarna memakai box console yang sama.
    {
      const logs = [];
      bot._setConsoleLogForTest((text) => logs.push(text));
      bot.logRestartConsole("sukses", "Uji restart", [["Status", "Satu instance"]]);
      bot._setConsoleLogForTest(null);
      assert.ok(logs[0].includes("\x1b[32m"), "log sukses restart wajib hijau");
      assert.ok(logs[0].includes("AUTO-UPDATE / RESTART - SUKSES"));
      assert.ok(logs[0].includes("Satu instance"));
    }
  }


  // --- /start: draft Almost Ready -> draft Menu Ready -> dashboard ---
  {
    assert.strictEqual(bot.START_MENU_READY_TEXT, "✦ Menu Ready ✓");
    assert.strictEqual(bot.START_LOADING_DELAY_MS, 1800);
    assert.strictEqual(bot.START_MENU_READY_DELAY_MS, 500);
    assert.ok(bot.startLoadingRich("").includes("■ Menu Almost Ready..."));
    assert.ok(bot.startLoadingRich("123").includes('<tg-emoji emoji-id="123">'));
    assert.strictEqual(bot.DASHBOARD_BANNER_URL, "https://fikmotion.my.id/banner-bot.jpg");
    const user = { id: 555001, name: "Pengguna Uji", username: "uji", role: "user", banned: false,
      bonus: 0, usedToday: 1, quotaDate: "2099-01-01", totalUsed: 3, history: [{ email: "a@b.c" }] };
    bot._setServiceHealthForTest("normal");
    const dash = bot.dashboardRich(user, true);
    for (const label of ["⚡ FIKMOTION PREMIUM", "Dashboard Akun", "Halo, Pengguna Uji", "WIB",
      "🟢 Normal", "Status Server", "Penggunaan", "1 / 10", "Riwayat", "1 akun",
      "Reset limit", "Pilih menu di bawah", "<table", "<img", "<details", "━━━━━━━━━━━━"])
      assert.ok(dash.rich.includes(label), `rich dashboard wajib ada ${label}`);
    assert.ok(dash.rich.includes('src="tg://photo?id=banner"'), "banner rich pakai media binding tg://photo, bukan URL eksternal");
    assert.ok(!dash.rich.includes(bot.DASHBOARD_BANNER_URL), "img URL eksternal tidak dirender Telegram Web");
    assert.deepStrictEqual(dash.media, [{ id: "banner", media: { type: "photo", media: bot.bannerMediaSource() } }],
      "dashboardRich membawa InputMediaPhoto binding banner");
    assert.ok(!bot.dashboardRich(user, false).rich.includes("<img"), "varian tanpa gambar untuk retry");
    assert.ok(dash.rich.includes("[█░░░░░░░░░] 10%"), "progress bar limit dashboard");
    assert.ok(!/Memuat Dashboard|Menu Almost Ready/.test(dash.rich), "tanpa loading progress dashboard");
    assert.ok(!dash.rich.includes("Premium Dashboard") && !dash.rich.includes("<h1>"), "header dashboard tidak dobel");
    assert.ok(!/dsmotion|(?<![\w@.-])api(?![\w@])/i.test(dash.rich + dash.text), "dashboard harus bersih");
    const rowLens = bot.userMenuRows(user).map((r) => r.length);
    assert.deepStrictEqual(rowLens, [2, 2, 2, 1], "layout UI referensi: kategori biru dua kolom + baris bawah");
    assert.deepStrictEqual(bot.userMenuRows(user).flat().map((b) => b.text),
      ["Generate", "Aktivasi Email Sendiri", "Fitur", "Mini Game Gratis", "🇮🇩 Bahasa: ID", "Panduan", "Cek Status Premium"], "menu utama kategori gaya referensi");
    const styles = bot.userMenuRows(user).flat().map((b) => b.style);
    assert.ok(styles.includes("primary") && styles.includes("success"), "button user biru/hijau");

    // Urutan: draft -> jeda -> draft Ready -> jeda -> kirim dashboard.
    const events = [];
    await bot.showStartAnimation(777, user, {
      sleepFn: async (ms) => { events.push(["sleep", ms]); },
      apiFn: async (method, body) => { events.push([method, body]); return { message_id: 42 }; },
    });
    assert.deepStrictEqual(events.map((e) => e[0]),
      ["sendRichMessageDraft", "sleep", "sendRichMessageDraft", "sleep", "sendRichMessage"]);
    assert.ok(events[0][1].draft_id > 0 && events[0][1].draft_id === events[2][1].draft_id,
      "draft_id wajib sama supaya perubahan dianimasikan");
    assert.ok(events[2][1].rich_message.html.includes("Menu Ready \u2713"));
    assert.ok(events[4][1].rich_message.html.includes("<img") && events[4][1].rich_message.html.includes("<tg-button-row>") && !("reply_markup" in events[4][1]), "dashboard tombol pill di dalam rich");

    // Dashboard final = sendRichMessage banner+rich+button, BUKAN sendPhoto.
    const richCalls = [];
    await bot.sendDashboard(777, user, {
      apiFn: async (method, body) => { richCalls.push([method, body]); return { message_id: 50 }; },
    });
    assert.strictEqual(richCalls.length, 1);
    assert.strictEqual(richCalls[0][0], "sendRichMessage", "dashboard final wajib rich, bukan foto");
    assert.ok(richCalls[0][1].rich_message.html.includes('tg://photo?id=banner'), "banner di rich dashboard");
    assert.deepStrictEqual(richCalls[0][1].rich_message.media,
      [{ id: "banner", media: { type: "photo", media: bot.bannerMediaSource() } }],
      "payload sendRichMessage dashboard berisi media binding banner");
    assert.ok(richCalls[0][1].rich_message.html.includes("Dashboard Akun"), "rich dashboard lengkap");
    assert.ok(!("reply_markup" in richCalls[0][1]), "dashboard tanpa inline keyboard bawah");
    assert.deepStrictEqual(
      richBtnRows(richCalls[0][1]).map((r) => r.length), [2, 2, 2, 1],
      "dashboard user layout pill biru dua kolom di dalam rich");

    // Kirim pertama ditolak: retry rich tetap membawa banner (tidak hilang).
    const retryCalls = [];
    await bot.sendDashboard(777, user, {
      apiFn: async (method, body) => {
        retryCalls.push([method, body]);
        if (retryCalls.length === 1) throw new Error("Bad Request: rich image ditolak");
        return { message_id: 51 };
      },
    });
    assert.strictEqual(retryCalls.length, 2);
    assert.strictEqual(retryCalls[1][0], "sendRichMessage", "retry tetap rich");
    assert.ok(retryCalls[1][1].rich_message.html.includes('src="tg://photo?id=banner"'), "retry banner tetap nempel");
    assert.ok(retryCalls[1][1].rich_message.html.includes("Dashboard Akun"), "retry rich lengkap");

    // Rich benar-benar ditolak: plain HTML terakhir, button tetap ada.
    const plainCalls = [];
    await bot.sendDashboard(777, user, {
      apiFn: async (method, body) => {
        plainCalls.push([method, body]);
        if (method === "sendRichMessage") throw new Error("rich ditolak");
        return { message_id: 52 };
      },
    });
    assert.strictEqual(plainCalls[plainCalls.length - 1][0], "sendMessage");
    assert.ok(plainCalls[plainCalls.length - 1][1].reply_markup.inline_keyboard.length > 0, "button tetap ada");

    // Admin /start + /menu: dashboard/menu USER biasa dulu, bukan menu
    // admin. Button Menu Admin hanya tampil untuk admin di menu user.
    const admin = { ...user, id: bot.cfg.adminIds[0], name: "Admin Uji", role: "admin" };
    const adminDash = bot.dashboardRich(admin);
    assert.ok(!adminDash.rich.includes("Menu Admin Siap"), "admin start bukan menu admin");
    assert.ok(adminDash.rich.includes("Panduan singkat"), "admin start dashboard user biasa");
    const adminCalls = [];
    await bot.sendDashboard(777, admin, {
      apiFn: async (method, body) => { adminCalls.push([method, body]); return { message_id: 53 }; },
    });
    assert.strictEqual(adminCalls[0][0], "sendRichMessage");
    const adminBtns = richBtns(adminCalls[0][1]);
    assert.ok(adminBtns.some((b) => b.callback_data === "gen"), "admin start ada menu user generate");
    assert.ok(adminBtns.some((b) => b.text === "Menu Admin" && b.callback_data === "adm"),
      "admin start ada button Menu Admin");
    assert.ok(!adminBtns.some((b) => b.callback_data === "adm:users"),
      "admin start tidak langsung menu admin");
    const adminStyles = adminBtns.map((b) => b.style);
    assert.ok(adminStyles.includes("primary") && adminStyles.includes("success") && adminStyles.includes("danger"),
      "button admin biru/hijau/merah");
    // Animasi /start admin berakhir di dashboard menu user + button admin.
    const adminStartEvents = [];
    await bot.showStartAnimation(777, admin, {
      sleepFn: async () => {},
      apiFn: async (method, body) => { adminStartEvents.push([method, body]); return { message_id: 55 }; },
    });
    const adminStartFinal = adminStartEvents.at(-1)[1];
    assert.ok(adminStartFinal.rich_message.html.includes("Panduan singkat"), "animasi admin berakhir dashboard user");
    assert.ok(!adminStartFinal.rich_message.html.includes("Menu Admin Siap"), "animasi admin bukan menu admin");
    const adminStartBtns = richBtns(adminStartFinal);
    assert.ok(adminStartBtns.some((b) => b.callback_data === "gen"), "animasi admin menu user");
    assert.ok(adminStartBtns.some((b) => b.callback_data === "adm"), "animasi admin button Menu Admin");
    assert.ok(!adminStartBtns.some((b) => b.callback_data === "adm:users"), "animasi admin tidak langsung menu admin");
    // Non-admin: tidak ada button admin sama sekali.
    const plainBtns = bot.dashboardRich(user).rows.flat();
    assert.ok(!plainBtns.some((b) => String(b.callback_data || "").startsWith("adm")),
      "non-admin tidak melihat button admin");

    // Klik Menu Admin (admin) -> menu admin; Menu User -> balik menu user.
    // Callback admin dari non-admin ditolak diam-diam (tanpa layar admin).
    const roleCalls = [];
    bot._setTgForTest(async (method, body) => { roleCalls.push([method, body]); return { message_id: 54 }; });
    const clickRole = (data, from) => bot.handleCallback({ id: "cbr-" + data + "-" + from.id,
      from, message: { chat: { id: from.id }, message_id: 54 }, data });
    await clickRole("adm", { id: bot.cfg.adminIds[0], first_name: "Admin Uji" });
    let roleHtml = JSON.stringify(roleCalls);
    assert.ok(roleHtml.includes("Menu Admin") && roleHtml.includes("Mini App"), "klik Menu Admin membuka layar Mini App");
    assert.ok(!roleHtml.includes("adm:users"), "menu admin lama sudah dihapus");
    roleCalls.length = 0;
    await clickRole("menu", { id: bot.cfg.adminIds[0], first_name: "Admin Uji" });
    roleHtml = JSON.stringify(roleCalls);
    assert.ok(roleHtml.includes("Dashboard Akun") && roleHtml.includes(">Generate<") &&
      roleHtml.includes("Aktivasi Email Sendiri") && roleHtml.includes(">Fitur<"),
      "Menu User kembali ke menu user biasa 3 button");
    assert.ok(roleHtml.includes("Menu Admin"), "balik menu user tetap ada button Menu Admin");
    roleCalls.length = 0;
    await clickRole("adm", { id: 444, first_name: "Bukan Admin" });
    roleHtml = JSON.stringify(roleCalls);
    assert.ok(!roleHtml.includes("Buka Admin Mini App"), "non-admin callback admin ditolak diam-diam");
    bot._setTgForTest(null);

    // Draft ditolak (mis. bukan chat private): dashboard tetap tampil.
    const calls = [];
    await bot.showStartAnimation(777, user, {
      sleepFn: async () => {},
      apiFn: async (method) => {
        if (method === "sendRichMessageDraft") throw new Error("gagal");
        calls.push(method);
        return { message_id: 61 };
      },
    });
    assert.deepStrictEqual(calls, ["sendRichMessage"]);
  }

  // --- Klik button dari pesan FOTO lama: wajib respon, ganti rich baru ---
  {
    // Error persis Telegram saat editMessageText pada pesan foto.
    const photoErr = async () => { throw new Error("editMessageText: Bad Request: there is no text in the message to edit"); };
    assert.strictEqual(bot.isNotEditable(new Error("there is no text in the message to edit")), true,
      "error pesan foto wajib dikenali tidak bisa diedit");
    let sentPlain = 0;
    const editPhotoApi = async (method) => {
      if (method === "editMessageText") return photoErr();
      return true; // deleteMessage
    };
    const replaced = await bot.editUsing(editPhotoApi, async () => { sentPlain++; return { message_id: 70 }; }, 1, 42, "halo", null);
    assert.strictEqual(replaced.message_id, 70); assert.strictEqual(sentPlain, 1, "edit foto gagal wajib kirim baru");

    // editRich pada foto: hapus lama + sendRichMessage baru, bukan diam.
    const richPhotoCalls = [];
    const richPhotoApi = async (method, body) => {
      richPhotoCalls.push([method, body]);
      if (method === "editMessageText") return photoErr();
      return { message_id: 71 };
    };
    let htmlFallback = 0;
    const richReplaced = await bot.editRichUsing(richPhotoApi,
      async () => { htmlFallback++; return null; }, 1, 42, rich, "fb", [[{ text: "Kembali", callback_data: "menu" }]]);
    assert.strictEqual(richReplaced.message_id, 71);
    assert.deepStrictEqual(richPhotoCalls.map(([m]) => m), ["editMessageText", "deleteMessage", "sendRichMessage"],
      "klik dari foto lama: edit gagal -> hapus -> rich baru");

    // Semua button utama user+admin diklik dari dashboard foto lama (msg 42):
    // tiap klik dijawab, pesan lama dihapus, layar baru terkirim (rich/plain).
    const photoCalls = [];
    bot._setTgForTest(async (method, body) => {
      photoCalls.push([method, body]);
      if (method === "editMessageText") throw new Error("editMessageText: Bad Request: there is no text in the message to edit");
      return { message_id: 900 };
    });
    const clickPhoto = (data, from) => bot.handleCallback({ id: "cbp-" + data + "-" + from.id,
      from, message: { chat: { id: from.id }, message_id: 42 }, data });
    const userFrom = { id: 333, first_name: "Pengguna Foto" };
    const adminFrom = { id: 111, first_name: "Admin" };
    const mainButtons = ["menu", "gen", "act", "check", "profile", "history", "status", "guide", "faq", "upgrade"];
    for (const d of mainButtons) {
      photoCalls.length = 0;
      await clickPhoto(d, userFrom);
      const ms = photoCalls.map(([m]) => m);
      assert.ok(ms.includes("answerCallbackQuery"), `klik ${d} dari foto wajib dijawab`);
      assert.ok(ms.includes("deleteMessage"), `klik ${d} dari foto wajib hapus pesan lama: ${ms}`);
      assert.ok(ms.includes("sendRichMessage") || ms.includes("sendMessage"),
        `klik ${d} dari foto wajib kirim layar baru: ${ms}`);
    }
    const adminButtons = ["adm", "adm:monitor", "adm:users", "adm:reqs", "adm:logs",
      "adm:providers", "adm:settings", "adm:broadcast", "adm:export", "menu"];
    for (const d of adminButtons) {
      photoCalls.length = 0;
      await clickPhoto(d, adminFrom);
      const ms = photoCalls.map(([m]) => m);
      assert.ok(ms.includes("answerCallbackQuery"), `klik admin ${d} dari foto wajib dijawab`);
      assert.ok(ms.includes("deleteMessage"), `klik admin ${d} dari foto wajib hapus pesan lama: ${ms}`);
      assert.ok(ms.includes("sendRichMessage") || ms.includes("sendMessage"),
        `klik admin ${d} dari foto wajib kirim layar baru: ${ms}`);
    }
    bot._setTgForTest(null);
  }


  // --- Concurrency: 2 user generate bersamaan + user ketiga buka menu ---
  {
    const concCalls = [];
    bot._setTgForTest(async (method, body) => { concCalls.push([method, body]); return { message_id: 700 }; });
    bot.cfg.serviceKey = "KEY_UJI";
    const realFetch2 = global.fetch;
    let upstreamStarted = 0, upstreamDone = 0;
    global.fetch = async () => {
      upstreamStarted++;
      await new Promise((r) => setTimeout(r, 300));
      upstreamDone++;
      return { status: 200, json: async () => ({ success: true, successCount: 1,
        batch: [{ email: `uji${upstreamDone}@akunlama.com`, provider: "akunlama", premium: true }] }) };
    };
    const mkUser = (id) => { bot.db.users[String(id)] = { id, name: "Uji " + id, username: "",
      role: "user", banned: false, bonus: 0, usedToday: 0, quotaDate: bot.db.users["111"]?.quotaDate || "",
      totalUsed: 0, lastGenerateAt: 0, history: [], createdAt: Date.now(), lastSeen: Date.now() };
      return bot.db.users[String(id)]; };
    const uA = mkUser(1001), uB = mkUser(1002);
    const t0 = Date.now();
    // Dispatch seperti polling: tanpa await satu-satu.
    const pA = bot.dispatchUpdate({ update_id: 1, callback_query: { id: "ca", from: { id: 1001, first_name: "A" },
      message: { chat: { id: 1001 }, message_id: 11 }, data: "gen:akunlama:1" } });
    const pB = bot.dispatchUpdate({ update_id: 2, callback_query: { id: "cb", from: { id: 1002, first_name: "B" },
      message: { chat: { id: 1002 }, message_id: 12 }, data: "gen:akunlama:1" } });
    // User ketiga buka menu saat generate masih jalan: harus respon cepat.
    const pC = bot.dispatchUpdate({ update_id: 3, callback_query: { id: "cc", from: { id: 1003, first_name: "C" },
      message: { chat: { id: 1003 }, message_id: 13 }, data: "menu" } });
    await pC;
    const menuMs = Date.now() - t0;
    assert.ok(menuMs < 250, `menu user ketiga tidak boleh menunggu generate (${menuMs}ms)`);
    assert.strictEqual(upstreamDone, 0, "menu respon sebelum generate selesai");
    // User sama dobel generate ditolak lock per-user.
    const dup = await bot.doGenerate(1001, 11, uA, "akunlama", 1);
    assert.ok(JSON.stringify(concCalls).includes("Masih Diproses"), "dobel generate user sama ditolak");
    await Promise.all([pA, pB]);
    const totalMs = Date.now() - t0;
    assert.strictEqual(upstreamStarted, 2, "dua generate upstream jalan");
    assert.ok(totalMs < 550, `dua generate paralel, bukan berurutan (${totalMs}ms)`);
    assert.strictEqual(bot.activeOps.size, 0, "lock selalu dilepas");
    assert.strictEqual(uA.history.length, 1); assert.strictEqual(uB.history.length, 1);
    global.fetch = realFetch2; bot.cfg.serviceKey = ""; bot._setTgForTest(null);
    delete bot.db.users["1001"]; delete bot.db.users["1002"]; delete bot.db.users["1003"];
  }


  // --- Menu 3 button, submenu Fitur, cek ID, log channel rich ---
  {
    const calls = [];
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 800 }; });
    const from = { id: 777001, first_name: "Baru Uji", username: "baruuji" };
    const click = (data, f = from) => bot.handleCallback({ id: "cbf-" + data + "-" + f.id,
      from: f, message: { chat: { id: f.id }, message_id: 800 }, data });
    // Submenu Fitur: semua fitur lama ada, navigasi edit satu pesan rich.
    await click("features");
    let html = JSON.stringify(calls);
    for (const label of ["Fitur FIKMOTION", "Cek Status Premium", "Profil &amp; Limit", "Riwayat",
      "Inbox", "Status Server", "Cek ID", "Transfer Limit", "Referral", "Panduan", "FAQ", "Naik Role", "Web FIKMOTION", "Menu Utama"])
      assert.ok(html.includes(label), `submenu Fitur wajib ada ${label}`);
    assert.ok(calls.some(([m, b]) => m === "editMessageText" && b.rich_message), "submenu Fitur rich satu pesan");
    const featCall = calls.filter(([m]) => m === "editMessageText").at(-1)[1];
    assert.ok(featCall.rich_message.html.includes('src="tg://photo?id=banner"'), "Fitur banner tetap nempel setelah klik");
    assert.ok(Array.isArray(featCall.rich_message.media), "Fitur media binding banner");
    assert.ok(featCall.rich_message.html.includes("<tg-button-row>"), "Fitur tombol pill di dalam rich");
    assert.ok(!("reply_markup" in featCall), "Fitur tanpa inline keyboard bawah");
    assert.deepStrictEqual(richBtnRows(featCall).map((r) => r.length),
      bot.featureMenuRows(bot.db.users["777001"]).map((r) => r.length), "layout Fitur dua kolom/full-width terjaga");
    assert.ok(richBtns(featCall).some((b) => b.text === "Web FIKMOTION" && b.url), "Fitur tombol URL rich");
    const featBtns = bot.featureMenuRows(bot.db.users["777001"]).flat();
    assert.ok(featBtns.some((b) => b.text === "Transfer Limit" && b.callback_data === "transfer"), "Transfer Limit ada di menu Fitur");
    assert.ok(featBtns.some((b) => b.text === "Cek ID" && b.callback_data === "idmenu"), "Cek ID ada di menu Fitur");
    // Menu Cek ID: pilihan Saya / User Lain.
    calls.length = 0;
    await click("idmenu");
    const idMenuBtns = richBtns(calls.filter(([m]) => m === "editMessageText").at(-1)[1]);
    assert.ok(idMenuBtns.some((b) => b.text === "Cek ID Saya" && b.callback_data === "myid"), "menu Cek ID ada Cek ID Saya");
    assert.ok(idMenuBtns.some((b) => b.text === "Cek ID User Lain" && b.callback_data === "idother"), "menu Cek ID ada Cek ID User Lain");
    assert.ok(!idMenuBtns.some((b) => /transfer/i.test(b.text)), "menu Cek ID tanpa Transfer Limit");
    // Cek ID kartu: caption ID/DC/warna/estimasi/Premium/status + copy buttons.
    calls.length = 0;
    await click("myid");
    html = JSON.stringify(calls);
    assert.ok(calls.some(([m]) => m === "getUserProfilePhotos"), "cek ID ambil foto profil");
    assert.ok(calls.some(([m]) => m === "sendPhoto"), "cek ID banner foto");
    assert.ok(html.includes("<code>777001</code>"), "ID dalam code agar ketuk salin");
    for (const label of ["TELEGRAM CARD ID", "Baru Uji", "@baruuji", "Data Center:", "Warna Profil:", "Premium Account:", "Status Akun:", "User Normal", "Estimasi Buat:"])
      assert.ok(html.includes(label), `banner cek ID wajib ada ${label}`);
    const idBtns = calls.filter(([m]) => m === "sendPhoto").at(-1)[1].reply_markup.inline_keyboard.flat();
    assert.ok(idBtns.some((b) => b.copy_text?.text === "777001"), "button copy ID");
    assert.ok(idBtns.some((b) => b.copy_text?.text === "@baruuji"), "button copy username");
    assert.ok(!idBtns.some((b) => /transfer/i.test(b.text)), "kartu ID tanpa tombol Transfer Limit");
    assert.ok(idBtns.some((b) => b.text === "Cek ID User Lain" && b.callback_data === "idother"), "kartu ID ada Cek ID User Lain");
    // /id membuka menu Cek ID (Saya / User Lain).
    calls.length = 0;
    await bot.handleText({ from, chat: { id: from.id }, text: "/id" });
    assert.ok(JSON.stringify(calls).includes("Cek ID User Lain"), "/id menu ada Cek ID User Lain");
    assert.ok(JSON.stringify(calls).includes("Cek ID Saya"), "/id menu ada Cek ID Saya");

    // Log channel: rich wajib ke LOG_CHANNEL_ID, mention klik, tanpa istilah upstream.
    bot.cfg.logChannelId = "-100999888";
    calls.length = 0;
    const uLog = bot.db.users["777001"];
    await bot.sendLogChannelRich(bot.userEventLog("Pengguna Baru", uLog));
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0][0], "sendRichMessage", "log channel wajib rich");
    assert.strictEqual(calls[0][1].chat_id, "-100999888");
    assert.ok(calls[0][1].rich_message.html.includes("tg://user?id=777001"), "log mention bisa diklik");
    assert.ok(calls[0][1].rich_message.html.includes(">Baru Uji</a>"), "log cukup nama bisa diklik");
    assert.ok(!calls[0][1].rich_message.html.includes("@baruuji"), "log channel tanpa username");
    const logBtns = richBtns(calls[0][1]);
    assert.ok(logBtns.some((b) => b.text === "Generate Sekarang" && b.url === "https://t.me/fikmotionbot"),
      "log channel ada button Generate Sekarang ke bot");
    assert.ok(!/dsmotion|(?<![\w@.-])api(?![\w@])/i.test(calls[0][1].rich_message.html), "log bersih");
    // User baru: TIDAK masuk log channel, tapi admin tetap dapat notif rich.
    delete bot.db.users["777002"]; // isolasi dari data test run sebelumnya
    calls.length = 0;
    await bot.handleText({ from: { id: 777002, first_name: "Join Uji", username: "joinuji" },
      chat: { id: 777002 }, text: "/start" });
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(!calls.some(([m, b]) => b.chat_id === "-100999888" &&
      String(b.rich_message?.html || "").includes("Pengguna Baru")),
      "user baru tidak boleh masuk log channel");
    assert.ok(calls.some(([m, b]) => m === "sendRichMessage" && b.chat_id === 111 &&
      b.rich_message.html.includes("Pengguna Baru") && b.rich_message.html.includes("tg://user?id=777002")),
      "admin tetap dapat notifikasi pengguna baru");
    // Button Channel Log di menu utama bila LOG_CHANNEL_URL diisi.
    bot.cfg.logChannelUrl = "https://t.me/fikmotionlog";
    const menuBtns = bot.userMenuRows(uLog).flat();
    assert.deepStrictEqual(menuBtns.map((b) => b.text),
      ["Generate", "Aktivasi Email Sendiri", "Fitur", "Mini Game Gratis", "🇮🇩 Bahasa: ID", "Panduan", "Channel Log"], "menu utama + Channel Log");
    assert.ok(menuBtns.some((b) => b.text === "Channel Log" && b.url === "https://t.me/fikmotionlog"));
    const adminMenuBtns = bot.userMenuRows({ id: 111, role: "admin" }).flat();
    assert.ok(adminMenuBtns.some((b) => b.text === "Channel Log"), "admin menu user ada Channel Log");
    assert.ok(adminMenuBtns.some((b) => b.text === "Menu Admin"), "admin tetap ada Menu Admin");
    bot.cfg.logChannelUrl = "bukan-url";
    assert.ok(!bot.userMenuRows(uLog).flat().some((b) => b.text === "Channel Log"),
      "URL channel tidak valid = button tidak tampil");
    bot.cfg.logChannelUrl = "https://t.me/fikmotionlog";
    // Generate: log channel HANYA saat berhasil, hasil ada button Channel Log.
    bot.cfg.serviceKey = "KEY_UJI";
    const realFetch3 = global.fetch;
    global.fetch = async () => ({ status: 200, json: async () => ({ success: true, successCount: 1,
      batch: [{ email: "loguji@akunlama.com", provider: "akunlama", premium: true }] }) });
    const uGen = bot.db.users["777001"]; uGen.lastGenerateAt = 0; uGen.usedToday = 0;
    calls.length = 0;
    await bot.doGenerate(777001, 800, uGen, "akunlama", 1);
    await new Promise((r) => setTimeout(r, 30));
    const logHtml = calls.filter(([m, b]) => m === "sendRichMessage" && b.chat_id === "-100999888")
      .map(([, b]) => b.rich_message.html).join("\n");
    assert.ok(!logHtml.includes("Generate Dimulai"), "log generate proses tidak boleh masuk channel");
    assert.ok(!logHtml.includes("Generate Gagal"), "log generate gagal tidak boleh masuk channel");
    assert.ok(logHtml.includes("Generate Berhasil"), "log generate berhasil");
    assert.ok(logHtml.includes("tg://user?id=777001") && !logHtml.includes("@baruuji"),
      "log generate nama klik tanpa username");
    const genLogCall = calls.find(([m, b]) => m === "sendRichMessage" && b.chat_id === "-100999888" &&
      b.rich_message.html.includes("Generate Berhasil"));
    assert.ok(richBtns(genLogCall[1])
      .some((b) => b.text === "Generate Sekarang" && b.url === "https://t.me/fikmotionbot"),
      "log generate berhasil ada button Generate Sekarang");
    const resultBtns = richBtns(calls.filter(([m, b]) => b.chat_id === 777001).at(-1)[1]);
    assert.ok(resultBtns.some((b) => b.text === "Channel Log" && b.url === "https://t.me/fikmotionlog"),
      "hasil generate berhasil ada button Channel Log");
    assert.ok(!logHtml.includes("loguji@akunlama.com"), "log tidak membocorkan email akun");
    global.fetch = realFetch3; bot.cfg.serviceKey = ""; bot.cfg.logChannelId = ""; bot.cfg.logChannelUrl = "";
    bot._setTgForTest(null);
    delete bot.db.users["777001"]; delete bot.db.users["777002"];
  }


  // --- Satpam join, referral, layout menu utama ---
  {
    const calls = [];
    let memberStatus = "left";
    let memberError = null;
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "getChatMember") {
        if (memberError) throw new Error(memberError);
        return { status: memberStatus };
      }
      return { message_id: 810 };
    });
    const clickAs = (data, f) => bot.handleCallback({ id: "cbj-" + data + "-" + f.id,
      from: f, message: { chat: { id: f.id }, message_id: 810 }, data });
    // Layout: Generate|Aktivasi, Bahasa panjang, Fitur full, Channel Log full.
    bot.cfg.logChannelUrl = "https://t.me/fikmotionlog";
    assert.deepStrictEqual(bot.userMenuRows({ id: 222, role: "user" }).map((r) => r.map((b) => b.text)),
      [["Generate", "Aktivasi Email Sendiri"], ["Fitur", "Mini Game Gratis"], ["🇮🇩 Bahasa: ID", "Panduan"], ["Channel Log"]], "layout menu utama gaya referensi");
    bot.cfg.logChannelUrl = "";
    // Satpam dari config: belum join tertahan rich, sudah join lolos.
    bot.cfg.forceJoin = [{ id: "-100111", url: "https://t.me/chanuji", title: "Channel Uji" }];
    bot.cfg.logChannelId = "-100999888";
    const fSatpam = { id: 888001, first_name: "Satpam Uji", username: "satpamuji" };
    calls.length = 0;
    await bot.handleText({ from: fSatpam, chat: { id: fSatpam.id }, text: "/start" });
    let html = JSON.stringify(calls);
    assert.ok(html.includes("Satpam Join") && html.includes("Belum join"), "belum join tampil satpam rich");
    assert.ok(calls.some(([m, b]) => m === "sendRichMessage" && b.rich_message.html.includes("Satpam Join")),
      "satpam wajib rich message");
    let btns = richBtns(calls.at(-1)[1]);
    assert.ok(btns.some((b) => b.text === "Join Channel Uji" && b.url === "https://t.me/chanuji"), "button join channel");
    assert.ok(btns.some((b) => b.callback_data === "fj:check"), "button Sudah Join / Cek Lagi");
    assert.ok(!btns.some((b) => b.callback_data === "gen"), "belum join tidak dapat menu");
    // Klik Generate pun tertahan satpam.
    calls.length = 0;
    await clickAs("gen", fSatpam);
    assert.ok(JSON.stringify(calls).includes("Satpam Join"), "callback user belum join tertahan");
    // Sudah join -> Cek Lagi lolos ke menu. Pengguna bergabung TIDAK
    // masuk log channel, tapi admin tetap dapat notifikasi rich.
    memberStatus = "member";
    calls.length = 0;
    await clickAs("fj:check", fSatpam);
    await new Promise((r) => setTimeout(r, 30));
    html = JSON.stringify(calls);
    assert.ok(html.includes(">Generate<"), "sudah join lolos ke menu utama");
    assert.ok(!calls.some(([m, b]) => b.chat_id === "-100999888" &&
      String(b.rich_message?.html || "").includes("Pengguna Bergabung")),
      "pengguna bergabung tidak boleh masuk log channel");
    assert.ok(calls.some(([m, b]) => m === "sendRichMessage" && b.chat_id === 111 &&
      b.rich_message.html.includes("Pengguna Bergabung")),
      "admin tetap dapat notifikasi pengguna bergabung");
    // Out channel setelah lolos: langsung tertahan lagi (tidak ada cache lolos).
    memberStatus = "left";
    calls.length = 0;
    await bot.handleText({ from: fSatpam, chat: { id: fSatpam.id }, text: "/start" });
    assert.ok(JSON.stringify(calls).includes("Satpam Join"), "out channel lalu /start tertahan satpam lagi");
    assert.ok(!JSON.stringify(calls).includes("Menu Almost Ready"), "out channel tidak dapat animasi/menu");
    calls.length = 0;
    await clickAs("gen", fSatpam);
    assert.ok(JSON.stringify(calls).includes("Satpam Join"), "out channel klik Generate tertahan");
    calls.length = 0;
    await clickAs("act", fSatpam);
    assert.ok(JSON.stringify(calls).includes("Satpam Join"), "out channel klik Aktivasi tertahan");
    // Join lagi -> lolos lagi real-time.
    memberStatus = "member";
    calls.length = 0;
    await clickAs("fj:check", fSatpam);
    assert.ok(JSON.stringify(calls).includes(">Generate<"), "join lagi lolos lagi");
    // Admin bypass walau belum join.
    memberStatus = "left";
    calls.length = 0;
    await clickAs("menu", { id: 111, first_name: "Admin" });
    assert.ok(!JSON.stringify(calls).includes("Satpam Join"), "admin bypass satpam");
    // Bot bukan admin di channel: user tidak terkunci selamanya.
    memberError = "getChatMember: Bad Request: chat not found";
    calls.length = 0;
    await bot.handleText({ from: { id: 888002, first_name: "Lolos Uji" }, chat: { id: 888002 }, text: "/start" });
    assert.ok(JSON.stringify(calls).includes(">Generate<"), "cek gagal tidak mengunci user");
    memberError = null;
    // Admin tambah/hapus satpam dari menu admin; config tidak bisa dihapus.
    const fAdmin = { id: 111, first_name: "Admin" };
    calls.length = 0;
    await clickAs("adm:fj", fAdmin);
    html = JSON.stringify(calls);
    assert.ok(html.includes("Channel Uji") && html.includes("Config"), "list satpam config tampil");
    btns = richBtns(calls.at(-1)[1]);
    assert.ok(!btns.some((b) => String(b.callback_data || "").includes("adm:fj:del:-100111")),
      "satpam config tidak ada button hapus");
    await clickAs("adm:fj:add", fAdmin);
    await bot.handleText({ from: fAdmin, chat: { id: 111 },
      text: "-100222 | https://t.me/groupuji | Group Uji" });
    assert.ok(bot.forceJoinList().some((x) => x.title === "Group Uji" && x.source === "admin"),
      "admin bisa tambah satpam");
    assert.ok(JSON.stringify(calls).includes("Group Uji"), "list satpam admin tampil");
    await clickAs("adm:fj:del:-100222", fAdmin);
    assert.ok(!bot.forceJoinList().some((x) => x.title === "Group Uji"), "admin bisa hapus satpam tambahannya");
    bot.cfg.forceJoin = [];
    bot.db.settings.forceJoin = [];

    // Referral: user baru lewat link memberi 1 poin, anti dobel/diri/lama.
    for (const id of ["888010", "888011", "888012"]) delete bot.db.users[id]; // isolasi run gagal sebelumnya
    const fInviter = { id: 888010, first_name: "Pengundang", username: "pengundang" };
    await bot.handleText({ from: fInviter, chat: { id: fInviter.id }, text: "/start" });
    const inviter = bot.db.users["888010"];
    assert.strictEqual(inviter.refPoints || 0, 0);
    calls.length = 0;
    await bot.handleText({ from: { id: 888011, first_name: "Undangan", username: "undangan" },
      chat: { id: 888011 }, text: "/start ref_888010" });
    await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(inviter.refPoints, 1, "user baru referral memberi 1 poin");
    assert.strictEqual(inviter.refCount, 1, "jumlah diundang tercatat");
    assert.ok(calls.some(([m, b]) => m === "sendRichMessage" && b.chat_id === "-100999888" &&
      b.rich_message.html.includes("Referral Baru")), "referral baru log rich ke channel");
    await bot.handleText({ from: { id: 888011, first_name: "Undangan", username: "undangan" },
      chat: { id: 888011 }, text: "/start ref_888010" });
    assert.strictEqual(inviter.refPoints, 1, "referral dobel user lama tidak dihitung");
    await bot.handleText({ from: { id: 888012, first_name: "Sendiri" },
      chat: { id: 888012 }, text: "/start ref_888012" });
    assert.strictEqual(bot.db.users["888012"].refPoints || 0, 0, "referral diri sendiri tidak dapat poin");
    // Menu Referral rich: diundang, poin, link code salin, copy/share, paket.
    calls.length = 0;
    await clickAs("referral", fInviter);
    html = JSON.stringify(calls);
    for (const label of ["Referral FIKMOTION", "Jumlah diundang", "Poin kamu",
      "https://t.me/fikmotionbot?start=ref_888010", "1 limit", "5 poin", "3 limit", "10 poin",
      "5 limit", "12 poin", "10 limit", "15 poin"])
      assert.ok(html.includes(label), `menu referral wajib ada ${label}`);
    btns = richBtns(calls.at(-1)[1]);
    assert.ok(btns.some((b) => b.copy_text?.text === "https://t.me/fikmotionbot?start=ref_888010"),
      "button salin link referral");
    assert.ok(btns.some((b) => String(b.url || "").startsWith("https://t.me/share/url")), "button bagikan referral");
    assert.strictEqual(btns.filter((b) => String(b.callback_data || "").startsWith("ref:buy:")).length, 4,
      "empat paket tukar referral");
    // Tukar paket: 12 poin -> 5 limit hari ini.
    inviter.refPoints = 12; inviter.usedToday = 0; inviter.bonus = 0;
    calls.length = 0;
    await clickAs("ref:buy:2", fInviter);
    await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(inviter.refPoints, 0, "poin berkurang setelah tukar");
    assert.strictEqual(inviter.refBonus, 5, "bonus limit hari ini bertambah");
    assert.strictEqual(bot.quotaOf(inviter).daily, 15, "limit harian termasuk bonus referral");
    assert.ok(JSON.stringify(calls).includes("Tukar Poin Berhasil"), "tukar poin berhasil tampil");
    assert.ok(calls.some(([m, b]) => m === "sendRichMessage" && b.chat_id === "-100999888" &&
      b.rich_message.html.includes("Tukar Poin Referral")), "tukar poin log ke channel");
    // Poin kurang: pesan jelas, poin tidak berubah.
    calls.length = 0;
    await clickAs("ref:buy:0", fInviter);
    assert.ok(JSON.stringify(calls).includes("Poin Kurang"), "poin kurang pesan jelas");
    assert.strictEqual(inviter.refPoints, 0);
    bot.cfg.logChannelId = "";
    bot._setTgForTest(null);
    for (const id of ["888001", "888002", "888010", "888011", "888012"]) delete bot.db.users[id];
  }

  // --- Admin Cek Update: cek tidak langsung update, klik Update Sekarang
  // baru memasang, pesan sukses terkirim sekali setelah bot start lagi ---
  {
    const dir = mkDir();
    const before = fs.readFileSync(pathMod.join(dir, "index.js"), "utf8");
    const calls = [];
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 900 }; });
    bot._setUpdateDirForTest(dir);
    let restarts = 0;
    bot._setRestartForTest(() => { restarts++; });
    bot.cfg.githubRepo = "owner/repo";
    const realFetch4 = global.fetch;
    global.fetch = ghFetch(newIndex, newTest);
    const clickAdmin = (data) => bot.handleCallback({ id: "cbu-" + data,
      from: { id: 111, first_name: "Admin" }, message: { chat: { id: 111 }, message_id: 900 }, data });
    // 1) Cek: ada update + button, file belum berubah, belum restart.
    await clickAdmin("adm:update");
    let html = JSON.stringify(calls);
    assert.ok(html.includes("Ada update tersedia"), "cek update lapor ada update");
    assert.ok(html.includes("Update Sekarang") && html.includes("adm:update:apply"),
      "cek update menampilkan button Update Sekarang");
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "index.js"), "utf8"), before,
      "klik Cek Update tidak boleh langsung update");
    assert.strictEqual(restarts, 0, "cek saja tidak restart");
    assert.ok(!bot.readUpdateNotify(dir), "cek saja tanpa penanda notifikasi");
    // 2) Klik Update Sekarang: file terpasang, penanda ada, restart dipanggil.
    calls.length = 0;
    await clickAdmin("adm:update:apply");
    await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(fs.readFileSync(pathMod.join(dir, "index.js"), "utf8"), newIndex,
      "klik Update Sekarang baru memasang update");
    assert.strictEqual(restarts, 1, "update terpasang lalu restart");
    const pendingNotify = bot.readUpdateNotify(dir);
    assert.ok(pendingNotify && pendingNotify.adminId === 111 &&
      pendingNotify.targetCommit === "abc1234def5678", "penanda sukses update tersimpan");
    assert.ok(!JSON.stringify(calls).includes("Update Berhasil"),
      "pesan sukses belum dikirim sebelum bot restart");
    // 3) Bot versi baru start: pesan sukses sekali ke admin, penanda hapus.
    const notifyCalls = [];
    const notifyApi = async (method, body) => { notifyCalls.push([method, body]); return { message_id: 901 }; };
    const notified = await bot.notifyPendingUpdateUsing(notifyApi, dir);
    assert.strictEqual(notified.ok, true);
    assert.strictEqual(notifyCalls.length, 1);
    assert.strictEqual(notifyCalls[0][0], "sendRichMessage");
    assert.strictEqual(notifyCalls[0][1].chat_id, 111, "sukses update ke admin yang klik");
    assert.ok(notifyCalls[0][1].rich_message.html.includes("Update Berhasil"), "pesan sukses update");
    assert.ok(!bot.readUpdateNotify(dir), "penanda dihapus setelah terkirim");
    assert.strictEqual(await bot.notifyPendingUpdateUsing(notifyApi, dir), null, "sukses hanya sekali");
    assert.strictEqual(notifyCalls.length, 1);
    // 4) Sudah terbaru: cek tampil terbaru tanpa button update.
    calls.length = 0;
    await clickAdmin("adm:update");
    html = JSON.stringify(calls);
    assert.ok(html.includes("Sudah versi terbaru"), "cek saat terbaru");
    assert.ok(!html.includes("adm:update:apply"), "sudah terbaru tanpa button Update Sekarang");
    // 5) Update gagal (file rusak): pesan gagal ke admin, penanda bersih.
    const dir2 = mkDir();
    bot._setUpdateDirForTest(dir2);
    const rusak = '"use strict";\n/* FIKMOTION Telegram Bot */\n' + pad + "const x = ;\n";
    global.fetch = ghFetch(rusak, newTest);
    calls.length = 0;
    await clickAdmin("adm:update:apply");
    html = JSON.stringify(calls);
    assert.ok(html.includes("Update Gagal"), "update gagal admin diberi tahu");
    assert.ok(!bot.readUpdateNotify(dir2), "penanda gagal dibersihkan");
    assert.strictEqual(restarts, 1, "update gagal tidak restart");
    global.fetch = realFetch4;
    bot.cfg.githubRepo = "";
    bot._setUpdateDirForTest(null); bot._setRestartForTest(null); bot._setTgForTest(null);
  }

  // --- Restart Bot manual admin: button danger, konfirmasi, batal,
  // non-admin ditolak diam-diam, konfirmasi memanggil restart hook ---
  {
    const rowsJson = JSON.stringify(bot.userMenuRows({ id: 111, role: "admin", lang: "id" }));
    assert.ok(rowsJson.includes("Menu Admin") && !rowsJson.includes("adm:restart"),
      "dashboard admin hanya pintu Mini App, tanpa menu lama");
    const calls = [];
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 910 }; });
    let restarts = 0;
    bot._setRestartForTest(() => { restarts++; });
    const click = (data, id, name) => bot.handleCallback({ id: "cbr-" + data + "-" + id,
      from: { id, first_name: name }, message: { chat: { id }, message_id: 910 }, data });
    // Non-admin: tidak melihat menu admin dan callback restart ditolak diam.
    await click("adm:restart", 222, "User");
    await click("adm:restart:yes", 222, "User");
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(restarts, 0, "non-admin tidak bisa restart");
    assert.ok(!JSON.stringify(calls).includes("Ya, Restart"), "non-admin tidak melihat konfirmasi restart");
    // Admin buka konfirmasi: belum restart sebelum Ya.
    calls.length = 0;
    await click("adm:restart", 111, "Admin");
    let html = JSON.stringify(calls);
    assert.ok(html.includes("Ya, Restart") && html.includes("adm:restart:yes"), "konfirmasi Ya, Restart tampil");
    assert.ok(html.includes("Batal") && html.includes("adm:restart:no"), "konfirmasi Batal tampil");
    assert.strictEqual(restarts, 0, "buka konfirmasi belum restart");
    // Batal: balik menu admin, tidak restart.
    calls.length = 0;
    await click("adm:restart:no", 111, "Admin");
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(restarts, 0, "batal tidak restart");
    assert.ok(JSON.stringify(calls).includes("Mini App"), "batal balik ke layar Mini App");
    // Ya: pesan Bot Restart lalu restart hook dipanggil sekali.
    calls.length = 0;
    await click("adm:restart:yes", 111, "Admin");
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(JSON.stringify(calls).includes("Bot Restart"), "pesan Bot Restart tampil");
    assert.strictEqual(restarts, 1, "konfirmasi restart memanggil restart hook");
    bot._setRestartForTest(null); bot._setTgForTest(null);
  }

  // --- Pasang Paket Premium admin: button hanya saat paket hilang ---
  {
    const missingErr = () => { const e = new Error("Cannot find module 'telegram'");
      e.code = "MODULE_NOT_FOUND"; throw e; };
    bot._setTelegramRequireForTest(missingErr);
    let rowsJson = JSON.stringify(bot.userMenuRows({ id: 111, role: "admin", lang: "id" }));
    assert.ok(!rowsJson.includes("Pasang Paket Premium"), "paket hilang: dashboard tetap hanya Mini App");
    const calls = [];
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 911 }; });
    let installCalls = 0, restarts = 0;
    bot._setPremiumInstallForTest(async () => { installCalls++;
      bot._setTelegramRequireForTest(() => ({ TelegramClient: function () {}, Api: {},
        StringSession: function () {} }));
      return { ok: true }; });
    bot._setRestartForTest(() => { restarts++; });
    const click = (data, id, name) => bot.handleCallback({ id: "cbp-" + data + "-" + id,
      from: { id, first_name: name }, message: { chat: { id }, message_id: 911 }, data });
    await click("adm:premiumpkg:yes", 222, "User");
    assert.strictEqual(installCalls, 0, "non-admin tidak bisa pasang paket");
    await click("adm:premiumpkg", 111, "Admin");
    assert.ok(JSON.stringify(calls).includes("Ya, Pasang Sekarang"), "konfirmasi pasang tampil");
    assert.strictEqual(installCalls, 0, "buka konfirmasi belum install");
    await click("adm:premiumpkg:no", 111, "Admin");
    assert.strictEqual(installCalls, 0, "batal tidak install");
    await click("adm:premiumpkg:yes", 111, "Admin");
    assert.strictEqual(installCalls, 1, "konfirmasi install sekali");
    assert.strictEqual(restarts, 1, "terpasang lalu restart sekali");
    rowsJson = JSON.stringify(bot.userMenuRows({ id: 111, role: "admin", lang: "id" }));
    assert.ok(!rowsJson.includes("Pasang Paket Premium"), "paket terpasang: dashboard tetap hanya Mini App");
    bot._setPremiumInstallForTest(null); bot._setRestartForTest(null);
    bot._setTelegramRequireForTest(null); bot._setTgForTest(null);
    try { fs.unlinkSync(pathMod.join(__dirname, bot.PREMIUM_INSTALL_MARKER_FILE)); } catch {}
  }

  // --- Kode redeem, klaim harian, leaderboard ---
  {
    const calls = [];
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 1234 }; });
    const adminFrom = { id: 111, first_name: "Admin" };
    const userFrom = { id: 777001, first_name: "Redeemer", username: "redeemer_secret" };
    const clickAs = (data, from) => bot.handleCallback({ id: "cbn-" + data + "-" + from.id, from,
      message: { chat: { id: from.id }, message_id: 1234 }, data });
    const textAs = (text, from) => bot.handleText({ from, chat: { id: from.id }, text });
    bot.db.redeemCodes = [];
    // Admin buat kode poin + kode limit lewat menu admin.
    await clickAs("adm:redeem:add", adminFrom);
    await textAs("FIKPOIN | poin | 7 | 2 | 7", adminFrom);
    assert.ok(bot.db.redeemCodes.some((c) => c.code === "FIKPOIN" && c.rewardType === "points" && c.amount === 7 && c.quota === 2), "admin buat kode poin");
    await clickAs("adm:redeem:add", adminFrom);
    await textAs("FIKLIMIT | limit | 4 | 1", adminFrom);
    assert.ok(bot.db.redeemCodes.some((c) => c.code === "FIKLIMIT" && c.rewardType === "limit" && !c.expiresAt), "admin buat kode limit tanpa kedaluwarsa");
    // List admin tampil rich + tombol hapus berwarna danger.
    calls.length = 0;
    await clickAs("adm:redeem", adminFrom);
    let html = JSON.stringify(calls);
    assert.ok(html.includes("Kode Redeem") && html.includes("FIKPOIN") && html.includes("adm:redeem:del:FIKPOIN"), "list kode redeem admin");
    // User tukar kode poin, dobel ditolak, kuota limit habis untuk user lain.
    await clickAs("redeem", userFrom);
    await textAs("fikpoin", userFrom);
    const redeemer = bot.db.users["777001"];
    assert.strictEqual(redeemer.refPoints, 7, "redeem poin menambah poin");
    await clickAs("redeem", userFrom);
    await textAs("FIKPOIN", userFrom);
    assert.strictEqual(redeemer.refPoints, 7, "redeem dobel per user ditolak");
    await clickAs("redeem", userFrom);
    await textAs("FIKLIMIT", userFrom);
    assert.strictEqual(bot.quotaOf(redeemer).daily, 14, "redeem limit menambah limit hari ini");
    const otherFrom = { id: 777002, first_name: "Lain" };
    await clickAs("redeem", otherFrom);
    await textAs("FIKLIMIT", otherFrom);
    assert.strictEqual(bot.db.users["777002"].redeemBonus || 0, 0, "kuota redeem habis ditolak");
    // Kode kedaluwarsa ditolak.
    bot.db.redeemCodes.push({ code: "LAMA", rewardType: "points", amount: 99, quota: 10, used: 0, usedBy: [], expiresAt: Date.now() - 1000, createdAt: Date.now() });
    await clickAs("redeem", otherFrom);
    await textAs("LAMA", otherFrom);
    assert.strictEqual(bot.db.users["777002"].refPoints || 0, 0, "kode kedaluwarsa ditolak");
    // Admin hapus kode.
    await clickAs("adm:redeem:del:LAMA", adminFrom);
    assert.ok(!bot.db.redeemCodes.some((c) => c.code === "LAMA"), "admin hapus kode redeem");
    // Klaim harian: streak lanjut dari kemarin, dobel hari sama tidak nambah.
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() + 7 * 3600e3 - 86400e3).toISOString().slice(0, 10);
    redeemer.dailyClaimDate = yesterday; redeemer.dailyStreak = 6; redeemer.dailyBonus = 0; redeemer.dailyBonusDate = "";
    const dailyBefore = bot.quotaOf(redeemer).daily;
    await clickAs("daily:claim", userFrom);
    assert.strictEqual(redeemer.dailyClaimDate, today, "klaim harian tercatat hari ini WIB");
    assert.strictEqual(redeemer.dailyStreak, 7, "streak lanjut berturut-turut");
    assert.strictEqual(bot.quotaOf(redeemer).daily, dailyBefore + 5, "streak hari ke-7 bonus 5 limit");
    await clickAs("daily:claim", userFrom);
    assert.strictEqual(bot.quotaOf(redeemer).daily, dailyBefore + 5, "klaim dobel hari sama ditolak");
    // Streak bolong reset ke 1.
    const bolong = bot.db.users["777002"];
    bolong.dailyClaimDate = "2000-01-01"; bolong.dailyStreak = 9;
    await clickAs("daily:claim", otherFrom);
    assert.strictEqual(bolong.dailyStreak, 1, "streak bolong reset");
    // Leaderboard: kategori terpisah, pagination Next/Back, mention tanpa username, tanda kamu.
    for (let i = 0; i < 12; i++) {
      const id = 778000 + i;
      bot.db.users[String(id)] = { id, name: "Peringkat " + i, username: "secret" + i, role: "user", banned: false,
        bonus: 0, usedToday: 0, quotaDate: today, totalUsed: 100 - i, history: [], createdAt: Date.now() + i, lastSeen: Date.now(),
        refPoints: 50 - i, refCount: 30 - i, generateCount: 100 - i, magicCount: 20 - i,
        dailyClaimDate: "", dailyStreak: 0, dailyBonus: 0, dailyBonusDate: "", redeemBonus: 0, redeemBonusDate: "", refBonus: 0, refBonusDate: "" };
    }
    redeemer.refPoints = 999; redeemer.refCount = 999; redeemer.generateCount = 999; redeemer.magicCount = 999;
    for (const cat of ["ref", "gen", "magic", "points"]) {
      calls.length = 0;
      await clickAs(`lb:${cat}:0`, userFrom);
      html = JSON.stringify(calls);
      assert.ok(html.includes("Leaderboard") && html.includes("tg://user?id=777001"), `leaderboard ${cat} mention clickable`);
      assert.ok(!html.includes("redeemer_secret"), `leaderboard ${cat} tanpa username`);
      assert.ok(html.includes("(Kamu)"), `leaderboard ${cat} peringkat sendiri ditandai`);
      assert.ok(html.includes(">Back<") && html.includes(">Next<") && html.includes("Halaman 1/"), `leaderboard ${cat} Back/Next + halaman`);
      assert.ok(html.includes("lb:ref:0") && html.includes("lb:gen:0") && html.includes("lb:magic:0") && html.includes("lb:points:0"), `leaderboard ${cat} tombol kategori`);
    }
    calls.length = 0;
    await clickAs("lb:gen:1", userFrom);
    html = JSON.stringify(calls);
    assert.ok(html.includes("Halaman 2/"), "leaderboard Next ke halaman 2");
    // Menu Fitur memuat tiga fitur baru.
    const feat = JSON.stringify(bot.featureMenuRows(redeemer));
    for (const label of ["Klaim Bonus Harian", "Kode Redeem", "Leaderboard"])
      assert.ok(feat.includes(label), `menu Fitur ada ${label}`);
    bot._setTgForTest(null);
  }



  // --- Broadcast kode redeem manual: Copy Kode + Redeem input manual ---
  // --- Log channel Kode Redeem Baru: Copy Kode + Redeem, tanpa deeplink ---
  {
    const calls = [];
    const FAIL_ID = 779003, BANNED_ID = 779004;
    let memberStatus = "left";
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "getChatMember") return { status: memberStatus };
      if (body && body.chat_id === FAIL_ID) throw new Error("Forbidden: bot was blocked by the user");
      return { message_id: 4321 };
    });
    const adminFrom = { id: 111, first_name: "Admin" };
    const clickAs = (data, from) => bot.handleCallback({ id: "cbb-" + data + "-" + from.id, from,
      message: { chat: { id: from.id }, message_id: 4321 }, data });
    const textAs = (text, from) => bot.handleText({ from, chat: { id: from.id }, text });
    const mkUser = (id, name, banned = false) => ({ id, name, username: "", role: "user", banned,
      bonus: 0, usedToday: 0, quotaDate: "", totalUsed: 0, history: [], createdAt: Date.now(), lastSeen: Date.now(),
      refPoints: 0, refCount: 0, referredBy: null, refBonus: 0, refBonusDate: "",
      generateCount: 0, magicCount: 0, dailyClaimDate: "", dailyStreak: 0, dailyBonus: 0, dailyBonusDate: "",
      redeemBonus: 0, redeemBonusDate: "" });
    const originalUsers = bot.db.users;
    bot.db.users = {
      "779001": mkUser(779001, "Target A"),
      "779002": mkUser(779002, "Target B"),
      [String(FAIL_ID)]: mkUser(FAIL_ID, "Target Gagal"),
      [String(BANNED_ID)]: mkUser(BANNED_ID, "Target Blokir", true),
    };
    bot.cfg.logChannelId = "-100999888";
    try {
      // v1.41 manual: tidak ada deeplink auto-redeem. Baris log channel
      // hanya Copy Kode (copy_text) + Redeem membuka bot untuk input manual.
      assert.strictEqual(bot.redeemDeepLink("bcst10"), "", "deeplink auto-redeem dihapus");
      const dlBtns = bot.redeemNowRows("BCST10")[0];
      assert.strictEqual(dlBtns[0].text, "Copy Kode");
      assert.strictEqual(dlBtns[0].copy_text.text, "BCST10", "Copy Kode menyalin kode persis");
      assert.strictEqual(dlBtns[1].text, "Redeem");
      assert.strictEqual(dlBtns[1].url, "https://t.me/fikmotionbot", "Redeem log channel membuka bot, bukan deeplink kode");
      assert.strictEqual(dlBtns[1].style, "success", "button Redeem hijau");
      assert.ok(!JSON.stringify(dlBtns).includes("start=redeem_"), "tanpa start=redeem_ di baris log");
      // Builder pesan: kode tap-copy, hadiah, kuota, tanpa kedaluwarsa, button hijau.
      const noExpiry = bot.redeemBroadcastMessage({ code: "TANPABATAS", rewardType: "limit", amount: 5, quota: 50, expiresAt: 0 });
      assert.ok(noExpiry.rich.includes("<code>TANPABATAS</code>"), "broadcast kode tap-copy");
      assert.ok(noExpiry.rich.includes("5 bonus limit hari ini") && noExpiry.rich.includes("50 user") &&
        noExpiry.rich.includes("Tanpa batas"), "broadcast hadiah/kuota/kedaluwarsa");
      assert.strictEqual(noExpiry.rows[0][0].text, "Copy Kode");
      assert.strictEqual(noExpiry.rows[0][0].copy_text.text, "TANPABATAS", "Copy Kode broadcast menyalin kode");
      assert.strictEqual(noExpiry.rows[0][1].text, "Redeem");
      assert.strictEqual(noExpiry.rows[0][1].callback_data, "redeem", "Redeem membuka input manual");
      assert.strictEqual(noExpiry.rows[0][1].style, "success", "button Redeem hijau");
      assert.ok(!JSON.stringify(noExpiry.rows).includes("redeem:use"), "tanpa callback auto-redeem");
      assert.ok(!/dsmotion|(?<![\w@.-])api(?![\w@])/i.test(noExpiry.rich + noExpiry.text), "broadcast bersih dari istilah upstream");
      // Admin buat kode -> konfirmasi langsung + broadcast latar ke semua
      // user terdaftar tidak diblokir (admin ikut), yang gagal dicatat.
      await clickAs("adm:redeem:add", adminFrom);
      calls.length = 0;
      await textAs("BCST10 | poin | 3 | 10 | 7", adminFrom);
      let html = JSON.stringify(calls);
      assert.ok(html.includes("Kode Redeem Dibuat") && html.includes("Target broadcast"),
        "admin dapat konfirmasi rich kode dibuat + target broadcast");
      const broadcastTo = (id) => calls.filter(([m, b]) => m === "sendRichMessage" && b.chat_id === id &&
        String(b.rich_message?.html || "").includes("BCST10"));
      for (const id of [111, 779001, 779002, FAIL_ID])
        assert.strictEqual(broadcastTo(id).length, 1, `broadcast terkirim ke ${id}`);
      assert.strictEqual(broadcastTo(BANNED_ID).length, 0, "user diblokir tidak menerima broadcast");
      // Log channel Kode Redeem Baru: Copy Kode + Redeem manual,
      // BUKAN deeplink auto-redeem dan bukan Generate Sekarang.
      await new Promise((r) => setTimeout(r, 30));
      const logBaru = calls.find(([m, b]) => m === "sendRichMessage" && b.chat_id === "-100999888" &&
        String(b.rich_message?.html || "").includes("Kode Redeem Baru") &&
        String(b.rich_message?.html || "").includes("BCST10"));
      assert.ok(logBaru, "log channel Kode Redeem Baru terkirim rich");
      const logBaruBtns = richBtns(logBaru[1]);
      assert.ok(logBaruBtns.some((b) => b.text === "Copy Kode" &&
        b.copy_text && b.copy_text.text === "BCST10"),
        "log Kode Redeem Baru button Copy Kode");
      assert.ok(logBaruBtns.some((b) => b.text === "Redeem" &&
        b.url === "https://t.me/fikmotionbot" && b.style === "success"),
        "log Kode Redeem Baru button Redeem manual membuka bot");
      assert.ok(!JSON.stringify(logBaruBtns).includes("start=redeem_"),
        "log Kode Redeem Baru tanpa deeplink auto-redeem");
      assert.ok(!logBaruBtns.some((b) => b.text === "Generate Sekarang"),
        "log Kode Redeem Baru tidak ada button Generate Sekarang");
      const sample = broadcastTo(779001)[0][1];
      assert.ok(sample.rich_message.html.includes("<code>BCST10</code>"), "broadcast berisi kode tap-copy");
      assert.ok(sample.rich_message.html.includes("3 poin") && sample.rich_message.html.includes("10 user") &&
        sample.rich_message.html.includes("WIB"), "broadcast hadiah/kuota/kedaluwarsa tampil");
      const flatBtns = richBtns(sample);
      const redeemBtn = flatBtns.find((b) => b.text === "Redeem");
      assert.ok(redeemBtn && redeemBtn.callback_data === "redeem" && redeemBtn.style === "success",
        "button Redeem membuka input manual");
      assert.ok(flatBtns.some((b) => b.text === "Copy Kode" && b.copy_text && b.copy_text.text === "BCST10"),
        "button Copy Kode");
      assert.ok(!JSON.stringify(flatBtns).includes("redeem:use"), "broadcast tanpa auto-redeem");
      assert.ok(!sample.rich_message.html.includes("tg://photo?id=banner") && !sample.rich_message.media,
        "broadcast redeem tanpa banner");
      // Ringkasan terkirim/gagal menyusul ke admin (broadcast latar).
      let summary = null;
      for (let i = 0; i < 50 && !summary; i++) {
        summary = calls.find(([m, b]) => m === "sendRichMessage" && b.chat_id === 111 &&
          String(b.rich_message?.html || "").includes("Broadcast Kode Redeem Selesai") &&
          String(b.rich_message?.html || "").includes("BCST10"));
        if (!summary) await new Promise((r) => setTimeout(r, 20));
      }
      assert.ok(summary, "admin menerima ringkasan broadcast");
      assert.ok(summary[1].rich_message.html.includes("Terkirim") && summary[1].rich_message.html.includes(">3<") &&
        summary[1].rich_message.html.includes("Gagal") && summary[1].rich_message.html.includes(">1<"),
        "ringkasan broadcast terkirim 3 gagal 1");
      // Manual: tombol Redeem hanya membuka input; poin baru masuk
      // setelah user menempel/mengetik kode sendiri.
      const aFrom = { id: 779001, first_name: "Target A" };
      calls.length = 0;
      await clickAs("redeem", aFrom);
      assert.strictEqual(bot.db.users["779001"].refPoints, 0, "tombol Redeem tidak auto-menukar");
      assert.ok(JSON.stringify(calls).includes("Kirim kode redeem"), "Redeem membuka prompt input manual");
      await textAs("BCST10", aFrom);
      assert.strictEqual(bot.db.users["779001"].refPoints, 3, "input manual menukar poin");
      assert.ok(JSON.stringify(calls).includes("Redeem Berhasil"), "hasil redeem manual rich");
      const logDitukar = calls.find(([m, b]) => m === "sendRichMessage" && b.chat_id === "-100999888" &&
        String(b.rich_message?.html || "").includes("Kode Redeem Ditukar"));
      assert.ok(logDitukar, "log Kode Redeem Ditukar terkirim");
      assert.ok(richBtns(logDitukar[1])
        .some((b) => b.text === "Generate Sekarang" && b.url === "https://t.me/fikmotionbot"),
        "log Kode Redeem Ditukar tetap button Generate Sekarang");
      calls.length = 0;
      await clickAs("redeem", aFrom);
      await textAs("BCST10", aFrom);
      assert.strictEqual(bot.db.users["779001"].refPoints, 3, "redeem manual dobel ditolak");
      assert.ok(JSON.stringify(calls).includes("Kode Sudah Dipakai"), "dobel tampil rich sudah dipakai");
      // Callback lama redeem:use:<KODE> juga hanya membuka input manual.
      const bFrom = { id: 779002, first_name: "Target B" };
      calls.length = 0;
      await clickAs("redeem:use:BCST10", bFrom);
      assert.strictEqual(bot.db.users["779002"].refPoints, 0, "callback lama tidak auto-redeem");
      assert.ok(JSON.stringify(calls).includes("Kirim kode redeem"), "callback lama membuka input manual");
      await textAs("BCST10", bFrom);
      assert.strictEqual(bot.db.users["779002"].refPoints, 3, "target B redeem manual berhasil");
      // Payload lama /start redeem_<KODE>: user baru TIDAK langsung
      // menukar; harus Copy Kode lalu input manual di menu Redeem.
      const dlFrom = { id: 779005, first_name: "Payload Lama" };
      calls.length = 0;
      await textAs("/start redeem_BCST10", dlFrom);
      await new Promise((r) => setTimeout(r, 30));
      assert.strictEqual(bot.db.users["779005"].refPoints || 0, 0, "payload /start redeem_ tidak auto-redeem");
      assert.ok(!calls.some(([m, b]) => b.chat_id === 779005 &&
        String(b.rich_message?.html || "").includes("Redeem Berhasil")), "payload lama tanpa hasil redeem otomatis");
      assert.ok(!calls.some(([m, b]) => b.chat_id === "-100999888" &&
        String(b.rich_message?.html || "").includes("Pengguna Baru")),
        "user baru payload lama tidak masuk log channel");
      assert.ok(calls.some(([m, b]) => m === "sendRichMessage" && b.chat_id === 111 &&
        b.rich_message.html.includes("Pengguna Baru")),
        "admin tetap dapat notif user baru payload lama");
      await clickAs("redeem", dlFrom);
      await textAs("BCST10", dlFrom);
      assert.strictEqual(bot.db.users["779005"].refPoints, 3, "user payload lama redeem manual berhasil");
      // Satpam: payload lama tertahan; setelah join + Cek Lagi tetap
      // tidak auto-redeem, user input manual sendiri.
      bot.cfg.forceJoin = [{ id: "-100111", url: "https://t.me/chanuji", title: "Channel Uji" }];
      memberStatus = "left";
      const fjFrom = { id: 779006, first_name: "Satpam Redeem" };
      calls.length = 0;
      await textAs("/start redeem_BCST10", fjFrom);
      assert.ok(JSON.stringify(calls).includes("Satpam Join"), "payload lama tertahan satpam");
      assert.strictEqual(bot.db.users["779006"].refPoints || 0, 0, "belum join belum redeem");
      memberStatus = "member";
      calls.length = 0;
      await clickAs("fj:check", fjFrom);
      await new Promise((r) => setTimeout(r, 30));
      assert.strictEqual(bot.db.users["779006"].refPoints || 0, 0, "lolos satpam tidak auto-redeem");
      assert.ok(!JSON.stringify(calls).includes("Redeem Berhasil"), "setelah satpam tanpa redeem otomatis");
      assert.ok(!calls.some(([m, b]) => b.chat_id === "-100999888" &&
        String(b.rich_message?.html || "").includes("Pengguna Bergabung")),
        "pengguna bergabung tidak masuk log channel");
      assert.ok(calls.some(([m, b]) => m === "sendRichMessage" && b.chat_id === 111 &&
        b.rich_message.html.includes("Pengguna Bergabung")),
        "admin tetap dapat notif pengguna bergabung");
      await clickAs("redeem", fjFrom);
      await textAs("BCST10", fjFrom);
      assert.strictEqual(bot.db.users["779006"].refPoints, 3, "setelah satpam redeem manual berhasil");
    } finally {
      bot.cfg.forceJoin = [];
      bot.cfg.logChannelId = "";
      bot.db.users = originalUsers;
      bot._setTgForTest(null);
    }
  }


  // --- Log console panel berwarna + rapi, tanpa rahasia ---
  {
    const consoleLogs = [];
    bot._setConsoleLogForTest((text) => consoleLogs.push(text));
    const calls = [];
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 900 }; });
    bot.cfg.serviceKey = "KUNCI_RAHASIA_UJI";
    const realFetchLog = global.fetch;
    const from = { id: 888001, first_name: "Log Uji", username: "loguji_secret" };
    await bot.handleText({ from, chat: { id: from.id }, text: "/start" });
    const u = bot.db.users["888001"];
    u.lastGenerateAt = 0; u.usedToday = 0; u.history = [];

    // Generate sukses: proses cyan + sukses hijau, box rapi, metadata lengkap.
    global.fetch = async () => ({ status: 200, json: async () => ({ success: true, successCount: 1,
      batch: [{ email: "rahasia@akunlama.com", password: "SANDI_RAHASIA", provider: "akunlama", premium: true }] }) });
    consoleLogs.length = 0;
    await bot.doGenerate(from.id, 900, u, "akunlama", 1);
    let joined = consoleLogs.join("\n");
    assert.ok(joined.includes("\x1b[36m") && joined.includes("GENERATE AKUN - PROSES"), "log generate proses cyan");
    assert.ok(joined.includes("\x1b[32m") && joined.includes("GENERATE AKUN - SUKSES"), "log generate sukses hijau");
    assert.ok(joined.includes("╭") && joined.includes("│") && joined.includes("╰"), "log console bentuk box rapi");
    assert.ok(joined.includes("WIB") && joined.includes("Log Uji (888001)"), "log waktu WIB + nama/ID user");
    assert.ok(joined.includes("akunlama") && joined.includes("1 akun") && joined.includes("Durasi") &&
      joined.includes(" ms") && joined.includes("Sisa limit"), "log provider/jumlah/durasi/sisa limit");
    for (const secret of ["rahasia@akunlama.com", "SANDI_RAHASIA", "KUNCI_RAHASIA_UJI", "loguji_secret"])
      assert.ok(!joined.includes(secret), `log console tidak boleh bocor: ${secret}`);

    // Generate gagal: merah, error dibersihkan dari email/link/token.
    u.lastGenerateAt = 0;
    global.fetch = async () => ({ status: 502, json: async () => ({ success: false,
      message: "gagal untuk rahasia@akunlama.com https://contoh.test/rahasia" }) });
    consoleLogs.length = 0;
    await bot.doGenerate(from.id, 900, u, "akunlama", 1);
    joined = consoleLogs.join("\n");
    assert.ok(joined.includes("\x1b[31m") && joined.includes("GENERATE AKUN - GAGAL"), "log generate gagal merah");
    assert.ok(!joined.includes("rahasia@akunlama.com") && !joined.includes("contoh.test"),
      "log gagal membersihkan email/link dari error");

    // Peringatan kuning: limit tidak cukup.
    u.usedToday = 10; u.lastGenerateAt = 0;
    consoleLogs.length = 0;
    await bot.doGenerate(from.id, 900, u, "akunlama", 1);
    joined = consoleLogs.join("\n");
    assert.ok(joined.includes("\x1b[33m") && joined.includes("PERINGATAN"), "log peringatan kuning");
    u.usedToday = 0;

    // Magic link kirim + verifikasi sukses: cyan proses, hijau sukses, tanpa email/link.
    let fetchStep = 0;
    global.fetch = async () => { fetchStep++;
      return { status: 200, json: async () => fetchStep === 1 ? { success: true } :
        { success: true, userData: { validUntil: "2027-01-01" } } }; };
    consoleLogs.length = 0;
    await bot.handleCallback({ id: "cb-log-act", from, message: { chat: { id: from.id }, message_id: 900 }, data: "act" });
    await bot.handleText({ from, chat: { id: from.id }, text: "pemilik@contoh.com" });
    await bot.handleText({ from, chat: { id: from.id }, text: "https://contoh.test/aktivasi-rahasia" });
    joined = consoleLogs.join("\n");
    assert.ok(joined.includes("MAGIC LINK - PROSES") && joined.includes("MAGIC LINK - SUKSES"),
      "log magic link proses + sukses");
    assert.ok(joined.includes("Kirim aktivasi email sendiri") && joined.includes("Verifikasi aktivasi"),
      "log magic link dua tahap");
    for (const secret of ["pemilik@contoh.com", "aktivasi-rahasia", "KUNCI_RAHASIA_UJI"])
      assert.ok(!joined.includes(secret), `log magic tidak boleh bocor: ${secret}`);

    // Format langsung: warna per status + sanitasi teks bebas.
    assert.ok(bot.formatConsoleLog({ title: "UJI", color: "yellow", rows: [["Catatan", "a@b.com"]] })
      .includes("[email disembunyikan]"), "format console menyembunyikan email");
    global.fetch = realFetchLog; bot.cfg.serviceKey = "";
    bot._setTgForTest(null); bot._setConsoleLogForTest(() => {});
    delete bot.db.users["888001"];
  }

  // --- Pengaturan API & Token admin: ganti token, toggle mode, hint ---
  {
    // Lapisan layanan: route/body/header kedua mode persis kontrak web.
    const svcCalls = [];
    const svcFetch = async (url, opts) => {
      svcCalls.push([url, opts]);
      const isGen = url.includes("generate") || url.includes("bulk");
      return { status: 200, json: async () => isGen
        ? { success: true, successCount: 1, accounts: [{ email: "mode@akunlama.com", provider: "akunlama", premium: true }] }
        : url.includes("check-email")
          ? { success: true, found: true, premium: true, validUntil: "2027-01-01" }
          : { success: true, quota: { unlimited: true, remainingToday: 999999, dailyQuota: 999999 } } };
    };
    const fikConf = bot.resolveServiceConfig(
      { mode: "fikmotion", fikKey: "fik_RAHASIAFIK1234", fikBaseUrl: "https://fikmotion.my.id" },
      { githubToken: "", serviceKey: "svcconfig", fikKey: "", fikBaseUrl: "https://fikmotion.my.id" });
    assert.strictEqual(fikConf.mode, "fikmotion");
    assert.strictEqual(bot.secretHint(fikConf.fikKey), "****1234", "hint hanya 4 terakhir");
    assert.strictEqual(bot.secretHint(""), "belum diisi");
    const gen = await bot.serviceRequestUsing(svcFetch, fikConf, "generate", { total: 1, provider: "akunlama" });
    assert.strictEqual(svcCalls.at(-1)[0], "https://fikmotion.my.id/api/v1/generate");
    assert.strictEqual(svcCalls.at(-1)[1].headers["x-apikey"], "fik_RAHASIAFIK1234");
    assert.deepStrictEqual(JSON.parse(svcCalls.at(-1)[1].body), { total: 1, provider: "akunlama" });
    assert.strictEqual(gen.data.batch[0].email, "mode@akunlama.com", "accounts dinormalisasi ke batch");
    await bot.serviceRequestUsing(svcFetch, fikConf, "send", { email: "a@b.com" });
    assert.strictEqual(svcCalls.at(-1)[0], "https://fikmotion.my.id/api/v1/activate/send");
    assert.deepStrictEqual(JSON.parse(svcCalls.at(-1)[1].body), { email: "a@b.com" });
    await bot.serviceRequestUsing(svcFetch, fikConf, "verify", { email: "a@b.com", link: "https://x.test/m" });
    assert.strictEqual(svcCalls.at(-1)[0], "https://fikmotion.my.id/api/v1/activate/verify");
    assert.deepStrictEqual(JSON.parse(svcCalls.at(-1)[1].body), { email: "a@b.com", link: "https://x.test/m" });
    const lim = await bot.serviceRequestUsing(svcFetch, fikConf, "limit", {});
    assert.strictEqual(svcCalls.at(-1)[0], "https://fikmotion.my.id/api/v1/limit");
    assert.strictEqual(bot.limitText(lim.data), "Limit layanan: tanpa batas", "quota FIKMOTION terbaca");
    await bot.serviceRequestUsing(svcFetch, fikConf, "checkEmail", { email: "a@b.com" });
    assert.strictEqual(svcCalls.at(-1)[0], "https://fikmotion.my.id/api/public/check-email");
    const directConf = bot.resolveServiceConfig({ mode: "direct", serviceKey: "svc_RAHASIASVC9876" },
      { githubToken: "", serviceKey: "", fikKey: "", fikBaseUrl: "https://fikmotion.my.id" });
    await bot.serviceRequestUsing(svcFetch, directConf, "send", { email: "a@b.com" });
    assert.ok(svcCalls.at(-1)[0].endsWith("/api/send"), "mode langsung route lama");
    assert.deepStrictEqual(JSON.parse(svcCalls.at(-1)[1].body), { gmail: "a@b.com" });
    assert.strictEqual(svcCalls.at(-1)[1].headers["x-apikey"], "svc_RAHASIASVC9876", "override kunci layanan dipakai");

    // UI admin: menu tampil, input dihapus, hint saja, toggle, tes, hapus.
    const calls = [];
    const adminFrom = { id: 111, first_name: "Admin" };
    const userFrom = { id: 222, first_name: "Pengguna" };
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 9100 }; });
    const clickAs = (data, from) => bot.handleCallback({ id: "cba-" + data + "-" + from.id, from,
      message: { chat: { id: from.id }, message_id: 9100 }, data });
    const savedSettings = JSON.parse(JSON.stringify(bot.db.settings.apiSettings || {}));
    const savedCfg = { serviceKey: bot.cfg.serviceKey, githubToken: bot.cfg.githubToken,
      fikKey: bot.cfg.fikKey, fikBaseUrl: bot.cfg.fikBaseUrl };
    const realFetchApi = global.fetch;
    try {
      bot.db.settings.apiSettings = {};
      bot.cfg.githubToken = "ghp_CONFIGGH1111"; bot.cfg.serviceKey = "svc_CONFIGSVC2222";
      bot.cfg.fikKey = ""; bot.cfg.fikBaseUrl = "https://fikmotion.my.id";
      assert.ok(!JSON.stringify(bot.userMenuRows({ id: 111, role: "admin", lang: "id" })).includes("Pengaturan API & Token"), "dashboard tanpa menu API lama");
      // Non-admin senyap: tidak ada pesan menu yang terkirim.
      calls.length = 0;
      await clickAs("adm:api", userFrom);
      assert.ok(!JSON.stringify(calls).includes("Pengaturan API"), "non-admin senyap menu API");
      await clickAs("adm:api:mode:fikmotion", userFrom);
      assert.strictEqual(bot.apiSettings().mode, "direct", "non-admin tidak bisa toggle mode");
      // Admin buka menu: hint config, tanpa nilai penuh.
      calls.length = 0;
      await clickAs("adm:api", adminFrom);
      let html = JSON.stringify(calls);
      assert.ok(html.includes("Pengaturan API") && html.includes("Mode Langsung") &&
        html.includes("Mode FIKMOTION API") && html.includes("Tes Koneksi"), "menu API rich + tombol mode/tes");
      assert.ok(html.includes("****1111") && html.includes("****2222"), "hint config tampil");
      assert.ok(!html.includes("ghp_CONFIGGH1111") && !html.includes("svc_CONFIGSVC2222"), "nilai penuh config tidak tampil");
      // Ganti token GitHub dari bot: pesan input dihapus, hint baru.
      await clickAs("adm:api:set:githubToken", adminFrom);
      calls.length = 0;
      await bot.handleText({ from: adminFrom, chat: { id: 111 }, message_id: 777001, text: "ghp_RAHASIABOT3333" });
      assert.ok(calls.some(([m, b]) => m === "deleteMessage" && b.message_id === 777001),
        "pesan input token dihapus bot");
      assert.strictEqual(bot.effGithubToken(), "ghp_RAHASIABOT3333", "token GitHub dari bot dipakai auto-update");
      html = JSON.stringify(calls);
      assert.ok(html.includes("****3333") && !html.includes("ghp_RAHASIABOT3333"), "hasil ganti token hint saja, tidak bocor");
      assert.ok(!JSON.stringify(bot.db.logs).includes("ghp_RAHASIABOT3333"), "token tidak masuk log aktivitas");
      // Ganti kunci FIKMOTION + toggle mode + tes koneksi (mock fetch limit).
      await clickAs("adm:api:set:fikKey", adminFrom);
      await bot.handleText({ from: adminFrom, chat: { id: 111 }, message_id: 777002, text: "fik_RAHASIAFIK4444" });
      calls.length = 0;
      await clickAs("adm:api:mode:fikmotion", adminFrom);
      assert.strictEqual(bot.apiSettings().mode, "fikmotion", "toggle ke FIKMOTION API");
      assert.ok(JSON.stringify(calls).includes("FIKMOTION API (aktif)"), "mode aktif tampil");
      const testCalls = [];
      global.fetch = async (url, opts) => { testCalls.push([url, opts]);
        return { status: 200, json: async () => ({ success: true, quota: { unlimited: true } }) }; };
      calls.length = 0;
      await clickAs("adm:api:test", adminFrom);
      global.fetch = realFetchApi;
      assert.strictEqual(testCalls[0][0], "https://fikmotion.my.id/api/v1/limit", "tes koneksi cek limit FIKMOTION");
      assert.strictEqual(testCalls[0][1].headers["x-apikey"], "fik_RAHASIAFIK4444");
      html = JSON.stringify(calls);
      assert.ok(html.includes("Tes Koneksi") && html.includes("Normal") && html.includes("****4444"),
        "hasil tes rich + hint");
      assert.ok(!html.includes("fik_RAHASIAFIK4444"), "tes koneksi tidak membocorkan kunci");
      // Hapus override: kembali ke config.
      await clickAs("adm:api:del:githubToken", adminFrom);
      assert.strictEqual(bot.effGithubToken(), "ghp_CONFIGGH1111", "hapus token bot kembali ke config");
      await clickAs("adm:api:mode:direct", adminFrom);
      assert.strictEqual(bot.apiSettings().mode, "direct", "toggle balik Langsung");
      // Input tidak valid ditolak + pesan tetap dihapus.
      await clickAs("adm:api:set:serviceKey", adminFrom);
      calls.length = 0;
      await bot.handleText({ from: adminFrom, chat: { id: 111 }, message_id: 777003, text: "ada spasi" });
      assert.ok(calls.some(([m, b]) => m === "deleteMessage" && b.message_id === 777003),
        "input tidak valid pun dihapus");
      assert.ok(JSON.stringify(calls).includes("tidak valid"), "input tidak valid ditolak rich");
    } finally {
      global.fetch = realFetchApi;
      bot.db.settings.apiSettings = savedSettings;
      Object.assign(bot.cfg, savedCfg);
      bot._setTgForTest(null);
    }
  }


  // --- Auto backup: zip semua file, retensi, kirim admin saja, toggle ---
  {
    const os = require("os"), path = require("path"), zlib = require("zlib");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fikmotion-backup-"));
    const savedBackup = JSON.parse(JSON.stringify(bot.db.settings.backup || {}));
    try {
      for (const [name, body] of [["index.js", "// bot"], ["test.js", "// test"], ["start.js", "// start"],
        ["package.json", "{}"], ["config.js", "module.exports={RAHASIA:'jangan-tampil'}"],
        ["data.json", "{}"], ["README.md", "# bot"], ["index.js.bak", "lama"],
        [".bot-instance.lock", "{}"]])
        fs.writeFileSync(path.join(dir, name), body);
      fs.mkdirSync(path.join(dir, "node_modules", "x"), { recursive: true });
      fs.writeFileSync(path.join(dir, "node_modules", "x", "a.js"), "x");
      fs.mkdirSync(path.join(dir, "backups"), { recursive: true });
      fs.writeFileSync(path.join(dir, "backups", "fikmotion-backup-lama.zip"), "lama");
      const info = bot.createBackup({ dir, now: Date.UTC(2026, 11, 24, 4, 37, 0) });
      assert.ok(/^fikmotion-backup-20261224-113700-WIB\.zip$/.test(info.name), "nama zip timestamp WIB");
      for (const f of ["index.js", "test.js", "start.js", "package.json", "config.js", "data.json", "README.md"])
        assert.ok(info.files.includes(f), `backup wajib isi ${f}`);
      assert.ok(!info.files.some((f) => f.includes("node_modules") || f.endsWith(".bak") ||
        f.includes("lock") || f.startsWith("backups/")), "backup tidak boleh isi node_modules/.bak/lock/backups");
      const zipBuf = fs.readFileSync(info.path);
      assert.strictEqual(zipBuf.readUInt32LE(0), 0x04034b50, "zip local header");
      assert.strictEqual(zipBuf.readUInt32LE(zipBuf.length - 22), 0x06054b50, "zip end record");
      assert.strictEqual(zipBuf.readUInt16LE(zipBuf.length - 22 + 10), info.files.length, "zip jumlah entry");
      // Entry config.js bisa di-inflate dan isinya utuh di dalam zip saja.
      let off = 0, configBody = "";
      while (zipBuf.readUInt32LE(off) === 0x04034b50) {
        const nameLen = zipBuf.readUInt16LE(off + 26), extraLen = zipBuf.readUInt16LE(off + 28);
        const compLen = zipBuf.readUInt32LE(off + 18);
        const name = zipBuf.slice(off + 30, off + 30 + nameLen).toString();
        const data = zlib.inflateRawSync(zipBuf.slice(off + 30 + nameLen + extraLen, off + 30 + nameLen + extraLen + compLen));
        if (name === "config.js") configBody = data.toString();
        off += 30 + nameLen + extraLen + compLen;
      }
      assert.ok(configBody.includes("jangan-tampil"), "isi config utuh di dalam zip");
      // Caption metadata saja, rahasia tidak tampil.
      const caption = bot.backupCaption(info, "Auto Backup");
      assert.ok(caption.includes("config.js") && caption.includes(bot.BOT_VERSION), "caption isi file + versi");
      assert.ok(!caption.includes("jangan-tampil"), "caption tidak boleh isi rahasia");
      // Kirim hanya ke admin ID config.
      const sentDocs = [];
      const sent = await bot.sendBackupToAdmins(info, { adminIds: [111],
        sendDocumentFn: async (chatId, filename, content, cap, mime) => { sentDocs.push([chatId, filename, cap, mime]); } });
      assert.deepStrictEqual([sent.ok, sent.fail, sent.targets], [1, 0, 1], "backup terkirim ke admin");
      assert.strictEqual(sentDocs[0][0], 111, "backup hanya chat admin");
      assert.strictEqual(sentDocs[0][3], "application/zip", "mime zip");
      assert.ok(!sentDocs[0][2].includes("jangan-tampil"), "caption kirim tanpa rahasia");
      // Retensi 24 terakhir.
      for (let i = 1; i <= 26; i++)
        bot.createBackup({ dir, now: Date.UTC(2026, 11, 24, 5, 0, 0) + i * 60000 });
      assert.strictEqual(bot.listBackups(dir).length, 24, "retensi 24 backup terakhir");
      // Menu Backup admin + toggle + non-admin senyap.
      bot._setBackupDirForTest(dir);
      bot.db.settings.backup = bot.normalizeBackupSettings({ enabled: true, lastAt: info.createdAt, lastFile: info.name, lastSize: info.size });
      const calls = [];
      bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 4242 }; });
      const adminFrom = { id: 111, first_name: "Admin" };
      const clickAs = (data, from) => bot.handleCallback({ id: "cb-backup-" + data, from,
        message: { chat: { id: from.id }, message_id: 4242 }, data });
      await clickAs("adm:backup", adminFrom);
      const menuJson = JSON.stringify(calls);
      for (const label of ["Backup Sekarang", "Backup Terakhir", "Matikan Auto Backup", "adm:backup:send:"])
        assert.ok(menuJson.includes(label), `menu backup wajib ${label}`);
      await clickAs("adm:backup:toggle", adminFrom);
      assert.strictEqual(bot.backupSettings().enabled, false, "toggle auto backup mati");
      await clickAs("adm:backup:toggle", adminFrom);
      assert.strictEqual(bot.backupSettings().enabled, true, "toggle auto backup aktif lagi");
      bot.stopAutoBackupScheduler();
      calls.length = 0;
      await clickAs("adm:backup", { id: 222, first_name: "User" });
      assert.ok(!JSON.stringify(calls).includes("Backup Sekarang"), "non-admin senyap, tidak lihat menu backup");
      assert.ok(calls.every(([m]) => m === "answerCallbackQuery"), "non-admin hanya answer kosong");
      // Interval 1 jam.
      assert.strictEqual(bot.BACKUP_INTERVAL_MS, 3600e3, "auto backup tiap 1 jam");
    } finally {
      bot.stopAutoBackupScheduler();
      bot._setBackupDirForTest(null);
      bot._setTgForTest(null);
      bot.db.settings.backup = savedBackup;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  const src = fs.readFileSync(__dirname + "/index.js", "utf8");
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src.replace(/[✦⚡🟢🟡🔴🕒🌐]/gu, "").replace(/🇮🇩|🇬🇧|🇨🇳/gu, "")),
    "emoji hanya badge status/header/bahasa v1.35 + bintang kecil");
  assert.ok(src.includes('require("./config.js")'), "config harus dari config.js");
  // Config/token tetap config.js saja. Env hanya penanda internal
  // restart single-instance + deteksi runtime panel, bukan konfigurasi.
  assert.ok(!/process\.env\.(BOT_TOKEN|ADMIN_IDS|DSMOTION|GITHUB|FIKMOTION_API_KEY|AUTO_UPDATE)/.test(src),
    "config/token tidak boleh dari env");
  for (const label of ["FIKMOTION_BOT_RESTARTED_FROM_PID", "FIKMOTION_BOT_SUPERVISOR", "RESTART_EXIT_CODE",
    ".bot-instance.lock", "stopPollingCleanly", "acquireInstanceLock", "detectPanelRuntime"])
    assert.ok(src.includes(label), `restart single-instance ${label} wajib`);
  assert.ok(src.includes('parse_mode: "HTML"'), "fallback HTML lama wajib ada");
  assert.ok(src.includes('"sendRichMessage"') && src.includes("rich_message"), "sendRichMessage wajib");
  assert.ok(!bot.richQuote("x").includes("blockquote") && src.includes("<b>") && src.includes("<code>"), "tanpa blockquote, bold/code wajib");
  assert.ok(src.includes("inline_keyboard"), "tombol inline wajib");
  assert.ok(src.includes("am.dapjisync.my.id") && src.includes('"x-apikey"'), "upstream langsung wajib");
  for (const route of ["/api/limit", "/api/bulk", "/api/send", "/api/verif"])
    assert.ok(src.includes(route), `route upstream ${route} wajib`);
  assert.ok(src.includes("DSMOTION_API_KEY"), "config DSMOTION_API_KEY wajib");
  for (const route of ["/api/v1/generate", "/api/v1/activate/send", "/api/v1/activate/verify", "/api/v1/limit", "/api/public/check-email"])
    assert.ok(src.includes(route), `route FIKMOTION API ${route} wajib (mode admin)`);
  assert.ok(src.includes("FIKMOTION_API_KEY") && src.includes("Pengaturan API & Token") && src.includes("adm:api"), "menu Pengaturan API & Token wajib");
  assert.ok(src.includes("FIKMOTION PREMIUM"), "template 2 dark premium wajib");
  for (const label of ["adm:backup", "Backup Sekarang", "Backup Terakhir", "Auto Backup", "BACKUP_INTERVAL_MS", "createBackup", "sendBackupToAdmins", "backups"])
    assert.ok(src.includes(label), `auto backup ${label} wajib`);
  for (const label of ["GITHUB_REPO", "GITHUB_BRANCH", "GITHUB_TOKEN", "AUTO_UPDATE", "checkForUpdateUsing", "Cek Update GitHub", "adm:update", "adm:update:apply", "Update Sekarang", "Generate Sekarang", "Channel Log", "LOG_CHANNEL_URL", "FORCE_JOIN", "Satpam Join", "Sudah Join / Cek Lagi", "Referral", "ref:buy:", "getChatMember"])
    assert.ok(src.includes(label), `auto-update ${label} wajib`);
  const cfgBody = fs.readFileSync(__dirname + "/config.js", "utf8");
  for (const label of ["GITHUB_REPO", "GITHUB_BRANCH", "GITHUB_TOKEN", "AUTO_UPDATE", "LOG_CHANNEL_ID", "LOG_CHANNEL_URL", "BOT_USERNAME", "FORCE_JOIN"])
    assert.ok(cfgBody.includes(label), `config ${label} wajib`);
  for (const label of ["Buka Inbox di Bot", "Buka di Provider", "Salin Link Inbox", "Refresh Inbox",
      "Salin Kode", "Salin Link Aktivasi", "Kembali ke Inbox", "Kembali ke Hasil", "Kembali ke Riwayat"])
    assert.ok(src.includes(label), `button inbox ${label} wajib`);
  assert.ok(src.includes('style: style || buttonStyleFor') && src.includes('"primary"') &&
    src.includes('"success"') && src.includes('"danger"'), "tombol berwarna wajib");

  // --- v1.22 maintenance terjadwal + transfer limit + kartu ID ---
  {
    const calls = [];
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "getUserProfilePhotos") return { total_count: 1, photos: [[{ file_id: "kecil" }, { file_id: "foto-profil-besar" }]] };
      return { message_id: 900 };
    });
    const mk = (id, extra = {}) => {
      bot.db.users[String(id)] = { id, name: "Uji " + id, username: "uji" + id, role: "user",
        banned: false, bonus: 0, usedToday: 0, quotaDate: "", totalUsed: 0, history: [],
        refBonus: 0, refBonusDate: "", dailyBonus: 0, dailyBonusDate: "", redeemBonus: 0, redeemBonusDate: "",
        createdAt: Date.now(), lastSeen: Date.now(), ...extra };
      return bot.db.users[String(id)];
    };
    // Maintenance: parse durasi/jam/tanggal, aktif terjadwal, bypass admin.
    const now = Date.now();
    const dur = bot.parseMaintenanceScheduleInput("2 jam | Perbaikan server", now);
    assert.strictEqual(dur.endAt - dur.startAt, 2 * 3600000);
    assert.strictEqual(dur.msg, "Perbaikan server");
    const hm = bot.parseMaintenanceScheduleInput("01:00-03:00 | Malam", now);
    assert.ok(hm.endAt > hm.startAt && hm.endAt - hm.startAt === 2 * 3600000, "jadwal jam WIB 2 jam");
    const full = bot.parseMaintenanceScheduleInput("2026-12-26 01:00 - 2026-12-26 03:00 | Tanggal", now);
    assert.strictEqual(new Date(full.startAt + 7 * 3600000).toISOString().slice(0, 16), "2026-12-26T01:00");
    assert.strictEqual(bot.parseMaintenanceScheduleInput("besok aja", now), null);
    bot.db.settings.maintenance = false;
    bot.db.settings.maintenanceSchedule = { startAt: now - 1000, endAt: now + 3600000, msg: "Sedang diperbaiki" };
    assert.strictEqual(bot.isMaintenanceActive(now), true, "jadwal aktif menyalakan maintenance");
    assert.strictEqual(bot.maintenanceMessage(now), "Sedang diperbaiki");
    assert.ok(bot.maintenanceStatusLabel(now).includes("AKTIF (jadwal"));
    const dashUser = bot.dashboardFrame(4, mk(880001));
    assert.ok(dashUser.text.includes("Maintenance") && dashUser.text.includes("Sedang diperbaiki"), "dashboard user lihat maintenance terjadwal");
    const dashAdmin = bot.dashboardFrame(4, { ...mk(880002), id: 111, role: "admin" });
    assert.ok(dashAdmin.text.includes("🟡 Maintenance"), "badge dashboard admin tetap jujur maintenance");
    // Generate user biasa ditahan maintenance terjadwal.
    calls.length = 0;
    await bot.doGenerate(880001, 900, bot.db.users["880001"], "akunlama", 1);
    assert.ok(JSON.stringify(calls).includes("Sedang diperbaiki"), "generate ditahan maintenance terjadwal");
    // Jadwal lewat: mati otomatis + dibersihkan checker.
    bot.db.settings.maintenanceSchedule = { startAt: now - 7200000, endAt: now - 3600000, msg: "Lewat" };
    assert.strictEqual(bot.isMaintenanceActive(now), false, "jadwal lewat mati otomatis");
    bot.checkMaintenanceTransition(now);
    assert.strictEqual(bot.db.settings.maintenanceSchedule, null, "jadwal kedaluwarsa dibersihkan");
    // Admin jadwalkan + batalkan lewat callback.
    const adminFrom = { id: 111, first_name: "Admin" };
    await bot.handleCallback({ id: "cb-maint-sched", from: adminFrom, message: { chat: { id: 111 }, message_id: 900 }, data: "adm:set:maintsched" });
    await bot.handleText({ from: adminFrom, chat: { id: 111 }, text: "30 menit | Tes jadwal" });
    assert.ok(bot.db.settings.maintenanceSchedule, "admin bisa jadwalkan maintenance");
    assert.strictEqual(bot.isMaintenanceActive(), true, "jadwal durasi langsung aktif");
    await bot.handleCallback({ id: "cb-maint-cancel", from: adminFrom, message: { chat: { id: 111 }, message_id: 900 }, data: "adm:set:maintcancel" });
    assert.strictEqual(bot.db.settings.maintenanceSchedule, null, "admin bisa batalkan jadwal");
    assert.strictEqual(bot.isMaintenanceActive(), false);

    // Transfer: bebas tanpa cap untuk saldo dimiliki, atomik, anti mint.
    const sender = mk(880101, { usedToday: 0 });
    const recipient = mk(880102, { username: "penerima" });
    assert.strictEqual(bot.transferableBalance(sender), 10);
    assert.deepStrictEqual(bot.parseTransferInput("@penerima 7"), { key: "penerima", amount: 7 });
    assert.strictEqual(bot.findTransferRecipient("penerima").id, 880102);
    const okTf = bot.executeTransfer(sender, recipient, 7);
    assert.strictEqual(okTf.ok, true);
    assert.strictEqual(bot.transferableBalance(sender), 3, "pengirim berkurang");
    assert.strictEqual(bot.quotaOf(recipient).remaining, 17, "penerima bertambah hari ini");
    assert.strictEqual(bot.executeTransfer(sender, sender, 1).ok, false, "self transfer ditolak");
    assert.strictEqual(bot.executeTransfer(sender, null, 1).ok, false, "penerima belum terdaftar ditolak");
    assert.strictEqual(bot.executeTransfer(sender, recipient, 999).ok, false, "saldo tidak cukup ditolak");
    assert.strictEqual(bot.transferableBalance(sender), 3, "transfer gagal tidak mengubah saldo");
    // Tanpa cap jumlah: saldo bonus besar boleh ditransfer sekaligus.
    const rich = mk(880103, { bonus: 100000 });
    const richTarget = mk(880104);
    assert.strictEqual(bot.executeTransfer(rich, richTarget, 100000).ok, true, "transfer besar tanpa cap");
    // Owner/Admin unlimited mint: saldo 0 tetap bisa transfer berapa pun,
    // saldo/bonus pengirim tidak berkurang (bug screenshot owner 100 ditolak).
    const unlimited = mk(880105, { role: "owner", redeemBonus: 0, redeemBonusDate: "" });
    assert.strictEqual(bot.isUnlimitedTransfer(unlimited), true);
    assert.strictEqual(bot.transferableBalance(unlimited), Infinity, "owner saldo unlimited");
    assert.strictEqual(bot.transferBalanceLabel(unlimited), "Tanpa batas (Unlimited)");
    const beforeMint = bot.quotaOf(recipient).remaining;
    const mintTf = bot.executeTransfer(unlimited, recipient, 100);
    assert.strictEqual(mintTf.ok, true, "owner transfer 100 saldo 0 sukses");
    assert.strictEqual(mintTf.mint, true);
    assert.strictEqual(bot.quotaOf(recipient).remaining, beforeMint + 100, "penerima +100");
    assert.strictEqual(unlimited.usedToday, 0, "owner tidak terpotong");
    assert.strictEqual(unlimited.redeemBonus, 0, "bonus owner tidak terpotong");
    const adminMint = mk(880108, { role: "admin" });
    assert.strictEqual(bot.executeTransfer(adminMint, recipient, 100).ok, true, "admin mint 100");
    // Partner/Reseller/User tetap dari sisa limit hari ini.
    const partner = mk(880109, { role: "partner", usedToday: 1490 });
    assert.strictEqual(bot.transferableBalance(partner), 10);
    assert.strictEqual(bot.executeTransfer(partner, recipient, 11).ok, false, "partner saldo kurang ditolak");
    assert.strictEqual(bot.executeTransfer(partner, recipient, 10).ok, true);
    assert.strictEqual(bot.transferableBalance(partner), 0);
    // Alur menu: input -> konfirmasi -> kirim -> penerima dinotifikasi.
    const flowSender = mk(880106);
    const flowRecipient = mk(880107, { username: "flowtarget" });
    calls.length = 0;
    await bot.handleCallback({ id: "cb-tf-open", from: { id: 880106, first_name: "Uji 880106" },
      message: { chat: { id: 880106 }, message_id: 900 }, data: "transfer" });
    assert.ok(JSON.stringify(calls).includes("bebas tanpa batas"), "layar transfer jelaskan bebas");
    assert.ok(JSON.stringify(calls).includes("Langkah 1"), "prompt penerima saja dulu");
    // Penerima invalid: error, tidak lanjut ke jumlah.
    await bot.handleText({ from: { id: 880106, first_name: "Uji 880106" }, chat: { id: 880106 }, text: "@tidakadauser" });
    assert.ok(JSON.stringify(calls).includes("Penerima tidak ditemukan"), "penerima invalid ditolak");
    // Buka lagi, kirim username saja -> prompt jumlah.
    await bot.handleCallback({ id: "cb-tf-open2", from: { id: 880106, first_name: "Uji 880106" },
      message: { chat: { id: 880106 }, message_id: 900 }, data: "transfer" });
    calls.length = 0;
    await bot.handleText({ from: { id: 880106, first_name: "Uji 880106" }, chat: { id: 880106 }, text: "@flowtarget" });
    assert.ok(JSON.stringify(calls).includes("Langkah 2"), "setelah penerima valid prompt jumlah");
    assert.ok(JSON.stringify(calls).includes("flowtarget"), "preview penerima di prompt jumlah");
    // Jumlah invalid: tetap di langkah jumlah.
    await bot.handleText({ from: { id: 880106, first_name: "Uji 880106" }, chat: { id: 880106 }, text: "abc" });
    assert.ok(JSON.stringify(calls).includes("Jumlah tidak valid"), "jumlah invalid ditolak");
    await bot.handleText({ from: { id: 880106, first_name: "Uji 880106" }, chat: { id: 880106 }, text: "6" });
    const confirmBtn = calls.flatMap(([, b]) => richBtns(b))
      .find((b) => String(b.callback_data || "").startsWith("tf:ok:"));
    assert.ok(confirmBtn, "preview ada tombol Submit");
    assert.strictEqual(confirmBtn.text, "Submit", "tombol Submit");
    assert.ok(JSON.stringify(calls).includes("Konfirmasi Transfer Limit"), "preview penerima+jumlah+saldo");
    // Shortcut satu baris lama tetap jalan.
    const shortcutSender = mk(880110);
    await bot.handleCallback({ id: "cb-tf-short", from: { id: 880110, first_name: "Uji 880110" },
      message: { chat: { id: 880110 }, message_id: 900 }, data: "transfer" });
    calls.length = 0;
    await bot.handleText({ from: { id: 880110, first_name: "Uji 880110" }, chat: { id: 880110 }, text: "880107 3" });
    assert.ok(calls.flatMap(([, b]) => richBtns(b))
      .some((b) => b.text === "Submit"), "shortcut id jumlah ke preview Submit");
    calls.length = 0;
    await bot.handleCallback({ id: "cb-tf-ok", from: { id: 880106, first_name: "Uji 880106" },
      message: { chat: { id: 880106 }, message_id: 900 }, data: confirmBtn.callback_data });
    assert.strictEqual(bot.transferableBalance(flowSender), 4);
    assert.strictEqual(bot.quotaOf(flowRecipient).remaining, 16);
    assert.ok(calls.some(([m, b]) => m === "sendRichMessage" && b.chat_id === 880107 &&
      b.rich_message.html.includes("Limit Diterima")), "penerima dinotifikasi");
    // Token konfirmasi sekali pakai.
    await bot.handleCallback({ id: "cb-tf-ok2", from: { id: 880106, first_name: "Uji 880106" },
      message: { chat: { id: 880106 }, message_id: 900 }, data: confirmBtn.callback_data });
    assert.strictEqual(bot.transferableBalance(flowSender), 4, "konfirmasi dobel tidak transfer lagi");

    // Kartu ID: DC dari file_id, estimasi tanggal penuh, warna profil,
    // Premium, status akun normal/scam.
    const makeFileId = (dcId) => {
      const raw = Buffer.alloc(40);
      raw.writeInt32LE(0x02000002, 0); raw.writeInt32LE(dcId, 4);
      raw.writeBigInt64LE(1234567890123n, 8); raw.writeBigInt64LE(9876543210987n, 16);
      raw[24] = 8; raw.fill(0x5a, 25, 33); raw[38] = 2; raw[39] = 4;
      const packed = [];
      for (let i = 0; i < raw.length;) {
        if (raw[i] === 0) { let n = 0; while (i < raw.length && raw[i] === 0) { n++; i++; } packed.push(0, n); }
        else packed.push(raw[i++]);
      }
      return Buffer.from(packed).toString("base64url");
    };
    for (let dc = 1; dc <= 5; dc++) {
      assert.strictEqual(bot.dcFromFileId(makeFileId(dc)), dc, `parser file_id DC${dc}`);
      assert.strictEqual(bot.parseTelegramFileId(makeFileId(dc)).type, 2);
    }
    assert.strictEqual(bot.dcFromFileId("AgADBAADZRAxGyhM3FKSE4qKa-RODckQHxsoABDHe0BDC1GzpGACAAEC"), 4, "file_id contoh lama DC4");
    assert.strictEqual(bot.dcFromFileId("bukan-file-id!!"), null);
    assert.strictEqual(bot.dcFromFileId(""), null);
    assert.strictEqual(bot.estimateAccountYear(5000000), 2013);
    assert.ok(bot.estimateAccountYear(8000000000) >= 2025);
    assert.ok(bot.estimateAccount(8647070655).extrapolated, "ID di atas data = ekstrapolasi jujur");
    assert.strictEqual(bot.ACCOUNT_DATE_ANCHORS.length, 59, "dataset 59 titik");
    for (let i = 1; i < bot.ACCOUNT_DATE_ANCHORS.length; i++)
      assert.ok(bot.ACCOUNT_DATE_ANCHORS[i][0] > bot.ACCOUNT_DATE_ANCHORS[i-1][0] &&
        bot.ACCOUNT_DATE_ANCHORS[i][1] >= bot.ACCOUNT_DATE_ANCHORS[i-1][1], "anchor monoton");
    let prev = 0;
    for (const id of [1000000, 50000000, 400000000, 1000000000, 5000000000, 7996522732, 8647070655, 12000000000]) {
      const e = bot.estimateAccount(id);
      assert.ok(e.date.getTime() >= prev, "estimasi monoton naik"); prev = e.date.getTime();
      assert.ok(e.windowLabel && e.confidence, "rentang + keyakinan ada");
      assert.ok(!/^\d+ /.test(e.label), "label bulan-tahun, bukan tanggal palsu");
    }
    const fengsu = bot.estimateAccount(7996522732);
    assert.strictEqual(fengsu.label, "Mei 2025", "Fengsu estimasi Mei 2025");
    assert.strictEqual(fengsu.windowLabel, "Maret 2025 - Agustus 2025", "Fengsu rentang");
    assert.strictEqual(bot.profileColorFor(6, 1).name, "Pink");
    assert.strictEqual(bot.profileColorFor(0, 1).name, "Merah");
    assert.strictEqual(bot.profileColorFor(null, 8647070655).name, "Pink", "warna default ID mod 7");
    assert.strictEqual(bot.accountStatusLabel({}), "User Normal");
    assert.strictEqual(bot.accountStatusLabel({ is_scam: true }), "Scam");
    assert.strictEqual(bot.accountStatusLabel({ is_fake: true }), "Fake");
    const prem = mk(880201, { name: "Premium Uji", username: "premuji", isPremium: true });
    const info = bot.idCardInfo(prem, { dcId: 5, chat: { accent_color_id: 6 } });
    assert.strictEqual(info.premium, "Ya");
    assert.strictEqual(info.dc, "DC - 5");
    assert.strictEqual(info.colorName, "Pink");
    assert.strictEqual(info.status, "User Normal");
    assert.ok(/^[A-Za-z]+ \d{4}$/.test(info.estimate), "estimasi bulan-tahun");
    const refInfo = bot.idCardInfo({ id: 8647070655, name: "UjangKejam", username: "archivefikk", isPremium: false },
      { fileId: makeFileId(5), chat: { accent_color_id: 6 } });
    assert.strictEqual(refInfo.dc, "DC - 5");
    assert.ok(/^[A-Za-z]+ \d{4}$/.test(refInfo.estimate) && refInfo.estimateWindow && refInfo.estimateConfidence);
    assert.strictEqual(refInfo.premium, "Tidak diketahui",
      "isPremium:false default tanpa premiumKnown bukan bukti bukan Premium");
    assert.strictEqual(bot.idCardInfo({ id: 8647070655, name: "UjangKejam", username: "archivefikk", isPremium: false },
      { premiumKnown: true, chat: { accent_color_id: 6 } }).premium, "Tidak",
      "false eksplisit user sendiri/record db tetap Tidak");
    // Decoder/encoder gambar pure JS + renderer banner.
    const jpegFixture = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAMABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD5r8J/BT7n+if+O17N4T+Cn3P9E/8AHa9t8KeFNF+T/RvSvZvCnhTRfk/0ao4h4/xWu55ng94oY393v0P/2Q==", "base64");
    const decodedJpeg = bot.decodeJpegImage(jpegFixture);
    assert.strictEqual(decodedJpeg.width, 16); assert.strictEqual(decodedJpeg.height, 12);
    assert.ok(decodedJpeg.data[2] > 90, "piksel JPEG ter-decode masuk akal");
    const bannerImg = bot.drawIdBanner(info, decodedJpeg);
    assert.strictEqual(bannerImg.width, 1280); assert.strictEqual(bannerImg.height, 720);
    let whiteTextPx = 0;
    for (let y = 180; y < 680; y++) for (let x = 500; x < 1240; x++) {
      const o = (y * 1280 + x) * 4;
      if (bannerImg.data[o] > 240 && bannerImg.data[o + 1] > 240 && bannerImg.data[o + 2] > 240) whiteTextPx++;
    }
    assert.ok(whiteTextPx > 3000, "teks data ter-render di dalam gambar banner");
    const bannerPng = bot.encodePngImage(bannerImg.width, bannerImg.height, bannerImg.data);
    assert.strictEqual(bannerPng[0], 0x89); assert.strictEqual(bannerPng.slice(1, 4).toString(), "PNG");
    const roundtrip = bot.decodePngImage(bannerPng);
    assert.strictEqual(roundtrip.width, 1280); assert.strictEqual(roundtrip.height, 720);
    // Alur showId: unduh foto profil, composite, kirim PNG generate.
    bot.cfg.token = "TOKEN_UJI";
    const realFetch3 = global.fetch;
    const sentForms = [];
    global.fetch = async (url, opts = {}) => {
      if (String(url).includes("/file/bot")) return { ok: true, arrayBuffer: async () =>
        jpegFixture.buffer.slice(jpegFixture.byteOffset, jpegFixture.byteOffset + jpegFixture.length) };
      sentForms.push([String(url), opts.body]);
      return { ok: true, json: async () => ({ ok: true, result: { message_id: 902 } }) };
    };
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "getChat") return { id: 880201, first_name: "Premium", last_name: "Uji", username: "premuji", accent_color_id: 6, photo: { big_file_id: makeFileId(5), small_file_id: makeFileId(5) } };
      if (method === "getUserProfilePhotos") return { total_count: 1, photos: [[{ file_id: makeFileId(5), width: 160 }, { file_id: makeFileId(5), width: 640 }]] };
      if (method === "getFile") return { file_path: "photos/uji.jpg", file_size: jpegFixture.length };
      return { message_id: 902 };
    });
    calls.length = 0;
    await bot.showId(880201, null, prem);
    assert.ok(calls.some(([m]) => m === "getChat"), "cek ID ambil getChat untuk warna profil");
    assert.ok(calls.some(([m, b]) => m === "getFile" && bot.dcFromFileId(b.file_id) === 5), "foto profil DC5 diunduh untuk banner");
    assert.strictEqual(sentForms.length, 1, "banner PNG dikirim multipart");
    assert.ok(sentForms[0][0].endsWith("/sendRichMessage"), "kartu ID dikirim Rich Message, bukan sendPhoto caption");
    const sentPng = Buffer.from(await sentForms[0][1].get("card").arrayBuffer());
    assert.strictEqual(sentPng[0], 0x89, "yang dikirim PNG generate, bukan foto profil mentah");
    const sentImg = bot.decodePngImage(sentPng);
    assert.strictEqual(sentImg.width, 1280); assert.strictEqual(sentImg.height, 720);
    assert.strictEqual(sentForms[0][1].get("caption"), null, "kartu rich tanpa caption plain");
    const richPayload = JSON.parse(String(sentForms[0][1].get("rich_message")));
    assert.ok(richPayload.html.includes('src="tg://photo?id=card"'), "blok foto rich tg://photo?id=card");
    assert.deepStrictEqual(richPayload.media,
      [{ id: "card", media: { type: "photo", media: "attach://card" } }],
      "media binding InputMediaPhoto attach://card");
    assert.ok(richPayload.html.includes("<table") && richPayload.html.includes("880201") &&
      richPayload.html.includes("DC - 5") && richPayload.html.includes("Estimasi Buat") &&
      richPayload.html.includes("<footer>"), "tabel rich ID/DC/estimasi/footer");
    assert.ok(!JSON.stringify(richPayload).includes("TOKEN_UJI"), "rich kartu tanpa token");
    const cardBtns = richBtns(JSON.parse(sentForms[0][1].get("rich_message")).html);
    assert.ok(cardBtns.some((b) => b.copy_text?.text === "880201"), "tombol Salin ID tetap jalan di kartu rich");
    // Tanpa foto profil: banner tetap digenerate dengan inisial.
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "getChat") return { id: 880202, first_name: "Uji" };
      if (method === "getUserProfilePhotos") return { total_count: 0, photos: [] };
      return { message_id: 903 };
    });
    sentForms.length = 0;
    await bot.showId(880202, null, mk(880202));
    assert.strictEqual(sentForms.length, 1, "tanpa foto profil banner tetap generate");
    const noPhotoPng = Buffer.from(await sentForms[0][1].get("card").arrayBuffer());
    assert.strictEqual(bot.decodePngImage(noPhotoPng).width, 1280);
    // Cek ID user lain via username: DC/warna/estimasi/status target.
    assert.deepStrictEqual(bot.parseIdLookupInput("@archivefikk"), { kind: "username", username: "archivefikk" });
    assert.deepStrictEqual(bot.parseIdLookupInput("t.me/archivefikk"), { kind: "username", username: "archivefikk" });
    assert.deepStrictEqual(bot.parseIdLookupInput("8647070655"), { kind: "id", id: 8647070655 });
    assert.strictEqual(bot.parseIdLookupInput("bukan username!"), null);
    assert.strictEqual(bot.parseIdLookupInput("@ab"), null);
    assert.strictEqual(bot.idCardInfo({ id: 8647070655, name: "UjangKejam", username: "archivefikk" },
      { premiumKnown: false }).premium, "Tidak diketahui", "premium user lain tidak diketahui, bukan Tidak");
    // v1.24.1: nama fancy tidak jadi deretan "?" di banner bitmap.
    assert.strictEqual(bot.bannerDisplayName("|Dayydream✳", "Christ1706"), "|Dayydream");
    assert.strictEqual(bot.bannerDisplayName("𝓓𝓪𝔂𝔂𝓭𝓻𝓮𝓪𝓶✳", "Christ1706"), "Dayydream");
    assert.strictEqual(bot.bannerDisplayName("ᴅᴀʏʏᴅʀᴇᴀᴍ", "Christ1706"), "DAYYDREAM");
    assert.strictEqual(bot.bannerDisplayName("✳🌸✳", "Christ1706"), "@Christ1706", "nama emoji saja fallback username");
    assert.ok(!bot.bannerDisplayName("大 | NEZUKO 🌸", "nezuko").includes("?"), "CJK campuran tidak jadi ?");
    assert.strictEqual(bot.bannerDisplayName("大大", "dada"), "@dada", "nama CJK saja fallback username");
    assert.ok(!bot.bannerTextClean("Nama ✳ 大").includes("?"), "teks banner tanpa ? pengganti glyph");
    const fancyInfo = bot.idCardInfo({ id: 7020065191, name: "|Dayydream✳", username: "Christ1706", isPremium: false },
      { premiumKnown: false, chat: { accent_color_id: 6, emoji_status_custom_emoji_id: "123" } });
    assert.strictEqual(fancyInfo.name, "|Dayydream✳", "nama asli tetap untuk caption/rich");
    assert.strictEqual(fancyInfo.bannerName, "|Dayydream");
    assert.strictEqual(fancyInfo.premium, "Ya", "emoji status custom = indikator Premium");
    // Rantai sinyal Premium: indikator getChat dan eksplisit menang atas
    // data lama false; tanpa sinyal tetap Tidak diketahui.
    assert.strictEqual(bot.premiumSignalFrom({ isPremium: false }, { profile_accent_color_id: 6 }), true);
    assert.strictEqual(bot.premiumSignalFrom({ background_custom_emoji_id: "9" }), true);
    assert.strictEqual(bot.premiumSignalFrom({ active_usernames: ["a", "b"] }), true);
    assert.strictEqual(bot.premiumSignalFrom({ accent_color_id: 6 }), null, "accent biasa bukan indikator Premium");
    assert.strictEqual(bot.premiumSignalFrom({ is_premium: false }), false);
    assert.strictEqual(bot.premiumSignalFrom({ isPremium: false }), null,
      "isPremium:false default picker/cache tidak dihitung");
    assert.strictEqual(bot.premiumSignalFrom({ isPremium: false, premiumKnown: true }), false);
    // Regresi CEO Fengsu Group: picker tanpa is_premium + db lama false,
    // tetapi getChat membawa emoji status Premium -> wajib Ya.
    assert.strictEqual(bot.idCardInfo(
      { id: 7996522732, name: "CEO Fengsu Group", username: "FengsuGroup", isPremium: false },
      { premiumKnown: false, chat: { accent_color_id: 2, emoji_status_custom_emoji_id: "777" } }).premium,
      "Ya", "emoji status menang atas false default picker");
    assert.strictEqual(bot.idCardInfo(
      { id: 7996522732, name: "CEO Fengsu Group", username: "FengsuGroup" },
      { premiumKnown: false, chat: { accent_color_id: 2 } }).premium,
      "Tidak diketahui", "picker tanpa sinyal Premium bukan Tidak");
    assert.strictEqual(bot.premiumSignalFrom({ emojiStatusCustomEmojiId: "1" }), true);
    assert.strictEqual(bot.premiumSignalFrom({ profileAccentColorId: 2 }), true);
    assert.strictEqual(bot.premiumSignalFrom({ activeUsernames: ["a", "b"] }), true);
    assert.strictEqual(bot.idCardInfo({ id: 7020065191, name: "Dayydream", username: "Christ1706" },
      { premiumKnown: false, chat: { accent_color_id: 6 } }).premium, "Tidak diketahui",
      "tanpa sinyal Premium tidak diklaim Tidak");
    bot._setMtprotoResolverForTest(async () => ({ id: 7020065191, username: "Christ1706",
      firstName: "Dayydream", premium: true }));
    assert.strictEqual(await bot.fetchPremiumSignal(
      { id: 7020065191, username: "Christ1706" }, { accent_color_id: 6 }, { premiumKnown: false }),
      true, "flag Premium MTProto opsional dipakai");
    bot._setMtprotoResolverForTest(null);
    // MTProto bot-session (v1.25.0): Fengsu premium true -> Ya,
    // premium flag absen/false -> Tidak, tanpa config -> Tidak diketahui.
    delete bot.db.knownUsers.fengsugroup;
    bot._setMtprotoResolverForTest(async (username) => username === "FengsuGroup"
      ? { id: 7996522732, firstName: "CEO Fengsu Group", username: "FengsuGroup",
          premium: true, verified: true, emojiStatus: { documentId: "777" },
          color: { color: 2 }, photo: { dcId: 5 } } : null);
    assert.strictEqual(await bot.fetchPremiumSignal(
      { id: 7996522732, username: "FengsuGroup" }, { accent_color_id: 2 }, { premiumKnown: false }),
      true, "MTProto Fengsu premium true = Ya");
    assert.strictEqual(bot.db.knownUsers.fengsugroup.premiumSignal, true, "cache premium Fengsu tersimpan");
    assert.ok(bot.db.knownUsers.fengsugroup.premiumCheckedAt > 0, "cache premium ada timestamp");
    // Picker by ID tanpa username memakai cache MTProto.
    assert.strictEqual(await bot.fetchPremiumSignal(
      { id: 7996522732 }, { accent_color_id: 2 }, { premiumKnown: false }),
      true, "cache MTProto dipakai picker by ID");
    bot._setMtprotoResolverForTest(async () => ({ id: 880307, firstName: "Biasa",
      username: "biasauji", verified: true }));
    assert.strictEqual(await bot.fetchPremiumSignal(
      { id: 880307, username: "biasauji" }, { accent_color_id: 1 }, { premiumKnown: false }),
      false, "MTProto tanpa flag premium = Tidak (verified bukan Premium)");
    bot._setMtprotoResolverForTest(null);
    delete bot.db.knownUsers.tanpaconfiguji;
    assert.strictEqual(await bot.fetchPremiumSignal(
      { id: 880308, username: "tanpaconfiguji" }, { accent_color_id: 1 }, { premiumKnown: false }),
      null, "tanpa config MTProto = Tidak diketahui");
    // v1.25.2: paket telegram HILANG tidak boleh crash apa pun.
    // Modul bot sudah ter-load (test ini jalan), resolver MTProto
    // mengembalikan null, Premium = Tidak diketahui, ada hint admin,
    // dan self-check startup melaporkan status tanpa secret.
    {
      const missingErr = () => { const e = new Error("Cannot find module 'telegram'");
        e.code = "MODULE_NOT_FOUND"; throw e; };
      bot._setTelegramRequireForTest(missingErr);
      bot._setMtprotoResolverForTest(null);
      assert.strictEqual(bot.telegramPackagePresent(), false, "paket hilang terdeteksi");
      assert.strictEqual(bot.loadTelegramGramjs().ok, false, "load GramJS gagal aman, tidak throw");
      const st = bot.mtprotoStatus();
      assert.strictEqual(st.packagePresent, false);
      assert.strictEqual(st.ready, false);
      assert.ok(bot.mtprotoAdminHint().includes("npm install telegram"),
        "hint admin menyebut cara pasang paket");
      assert.strictEqual(await bot.resolveUsernameViaMtproto("FengsuGroup"), null,
        "resolver MTProto tanpa paket = null, bukan crash");
      delete bot.db.knownUsers.pakethilanguji;
      assert.strictEqual(await bot.fetchPremiumSignal(
        { id: 880309, username: "pakethilanguji" }, { accent_color_id: 2 }, { premiumKnown: false }),
        null, "paket hilang = Premium Tidak diketahui");
      assert.strictEqual(bot.idCardInfo(
        { id: 880309, name: "Paket Hilang", username: "pakethilanguji" },
        { premiumKnown: false, chat: { accent_color_id: 2 } }).premium,
        "Tidak diketahui", "kartu ID tetap jadi tanpa paket telegram");
      const lines = bot.startupSelfCheckLines().join("\n");
      assert.ok(lines.includes(bot.BOT_VERSION), "self-check menyebut versi");
      assert.ok(lines.includes("Paket telegram (GramJS): tidak ada"), "self-check paket hilang");
      assert.ok(lines.includes("Konfigurasi MTProto:"), "self-check config MTProto");
      assert.ok(!lines.includes(bot.cfg.telegramApiHash || "___tidak_ada___") || !bot.cfg.telegramApiHash,
        "self-check tidak membocorkan api_hash");
      const logged = [];
      bot.logStartupSelfCheck((m) => logged.push(m));
      assert.strictEqual(logged.length, 4, "self-check log 4 baris");
      bot._setTelegramRequireForTest(null);
    }
    delete bot.db.knownUsers.archivefikk; // isolasi cache dari run sebelumnya
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "getChat" && body.chat_id === "@archivefikk")
        return { id: 8647070655, type: "private", first_name: "UjangKejam", username: "archivefikk",
          accent_color_id: 6, photo: { big_file_id: makeFileId(5), small_file_id: makeFileId(5) } };
      if (method === "getChat" && body.chat_id === "@channeluji")
        return { id: -1001234567890, type: "channel", title: "Channel Uji", username: "channeluji" };
      if (method === "getChat") throw new Error("chat not found");
      if (method === "getUserProfilePhotos") return { total_count: 1, photos: [[{ file_id: makeFileId(5), width: 640 }]] };
      if (method === "getFile") return { file_path: "photos/target.jpg", file_size: jpegFixture.length };
      return { message_id: 904 };
    });
    calls.length = 0; sentForms.length = 0;
    await bot.showIdOther(880201, null, prem, "@archivefikk");
    assert.ok(calls.some(([m, b]) => m === "getChat" && b.chat_id === "@archivefikk"), "cek user lain resolve username via getChat");
    assert.ok(calls.some(([m, b]) => m === "getUserProfilePhotos" && b.user_id === 8647070655), "foto profil target diambil");
    assert.strictEqual(sentForms.length, 1, "banner target dikirim");
    const targetCaption = String(sentForms[0][1].get("rich_message"));
    assert.ok(targetCaption.includes("8647070655") && targetCaption.includes("DC - 5") &&
      targetCaption.includes("Estimasi Buat"), "rich target ID/DC/estimasi");
    const targetBtns = richBtns(JSON.parse(sentForms[0][1].get("rich_message")).html);
    assert.ok(!targetBtns.some((b) => /transfer/i.test(b.text)), "kartu ID user lain tanpa Transfer Limit");
    assert.ok(targetBtns.some((b) => b.copy_text?.text === "8647070655"), "copy ID target");
    assert.ok(targetBtns.some((b) => b.copy_text?.text === "@archivefikk"), "copy username target");
    // Username user pribadi belum dikenal: pesan jujur + solusi, bukan
    // mengklaim username tidak ada. Tanpa banner.
    delete bot.db.knownUsers.tidakadauserini;
    sentForms.length = 0; calls.length = 0;
    await bot.showIdOther(880201, null, prem, "@tidakadauserini");
    const unresolvedHtml = JSON.stringify(calls);
    assert.ok(unresolvedHtml.includes("belum bisa di-resolve"), "username belum dikenal pesan jujur");
    assert.ok(unresolvedHtml.includes("forward pesan target"), "solusi forward pesan disebut");
    assert.ok(unresolvedHtml.includes("share kontak target"), "solusi share kontak disebut");
    assert.ok(!unresolvedHtml.includes("tidak ditemukan"), "tidak mengklaim username tidak ada");
    assert.strictEqual(sentForms.length, 0, "belum ter-resolve tanpa banner");
    calls.length = 0;
    await bot.showIdOther(880201, null, prem, "@channeluji");
    assert.ok(JSON.stringify(calls).includes("channel atau grup"), "channel ditolak jelas");
    calls.length = 0;
    await bot.showIdOther(880201, null, prem, "bukan username!");
    assert.ok(JSON.stringify(calls).includes("Format tidak valid"), "format invalid pesan jelas");
    // Username bot sendiri (@Setojossjis): resolve dari getMe cache,
    // walau getChat(@username) gagal seperti kejadian di panel.
    bot._setBotIdentityForTest({ id: 880301, first_name: "tes", username: "Setojossjis", is_bot: true });
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "getChat" && String(body.chat_id).startsWith("@")) throw new Error("chat not found");
      if (method === "getChat") return { id: body.chat_id, type: "private", first_name: "Target", accent_color_id: 5 };
      if (method === "getUserProfilePhotos") return { total_count: 1, photos: [[{ file_id: makeFileId(5), width: 640 }]] };
      if (method === "getFile") return { file_path: "photos/target.jpg", file_size: jpegFixture.length };
      return { message_id: 905 };
    });
    const ownBot = await bot.resolveIdTarget("@Setojossjis", prem);
    assert.strictEqual(ownBot.ok, true, "username bot sendiri ter-resolve");
    assert.strictEqual(ownBot.target.id, 880301);
    assert.strictEqual(ownBot.status, "Bot", "status bot sendiri Bot");
    assert.strictEqual(ownBot.premiumKnown, false, "premium bot tidak diketahui");
    sentForms.length = 0;
    await bot.showIdOther(880201, null, prem, "@Setojossjis");
    assert.strictEqual(sentForms.length, 1, "banner bot sendiri terkirim");
    assert.ok(String(sentForms[0][1].get("rich_message")).includes("880301"), "rich ID bot sendiri");
    bot._setBotIdentityForTest(null); bot.setBotUsername("fikmotionbot");
    // Username user terdaftar di db: resolve dari db sebelum getChat @.
    mk(880302, { name: "Dikenal Uji", username: "dikenaluji", isPremium: true });
    calls.length = 0;
    const fromDb = await bot.resolveIdTarget("@DikenalUji", prem);
    assert.strictEqual(fromDb.ok, true, "username terdaftar ter-resolve");
    assert.strictEqual(fromDb.target.id, 880302);
    assert.ok(!calls.some(([m, b]) => m === "getChat" && String(b.chat_id).startsWith("@")),
      "user terdaftar tidak perlu getChat username");
    // Cache knownUsers dari user pernah terlihat.
    bot.rememberKnownUser({ id: 880303, first_name: "Cache", username: "cacheuji" }, "test");
    const fromCache = await bot.resolveIdTarget("cacheuji", prem);
    assert.strictEqual(fromCache.target.id, 880303, "username cache ter-resolve");
    // Forward pesan target saat prompt Cek ID User Lain.
    await bot.showIdOtherPrompt(880201, null, prem);
    sentForms.length = 0; calls.length = 0;
    await bot.handleMessage({ from: { id: 880201, first_name: "Premium", username: "premuji" },
      chat: { id: 880201 }, text: "halo dari target",
      forward_origin: { type: "user", sender_user: { id: 880304, first_name: "Forward", username: "forwarduji" } } });
    assert.strictEqual(sentForms.length, 1, "forward pesan menghasilkan banner target");
    assert.ok(String(sentForms[0][1].get("rich_message")).includes("880304"), "rich ID target forward");
    assert.strictEqual(bot.findKnownUserByUsername("forwarduji").id, 880304, "target forward masuk cache");
    // Share kontak target saat prompt.
    await bot.showIdOtherPrompt(880201, null, prem);
    sentForms.length = 0;
    await bot.handleMessage({ from: { id: 880201, first_name: "Premium", username: "premuji" },
      chat: { id: 880201 }, contact: { user_id: 880305, first_name: "Kontak", phone_number: "+620000" } });
    assert.strictEqual(sentForms.length, 1, "share kontak menghasilkan banner target");
    assert.ok(String(sentForms[0][1].get("rich_message")).includes("880305"), "rich ID target kontak");
    // Forward tersembunyi: dijelaskan, tanpa banner.
    await bot.showIdOtherPrompt(880201, null, prem);
    sentForms.length = 0; calls.length = 0;
    await bot.handleMessage({ from: { id: 880201, first_name: "Premium", username: "premuji" },
      chat: { id: 880201 }, text: "rahasia",
      forward_origin: { type: "hidden_user", sender_user_name: "Target" } });
    assert.ok(JSON.stringify(calls).includes("privasi forward tersembunyi"), "forward tersembunyi dijelaskan");
    assert.strictEqual(sentForms.length, 0, "forward tersembunyi tanpa banner");
    // Jalur MTProto opsional (mock resolver): username asing ter-resolve.
    bot._setMtprotoResolverForTest(async (username) => username === "asinguji"
      ? { id: 880306, firstName: "Asing", username: "asinguji", premium: true, photo: { dcId: 4 } } : null);
    const viaMtproto = await bot.resolveIdTarget("@asinguji", prem);
    assert.strictEqual(viaMtproto.ok, true, "MTProto opsional resolve username asing");
    assert.strictEqual(viaMtproto.target.id, 880306);
    assert.strictEqual(viaMtproto.dcId, 4, "DC dari MTProto dipakai");
    bot._setMtprotoResolverForTest(null);
    // Picker kontak/chat bawaan Telegram (v1.23.0).
    const pickerKb = bot.idPickerKeyboard();
    const pickerBtns = pickerKb.keyboard.flat();
    assert.deepStrictEqual(pickerBtns.map((b) => b.text),
      ["Pilih User", "Pilih Bot", "Pilih Group", "Pilih Channel", "Batal"], "tombol picker lengkap");
    assert.strictEqual(pickerBtns[0].request_users.user_is_bot, false, "Pilih User user_is_bot false");
    assert.strictEqual(pickerBtns[1].request_users.user_is_bot, true, "Pilih Bot user_is_bot true");
    for (const b of pickerBtns.slice(0, 2)) {
      assert.strictEqual(b.request_users.max_quantity, 1);
      assert.strictEqual(b.request_users.request_name, true);
      assert.strictEqual(b.request_users.request_username, true);
      assert.strictEqual(b.request_users.request_photo, true);
    }
    assert.strictEqual(pickerBtns[2].request_chat.chat_is_channel, false, "Pilih Group bukan channel");
    assert.strictEqual(pickerBtns[3].request_chat.chat_is_channel, true, "Pilih Channel channel");
    for (const b of pickerBtns.slice(2, 4)) {
      assert.strictEqual(b.request_chat.request_title, true);
      assert.strictEqual(b.request_chat.request_username, true);
      assert.strictEqual(b.request_chat.request_photo, true);
    }
    assert.strictEqual(new Set(pickerBtns.slice(0, 4).map((b) =>
      (b.request_users || b.request_chat).request_id)).size, 4, "request_id picker unik");
    assert.strictEqual(pickerKb.resize_keyboard, true);
    assert.strictEqual(pickerKb.one_time_keyboard, true);
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "getChat" && body.chat_id === -1001234567890)
        return { id: -1001234567890, type: "supergroup", title: "Group Uji", username: "groupuji",
          accent_color_id: 5, photo: { big_file_id: makeFileId(5), small_file_id: makeFileId(5) } };
      if (method === "getChat" && body.chat_id === -1009876543210)
        return { id: -1009876543210, type: "channel", title: "Channel Uji Picker", username: "channelpicker",
          accent_color_id: 6, photo: { big_file_id: makeFileId(4), small_file_id: makeFileId(4) } };
      if (method === "getChat" && body.chat_id === 880401)
        return { id: 880401, type: "private", first_name: "Pilihan", username: "pilihanuser",
          accent_color_id: 2, emoji_status_custom_emoji_id: "777" };
      if (method === "getChat") return { id: body.chat_id, type: "private", first_name: "Pilihan", accent_color_id: 6 };
      if (method === "getChatMembersCount") return body.chat_id === -1001234567890 ? 1234 : 5678;
      if (method === "getUserProfilePhotos") return { total_count: 1, photos: [[{ file_id: makeFileId(5), width: 640 }]] };
      if (method === "getFile") return { file_path: "photos/picker.jpg", file_size: jpegFixture.length };
      return { message_id: 906 };
    });
    calls.length = 0;
    await bot.showIdPicker(880201, null, prem);
    const pickerMsg = calls.find(([m, b]) => m === "sendRichMessage" && b.reply_markup?.keyboard);
    assert.ok(pickerMsg, "showIdPicker rich banner + reply keyboard");
    assert.ok(pickerMsg[1].rich_message.html.includes('src="tg://photo?id=banner"') &&
      Array.isArray(pickerMsg[1].rich_message.media), "picker banner nempel");
    assert.strictEqual(pickerMsg[1].reply_markup.keyboard.flat()[0].text, "Pilih User");
    // users_shared: user pilihan jadi kartu + keyboard ditutup + cache.
    sentForms.length = 0; calls.length = 0;
    await bot.handleMessage({ from: { id: 880201, first_name: "Premium", username: "premuji" },
      chat: { id: 880201 },
      users_shared: { request_id: bot.ID_PICKER_REQUESTS.user, users: [
        { user_id: 880401, first_name: "Pilihan", last_name: "User", username: "pilihanuser",
          photo: [{ file_id: makeFileId(5), width: 640 }] }] } });
    assert.strictEqual(sentForms.length, 1, "users_shared user menghasilkan banner");
    assert.ok(String(sentForms[0][1].get("rich_message")).includes("880401"), "rich ID user pilihan");
    assert.ok(calls.some(([m, b]) => m === "getChat" && b.chat_id === 880401),
      "picker tetap fetch getChat(targetId) untuk sinyal Premium");
    assert.ok(String(sentForms[0][1].get("rich_message")).includes("Premium Account") &&
      String(sentForms[0][1].get("rich_message")).includes(">Ya<"),
      "picker + emoji status getChat = Premium Ya, bukan Tidak");
    assert.ok(calls.some(([m, b]) => m === "sendMessage" && b.reply_markup?.remove_keyboard === true),
      "reply keyboard ditutup setelah memilih user");
    assert.strictEqual(bot.findKnownUserByUsername("pilihanuser").id, 880401, "user pilihan masuk cache");
    // users_shared: bot pilihan status Bot.
    sentForms.length = 0;
    await bot.handleMessage({ from: { id: 880201, first_name: "Premium", username: "premuji" },
      chat: { id: 880201 },
      users_shared: { request_id: bot.ID_PICKER_REQUESTS.bot, users: [
        { user_id: 880402, first_name: "Bot", last_name: "Pilihan", username: "botpilihan",
          photo: [{ file_id: makeFileId(5), width: 640 }] }] } });
    assert.strictEqual(sentForms.length, 1, "users_shared bot menghasilkan banner");
    assert.ok(String(sentForms[0][1].get("rich_message")).includes("880402"), "rich ID bot pilihan");
    // chat_shared: group jadi kartu group dengan member/DC/tipe.
    sentForms.length = 0; calls.length = 0;
    await bot.handleMessage({ from: { id: 880201, first_name: "Premium", username: "premuji" },
      chat: { id: 880201 },
      chat_shared: { request_id: bot.ID_PICKER_REQUESTS.group, chat_id: -1001234567890,
        title: "Group Uji", username: "groupuji", photo: [{ file_id: makeFileId(5), width: 640 }] } });
    assert.strictEqual(sentForms.length, 1, "chat_shared group menghasilkan banner");
    const groupCaption = String(sentForms[0][1].get("rich_message"));
    assert.ok(groupCaption.includes("-1001234567890") && groupCaption.includes("DC - 5") &&
      groupCaption.includes("Supergroup") && groupCaption.includes("1234"), "rich group ID/DC/tipe/member");
    const groupBtns = richBtns(JSON.parse(sentForms[0][1].get("rich_message")).html);
    assert.ok(groupBtns.some((b) => b.copy_text?.text === "-1001234567890"), "copy chat ID group");
    assert.ok(groupBtns.some((b) => b.text.includes("Pilih") && b.callback_data === "idpicker"), "kartu group ada Pilih Chat");
    const groupInfo = bot.chatIdCardInfo({ chat_id: -1001234567890, title: "Group Uji", username: "groupuji" },
      { id: -1001234567890, type: "supergroup", title: "Group Uji", username: "groupuji", accent_color_id: 5 },
      1234, 5, "group");
    assert.deepStrictEqual(groupInfo.rows.map((r) => r[0]),
      ["NAMA GROUP", "CHAT ID", "USERNAME", "DATA CENTER", "WARNA PROFIL", "TIPE", "JUMLAH MEMBER", "ESTIMASI BUAT"],
      "baris kartu group lengkap");
    assert.strictEqual(bot.rawChatId(-1001234567890), 1234567890, "raw ID group tanpa -100");
    // chat_shared: channel jadi kartu channel.
    sentForms.length = 0;
    await bot.handleMessage({ from: { id: 880201, first_name: "Premium", username: "premuji" },
      chat: { id: 880201 },
      chat_shared: { request_id: bot.ID_PICKER_REQUESTS.channel, chat_id: -1009876543210,
        title: "Channel Uji Picker", username: "channelpicker", photo: [{ file_id: makeFileId(4), width: 640 }] } });
    assert.strictEqual(sentForms.length, 1, "chat_shared channel menghasilkan banner");
    const channelCaption = String(sentForms[0][1].get("rich_message"));
    assert.ok(channelCaption.includes("-1009876543210") && channelCaption.includes("DC - 4") &&
      channelCaption.includes("Channel") && channelCaption.includes("5678"), "rich channel ID/DC/tipe/member");
    // Fallback: rich media ditolak Telegram -> sendPhoto + caption.
    {
      const okFetch = global.fetch;
      global.fetch = async (url, opts = {}) => {
        if (String(url).endsWith("/sendRichMessage"))
          return { ok: false, status: 400, json: async () => ({ ok: false, description: "rich media ditolak uji" }) };
        return okFetch(url, opts);
      };
      sentForms.length = 0;
      await bot.deliverIdCard(880201, bannerPng,
        bot.idCardRichHtml(info, [["User ID", info.id]]), "<b>TELEGRAM CARD ID</b>", [[bot.copyBtn("Salin ID", info.id)]]);
      assert.strictEqual(sentForms.length, 1, "fallback sendPhoto terkirim");
      assert.ok(sentForms[0][0].endsWith("/sendPhoto"), "fallback hanya bila rich media gagal");
      assert.ok(String(sentForms[0][1].get("caption")).includes("TELEGRAM CARD ID"));
      global.fetch = okFetch;
    }
    // Batal menutup reply keyboard dan balik menu Cek ID.
    await bot.showIdPicker(880201, null, prem);
    calls.length = 0;
    await bot.handleMessage({ from: { id: 880201, first_name: "Premium", username: "premuji" },
      chat: { id: 880201 }, text: "Batal" });
    assert.ok(calls.some(([m, b]) => m === "sendMessage" && b.reply_markup?.remove_keyboard === true),
      "Batal menutup reply keyboard");
    assert.ok(JSON.stringify(calls).includes("Pilih User / Bot / Group / Channel"),
      "Batal balik menu Cek ID dengan tombol picker");
    for (const key of ["pilihanuser", "botpilihan"]) delete bot.db.knownUsers[key];
    for (const key of ["archivefikk", "dikenaluji", "cacheuji", "forwarduji", "asinguji", "premuji"])
      delete bot.db.knownUsers[key];
    global.fetch = realFetch3; bot.cfg.token = "";
    bot._setTgForTest(null);
    for (const id of [880001, 880002, 880101, 880102, 880103, 880104, 880105, 880106, 880107, 880201, 880202, 880302])
      delete bot.db.users[String(id)];
  }


  // Full Rich Message (v1.24.0): konverter teks lama -> judul/tabel/list,
  // escape input, dan audit jalur plain hanya untuk pengecualian Telegram.
  {
    const conv = bot.richFromPlainHtml("<b>Status Server</b>\nServer: normal\nUp time: 200ms\n- satu\n- dua");
    assert.ok(conv.includes("<h2>Status Server</h2>") && conv.includes("<table") &&
      conv.includes("<td>normal</td>") && conv.includes("<li>satu</li>") && conv.includes("<footer>"),
      "konverter rich: judul + tabel + list + footer");
    const escConv = bot.richFromPlainHtml("<b>Judul</b>\nNama: <script>alert(1)</script>");
    assert.ok(!escConv.includes("<script>"), "konverter rich wajib escape input");
    const quoteConv = bot.richFromPlainHtml("Akun kamu diblokir admin.");
    assert.ok(!quoteConv.includes("blockquote") && quoteConv.includes("<h2>"),
      "pesan tunggal jadi rich judul tanpa blockquote");
    const dash = bot.dashboardFrame(4, { id: 111, name: "Admin", role: "admin", usedToday: 0, totalUsed: 0, history: [] });
    assert.ok(!dash.rich.includes("blockquote") && !dash.text.includes("blockquote"), "dashboard /start tanpa quote");
    assert.ok(!bot.richFromPlainHtml("<b>X</b>\n<blockquote>isi</blockquote>").includes("blockquote"), "konverter buang blockquote");
    // Audit: sendMessage plain hanya di sendPlain (fallback), picker reply
    // keyboard, penutup keyboard, dan fallback update. Layar biasa rich.
    const plainSendLines = src.split("\n").filter((l) => l.includes('tg("sendMessage"'));
    assert.ok(plainSendLines.length <= 5,
      `sendMessage plain hanya pengecualian, ditemukan ${plainSendLines.length}`);
    assert.ok(src.includes("const send = (chatId, text, rows) => sendRich"),
      "send biasa wajib rich-first");
    assert.ok(src.includes("editRich(chatId, msgId, richFromPlainHtml(text)"),
      "edit biasa wajib rich-first");
    // Layar admin kelola pengguna + export memakai tabel rich.
    const calls = [];
    bot._setTgForTest(async (method, body) => {
      calls.push([method, body]);
      if (method === "answerCallbackQuery") return true;
      return { message_id: 991 };
    });
    const adminId = bot.cfg.adminIds[0];
    bot.db.users[String(adminId)] = bot.db.users[String(adminId)] ||
      { id: adminId, name: "Admin Uji", username: "adminuji", role: "admin", history: [], usedToday: 0, totalUsed: 0, lastSeen: Date.now() };
    await bot.handleCallback({ id: "cb-rich-1", from: { id: adminId, first_name: "Admin Uji" },
      message: { message_id: 55, chat: { id: adminId } }, data: "adm:users:0" });
    await bot.handleCallback({ id: "cb-rich-2", from: { id: adminId, first_name: "Admin Uji" },
      message: { message_id: 56, chat: { id: adminId } }, data: "adm:export" });
    const richEdits = calls.filter(([m, b]) => m === "editMessageText" && b.rich_message);
    assert.ok(richEdits.length >= 2, "kelola pengguna + export wajib edit rich");
    assert.ok(JSON.stringify(richEdits).includes("<table"), "layar admin wajib tabel rich");
    assert.ok(!calls.some(([m, b]) => m === "editMessageText" && b.text && !b.rich_message),
      "tidak ada edit plain untuk layar admin");
    bot._setTgForTest(null);
  }

  // --- i18n 4 bahasa + rename + hapus menu command ---
  {
    assert.deepStrictEqual(bot.LANGS, ["id", "en", "zh", "ar"]);
    assert.strictEqual(bot.t("en", "activateOwnEmail"), "Activate Own Email");
    assert.strictEqual(bot.t("zh", "activateOwnEmail"), "激活自己的邮箱");
    assert.strictEqual(bot.t("ar", "activateOwnEmail"), "تفعيل بريدك الإلكتروني");
    const menuId = JSON.stringify(bot.userMenuRows({ id: 222, role: "user", lang: "id" }));
    assert.ok(menuId.includes("Aktivasi Email Sendiri") && !menuId.includes("Magic Link"), "rename di menu utama");
    assert.ok(menuId.includes('"callback_data":"lang"'), "tombol bahasa di menu utama");
    // Menu command dihapus SEMUA scope x bahasa (20 kombinasi).
    const cmdCombos = [];
    for (const type of ["default", "all_private_chats", "all_group_chats", "all_chat_administrators"])
      for (const language_code of ["", "id", "en", "zh", "ar"]) {
        const body = { scope: { type } };
        if (language_code) body.language_code = language_code;
        cmdCombos.push(body);
      }
    assert.deepStrictEqual(bot.COMMAND_MENU_SCOPES, ["default", "all_private_chats", "all_group_chats", "all_chat_administrators"]);
    assert.deepStrictEqual(bot.COMMAND_MENU_LANGS, ["", "id", "en", "zh", "ar"]);
    const cmdCalls = [];
    const cmdRes = await bot.deleteCommandMenu(async (m, b) => { cmdCalls.push([m, b]); return true; });
    assert.deepStrictEqual(cmdCalls, cmdCombos.map((b) => ["deleteMyCommands", b]), "deleteMyCommands semua scope+bahasa");
    assert.deepStrictEqual(cmdRes, { total: 20, deleted: 20, fallback: 0, failed: 0 });
    const cmdCalls2 = [];
    const cmdRes2 = await bot.deleteCommandMenu(async (m, b) => { cmdCalls2.push([m, b]); if (m === "deleteMyCommands") throw new Error("x"); return true; });
    assert.deepStrictEqual(cmdCalls2, cmdCombos.flatMap((b) => [["deleteMyCommands", b], ["setMyCommands", { commands: [], ...b }]]),
      "fallback setMyCommands kosong semua scope+bahasa");
    assert.deepStrictEqual(cmdRes2, { total: 20, deleted: 0, fallback: 20, failed: 0 });
    // Label menu utama tersisa diterjemahkan en/zh/ar.
    const mainLabels = { "Channel Log": ["Log Channel", "日志频道", "قناة السجل"],
      "Menu Admin": ["Admin Menu", "管理员菜单", "قائمة المشرف"],
      "Monitoring Lengkap": ["Full Monitoring", "完整监控", "المراقبة الكاملة"],
      "Kembali": ["Back", "返回", "رجوع"] };
    for (const [idLabel, reps] of Object.entries(mainLabels))
      ["en", "zh", "ar"].forEach((l, i) =>
        assert.strictEqual(bot.translateText(l, idLabel), reps[i], `label ${idLabel} bahasa ${l}`));
    // Baris menu utama admin + channel log lewat kb() ikut bahasa user.
    const adminMenuEn = JSON.stringify(bot.langAls.run({ lang: "en" }, () =>
      bot.kb([...bot.userMenuRows({ id: bot.cfg.adminIds[0], role: "admin", lang: "en" }), [bot.urlBtn("Channel Log", "https://t.me/fikmotionlog")]])));
    assert.ok(adminMenuEn.includes("Admin Menu") && adminMenuEn.includes("Full Monitoring") && adminMenuEn.includes("Log Channel"),
      "menu utama admin en diterjemahkan");
    assert.ok(!adminMenuEn.includes("Menu Admin") && !adminMenuEn.includes("Monitoring Lengkap") && !adminMenuEn.includes("Channel Log"),
      "tidak ada label ID tersisa di menu utama en");
    // Ganti bahasa tiap lang: picker -> simpan -> menu utama bahasa itu.
    const langCalls = [];
    bot._setTgForTest(async (method, body) => { langCalls.push([method, body]); return { message_id: 4242 }; });
    const fLang = { id: 777777, first_name: "Lang Uji", username: "languji" };
    const expectBtn = { en: "Activate Own Email", zh: "激活自己的邮箱", ar: "تفعيل بريدك الإلكتروني", id: "Aktivasi Email Sendiri" };
    for (const l of ["en", "zh", "ar", "id"]) {
      langCalls.length = 0;
      await bot.dispatchUpdate({ callback_query: { id: "cbl-" + l, from: fLang,
        message: { chat: { id: fLang.id }, message_id: 4242 }, data: "lang:" + l } });
      assert.strictEqual(bot.db.users[String(fLang.id)].lang, l, "bahasa tersimpan " + l);
      const payload = JSON.stringify(langCalls);
      assert.ok(payload.includes(expectBtn[l]), "menu utama bahasa " + l + ": " + expectBtn[l]);
      assert.ok(!payload.includes("Magic Link"), "tanpa Magic Link bahasa " + l);
    }
    // Picker menampilkan 4 bahasa.
    langCalls.length = 0;
    await bot.dispatchUpdate({ callback_query: { id: "cbl-picker", from: fLang,
      message: { chat: { id: fLang.id }, message_id: 4242 }, data: "lang" } });
    const picker = JSON.stringify(langCalls);
    for (const name of ["Bahasa Indonesia", "English", "中文（简体）", "العربية"])
      assert.ok(picker.includes(name), "picker ada " + name);
    bot._setTgForTest(null);
  }

  // --- Broadcast upgrade: rich/biasa/forward + semua media + entities ---
  {
    const kinds = { photo: [{ file_id: "p1" }], video: { file_id: "v1" },
      document: { file_id: "d1" }, audio: { file_id: "a1" }, voice: { file_id: "vo1" },
      animation: { file_id: "an1" }, sticker: { file_id: "s1" }, video_note: { file_id: "vn1" } };
    for (const [kind, val] of Object.entries(kinds)) {
      const msg = { message_id: 1, chat: { id: 111 }, caption: "cap",
        caption_entities: [{ type: "custom_emoji", offset: 0, length: 2, custom_emoji_id: "777" }], [kind]: val };
      assert.strictEqual(bot.broadcastMediaKind(msg), kind, "media kind " + kind);
      assert.ok(bot.broadcastFileId(msg, kind), "file_id " + kind);
      for (const mode of ["plain", "forward", "rich"]) {
        const calls = [];
        await bot.broadcastSendOne(async (m, b) => { calls.push([m, b]); return { message_id: 1 }; },
          { mode, messages: [msg], greet: false }, { id: 222, name: "Uji", lang: "id" });
        assert.strictEqual(calls[0][0], mode === "forward" ? "forwardMessage" : "copyMessage",
          `broadcast ${mode} ${kind} via copy/forward`);
        assert.strictEqual(calls[0][1].from_chat_id, 111);
      }
    }
    // Teks entities premium: biasa = copyMessage utuh, rich = sendRichMessage.
    const textMsg = { message_id: 2, chat: { id: 111 }, text: "Halo premium",
      entities: [{ type: "custom_emoji", offset: 5, length: 7, custom_emoji_id: "888" },
        { type: "bold", offset: 0, length: 4 }, { type: "spoiler", offset: 5, length: 7 }],
      quote: { text: "kutipan" } };
    let calls = [];
    await bot.broadcastSendOne(async (m, b) => { calls.push([m, b]); return {}; },
      { mode: "plain", messages: [textMsg], greet: true }, { id: 222, name: "Uji", lang: "en" });
    assert.strictEqual(calls[0][0], "sendMessage", "sapaan bahasa user dulu");
    assert.ok(calls[0][1].text.startsWith("Hello"), "sapaan Inggris");
    assert.strictEqual(calls[1][0], "copyMessage", "entities utuh via copy");
    calls = [];
    await bot.broadcastSendOne(async (m, b) => { calls.push([m, b]); return {}; },
      { mode: "rich", messages: [textMsg], greet: false }, { id: 222, name: "Uji", lang: "id" });
    assert.strictEqual(calls[0][0], "sendRichMessage", "rich text broadcast");
    assert.ok(calls[0][1].rich_message.html.includes("Halo premium"), "rich isi teks");
    // Album + progress + 429 retry + hitung sukses/gagal.
    const album = [1, 2].map((i) => ({ message_id: i, chat: { id: 111 },
      media_group_id: "g1", photo: [{ file_id: "p" + i }] }));
    assert.strictEqual(bot.broadcastMediaKind(album[0]), "album");
    let attempts = 0, failedOnce = false; const progress = [];
    const res = await bot.runBroadcast(null, { mode: "plain", messages: album, greet: false }, {
      targets: [{ id: 1, name: "A" }, { id: 2, name: "B" }, { id: 3, name: "C", banned: true }],
      sleepFn: async () => {},
      apiFn: async (m, b) => { attempts++;
        if (b.chat_id === 2 && !failedOnce) { failedOnce = true;
          const e = new Error("429"); e.retry_after = 1; throw e; }
        return { message_id: 1 }; },
      onProgress: async (p) => progress.push(p),
    });
    assert.strictEqual(res.total, 2, "target non-banned");
    assert.strictEqual(res.ok, 2, "429 di-retry sampai sukses");
    assert.ok(progress.length >= 1 && progress[0].done === 2, "progress broadcast");
    // Menu pilihan tipe broadcast.
    const bcCalls = [];
    bot._setTgForTest(async (m, b) => { bcCalls.push([m, b]); return { message_id: 5151 }; });
    await bot.handleCallback({ id: "cbbc", from: { id: 111, first_name: "Admin" },
      message: { chat: { id: 111 }, message_id: 5151 }, data: "adm:broadcast" });
    const bcHtml = JSON.stringify(bcCalls);
    for (const label of ["Rich Message", "Biasa", "Forward"])
      assert.ok(bcHtml.includes(label), "pilihan broadcast " + label);
    bot._setTgForTest(null);
  }

  // --- v1.28 blokir total maintenance ---
  {
    const calls = [];
    bot._setTgForTest(async (m, b) => { calls.push([m, b]); return { message_id: 6100 }; });
    const savedMaint = bot.db.settings.maintenance;
    const savedSched = bot.db.settings.maintenanceSchedule;
    const savedMsg = bot.db.settings.maintenanceMsg;
    const now = Date.now();
    bot.db.settings.maintenance = false;
    bot.db.settings.maintenanceSchedule = { startAt: now - 1000, endAt: now + 3600000, msg: "Perbaikan total" };
    bot.db.settings.maintenanceMsg = "";
    const newFrom = { id: 990001, first_name: "Baru Maint", username: "barumaint" };
    delete bot.db.users["990001"]; delete bot.db.langPrefs["990001"];
    delete bot.db.maintenancePending["990001"];
    // /start user baru + referral: layar maintenance, akun TIDAK dibuat.
    calls.length = 0;
    await bot.handleText({ from: newFrom, chat: { id: 990001 }, text: "/start ref_111" });
    let html = JSON.stringify(calls);
    assert.ok(html.includes("Maintenance") && html.includes("Perbaikan total"), "start kena layar maintenance");
    assert.ok(html.includes("maint:retry") && html.includes("Coba Lagi"), "tombol Coba Lagi ada");
    assert.ok(html.includes("Selesai"), "label selesai terjadwal tampil");
    assert.strictEqual((html.match(/Perbaikan total/g) || []).length, 1, "pesan maintenance tidak duplikat quote+tabel");
    const maintView = bot.maintenanceScreen("id", now);
    assert.strictEqual((maintView.rich.match(/Perbaikan total/g) || []).length, 1, "rich maintenance pesan sekali");
    assert.strictEqual((maintView.text.match(/Perbaikan total/g) || []).length, 1, "fallback maintenance pesan sekali");
    assert.ok(!maintView.rich.includes("blockquote") && !maintView.text.includes("blockquote"), "maintenance tanpa quote");
    assert.ok(!bot.db.users["990001"], "akun user baru tidak dibuat saat maintenance");
    assert.strictEqual(bot.db.maintenancePending["990001"]?.payload, "ref_111", "referral ditahan");
    // Teks biasa + media + callback fitur semua diblokir.
    calls.length = 0;
    await bot.handleText({ from: newFrom, chat: { id: 990001 }, text: "halo" });
    assert.ok(JSON.stringify(calls).includes("Perbaikan total"), "teks biasa diblokir");
    calls.length = 0;
    await bot.handleMessage({ from: newFrom, chat: { id: 990001 }, photo: [{ file_id: "x" }] });
    assert.ok(JSON.stringify(calls).includes("Perbaikan total"), "media diblokir");
    calls.length = 0;
    await bot.handleCallback({ id: "cb-maint-gen", from: newFrom,
      message: { chat: { id: 990001 }, message_id: 6100 }, data: "gen" });
    html = JSON.stringify(calls);
    assert.ok(html.includes("Perbaikan total") && !html.includes("Pilih provider"), "callback generate diblokir");
    assert.ok(!bot.db.users["990001"], "callback tidak membuat akun");
    // Bahasa boleh diganti saat maintenance, layar ikut bahasa baru.
    calls.length = 0;
    await bot.handleCallback({ id: "cb-maint-lang", from: newFrom,
      message: { chat: { id: 990001 }, message_id: 6100 }, data: "lang:en" });
    html = JSON.stringify(calls);
    assert.ok(html.includes("Try Again") && html.includes("All features are held"), "layar maintenance Inggris");
    assert.strictEqual(bot.db.langPrefs["990001"], "en", "bahasa tersimpan tanpa akun");
    assert.ok(!bot.db.users["990001"], "ganti bahasa tidak membuat akun");
    for (const [lang, needle] of [["zh", "重试"], ["ar", "حاول مرة أخرى"], ["id", "Coba Lagi"]]) {
      const view = bot.maintenanceScreen(lang, now);
      assert.ok(view.text.includes(needle) || JSON.stringify(view.rows).includes(needle), "layar maintenance " + lang);
      assert.ok(view.text.includes("Selesai") || view.text.includes("Ends") || view.text.includes("结束") || view.text.includes("ينتهي"), "waktu selesai " + lang);
    }
    // Admin bypass penuh saat maintenance: config string "111",
    // update from.id number, /start + /menu + callback admin lolos.
    assert.strictEqual(bot.isAdmin(111), true, "config admin string, update number");
    assert.strictEqual(bot.maintenanceGateActive({ id: 111 }), false, "gate admin mati");
    calls.length = 0;
    await bot.handleText({ from: { id: 111, first_name: "Admin" }, chat: { id: 111 }, text: "/start" });
    assert.ok(!JSON.stringify(calls).includes("Perbaikan total"), "admin /start bypass maintenance");
    calls.length = 0;
    await bot.handleText({ from: { id: 111, first_name: "Admin" }, chat: { id: 111 }, text: "/start" });
    assert.ok(!JSON.stringify(calls).includes("Perbaikan total"), "admin bypass maintenance");
    calls.length = 0;
    await bot.handleCallback({ id: "cb-maint-admin", from: { id: 111, first_name: "Admin" },
      message: { chat: { id: 111 }, message_id: 6101 }, data: "adm" });
    assert.ok(!JSON.stringify(calls).includes("Perbaikan total"), "callback admin bypass maintenance");
    // Coba Lagi saat masih aktif: tetap layar maintenance.
    calls.length = 0;
    await bot.handleCallback({ id: "cb-maint-retry1", from: newFrom,
      message: { chat: { id: 990001 }, message_id: 6100 }, data: "maint:retry" });
    assert.ok(JSON.stringify(calls).includes("Perbaikan total"), "retry saat aktif tetap maintenance");
    assert.ok(!bot.db.users["990001"], "retry saat aktif tidak membuat akun");
    // Maintenance mati -> Coba Lagi masuk dashboard, akun dibuat, referral jalan.
    bot.db.settings.maintenanceSchedule = null;
    const refBefore = bot.db.users["111"]?.refCount || 0;
    calls.length = 0;
    await bot.handleCallback({ id: "cb-maint-retry2", from: newFrom,
      message: { chat: { id: 990001 }, message_id: 6100 }, data: "maint:retry" });
    assert.ok(bot.db.users["990001"], "akun dibuat setelah maintenance mati");
    assert.strictEqual(bot.db.users["990001"].lang, "en", "bahasa pilihan maintenance terbawa");
    assert.ok(!bot.db.maintenancePending["990001"], "payload tertahan dibersihkan");
    assert.ok((bot.db.users["111"]?.refCount || 0) >= refBefore, "referral tertahan diproses");
    bot.db.settings.maintenance = savedMaint;
    bot.db.settings.maintenanceSchedule = savedSched;
    bot.db.settings.maintenanceMsg = savedMsg;
    bot._setTgForTest(null);
  }


  // --- v1.28.2: layout bahasa panjang, log Indo, teks random diam,
  // banner di semua jalur menu utama ---
  {
    // Layout persis: Generate|Aktivasi / Bahasa panjang / Fitur / Channel Log / admin.
    bot.cfg.logChannelUrl = "https://t.me/fikmotionlog";
    assert.deepStrictEqual(bot.userMenuRows({ id: 222, role: "user", lang: "zh" }).map((r) => r.map((b) => b.callback_data || b.url)),
      [["gen", "act"], ["features", "games"], ["lang", "guide"], ["https://t.me/fikmotionlog"]], "kategori dua kolom, callback lama utuh");
    assert.deepStrictEqual(bot.userMenuRows({ id: 111, role: "admin", lang: "id" }).map((r) => r.length),
      [2, 2, 2, 1, 1, 1], "admin: kategori dua kolom, channel log, Menu Admin + Monitoring full-width");
    bot.cfg.logChannelUrl = "";

    const vCalls = [];
    bot._setTgForTest(async (method, body) => { vCalls.push([method, body]); return { message_id: 9100 }; });
    const savedMaint2 = bot.db.settings.maintenance;
    const savedSched2 = bot.db.settings.maintenanceSchedule;
    bot.db.settings.maintenance = false; bot.db.settings.maintenanceSchedule = null;
    const savedForceJoin = bot.cfg.forceJoin; bot.cfg.forceJoin = [];

    // Log channel selalu Indo walau konteks user zh: isi + tombol.
    bot.cfg.logChannelId = "-100999888";
    const uZh = { id: 990101, name: "Zh Uji", role: "user", lang: "zh" };
    vCalls.length = 0;
    await bot.langAls.run({ lang: "zh" }, () =>
      bot.sendLogChannelRich(bot.userEventLog("Generate Berhasil", uZh, [["Provider", "akunlama"], ["Berhasil", "1 dari 1"]])));
    let logPayload = JSON.stringify(vCalls);
    assert.ok(logPayload.includes("Generate Berhasil") && logPayload.includes("Pengguna:"), "log channel isi Indo saat user zh");
    assert.ok(logPayload.includes("Generate Sekarang"), "tombol log channel Indo saat user zh");
    assert.ok(!logPayload.includes(bot.translateText("zh", "Generate Sekarang")), "tombol log tidak jadi zh");
    // Notifikasi admin juga Indo walau konteks zh.
    vCalls.length = 0;
    await bot.langAls.run({ lang: "zh" }, () =>
      bot.notifyAdminsRich(bot.userEventLog("Generate Gagal", uZh, [["Error", "Server gangguan"]]), "<b>Generate gagal</b>"));
    logPayload = JSON.stringify(vCalls);
    assert.ok(logPayload.includes("Generate Gagal") && logPayload.includes("Pengguna:"), "notifikasi admin Indo saat user zh");

    // Teks random "p" + command tidak dikenal: diam total, akun tidak dibuat.
    delete bot.db.users["990102"];
    vCalls.length = 0;
    await bot.handleText({ from: { id: 990102, first_name: "Random" }, chat: { id: 990102 }, text: "p" });
    assert.strictEqual(vCalls.length, 0, "teks random p tidak dibalas menu");
    assert.ok(!bot.db.users["990102"], "teks random tidak membuat akun");
    await bot.handleText({ from: { id: 990102, first_name: "Random" }, chat: { id: 990102 }, text: "/ngasal" });
    assert.strictEqual(vCalls.length, 0, "command tidak dikenal diabaikan");
    await bot.handleMessage({ from: { id: 990102, first_name: "Random" }, chat: { id: 990102 }, photo: [{ file_id: "x" }] });
    assert.strictEqual(vCalls.length, 0, "media random tanpa pending diabaikan");
    // User lama teks random juga diam (tidak makan CPU render menu).
    vCalls.length = 0;
    await bot.handleText({ from: { id: 111, first_name: "Admin" }, chat: { id: 111 }, text: "p" });
    assert.strictEqual(vCalls.length, 0, "admin teks random juga diam");

    // /menu dihapus diam total; /start + command lain tetap jalan.
    const fBanner = { id: 990103, first_name: "Banner Uji", username: "banneruji" };
    vCalls.length = 0;
    await bot.handleText({ from: fBanner, chat: { id: fBanner.id }, text: "/menu" });
    assert.strictEqual(vCalls.length, 0, "/menu diam total");
    for (const cmdText of ["/start", "/bantuan", "/admin"]) {
      vCalls.length = 0;
      await bot.handleText({ from: fBanner, chat: { id: fBanner.id }, text: cmdText });
      assert.ok(JSON.stringify(vCalls).includes("tg://photo?id=banner"), cmdText + " ada banner media binding");
    }
    for (const cmdText of ["/id", "/transfer", "/referral", "/leaderboard", "/klaim"]) {
      vCalls.length = 0;
      await bot.handleText({ from: fBanner, chat: { id: fBanner.id }, text: cmdText });
      assert.ok(vCalls.length > 0, cmdText + " tetap berfungsi");
    }
    vCalls.length = 0;
    await bot.handleCallback({ id: "cb-banner-menu", from: fBanner,
      message: { chat: { id: fBanner.id }, message_id: 9101 }, data: "menu" });
    assert.ok(JSON.stringify(vCalls).includes("tg://photo?id=banner"), "callback Menu Utama edit ada banner binding");
    assert.ok(vCalls.some(([m, b]) => m === "editMessageText" && b.rich_message.html.includes("tg://photo?id=banner") &&
      Array.isArray(b.rich_message.media) && b.rich_message.media[0].media.type === "photo"),
      "showMenu edit rich+banner media binding");
    // Layout tombol di payload /start: [2,2,2,1] tanpa channel log url.
    vCalls.length = 0;
    await bot.handleText({ from: fBanner, chat: { id: fBanner.id }, text: "/start" });
    const menuCall = vCalls.find(([m, b]) => m === "sendRichMessage" && b.rich_message?.html?.includes("<tg-button-row>"));
    assert.ok(!("reply_markup" in menuCall[1]), "payload /start tanpa inline keyboard bawah");
    assert.deepStrictEqual(richBtnRows(menuCall[1]).map((r) => r.length), [2, 2, 2, 1],
      "payload /start layout pill biru dua kolom di dalam rich");

    bot.cfg.forceJoin = savedForceJoin;
    bot.db.settings.maintenance = savedMaint2;
    bot.db.settings.maintenanceSchedule = savedSched2;
    bot._setTgForTest(null);
  }


  // --- v1.29.0: mini game gratis, hadiah sekali, cooldown/cap, tanpa potongan ---
  {
    // Anchor siang WIB: +31 menit cooldown tidak menyeberang tengah
    // malam (cap harian memang reset sah bila menyeberang hari).
    const now = Math.floor((Date.now() + 7 * 3600e3) / 86400e3) * 86400e3 - 7 * 3600e3 + 12 * 3600e3; // 12.00 WIB hari ini
    const mkGameUser = (id, role = "user") => ({ id, name: "Game Uji " + id, username: "", role, banned: false,
      bonus: 0, usedToday: 3, quotaDate: "", totalUsed: 0, history: [], createdAt: now, lastSeen: now,
      refPoints: 0, refCount: 0, referredBy: null, refBonus: 0, refBonusDate: "",
      generateCount: 0, magicCount: 0, dailyClaimDate: "", dailyStreak: 0, dailyBonus: 0, dailyBonusDate: "",
      redeemBonus: 0, redeemBonusDate: "", gameBonus: 0, gameBonusDate: "", miniGame: null, miniGameSession: null, lang: "id" });
    const gu = mkGameUser(990201);
    bot.db.users[String(gu.id)] = gu;
    assert.strictEqual(bot.MINI_GAME_REWARD, 2, "hadiah mini game tepat +2");
    assert.strictEqual(bot.MINI_GAME_DAILY_WIN_CAP, 3, "cap hadiah 3x/hari");
    assert.strictEqual(bot.MINI_GAME_COOLDOWN_MS, 30 * 60 * 1000, "cooldown hadiah 30 menit");
    const featGame = bot.featureMenuRows(gu).flat();
    assert.ok(featGame.some((b) => b.text === "Mini Game Gratis" && b.callback_data === "games"),
      "Mini Game Gratis ada di Fitur");

    // Menang dadu: +2 tepat sekali, double-tap token sama tidak replay.
    let session = bot.startMiniGameSession(gu, "dice", now, () => 0); // roll 1
    let result = bot.resolveMiniGame(gu, session.token, "small", now);
    assert.strictEqual(result.outcome, "win"); assert.strictEqual(result.reward, 2);
    assert.strictEqual(gu.gameBonus, 2); assert.strictEqual(gu.usedToday, 3, "menang tidak mengubah usedToday");
    assert.strictEqual(bot.quotaOf(gu).daily, 12, "bonus game masuk quota hari ini");
    result = bot.resolveMiniGame(gu, session.token, "small", now);
    assert.strictEqual(result.ok, false, "token sekali pakai");
    assert.strictEqual(gu.gameBonus, 2, "double-tap tidak menggandakan hadiah");

    // Menang lagi saat cooldown: tetap menang, hadiah 0, limit tidak berkurang.
    session = bot.startMiniGameSession(gu, "mahjong", now + 1000, () => 0); // tile 0
    result = bot.resolveMiniGame(gu, session.token, "0", now + 1000);
    assert.strictEqual(result.outcome, "win"); assert.strictEqual(result.reward, 0);
    assert.strictEqual(result.rewardReason, "cooldown"); assert.strictEqual(gu.gameBonus, 2);
    assert.strictEqual(gu.usedToday, 3, "cooldown tidak memotong limit");

    // Kalah dan seri: tidak ada potongan apa pun.
    session = bot.startMiniGameSession(gu, "number", now + 2000, () => 0); // target 1
    result = bot.resolveMiniGame(gu, session.token, "10", now + 2000);
    assert.strictEqual(result.outcome, "lose"); assert.strictEqual(result.reward, 0);
    assert.strictEqual(gu.gameBonus, 2); assert.strictEqual(gu.usedToday, 3, "kalah tidak memotong limit");
    session = bot.startMiniGameSession(gu, "rps", now + 3000, () => 0); // bot batu
    result = bot.resolveMiniGame(gu, session.token, "batu", now + 3000);
    assert.strictEqual(result.outcome, "draw"); assert.strictEqual(gu.gameBonus, 2);
    assert.strictEqual(gu.usedToday, 3, "seri tidak memotong limit");

    // Setelah cooldown lewat hadiah jalan lagi; cap 3 menghentikan hadiah berikutnya.
    const afterCooldown = now + bot.MINI_GAME_COOLDOWN_MS + 1000;
    gu.miniGame.winsToday = 2; gu.miniGame.lastRewardAt = now;
    session = bot.startMiniGameSession(gu, "quiz", afterCooldown, () => 0); // 7+8, jawaban index 1
    result = bot.resolveMiniGame(gu, session.token, "1", afterCooldown);
    assert.strictEqual(result.outcome, "win"); assert.strictEqual(result.reward, 2);
    assert.strictEqual(gu.miniGame.winsToday, 3); assert.strictEqual(gu.gameBonus, 4);
    const afterSecondCooldown = afterCooldown + bot.MINI_GAME_COOLDOWN_MS + 1000;
    session = bot.startMiniGameSession(gu, "dice", afterSecondCooldown, () => 0.99); // roll 6
    result = bot.resolveMiniGame(gu, session.token, "big", afterSecondCooldown);
    assert.strictEqual(result.outcome, "win"); assert.strictEqual(result.reward, 0);
    assert.strictEqual(result.rewardReason, "cap"); assert.strictEqual(gu.gameBonus, 4);
    assert.strictEqual(bot.miniGameStatus(gu, afterSecondCooldown).remainingWins, 0);

    // Admin unlimited tetap bisa main/test; hadiah bucket tidak merusak unlimited.
    const adminGame = mkGameUser(990202, "admin");
    bot.db.users[String(adminGame.id)] = adminGame;
    session = bot.startMiniGameSession(adminGame, "dice", now, () => 0);
    result = bot.resolveMiniGame(adminGame, session.token, "small", now);
    assert.strictEqual(result.reward, 2);
    assert.strictEqual(bot.quotaOf(adminGame).unlimited, true, "admin tetap unlimited");

    // Navigasi callback: Fitur -> Mini Game -> Dadu -> hasil, edit satu pesan rich.
    const calls = [];
    const savedLogChannelId = bot.cfg.logChannelId;
    bot.cfg.logChannelId = ""; // log channel diuji di blok lain; di sini fokus navigasi satu pesan
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 990201 }; });
    const from = { id: 990203, first_name: "Navigasi Game" };
    const click = (data) => bot.handleCallback({ id: "cbg-" + data, from,
      message: { chat: { id: from.id }, message_id: 990201 }, data });
    await click("features");
    await new Promise((r) => setTimeout(r, 250)); // notifikasi user baru ke admin selesai
    calls.length = 0;
    await click("features");
    await click("games");
    await click("game:start:dice");
    const navUser = bot.db.users[String(from.id)];
    const token = navUser.miniGameSession.token;
    const roll = navUser.miniGameSession.roll;
    await click(`game:pick:${token}:${roll <= 3 ? "small" : "big"}`);
    await click(`game:pick:${token}:${roll <= 3 ? "small" : "big"}`); // double-tap callback lama
    const methods = calls.map(([m]) => m);
    assert.ok(!methods.includes("sendMessage") && !methods.includes("sendRichMessage"),
      "mini game navigasi edit satu pesan");
    assert.ok(methods.every((m) => m === "editMessageText" || m === "answerCallbackQuery"),
      "mini game hanya edit + answer");
    const html = JSON.stringify(calls);
    for (const label of ["Mini Game Gratis", "Dadu Kecil/Besar", "Mahjong Tile", "Tebak Angka",
      "Batu Gunting Kertas", "Kuis Kilat", "Kamu menang", "Main Lagi"])
      assert.ok(html.includes(label), `layar mini game wajib ada ${label}`);
    assert.ok(!html.includes("blockquote"), "mini game tanpa blockquote");
    assert.strictEqual(navUser.gameBonus, 2, "callback double-tap hadiah tetap sekali");
    bot._setTgForTest(null);
    bot.cfg.logChannelId = savedLogChannelId;
    delete bot.db.users["990201"]; delete bot.db.users["990202"]; delete bot.db.users["990203"];
  }

  // --- v1.28.3: banner media binding + cache file_id ---
  {
    const uB = { id: 990104, name: "Banner Binding", role: "user", lang: "id", bonus: 0,
      usedToday: 0, quotaDate: "2099-01-01", totalUsed: 0, history: [] };
    const savedFid = bot.db.settings.bannerFileId, savedFurl = bot.db.settings.bannerFileUrl;
    delete bot.db.settings.bannerFileId; delete bot.db.settings.bannerFileUrl;
    assert.strictEqual(bot.bannerMediaSource(), bot.DASHBOARD_BANNER_URL, "tanpa cache sumber banner = URL");
    // Kirim pertama: binding URL, hasil berisi photo file_id -> tercache.
    const calls1 = [];
    await bot.sendDashboard(990104, uB, { apiFn: async (m, b) => { calls1.push([m, b]);
      return { message_id: 1, rich_message: { blocks: [{ photo: [{ file_id: "FID_KECIL", width: 320 },
        { file_id: "FID_BESAR", width: 1280 }] }] } }; } });
    assert.strictEqual(calls1[0][1].rich_message.media[0].media.media, bot.DASHBOARD_BANNER_URL);
    assert.strictEqual(bot.db.settings.bannerFileId, "FID_BESAR", "file_id terbesar hasil kirim tercache");
    assert.strictEqual(bot.bannerMediaSource(), "FID_BESAR", "kirim berikutnya pakai file_id cache");
    // Cache basi ditolak: cache dibuang, retry binding URL, sukses.
    const calls2 = [];
    await bot.sendDashboard(990104, uB, { apiFn: async (m, b) => { calls2.push([m, b]);
      if (calls2.length === 1) throw new Error("Bad Request: wrong file identifier");
      return { message_id: 2 }; } });
    assert.strictEqual(calls2.length, 2, "cache basi retry sekali");
    assert.strictEqual(calls2[0][1].rich_message.media[0].media.media, "FID_BESAR");
    assert.strictEqual(calls2[1][1].rich_message.media[0].media.media, bot.DASHBOARD_BANNER_URL,
      "retry pakai URL banner");
    assert.ok(!bot.db.settings.bannerFileId, "cache basi dibuang");
    // URL banner berubah: cache lama tidak dipakai.
    bot.db.settings.bannerFileId = "FID_LAMA"; bot.db.settings.bannerFileUrl = "https://lain.example/x.jpg";
    assert.strictEqual(bot.bannerMediaSource(), bot.DASHBOARD_BANNER_URL, "cache URL beda diabaikan");
    delete bot.db.settings.bannerFileId; delete bot.db.settings.bannerFileUrl;
    // showMenu edit ditolak: hapus pesan lama + kirim dashboard banner baru,
    // tidak turun ke menu tanpa banner.
    const calls3 = [];
    bot._setTgForTest(async (m, b) => { calls3.push([m, b]);
      if (m === "editMessageText") throw new Error("Bad Request: media not allowed in edit");
      return { message_id: 3 }; });
    await bot.showMenu(990104, 777001, uB);
    assert.deepStrictEqual(calls3.map((c) => c[0]), ["editMessageText", "deleteMessage", "sendRichMessage"],
      "edit banner ditolak -> ganti pesan dashboard baru");
    assert.ok(calls3[2][1].rich_message.html.includes("tg://photo?id=banner") &&
      calls3[2][1].rich_message.media[0].id === "banner", "dashboard pengganti tetap ada banner binding");
    bot._setTgForTest(null);
    if (savedFid) bot.db.settings.bannerFileId = savedFid;
    if (savedFurl) bot.db.settings.bannerFileUrl = savedFurl;
  }

  // --- Render Preset AM dihapus (v1.30.1): panel tidak kuat render ---
  {
    assert.ok(!JSON.stringify(bot.featureMenuRows({ id: 222, role: "user" })).includes("Render Preset AM"),
      "menu Fitur tidak lagi memuat Render Preset AM");
    assert.strictEqual(bot.parseAmPreset, undefined, "parser preset render sudah dihapus");
    assert.strictEqual(bot.amFfmpegPath, undefined, "mesin render ffmpeg sudah dihapus");
    assert.ok(!src.includes('"am:menu"') && !src.includes('"/amgo"') && !src.includes("@ffmpeg-installer"),
      "callback/command/dependency render preset sudah dihapus");
    assert.ok(JSON.stringify(bot.featureMenuRows({ id: 222, role: "user" })).includes("Mini Game Gratis"),
      "mini games tetap ada setelah render preset dihapus");
    const uiRows = bot.userMenuRows({ id: 222, role: "user" });
    assert.ok(uiRows.slice(0, 3).flat().every((b) => b.style === "primary"),
      "tombol kategori menu utama biru primary gaya referensi");
    assert.ok(bot.featureMenuRows({ id: 222, role: "user" }).slice(0, 8).flat().every((b) => b.style === "primary"),
      "tombol kategori Fitur biru primary dua kolom");
    const uiDash = bot.dashboardRich({ id: 222, name: "Uji", username: "uji", role: "user", bonus: 0, usedToday: 0, totalUsed: 0, history: [] }, true);
    for (const label of ["Info / Data", "Akun", "Paket / Limit", "Total Fitur", "Panduan singkat", "<details", 'src="tg://photo?id=banner"'])
      assert.ok(uiDash.rich.includes(label), `UI rich referensi wajib ada ${label}`);
    assert.ok(!uiDash.rich.includes("<blockquote"), "UI rich tanpa quote");
    const pillHtml = bot.richButtonRows([
      [bot.btn("Generate", "gen", "primary"), bot.urlBtn("Channel Log", "https://t.me/fikmotionlog", "success")],
      [bot.copyBtn("Salin ID", "123")],
    ]);
    assert.ok(pillHtml.includes('<tg-button type="callback_data" style="primary" data="gen">Generate</tg-button>'), "pill callback");
    assert.ok(pillHtml.includes('<tg-button type="url" style="success" url="https://t.me/fikmotionlog">Channel Log</tg-button>'), "pill url");
    assert.ok(pillHtml.includes('<tg-button type="copy_text" style="success" text="123">Salin ID</tg-button>'), "pill copy_text");
    // Banner + pill di semua target Kembali: Fitur, Menu Utama, Cek ID,
    // dan cancel picker balik ke menu Cek ID.
    const backCalls = [];
    bot._setTgForTest(async (method, body) => { backCalls.push([method, body]); return { message_id: 4242 }; });
    const backUser = { id: 222, name: "Uji", username: "uji", role: "user", lang: "id",
      bonus: 0, usedToday: 0, totalUsed: 0, history: [] };
    const assertBannerPill = (label) => {
      const call = backCalls.filter(([m, b]) => b.rich_message).at(-1);
      assert.ok(call, `${label} rich`);
      assert.ok(call[1].rich_message.html.includes('src="tg://photo?id=banner"'), `${label} banner`);
      assert.ok(Array.isArray(call[1].rich_message.media), `${label} media binding banner`);
      assert.ok(call[1].rich_message.html.includes("<tg-button-row>"), `${label} pill di dalam rich`);
      assert.ok(!call[1].reply_markup?.inline_keyboard, `${label} tanpa inline keyboard persegi`);
    };
    await bot.showFeatures(222, 4242, backUser); assertBannerPill("Fitur");
    backCalls.length = 0;
    await bot.showMenu(222, 4242, backUser); assertBannerPill("Menu Utama");
    backCalls.length = 0;
    await bot.showIdMenu(222, 4242, backUser); assertBannerPill("Cek ID");
    backCalls.length = 0;
    await bot.cancelIdPicker(222, backUser); assertBannerPill("Cancel picker -> Cek ID");
    bot._setTgForTest(null);
  }

  // --- Panduan singkat + Download TikTok /tt (v1.33) ---
  {
    const dash = bot.dashboardRich({ id: 333, name: "Uji", username: "uji", role: "user",
      bonus: 0, usedToday: 0, totalUsed: 0, history: [] }, true);
    for (const label of ["Generate: bot membuat akun baru", "Aktivasi Email Sendiri: Premium diaktifkan ke email kamu sendiri",
      "Yang dikirim link, bukan kode", "Bedanya: Generate adalah akun baru dari bot", "/tt"])
      assert.ok(dash.rich.includes(label), `panduan singkat dashboard wajib: ${label}`);
    assert.ok(bot.GUIDE.includes("Download TikTok") && bot.GUIDE.includes("bukan kode"), "GUIDE memuat /tt + link bukan kode");
    assert.ok(bot.FAQ.includes("/tt"), "FAQ memuat /tt");
    assert.ok(JSON.stringify(bot.featureMenuRows({ id: 333, role: "user" })).includes("Download TikTok"),
      "menu Fitur memuat Download TikTok");
    // Validasi URL + anti-SSRF
    assert.strictEqual(bot.isTikTokUrl("https://vt.tiktok.com/ZStLNveoy/"), true);
    assert.strictEqual(bot.isTikTokUrl("https://www.tiktok.com/@a/video/123"), true);
    assert.strictEqual(bot.isTikTokUrl("https://tiktok.com.evil.example/x"), false);
    assert.strictEqual(bot.isTikTokUrl("https://evil.example/?u=tiktok.com"), false);
    assert.strictEqual(bot.extractTikTokUrl("/tt https://vt.tiktok.com/abc/."), "https://vt.tiktok.com/abc/");
    assert.strictEqual(bot.extractTikTokUrl("halo"), "");
    assert.strictEqual(bot.isPublicHttpsUrl("https://v16-webapp.tiktokcdn.com/x.mp4"), true);
    assert.strictEqual(bot.isPublicHttpsUrl("https://127.0.0.1/x.mp4"), false);
    assert.strictEqual(bot.isPublicHttpsUrl("https://192.168.1.1/x.mp4"), false);
    assert.strictEqual(bot.isPublicHttpsUrl("http://cdn.example/x.mp4"), false);
    // Mock resolver: metadata + tombol pilihan sebelum download + resolusi
    bot._setTtResolverForTest(async () => ({
      id: "123", title: "Video uji", author: "@uji", duration: 15,
      videos: [{ label: "720p", url: "https://cdn.example/v720.mp4", size: 5000000 },
        { label: "360p", url: "https://cdn.example/v360.mp4", size: 2000000 }],
      images: [], music: { title: "Lagu uji", url: "https://cdn.example/a.mp3" },
    }));
    const ttCalls = [];
    bot._setTgForTest(async (m, b) => { ttCalls.push([m, b]); return { message_id: 555 }; });
    const ttUser = { id: 333, name: "Uji", username: "uji", role: "user", lang: "id",
      bonus: 0, usedToday: 0, totalUsed: 0, history: [] };
    await bot.startTtDownload(333, null, ttUser, "https://vt.tiktok.com/abc/");
    const choice = ttCalls.filter(([m, b]) => b.rich_message).at(-1);
    assert.ok(choice, "layar pilihan rich");
    assert.ok(!choice[1].rich_message.html.includes("id=banner"), "pilihan /tt TANPA banner");
    assert.ok(choice[1].rich_message.html.includes('src="tg://video?id=ttpreview"'), "preview video TikTok asli");
    assert.ok(JSON.stringify(choice[1].rich_message.media).includes("v720.mp4"), "media binding preview video asli");
    assert.ok(choice[1].rich_message.html.includes("<tg-button-row>"), "pilihan /tt pill di dalam rich");
    assert.ok(!choice[1].reply_markup?.inline_keyboard, "pilihan /tt tanpa inline keyboard persegi");
    for (const label of ["Video", "Audio", "720p, 360p"])
      assert.ok(choice[1].rich_message.html.includes(label), `pilihan /tt wajib ${label}`);
    const token = [...bot.ttSessions.keys()].at(-1);
    assert.ok(token, "sesi /tt tersimpan");
    const media = bot.ttSessions.get(token).media;
    const resRows = JSON.stringify(bot.ttResolutionRows(token, media));
    assert.ok(resRows.includes("720p") && resRows.includes("360p") && resRows.includes(`tt:vr:${token}:0`),
      "tombol resolusi 720p/360p");
    // Foto + Foto+Audio untuk postingan foto
    const photoMedia = bot.ttNormalize({ title: "Foto uji",
      images: ["https://cdn.example/1.jpg", "https://cdn.example/2.jpg"],
      music: { title: "Lagu", url: "https://cdn.example/a.mp3" },
      slideshow: { label: "Slideshow", url: "https://cdn.example/s.mp4", size: 3000000 } });
    const photoRows = JSON.stringify(bot.ttChoiceRows("tokuji", photoMedia));
    for (const label of ["Foto (2)", "Foto+Audio", "Audio", "Video Slideshow"])
      assert.ok(photoRows.includes(label), `pilihan foto wajib ${label}`);
    const pv = bot.ttPreview(photoMedia);
    assert.ok(pv.html.includes('tg://video?id=ttpreview') || pv.html.includes('tg://photo?id=ttpreview'), "preview foto/slideshow asli");
    assert.ok(pv.opts.noBanner, "preview /tt noBanner");
    bot._setTtResolverForTest(null);
    bot._setTgForTest(null);
  }


  // --- Dashboard visual v1.35 + progress/Stop Generate ---
  {
    const dashU = { id: 990001, name: "Visual Uji", username: "visualuji", role: "user",
      bonus: 0, usedToday: 4, totalUsed: 9, history: [{ email: "a@b.c" }, { email: "d@e.f" }], lang: "id" };
    bot._setServiceHealthForTest("normal");
    const dash = bot.dashboardRich(dashU, true);
    assert.ok(dash.rich.includes("<h2>⚡ FIKMOTION PREMIUM</h2><h3>Dashboard Akun</h3>"), "header tunggal dashboard");
    assert.ok(dash.rich.includes("<summary>Info / Data</summary>") && dash.rich.includes("<summary>Info akun</summary>"),
      "Info/Data + Info akun collapsible");
    assert.ok(!dash.rich.includes("<details open><summary>Info"), "section info default tertutup ringkas");
    assert.ok(dash.rich.includes("4 / 10 [████░░░░░░] 40%") && dash.rich.includes("2 akun"), "penggunaan + progress + riwayat");
    assert.ok(/🕒 \d{2}\.\d{2} WIB • \d{1,2} (Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agu|Sep|Okt|Nov|Des) \d{4}/.test(dash.rich),
      "timestamp dashboard format baru");
    assert.strictEqual(bot.dashboardTimestampLabel(Date.UTC(2026, 11, 31, 9, 38), "id"), "🕒 16.38 WIB • 31 Des 2026");
    assert.strictEqual(bot.dashboardTimestampLabel(Date.UTC(2026, 11, 31, 9, 38), "en"), "🕒 16.38 WIB • 31 Dec 2026");
    assert.strictEqual(bot.langButtonLabel({ lang: "id" }), "🇮🇩 Bahasa: ID");
    assert.strictEqual(bot.langButtonLabel({ lang: "en" }), "🇬🇧 Language: EN");
    assert.strictEqual(bot.langButtonLabel({ lang: "zh" }), "🇨🇳 语言: ZH");
    assert.strictEqual(bot.langButtonLabel({ lang: "ar" }), "🌐 اللغة: AR");
    const adminRows = bot.userMenuRows({ id: 111, role: "admin", lang: "id" });
    assert.deepStrictEqual(adminRows.slice(-2).map((r) => r.map((b) => b.text)),
      [["Menu Admin"], ["Monitoring Lengkap"]], "Monitoring Lengkap full-width baris sendiri");
    const unlimited = bot.dashboardFrame(4, { ...dashU, role: "admin", usedToday: 7 });
    assert.ok(unlimited.rich.includes("7 / ∞"), "penggunaan unlimited x/∞");
    bot._setServiceHealthForTest("gangguan");
    assert.strictEqual(bot.dashboardStatusBadge(), "🔴 Gangguan", "badge gangguan dinamis");
    bot._setServiceHealthForTest("normal");
    assert.strictEqual(bot.generateProgressBar(0, 5), "[░░░░░░░░░░] 0%");
    assert.strictEqual(bot.generateProgressBar(1, 5), "[██░░░░░░░░] 20%");
    assert.strictEqual(bot.generateProgressBar(5, 5), "[██████████] 100%");

    // Stop di tengah: akun sedang jalan tetap selesai+tersimpan+terhitung,
    // sisanya tidak pernah dikirim ke upstream.
    const calls = [];
    bot._setTgForTest(async (method, body) => { calls.push([method, body]); return { message_id: 9900 }; });
    bot.cfg.serviceKey = "KEY_UJI";
    const realFetchGen = global.fetch;
    let upstreamCalls = 0;
    global.fetch = async (url, opts) => {
      upstreamCalls++;
      const body = JSON.parse(opts.body);
      assert.strictEqual(body.total, 1, "generate per akun untuk progress/stop");
      await new Promise((r) => setTimeout(r, 40));
      return { status: 200, json: async () => ({ success: true, successCount: 1,
        batch: [{ email: `stop${upstreamCalls}@akunlama.com`, provider: "akunlama", premium: true }] }) };
    };
    const uStop = { id: 990002, name: "Stop Uji", username: "", role: "user", banned: false,
      bonus: 0, usedToday: 0, quotaDate: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10),
      totalUsed: 0, generateCount: 0, lastGenerateAt: 0, history: [], lang: "id" };
    bot.db.users[String(uStop.id)] = uStop;
    const genPromise = bot.doGenerate(uStop.id, 9900, uStop, "akunlama", 5);
    await new Promise((r) => setTimeout(r, 55)); // akun 1 selesai, akun 2 sedang jalan
    const state = bot.activeGenerations.get(uStop.id);
    assert.ok(state && state.done === 1 && state.success === 1, "progress 1 dari 5 sebelum stop");
    await bot.handleCallback({ id: "cb-genstop", from: { id: uStop.id, first_name: "Stop Uji" },
      message: { chat: { id: uStop.id }, message_id: 9900 }, data: `genstop:${state.token}` });
    await genPromise;
    assert.strictEqual(upstreamCalls, 2, "stop membatalkan akun berikutnya, yang jalan tetap selesai");
    assert.strictEqual(uStop.history.length, 2, "akun selesai tersimpan walau stop");
    assert.strictEqual(uStop.usedToday, 2, "limit hanya terpotong akun berhasil");
    assert.strictEqual(uStop.totalUsed, 2);
    assert.strictEqual(bot.activeGenerations.size, 0, "state generate dibersihkan");
    assert.strictEqual(bot.activeOps.size, 0, "lock generate dilepas setelah stop");
    const genHtml = calls.map(([, b]) => String(b.rich_message?.html || "")).join("\n");
    for (const label of ["[░░░░░░░░░░] 0%", "[██░░░░░░░░] 20%", "[████░░░░░░] 40%",
      "Stop / Batal", "genstop:", "Generate Dibatalkan", "Dibatalkan", "3 akun", "tg://photo?id=banner", "<tg-button-row>"])
      assert.ok(genHtml.includes(label), `progress/stop generate wajib ${label}`);
    assert.ok(!genHtml.includes("100%"), "stop tidak mengklaim progress 100%");

    // Tanpa stop: progress sampai 100% lalu hasil lengkap.
    upstreamCalls = 0; calls.length = 0;
    const uFull = { ...uStop, id: 990003, name: "Full Uji", usedToday: 0, totalUsed: 0,
      generateCount: 0, lastGenerateAt: 0, history: [] };
    bot.db.users[String(uFull.id)] = uFull;
    await bot.doGenerate(uFull.id, 9900, uFull, "akunlama", 5);
    assert.strictEqual(upstreamCalls, 5);
    assert.strictEqual(uFull.history.length, 5);
    assert.strictEqual(uFull.usedToday, 5);
    const fullHtml = calls.map(([, b]) => String(b.rich_message?.html || "")).join("\n");
    assert.ok(fullHtml.includes("[██████████] 100%") && fullHtml.includes("5 Akun Premium Aktif"),
      "progress generate penuh sampai 100%");
    global.fetch = realFetchGen; bot.cfg.serviceKey = "";
    bot._setTgForTest(null);
    delete bot.db.users[String(uStop.id)]; delete bot.db.users[String(uFull.id)];
  }


  // --- Mini App Admin v1.36: admin-only, initData HMAC, tema ---
  {
    const cryptoT = require("crypto");
    const mkInit = (user, token, authDate = Math.floor(Date.now()/1000)) => {
      const params = new URLSearchParams({ auth_date: String(authDate),
        query_id: "AAEtest", user: JSON.stringify(user) });
      const check = [...params.entries()].sort(([a],[b]) => a < b ? -1 : 1)
        .map(([k,v]) => `${k}=${v}`).join("\n");
      const secret = cryptoT.createHmac("sha256", "WebAppData").update(token).digest();
      params.set("hash", cryptoT.createHmac("sha256", secret).update(check).digest("hex"));
      return params.toString();
    };
    const oldToken = bot.cfg.token, oldUrl = bot.cfg.miniAppUrl, oldPort = bot.cfg.miniAppPort, oldHost = bot.cfg.miniAppHost;
    bot.cfg.token = "123456:test-token-miniapp";
    const adminId = bot.cfg.adminIds[0] || 111;
    const okInit = mkInit({ id: adminId, first_name: "Admin Uji" }, bot.cfg.token);
    assert.strictEqual(bot.validateInitData(okInit).id, adminId, "initData admin valid lolos HMAC");
    assert.ok(bot.miniAppAdmin(okInit), "admin diterima Mini App");
    const userInit = mkInit({ id: 987654321, first_name: "User Biasa" }, bot.cfg.token);
    assert.ok(bot.validateInitData(userInit), "initData user valid secara HMAC");
    assert.strictEqual(bot.miniAppAdmin(userInit), null, "user biasa ditolak walau URL bocor");
    assert.strictEqual(bot.validateInitData(okInit.replace("Admin", "Hacker")), null, "initData diubah ditolak");
    assert.strictEqual(bot.validateInitData(mkInit({ id: adminId }, "token-lain")), null, "token salah ditolak");
    assert.strictEqual(bot.validateInitData(mkInit({ id: adminId }, bot.cfg.token, 1000000000)), null, "initData kedaluwarsa ditolak");
    // Tombol: admin dapat web_app bila URL terisi, user tidak pernah.
    bot.cfg.miniAppUrl = "https://panel.example.com"; bot.cfg.miniAppMode = "direct";
    const admBtns = bot.userMenuRows({ id: adminId, role: "admin", lang: "id" }).flat();
    const maBtn = admBtns.find((b) => b.text === "Menu Admin");
    assert.ok(maBtn.web_app && maBtn.web_app.url === "https://panel.example.com", "Menu Admin admin = web_app Mini App");
    const monBtn = admBtns.find((b) => b.text === "Monitoring Lengkap");
    assert.ok(monBtn.web_app && monBtn.web_app.url === "https://panel.example.com?page=monitoring", "Monitoring admin = Mini App monitoring");
    assert.ok(bot.richButtonRows([[maBtn]]).includes('type="web_app"'), "pill rich web_app di dalam bubble");
    const usrBtns = bot.userMenuRows({ id: 987654321, role: "user", lang: "id" }).flat();
    assert.ok(!usrBtns.some((b) => b.text === "Menu Admin" || b.web_app), "user biasa tanpa tombol Menu Admin/Mini App");
    bot.cfg.miniAppUrl = ""; bot.cfg.miniAppMode = "";
    const fallbackBtn = bot.userMenuRows({ id: adminId, role: "admin", lang: "id" }).flat()
      .find((b) => b.text === "Menu Admin");
    assert.strictEqual(fallbackBtn.callback_data, "adm", "tanpa config Mini App tombol membuka layar setup, bukan menu lama");
    // UI: sidebar lengkap + dark/light + clean reference.
    for (const label of ["Dashboard","Monitoring Lengkap","Pengguna","Permintaan Naik Role","Provider",
      "Maintenance","Satpam Join","Kode Redeem","Broadcast","Pengaturan","Log Aktivitas","Sistem","Aktivasi Email Sendiri","Top Generate","Top Aktivasi Email Sendiri","Generate per provider","Aktivitas terakhir",
      "Pengaturan API & Token","Backup & Export","Cek Update GitHub / Restart","Simpan terenkripsi","Backup Sekarang","Update Sekarang","Restart Bot","encryptSecret","ECDH-P256-HKDF-SHA256-AES256GCM","data-theme=\"dark\"","fikmotion-admin-theme","themeSwitch","colorScheme","#eef3f8","border-radius:20px"])
      assert.ok(bot.MINIAPP_HTML.includes(label), `Mini App UI wajib ${label}`);
    assert.ok(!/neon|gradient/i.test(bot.MINIAPP_HTML), "Mini App clean tanpa neon/gradient alay");
    // Aksi API admin: provider toggle + data tidak memuat rahasia.
    const beforeProv = bot.db.settings.providers.akunlama;
    const outData = await bot.miniAppAction({ id: adminId, first_name: "Admin Uji" }, "provider-toggle", { provider: "akunlama" });
    assert.notStrictEqual(bot.db.settings.providers.akunlama, beforeProv, "provider toggle Mini App bekerja");
    await bot.miniAppAction({ id: adminId, first_name: "Admin Uji" }, "provider-toggle", { provider: "akunlama" });
    assert.ok(outData.stats && outData.users && outData.providers.length === 7, "data Mini App lengkap");
    assert.ok(!JSON.stringify(outData).includes(bot.cfg.token), "data Mini App tanpa token");
    // Monitoring v1.38: generate DAN aktivasi email sendiri terpisah.
    {
      const oldLogs = bot.db.logs;
      const now = Date.now();
      bot.db.logs = [
        { ts: now, userId: 1, name: "A", action: "generate", detail: "akunlama 3/3 berhasil", ok: true, provider: "akunlama", count: 3 },
        { ts: now, userId: 2, name: "B", action: "generate", detail: "gagal", ok: false, provider: "generator" },
        { ts: now, userId: 3, name: "C", action: "activate/send", detail: "coba@gmail.com", ok: true },
        { ts: now, userId: 3, name: "C", action: "activate/verify", detail: "coba@gmail.com", ok: true, count: 1 },
        { ts: now, userId: 4, name: "D", action: "activate/verify", detail: "lain@gmail.com", ok: false },
      ];
      const st = bot.stats();
      assert.strictEqual(st.generate.accounts, 3, "monitoring generate akun");
      assert.strictEqual(st.generate.requests, 2); assert.strictEqual(st.generate.failRequests, 1);
      assert.strictEqual(st.aktivasi.accounts, 1, "monitoring aktivasi akun");
      assert.strictEqual(st.aktivasi.sentOk, 1); assert.strictEqual(st.aktivasi.requests, 2);
      assert.strictEqual(st.aktivasi.failRequests, 1);
      assert.strictEqual(st.accounts, 4, "total Premium = generate + aktivasi");
      assert.strictEqual(st.accountsToday, 4);
      assert.ok(st.recentActivity.some((l) => l.label === "Aktivasi Email Sendiri"), "aktivitas terakhir memuat aktivasi");
      assert.ok(st.recentFail.some((l) => l.label === "Aktivasi Email Sendiri"), "kegagalan memuat aktivasi");
      const snap = bot.miniAppData({ id: adminId, first_name: "Admin Uji" });
      assert.strictEqual(snap.stats.generate.accounts, 3, "snapshot generate terpisah");
      assert.strictEqual(snap.stats.aktivasi.accounts, 1, "snapshot aktivasi terpisah");
      assert.ok(!JSON.stringify(snap).includes("coba@gmail.com"), "snapshot email aktivasi tersamar");
      bot.db.logs = oldLogs;
    }

    // --- Sistem Mini App v1.40: API/token terenkripsi, backup, update/restart ---
    {
      assert.ok(!bot.MINIAPP_HTML.includes("Tetap di bot") &&
        !bot.MINIAPP_HTML.includes("Menu Admin di bot"), "tidak ada lagi pintu menu admin lama di Mini App");
      const savedApi = JSON.parse(JSON.stringify(bot.db.settings.apiSettings || {}));
      const savedCrypto = bot.db.settings.miniAppCrypto;
      const savedNonces = bot.db.miniappSecretNonces;
      const savedBackup = JSON.parse(JSON.stringify(bot.db.settings.backup || {}));
      const encryptForBot = (field, value, forAdmin = adminId) => {
        const info = bot.miniAppData({ id: adminId }).system.secretCrypto;
        const botPub = cryptoT.createPublicKey({ key: Buffer.from(info.publicKey, "base64"), format: "der", type: "spki" });
        const eph = cryptoT.generateKeyPairSync("ec", { namedCurve: "P-256" });
        const epkDer = eph.publicKey.export({ format: "der", type: "spki" });
        const shared = cryptoT.diffieHellman({ privateKey: eph.privateKey, publicKey: botPub });
        const key = Buffer.from(cryptoT.hkdfSync("sha256", shared, epkDer,
          Buffer.from("fikmotion-miniapp-secret-v1"), 32));
        const ts = Date.now(), iv = cryptoT.randomBytes(12);
        const cipher = cryptoT.createCipheriv("aes-256-gcm", key, iv);
        cipher.setAAD(Buffer.from(JSON.stringify([field, String(forAdmin), ts])));
        const ct = Buffer.concat([cipher.update(JSON.stringify(
          { field, value, ts, nonce: cryptoT.randomBytes(16).toString("hex") }), "utf8"),
          cipher.final(), cipher.getAuthTag()]);
        return { v: 1, alg: bot.MINIAPP_SECRET_ALG, field,
          epk: epkDer.toString("base64"), iv: iv.toString("base64"), ct: ct.toString("base64"), ts };
      };
      try {
        const secretValue = "kunci-uji-miniapp-123456";
        const envelope = encryptForBot("serviceKey", secretValue);
        assert.ok(!JSON.stringify(envelope).includes(secretValue), "envelope antrean tanpa plaintext rahasia");
        const setRes = await bot.miniAppAction({ id: adminId }, "api-secret-set", { field: "serviceKey", envelope });
        assert.strictEqual(bot.apiSettings().serviceKey, secretValue, "bot mendekripsi dan menyimpan rahasia");
        assert.strictEqual(setRes.actionResult.hint, "****3456", "hasil hanya hint rahasia");
        assert.ok(!JSON.stringify(setRes).includes(secretValue), "snapshot/hasil Mini App tanpa plaintext rahasia");
        assert.strictEqual(setRes.system.apiSettings.fields.find((f) => f.field === "serviceKey").hint, "****3456",
          "snapshot API hanya hint");
        assert.ok(setRes.system.secretCrypto.publicKey && setRes.system.secretCrypto.fingerprint,
          "snapshot membawa kunci publik + fingerprint");
        assert.ok(!JSON.stringify(setRes).includes(bot.db.settings.miniAppCrypto.privateKey),
          "snapshot tanpa kunci privat bot");
        await assert.rejects(() => bot.miniAppAction({ id: adminId }, "api-secret-set",
          { field: "serviceKey", envelope }), /sudah pernah dipakai|gagal didekripsi/, "envelope replay ditolak");
        const wrongAdminEnv = encryptForBot("githubToken", "token-uji-123456", 987654321);
        await assert.rejects(() => bot.miniAppAction({ id: adminId }, "api-secret-set",
          { field: "githubToken", envelope: wrongAdminEnv }), /gagal didekripsi/, "envelope admin lain ditolak AAD");
        const modeRes = await bot.miniAppAction({ id: adminId }, "api-mode", { mode: "direct" });
        assert.strictEqual(modeRes.actionResult.mode, "direct", "ganti mode API dari Mini App");
        const delRes = await bot.miniAppAction({ id: adminId }, "api-secret-del", { field: "serviceKey" });
        assert.strictEqual(delRes.actionResult.had, true, "hapus override rahasia dari Mini App");
        assert.strictEqual(bot.apiSettings().serviceKey, "", "override rahasia terhapus");
        const testRes = await bot.miniAppAction({ id: adminId }, "api-test", {});
        assert.strictEqual(testRes.actionResult.ok, false, "tes koneksi tanpa kunci lapor jujur");

        // Backup Mini App: buat zip temp lalu kirim dokumen ke admin.
        const osT = require("os"), pathT = require("path");
        const dir = fs.mkdtempSync(pathT.join(osT.tmpdir(), "fikmotion-miniapp-backup-"));
        const realFetch = global.fetch;
        const docCalls = [];
        try {
          for (const name of ["index.js", "test.js", "package.json", "config.js", "data.json", "README.md"])
            fs.writeFileSync(pathT.join(dir, name), "// uji " + name);
          bot._setBackupDirForTest(dir);
          global.fetch = async (url, opts) => {
            docCalls.push([String(url), opts]);
            return { json: async () => ({ ok: true, result: { message_id: 99 } }) };
          };
          const backupRes = await bot.miniAppAction({ id: adminId }, "backup-now", { confirm: true });
          assert.strictEqual(backupRes.actionResult.ok, true, "backup Mini App berhasil");
          assert.ok(docCalls[0][0].includes("/sendDocument"), "backup dikirim sebagai dokumen Telegram");
          assert.ok(bot.listBackups(dir).some((b) => b.name === backupRes.actionResult.file),
            "zip backup tersimpan lokal");
          const sendRes = await bot.miniAppAction({ id: adminId }, "backup-send",
            { name: backupRes.actionResult.file });
          assert.strictEqual(sendRes.actionResult.ok, true, "kirim backup tersimpan dari Mini App");
          assert.strictEqual(docCalls.length, 2, "dua dokumen backup terkirim ke admin");
          const toggleRes = await bot.miniAppAction({ id: adminId }, "backup-toggle", { on: false });
          assert.strictEqual(toggleRes.actionResult.enabled, false, "toggle auto backup Mini App");
        } finally {
          global.fetch = realFetch;
          bot.stopAutoBackupScheduler();
          bot._setBackupDirForTest(null);
          fs.rmSync(dir, { recursive: true, force: true });
        }

        // Update check tanpa repo = skipped jujur; restart wajib konfirmasi.
        const updRes = await bot.miniAppAction({ id: adminId }, "update-check", {});
        assert.strictEqual(updRes.actionResult.status, "skipped", "cek update Mini App tanpa repo");
        await assert.rejects(() => bot.miniAppAction({ id: adminId }, "restart", {}),
          /Konfirmasi restart/, "restart tanpa konfirmasi ditolak");
        await assert.rejects(() => bot.miniAppAction({ id: adminId }, "update-apply", {}),
          /Konfirmasi update/, "update tanpa konfirmasi ditolak");
        let restartReason = "";
        bot._setRestartForTest(async () => { restartReason = "uji"; });
        const restartRes = await bot.miniAppAction({ id: adminId }, "restart", { confirm: true });
        assert.strictEqual(restartRes.actionResult.restarting, true, "restart Mini App terjadwal");
        await new Promise((r) => setTimeout(r, 20));
        assert.strictEqual(restartReason, "uji", "restart Mini App menjalankan restartSelf");
        bot._setRestartForTest(null);
      } finally {
        bot.db.settings.apiSettings = savedApi;
        if (savedCrypto === undefined) delete bot.db.settings.miniAppCrypto;
        else bot.db.settings.miniAppCrypto = savedCrypto;
        bot.db.miniappSecretNonces = savedNonces;
        bot.db.settings.backup = savedBackup;
        bot.stopAutoBackupScheduler();
      }
    }

    await assert.rejects(() => bot.miniAppAction({ id: adminId }, "aksi-aneh", {}), /tidak dikenal/);
    // Siap VPS satu proses/satu data: config status + bind lokal saja.
    bot.cfg.miniAppUrl = "https://admin.example.com"; bot.cfg.miniAppPort = 3000; bot.cfg.miniAppHost = "127.0.0.1";
    assert.deepStrictEqual(
      (({ urlOk, portOk, ready, host, port }) => ({ urlOk, portOk, ready, host, port }))(bot.miniAppConfigStatus()),
      { urlOk: true, portOk: true, ready: true, host: "127.0.0.1", port: 3000 },
      "status config Mini App VPS siap");
    bot.cfg.miniAppPort = 70000;
    assert.strictEqual(bot.miniAppConfigStatus().ready, false, "port Mini App tidak valid tidak siap");
    assert.strictEqual(bot.startMiniAppServer(70000), null, "server Mini App menolak port tidak valid");
    // Server HTTP: UI + health + API menolak tanpa initData admin.
    const srv = bot.startMiniAppServer(0, "127.0.0.1");
    await new Promise((r) => srv.once("listening", r));
    const port = srv.address().port;
    const home = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.ok(home.includes("FIKMOTION ADMIN"), "server Mini App menyajikan UI");
    const denied = await fetch(`http://127.0.0.1:${port}/api/admin`, { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: userInit, action: "dashboard" }) });
    assert.strictEqual(denied.status, 403, "API Mini App menolak user biasa");
    const allowed = await fetch(`http://127.0.0.1:${port}/api/admin`, { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData: okInit, action: "dashboard" }) });
    assert.strictEqual(allowed.status, 200, "API Mini App menerima admin");
    assert.strictEqual(srv.address().address, "127.0.0.1", "Mini App bind lokal untuk reverse proxy VPS");
    await new Promise((r) => srv.close(r));
    // Mode queue Vercel (testing sebelum VPS) + direct mematikan antrean.
    const oldMode = bot.cfg.miniAppMode, oldQUrl = bot.cfg.miniAppQueueUrl, oldQSecret = bot.cfg.miniAppQueueSecret;
    bot.cfg.miniAppMode = "queue"; bot.cfg.miniAppUrl = "";
    bot.cfg.miniAppQueueUrl = "https://fikmotion-admin-miniapp-ebon.vercel.app";
    bot.cfg.miniAppQueueSecret = "rahasia-antrean-uji";
    assert.strictEqual(bot.miniAppMode(), "queue", "mode queue eksplisit");
    assert.strictEqual(bot.effectiveMiniAppUrl(), "https://fikmotion-admin-miniapp-ebon.vercel.app", "queue default URL Vercel");
    assert.ok(bot.miniAppConfigured(), "queue terkonfigurasi dengan secret");
    assert.strictEqual(bot.MINIAPP_QUEUE_INTERVAL_MS, 2000, "polling antrean 2 detik");
    const qBtn = bot.userMenuRows({ id: adminId, role: "admin", lang: "id" }).flat().find((b) => b.text === "Menu Admin");
    assert.strictEqual(qBtn.web_app.url, "https://fikmotion-admin-miniapp-ebon.vercel.app", "tombol admin queue ke Vercel");
    // Perintah antrean: admin jalan, duplikat idempotent, non-admin ditolak.
    const provBeforeQ = bot.db.settings.providers.generator !== false;
    const qRes = await bot.processQueueCommands([
      { id: "cmd-uji-1", adminId, action: "provider-toggle", payload: { provider: "generator" } },
      { id: "cmd-uji-1", adminId, action: "provider-toggle", payload: { provider: "generator" } },
      { id: "cmd-uji-2", adminId: 987654321, action: "maintenance", payload: { on: true } },
      { id: "cmd-uji-3", adminId, action: "dashboard", payload: {}, expiresAt: Date.now() - 1000 },
    ]);
    assert.strictEqual(qRes[0].ok, true, "perintah antrean admin jalan");
    assert.notStrictEqual(bot.db.settings.providers.generator !== false, provBeforeQ, "provider berubah sekali saja");
    assert.strictEqual(qRes[1].ok, true, "duplikat perintah dari cache");
    assert.strictEqual(bot.db.settings.providers.generator !== false, !provBeforeQ, "duplikat tidak toggle dua kali");
    assert.strictEqual(qRes[2].ok, false, "perintah non-admin ditolak bot");
    assert.strictEqual(qRes[3].ok, false, "perintah kedaluwarsa ditolak");
    await bot.miniAppAction({ id: adminId }, "provider-toggle", { provider: "generator" });
    bot.db.miniappResults = (bot.db.miniappResults || []).filter((r) => !String(r.id).startsWith("cmd-uji-"));
    // Sync: kirim snapshot tersanitasi + secret header, terima perintah.
    let syncSeen = null;
    const fakeFetch = async (url, opts) => {
      syncSeen = { url, secret: opts.headers["x-queue-secret"], body: JSON.parse(opts.body) };
      return { ok: true, status: 200, json: async () => ({ ok: true, commands: [] }) };
    };
    await bot.miniAppQueueSync(fakeFetch, []);
    assert.strictEqual(syncSeen.url, "https://fikmotion-admin-miniapp-ebon.vercel.app/api/bot", "endpoint antrean bot");
    assert.strictEqual(syncSeen.secret, "rahasia-antrean-uji", "secret antrean di header");
    assert.ok(syncSeen.body.snapshot.stats && syncSeen.body.snapshot.users, "snapshot admin terkirim");
    assert.ok(!JSON.stringify(syncSeen.body).includes(bot.cfg.token), "snapshot tanpa token bot");
    bot.cfg.miniAppMode = "direct";
    assert.strictEqual(bot.miniAppMode(), "direct", "mode direct VPS mematikan antrean");
    assert.strictEqual(bot.startMiniAppQueue(), null, "queue tidak jalan di mode direct");
    bot.cfg.miniAppMode = oldMode; bot.cfg.miniAppQueueUrl = oldQUrl; bot.cfg.miniAppQueueSecret = oldQSecret;
    bot.cfg.token = oldToken; bot.cfg.miniAppUrl = oldUrl; bot.cfg.miniAppPort = oldPort; bot.cfg.miniAppHost = oldHost;
  }

  // --- v1.41 broadcast progress + redeem form + manual redeem ---
  {
    const adminId = bot.cfg.adminIds[0] || 111;
    // Form terstruktur: chip poin/limit, jumlah, kuota, kalender.
    const exp = Date.now() + 7 * 86400e3;
    const parsed = bot.parseRedeemStructured({ code: "uji141", rewardType: "points", amount: 20, quota: 50, expiresAt: exp });
    assert.strictEqual(parsed.code, "UJI141"); assert.strictEqual(parsed.amount, 20);
    assert.strictEqual(parsed.quota, 50); assert.strictEqual(parsed.expiresAt, exp);
    assert.ok(bot.parseRedeemStructured({ code: "UJI141B", rewardType: "limit", amount: 10, quota: 10, noExpiry: true }).expiresAt === 0);
    assert.strictEqual(bot.parseRedeemStructured({ code: "x", rewardType: "points", amount: 10, quota: 10 }), null, "kode pendek ditolak");
    assert.strictEqual(bot.parseRedeemStructured({ code: "UJI141C", rewardType: "points", amount: 0, quota: 10 }), null, "jumlah 0 ditolak");
    assert.strictEqual(bot.parseRedeemStructured({ code: "UJI141D", rewardType: "points", amount: 10, quota: 10, expiresAt: Date.now() - 1000 }), null, "tanggal lewat ditolak");
    for (const label of ["Progress broadcast","Terkirim ke","Berhasil","Gagal","Menunggu","data-chip",
      "JUMLAH PENERIMA (KUOTA)","Custom","Pilih tanggal","Tanpa batas",'type="date"',"redeemDate",
      "Memproses","Membuat kode redeem","Ringkasan","Tanpa banner","Copy Kode"])
      assert.ok(bot.MINIAPP_HTML.includes(label), "UI v1.41 wajib " + label);
    // Progress broadcast live di snapshot.
    const bcRes = await bot.runBroadcast(null,
      { mode: "plain", messages: [{ message_id: 9, chat: { id: 111 }, text: "halo" }], greet: false },
      { targets: [{ id: 1, name: "A" }, { id: 2, name: "B" }, { id: 3, name: "C" }],
        apiFn: async (m, b) => { if (b.chat_id === 3) throw new Error("blocked"); return { message_id: 1 }; } });
    assert.strictEqual(bcRes.ok, 2); assert.strictEqual(bcRes.fail, 1);
    const prog = bot.broadcastProgressPublic();
    assert.strictEqual(prog.total, 3); assert.strictEqual(prog.done, 3);
    assert.strictEqual(prog.ok, 2); assert.strictEqual(prog.fail, 1);
    assert.strictEqual(prog.pending, 0); assert.strictEqual(prog.percent, 100);
    assert.strictEqual(prog.status, "done");
    assert.strictEqual(bot.miniAppData({ id: adminId }).broadcast.percent, 100, "snapshot bawa progress broadcast");
    // Broadcast rich tanpa banner.
    const bcCalls = [];
    await bot.broadcastSendOne(async (m, b) => { bcCalls.push([m, b]); return {}; },
      { mode: "rich", messages: [{ message_id: 3, chat: { id: 111 }, text: "Pengumuman uji" }], greet: false },
      { id: 222, name: "Uji", lang: "id" });
    assert.ok(!JSON.stringify(bcCalls).includes("tg://photo?id=banner"), "broadcast rich tanpa banner");
    assert.ok(!bcCalls[0][1].rich_message.media, "broadcast tanpa media banner");
    // Pengumuman kode redeem: manual Copy Kode + Redeem, tanpa banner/auto.
    const ann = bot.redeemBroadcastMessage({ code: "UJI141", rewardType: "points", amount: 20, quota: 50, expiresAt: exp });
    const annRows = JSON.stringify(ann.rows);
    assert.ok(annRows.includes("Copy Kode") && annRows.includes("copy_text"), "tombol Copy Kode copy_text");
    assert.ok(annRows.includes('"text":"Redeem"') && annRows.includes('"callback_data":"redeem"'), "tombol Redeem buka input manual");
    assert.ok(!annRows.includes("redeem:use") && !annRows.includes("start=redeem_"), "tanpa auto-redeem/deeplink");
    assert.ok(ann.text.includes("Copy Kode") && ann.text.includes("tempel"), "teks manual tempel kode");
    const sentAnn = [];
    await bot.broadcastRedeemCode({ code: "UJI141", rewardType: "points", amount: 20, quota: 50, expiresAt: exp }, null,
      { targets: [{ id: 1, name: "A" }], sendRichFn: async (id, rich, text, rows, opts) => { sentAnn.push({ id, rich, rows, opts }); return {}; } });
    assert.strictEqual(sentAnn[0].opts.noBanner, true, "broadcast redeem tanpa banner");
    // Log channel rows manual juga.
    bot.setBotUsername("freeampremfikbot");
    const logRows = JSON.stringify(bot.redeemNowRows("UJI141"));
    assert.ok(logRows.includes("Copy Kode") && logRows.includes("copy_text"), "log channel Copy Kode");
    assert.ok(!logRows.includes("start=redeem_"), "log channel tanpa deeplink auto-redeem");
    // redeem-create terstruktur via Mini App + hasil sukses.
    bot.db.redeemCodes = (bot.db.redeemCodes || []).filter((c) => c.code !== "UJI141X");
    const created = await bot.miniAppAction({ id: adminId, first_name: "Admin Uji" }, "redeem-create",
      { code: "UJI141X", rewardType: "limit", amount: 15, quota: 30, noExpiry: true });
    assert.strictEqual(created.actionResult.type, "redeem-create");
    assert.strictEqual(created.actionResult.code, "UJI141X");
    assert.ok(bot.db.redeemCodes.some((c) => c.code === "UJI141X" && c.amount === 15 && c.quota === 30));
    bot.db.redeemCodes = bot.db.redeemCodes.filter((c) => c.code !== "UJI141X");
  }

  // Scan tampilan: baris source di luar config internal, sanitizer, host
  // Telegram, dan route internal tidak boleh memuat nama/istilah upstream.
  const displayLines = src.split("\n").filter((line) =>
    !line.includes("DSMOTION_API_KEY") && !line.includes("DSMOTION_BASE_URL") &&
    !line.includes("dsmotionApiKey") && !line.includes("cleanDisplay") &&
    !line.includes("/dsmotion/") && !line.includes(".replace(/") && !line.includes("api.telegram.org") &&
    !/\/api\/(limit|bulk|send|verif)/.test(line) &&
    !/(akunlama|inboxkitten|generator\.email|emailnator|tmailcloud|emailqu)\./.test(line) &&
    !line.includes("adm:api") && !line.includes("admin:api-") && !line.includes('"api-') && !line.includes("/api/admin") && !line.includes("MINIAPP_HTML") && !line.includes("miniApp") && !line.includes("Mini App") && !line.includes("miniapp") && !line.includes("FIKMOTION API") && !line.includes("Pengaturan API") &&
    !line.includes("FIKMOTION_API") && !/\/api\/v1\//.test(line) && !line.includes("/api/public/") &&
    !line.includes("inboxFetchUsing") && !line.includes("Referer") && !/github/i.test(line) &&
    !line.includes('require("telegram")') && !line.includes("Api.contacts") &&
    !line.includes("gram?.Api") && !line.includes("TgApi") && !line.includes("loadTelegramGramjs"));
  const displaySrc = displayLines.join("\n");
  assert.ok(!/dsmotion/i.test(displaySrc), "tampilan tidak boleh menyebut nama upstream");
  assert.ok(!/(?<![\w@.-])api(?![\w@])/i.test(displaySrc), "tampilan tidak boleh menyebut istilah teknis upstream");
  const startSrc = fs.readFileSync(__dirname + "/start.js", "utf8");
  assert.ok(startSrc.includes('stdio: "inherit"') && startSrc.includes("RESTART_EXIT_CODE = 75"),
    "supervisor wajib stdio inherit + exit 75");
  const pkg = JSON.parse(fs.readFileSync(__dirname + "/package.json", "utf8"));
  assert.strictEqual(pkg.main, "index.js", "panel MAIN_FILE tetap index.js");
  assert.strictEqual(pkg.scripts.start, "node index.js", "npm start panel wajib index.js (panel tidak punya start.js)");
  assert.strictEqual(pkg.scripts.supervisor, "node start.js", "supervisor laptop wajib start.js");
  // Tidak ada token bot asli (pola token Telegram) di source/config/README/test
  for (const f of ["index.js", "start.js", "config.js", "README.md", "test.js", "package.json"]) {
    const body = fs.readFileSync(__dirname + "/" + f, "utf8");
    assert.ok(!/\b\d{6,}:[A-Za-z0-9_-]{30,}\b/.test(body), `token asli terdeteksi di ${f}`);
  }
  assert.ok(!fs.existsSync(__dirname + "/.env") && !fs.existsSync(__dirname + "/.gitignore"), "tanpa env/gitignore");
  console.log("Semua test lolos.");
})().catch((e) => { console.error(e); process.exit(1); });
