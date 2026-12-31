"use strict";
/* FIKMOTION Telegram Bot — create & aktivasi Alight Motion Premium.
   Menu user dan admin terpisah total. Admin hanya dari ADMIN_IDS di
   config.js. Log/output memakai Telegram Rich Messages (sendRichMessage /
   editMessageText rich_message) dengan fallback otomatis ke HTML lama.
   Navigasi tombol mengedit satu pesan yang sama. Tombol rich tertanam
   di dalam pesan sebagai pill (tg-button-row/tg-button, Bot 10.3),
   berwarna primary / success / danger. Emoji hanya badge status,
   indikator bahasa, dan header dashboard sesuai desain v1.35. */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vm = require("vm");
const zlib = require("zlib");
const os = require("os");
const http = require("http");
const { spawn, spawnSync } = require("child_process");
const { AsyncLocalStorage } = require("async_hooks");
const BOT_VERSION = "1.41.0-broadcast-progress-redeem-form";

// ---------- config: config.js saja ----------
const fileCfg = require("./config.js");
const cleanSecret = (v) => {
  const s = String(v || "").trim();
  return s.startsWith("ISI_") ? "" : s;
};
// ADMIN_IDS di panel bisa terisi banyak bentuk: [123], ["123"],
// "123,456", "[123,456]", atau angka tunggal. Ambil semua rangkaian
// digit dari bentuk apa pun supaya admin tidak kehilangan bypass
// hanya karena format config, lalu dedupe sebagai Number.
const parseAdminIds = (raw) => {
  const text = Array.isArray(raw) ? raw.flat(Infinity).join(",") : String(raw ?? "");
  return [...new Set((text.match(/\d+/g) || []).map(Number).filter(Boolean))];
};
const cfg = {
  token: cleanSecret(fileCfg.BOT_TOKEN || fileCfg.token),
  adminIds: parseAdminIds(fileCfg.ADMIN_IDS),
  loadingEmojiId: String(fileCfg.LOADING_EMOJI_ID || "").trim(),
  // Channel log (opsional): isi ID channel (contoh -1001234567890) di
  // config.js panel dan jadikan bot admin channel. Kosong = log mati.
  logChannelId: String(fileCfg.LOG_CHANNEL_ID ?? "").trim(),
  // Link publik channel log untuk button Channel Log di menu utama dan
  // hasil generate. Kosong = button tidak tampil.
  logChannelUrl: String(fileCfg.LOG_CHANNEL_URL || "").trim(),
  // Opsional: username bot tanpa @. Kosong = diambil otomatis dari getMe
  // saat bot start. Dipakai button "Generate Sekarang" di log channel.
  botUsername: String(fileCfg.BOT_USERNAME || "").trim().replace(/^@/, ""),
  // Banner dashboard rich (opsional): URL gambar https. Kosong = banner
  // galaxy biru bawaan di web FIKMOTION.
  bannerUrl: String(fileCfg.BANNER_URL || "").trim(),
  // Satpam join default dari config: array {id,url,title}. Admin juga
  // bisa tambah/hapus dari menu admin (tersimpan di data.json).
  forceJoin: normalizeForceJoin(fileCfg.FORCE_JOIN),
  serviceKey: cleanSecret(fileCfg.DSMOTION_API_KEY || fileCfg.dsmotionApiKey),
  serviceBaseUrl: String(fileCfg.DSMOTION_BASE_URL || "https://am.dapjisync.my.id").replace(/\/$/, ""),
  webUrl: fileCfg.WEB_URL || fileCfg.webUrl || "https://fikmotion.my.id",
  githubRepo: String(fileCfg.GITHUB_REPO || "").trim(),
  githubBranch: String(fileCfg.GITHUB_BRANCH || "main").trim() || "main",
  githubToken: cleanSecret(fileCfg.GITHUB_TOKEN),
  fikKey: cleanSecret(fileCfg.FIKMOTION_API_KEY),
  fikBaseUrl: String(fileCfg.FIKMOTION_BASE_URL || fileCfg.WEB_URL || fileCfg.webUrl || "https://fikmotion.my.id").replace(/\/$/, ""),
  autoUpdate: fileCfg.AUTO_UPDATE !== false && String(fileCfg.AUTO_UPDATE).toLowerCase() !== "false",
  // Opsional: "" = otomatis (panel exit, npm run supervisor exit 75,
  // index.js langsung fallback terminal), "exit" = panel auto-restart,
  // "supervisor" = exit kode restart, "terminal"/"spawn" = fallback.
  restartMode: String(fileCfg.RESTART_MODE || "").trim().toLowerCase(),
  // Opsional Cek ID username user pribadi yang belum pernah interaksi:
  // isi sendiri di config panel + install paket telegram di panel.
  // Kosong = jalur opsional ini mati, bot tetap jalan normal dan
  // memakai cache user dikenal + forward pesan/kontak sebagai solusi.
  telegramApiId: Number(fileCfg.TELEGRAM_API_ID || 0) || 0,
  telegramApiHash: cleanSecret(fileCfg.TELEGRAM_API_HASH),
  telegramSession: cleanSecret(fileCfg.TELEGRAM_SESSION),
  // Mini App admin (opsional, arsitektur VPS satu proses/satu data):
  // proses bot yang sama menyajikan UI + layanan admin dari db/data.json
  // yang sama, tanpa antrean dan tanpa database kedua. MINIAPP_URL =
  // domain HTTPS publik hasil reverse proxy, contoh
  // https://admin.example.com. Kosong = layar setup Mini App singkat
  // (menu admin lama sudah dihapus v1.39). MINIAPP_PORT = port HTTP internal di VPS, contoh 3000.
  // MINIAPP_HOST bawaan 127.0.0.1 supaya hanya reverse proxy lokal yang
  // bisa menjangkau port itu; isi 0.0.0.0 hanya bila host/panel memang
  // mempublikasikan port dari luar container.
  miniAppUrl: String(fileCfg.MINIAPP_URL || "").trim().replace(/\/$/, ""),
  miniAppPort: Number(fileCfg.MINIAPP_PORT || process.env.PORT || 0) || 0,
  miniAppHost: String(fileCfg.MINIAPP_HOST || "127.0.0.1").trim() || "127.0.0.1",
  // Mode Mini App: "queue" = UI+antrean perintah di Vercel untuk
  // testing selagi bot di panel (delay admin 2-5 detik, bot user
  // tidak terpengaruh). "direct" = bot+VPS satu proses/satu data,
  // tanpa antrean. Kosong = otomatis: queue bila MINIAPP_QUEUE_SECRET
  // terisi, direct bila MINIAPP_PORT terisi.
  miniAppMode: String(fileCfg.MINIAPP_MODE || "").trim().toLowerCase(),
  miniAppQueueUrl: String(fileCfg.MINIAPP_QUEUE_URL || "https://fikmotion-admin-miniapp-ebon.vercel.app").trim().replace(/\/$/, ""),
  miniAppQueueSecret: cleanSecret(fileCfg.MINIAPP_QUEUE_SECRET),
};
// Normalisasi daftar satpam join: terima array objek {id,url,title}
// atau string "id | url | judul". ID boleh -1001234567890 atau @username.
function normalizeForceJoin(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    let id = "", url = "", title = "";
    if (typeof raw === "string") {
      const parts = raw.split("|").map((x) => x.trim());
      [id, url, title] = [parts[0] || "", parts[1] || "", parts.slice(2).join(" | ")];
    } else if (raw && typeof raw === "object") {
      id = String(raw.id ?? raw.chatId ?? raw.chat_id ?? "").trim();
      url = String(raw.url ?? raw.link ?? "").trim();
      title = String(raw.title ?? raw.name ?? "").trim();
    }
    if (!id || !/^https:\/\/t\.me\/[A-Za-z0-9_+\/-]+$/.test(url)) continue;
    if (!title) title = url.replace("https://t.me/", "@");
    if (!out.some((x) => String(x.id) === id)) out.push({ id, url, title });
  }
  return out;
}
const PROVIDERS = ["akunlama", "generator", "emailnator", "inboxkitten", "tmailcloud", "emailqu", "random"];
const ROLE_QUOTA = { owner: -1, admin: -1, partner: 1500, reseller: 500, user: 10 };
const ROLE_LABEL = { owner: "Owner", admin: "Admin", partner: "Partner", reseller: "Reseller", user: "User" };
const MAX_BULK = 5;

// ---------- i18n: Indonesia / English / 中文 / العربية ----------
// Bahasa pilihan user tersimpan di data.json (users[id].lang, default
// "id"). Konteks bahasa per-update memakai AsyncLocalStorage supaya
// user paralel tidak saling menimpa. Semua layar user diterjemahkan di
// lapisan kirim/edit/tombol lewat kamus frasa I18N_PHRASES (frasa
// Indonesia persis -> en/zh/ar, terpanjang dulu). Menu admin tetap
// Bahasa Indonesia: callback adm:* memaksa konteks "id".
const LANGS = ["id", "en", "zh", "ar"];
const LANG_NAMES = { id: "Bahasa Indonesia", en: "English", zh: "中文（简体）", ar: "العربية" };
const langAls = new AsyncLocalStorage();
const curLang = () => { const l = langAls.getStore()?.lang; return LANGS.includes(l) ? l : "id"; };
const I18N_CORE = {
  language: { id: "Bahasa", en: "Language", zh: "语言", ar: "اللغة" },
  chooseLanguage: { id: "Pilih Bahasa", en: "Choose Language", zh: "选择语言", ar: "اختر اللغة" },
  languageSaved: { id: "Bahasa disimpan.", en: "Language saved.", zh: "语言已保存。", ar: "تم حفظ اللغة." },
  activateOwnEmail: { id: "Aktivasi Email Sendiri", en: "Activate Own Email", zh: "激活自己的邮箱", ar: "تفعيل بريدك الإلكتروني" },
  maintenanceTitle: { id: "Maintenance", en: "Maintenance", zh: "维护中", ar: "الصيانة" },
  maintenanceDefault: { id: "Layanan sedang dirawat. Coba lagi nanti.", en: "The service is under maintenance. Please try again later.", zh: "服务正在维护，请稍后再试。", ar: "الخدمة قيد الصيانة. حاول مرة أخرى لاحقًا." },
  maintenanceBlocked: { id: "Semua fitur ditahan selama maintenance. Admin tetap bisa memakai bot.", en: "All features are held during maintenance. Admins can still use the bot.", zh: "维护期间所有功能暂停。管理员仍可使用机器人。", ar: "جميع الميزات متوقفة أثناء الصيانة. يمكن للمشرفين الاستمرار في استخدام الروبوت." },
  maintenanceEnds: { id: "Selesai", en: "Ends", zh: "结束时间", ar: "ينتهي" },
  tryAgain: { id: "Coba Lagi", en: "Try Again", zh: "重试", ar: "حاول مرة أخرى" },
};
const t = (lang, key) => (I18N_CORE[key] && (I18N_CORE[key][lang] || I18N_CORE[key].id)) || key;
const I18N_PHRASES = {
 "Generate dan aktivasi Alight Motion Premium. Gratis, langsung dari Telegram.": {
  "en": "Generate and activate Alight Motion Premium. Free, directly from Telegram.",
  "zh": "生成并激活 Alight Motion Premium。免费，直接在 Telegram 中完成。",
  "ar": "أنشئ وفعّل Alight Motion Premium. مجانًا، مباشرة من تيليغرام."
 },
 "Premium Dashboard": {
  "en": "Premium Dashboard",
  "zh": "Premium 面板",
  "ar": "لوحة Premium"
 },
 "Dashboard Akun": {
  "en": "Account Dashboard",
  "zh": "账户面板",
  "ar": "لوحة الحساب"
 },
 "Penggunaan": {
  "en": "Usage",
  "zh": "使用量",
  "ar": "الاستخدام"
 },
 "Normal": {
  "en": "Normal",
  "zh": "正常",
  "ar": "طبيعي"
 },
 "Gangguan": {
  "en": "Disruption",
  "zh": "故障",
  "ar": "اضطراب"
 },
 "Fitur Terbaru": {
  "en": "Latest Features",
  "zh": "最新功能",
  "ar": "أحدث الميزات"
 },
 "Generate akun Premium": {
  "en": "Generate Premium account",
  "zh": "生成 Premium 账户",
  "ar": "إنشاء حساب Premium"
 },
 "Aktivasi email sendiri": {
  "en": "Activate Own Email",
  "zh": "激活自己的邮箱",
  "ar": "تفعيل بريدك الإلكتروني"
 },
 "Inbox langsung di bot": {
  "en": "Inbox directly in the bot",
  "zh": "在机器人中直接查看收件箱",
  "ar": "صندوق الوارد مباشرة في الروبوت"
 },
 "Riwayat dan status Premium": {
  "en": "History and Premium status",
  "zh": "记录和 Premium 状态",
  "ar": "السجل وحالة Premium"
 },
 "Pilih menu di bawah.": {
  "en": "Choose a menu below.",
  "zh": "请在下方选择菜单。",
  "ar": "اختر قائمة بالأسفل."
 },
 "Fitur": {
  "en": "Features",
  "zh": "功能",
  "ar": "الميزات"
 },
 "Aktivasi Email Sendiri": {
  "en": "Activate Your Own Email",
  "zh": "激活你自己的邮箱",
  "ar": "تفعيل بريدك الإلكتروني"
 },
 "Coba Lagi": {
  "en": "Try Again",
  "zh": "重试",
  "ar": "حاول مرة أخرى"
 },
 "Selesai": {
  "en": "Ends",
  "zh": "结束时间",
  "ar": "ينتهي"
 },
 "Kembali": {
  "en": "Back",
  "zh": "返回",
  "ar": "رجوع"
 },
 "Channel Log": {
  "en": "Log Channel",
  "zh": "日志频道",
  "ar": "قناة السجل"
 },
 "Menu Admin": {
  "en": "Admin Menu",
  "zh": "管理员菜单",
  "ar": "قائمة المشرف"
 },
 "Monitoring Lengkap": {
  "en": "Full Monitoring",
  "zh": "完整监控",
  "ar": "المراقبة الكاملة"
 },
 "Menu Utama": {
  "en": "Main Menu",
  "zh": "主菜单",
  "ar": "القائمة الرئيسية"
 },
 "Batal": {
  "en": "Cancel",
  "zh": "取消",
  "ar": "إلغاء"
 },
 "Limit hari ini": {
  "en": "Today's limit",
  "zh": "今日额度",
  "ar": "حد اليوم"
 },
 "Terpakai hari ini": {
  "en": "Used today",
  "zh": "今天已使用",
  "ar": "المستخدم اليوم"
 },
 "Total generate": {
  "en": "Total generated",
  "zh": "生成总数",
  "ar": "إجمالي الإنشاء"
 },
 "Riwayat tersimpan": {
  "en": "Saved history",
  "zh": "已保存记录",
  "ar": "السجل المحفوظ"
 },
 "Reset limit": {
  "en": "Limit reset",
  "zh": "额度重置",
  "ar": "إعادة تعيين الحد"
 },
 "Tanpa batas": {
  "en": "Unlimited",
  "zh": "无限制",
  "ar": "بلا حدود"
 },
 "Layanan normal": {
  "en": "Service normal",
  "zh": "服务正常",
  "ar": "الخدمة طبيعية"
 },
 "Status dashboard": {
  "en": "Dashboard status",
  "zh": "仪表盘状态",
  "ar": "حالة لوحة التحكم"
 },
 "Info akun": {
  "en": "Account info",
  "zh": "账户信息",
  "ar": "معلومات الحساب"
 },
 "Akun": {
  "en": "Account",
  "zh": "账户",
  "ar": "الحساب"
 },
 "Nilai": {
  "en": "Value",
  "zh": "值",
  "ar": "القيمة"
 },
 "Tanggal": {
  "en": "Date",
  "zh": "日期",
  "ar": "التاريخ"
 },
 "Pengumuman": {
  "en": "Announcement",
  "zh": "公告",
  "ar": "إعلان"
 },
 "Halo,": {
  "en": "Hello,",
  "zh": "你好，",
  "ar": "مرحبًا،"
 },
 "akun": {
  "en": "account(s)",
  "zh": "个账户",
  "ar": "حساب"
 },
 "Permintaan tidak bisa diproses. Coba lagi nanti.": {
  "en": "The request could not be processed. Please try again later.",
  "zh": "请求无法处理，请稍后再试。",
  "ar": "تعذر معالجة الطلب. حاول مرة أخرى لاحقًا."
 },
 "Limit layanan: tanpa batas": {
  "en": "Service limit: unlimited",
  "zh": "服务限额：无限制",
  "ar": "حد الخدمة: غير محدود"
 },
 "Limit layanan: sisa ": {
  "en": "Service limit: ",
  "zh": "服务限额：今日剩余 ",
  "ar": "حد الخدمة: تبقّى "
 },
 " hari ini": {
  "en": " left today",
  "zh": " ",
  "ar": " اليوم"
 },
 "gratis sisa ": {
  "en": "free remaining ",
  "zh": "免费剩余 ",
  "ar": "المجاني المتبقي "
 },
 "berbayar sisa ": {
  "en": "paid remaining ",
  "zh": "付费剩余 ",
  "ar": "المدفوع المتبقي "
 },
 "Limit layanan: ": {
  "en": "Service limit: ",
  "zh": "服务限额：",
  "ar": "حد الخدمة: "
 },
 "tidak terbaca": {
  "en": "unreadable",
  "zh": "无法读取",
  "ar": "غير قابل للقراءة"
 },
 "tanpa batas": {
  "en": "unlimited",
  "zh": "无限制",
  "ar": "غير محدود"
 },
 "Tidak diketahui": {
  "en": "Unknown",
  "zh": "未知",
  "ar": "غير معروف"
 },
 "(tanpa subjek)": {
  "en": "(no subject)",
  "zh": "（无主题）",
  "ar": "(بدون موضوع)"
 },
 "Inbox email ini belum bisa dibuka langsung dari bot.": {
  "en": "This email inbox cannot be opened directly from the bot yet.",
  "zh": "此邮箱的收件箱尚无法直接在机器人中打开。",
  "ar": "لا يمكن فتح صندوق بريد هذا البريد الإلكتروني مباشرة من البوت بعد."
 },
 "Inbox membalas ": {
  "en": "The inbox responded with ",
  "zh": "收件箱返回 ",
  "ar": "ردّ صندوق البريد بـ "
 },
 ". Coba refresh lagi.": {
  "en": ". Try refreshing again.",
  "zh": "。请尝试刷新。",
  "ar": ". حاول التحديث مرة أخرى."
 },
 "Link inbox tidak dikenali.": {
  "en": "The inbox link was not recognized.",
  "zh": "无法识别收件箱链接。",
  "ar": "لم يتم التعرف على رابط صندوق البريد."
 },
 "Inbox minta cek keamanan. Buka lewat browser sebagai cadangan.": {
  "en": "The inbox is asking for a security check. Open it in your browser as a fallback.",
  "zh": "收件箱要求安全验证。请改用浏览器打开。",
  "ar": "يطلب صندوق البريد فحصًا أمنيًا. افتحه عبر المتصفح كبديل."
 },
 "Inbox belum bisa dibaca dari bot. Coba refresh, atau buka lewat browser.": {
  "en": "The inbox could not be read from the bot yet. Try refreshing, or open it in your browser.",
  "zh": "机器人尚无法读取收件箱。请刷新，或通过浏览器打开。",
  "ar": "لا يمكن قراءة صندوق البريد من البوت بعد. حاول التحديث أو افتحه عبر المتصفح."
 },
 "Inbox timeout. Coba refresh lagi.": {
  "en": "Inbox timed out. Try refreshing again.",
  "zh": "收件箱超时。请尝试刷新。",
  "ar": "انتهت مهلة صندوق البريد. حاول التحديث مرة أخرى."
 },
 "Gagal menghubungi inbox. Coba refresh lagi.": {
  "en": "Failed to contact the inbox. Try refreshing again.",
  "zh": "无法连接收件箱。请尝试刷新。",
  "ar": "فشل الاتصال بصندوق البريد. حاول التحديث مرة أخرى."
 },
 "Inbox belum didukung dibuka dari bot.": {
  "en": "Opening this inbox from the bot is not supported yet.",
  "zh": "尚不支持从机器人打开此收件箱。",
  "ar": "فتح صندوق البريد هذا من البوت غير مدعوم بعد."
 },
 "Pesan tidak valid.": {
  "en": "Invalid message.",
  "zh": "消息无效。",
  "ar": "رسالة غير صالحة."
 },
 "Pesan tidak ditemukan lagi. Refresh inbox.": {
  "en": "The message could no longer be found. Refresh the inbox.",
  "zh": "找不到该消息了。请刷新收件箱。",
  "ar": "لم تعد الرسالة موجودة. حدّث صندوق البريد."
 },
 "tidak dikenal": {
  "en": "unknown",
  "zh": "未知",
  "ar": "غير معروف"
 },
 "isi pesan tidak ditemukan": {
  "en": "message content not found",
  "zh": "未找到消息内容",
  "ar": "لم يتم العثور على محتوى الرسالة"
 },
 "Refresh Inbox": {
  "en": "Refresh Inbox",
  "zh": "刷新收件箱",
  "ar": "تحديث البريد الوارد"
 },
 "Buka di Provider": {
  "en": "Open at Provider",
  "zh": "在服务商处打开",
  "ar": "الفتح لدى المزود"
 },
 "Salin Email": {
  "en": "Copy Email",
  "zh": "复制邮箱",
  "ar": "نسخ البريد الإلكتروني"
 },
 "Salin Link Inbox": {
  "en": "Copy Inbox Link",
  "zh": "复制收件箱链接",
  "ar": "نسخ رابط البريد الوارد"
 },
 "Kembali ke Hasil": {
  "en": "Back to Result",
  "zh": "返回结果",
  "ar": "العودة إلى النتيجة"
 },
 "Kembali ke Riwayat": {
  "en": "Back to History",
  "zh": "返回历史记录",
  "ar": "العودة إلى السجل"
 },
 "Inbox Premium": {
  "en": "Premium Inbox",
  "zh": "Premium 收件箱",
  "ar": "البريد الوارد Premium"
 },
 "Memuat pesan terbaru...": {
  "en": "Loading the latest messages...",
  "zh": "正在加载最新消息…",
  "ar": "جارٍ تحميل أحدث الرسائل..."
 },
 "Kamu tetap bisa membuka inbox lewat browser dengan tombol di bawah.": {
  "en": "You can still open the inbox in your browser using the button below.",
  "zh": "你仍可使用下方按钮通过浏览器打开收件箱。",
  "ar": "لا يزال بإمكانك فتح صندوق البريد عبر المتصفح باستخدام الزر أدناه."
 },
 "Inbox masih kosong. Kode atau link biasanya masuk dalam 1 sampai 2 menit, tekan Refresh Inbox.": {
  "en": "The inbox is still empty. The code or link usually arrives within 1 to 2 minutes; tap Refresh Inbox.",
  "zh": "收件箱仍为空。验证码或链接通常在 1 到 2 分钟内到达，请点按刷新收件箱。",
  "ar": "صندوق البريد فارغ بعد. عادةً يصل الرمز أو الرابط خلال دقيقة إلى دقيقتين، اضغط تحديث صندوق البريد."
 },
 "Inbox masih kosong. Tekan Refresh Inbox sebentar lagi.": {
  "en": "The inbox is still empty. Tap Refresh Inbox again in a moment.",
  "zh": "收件箱仍为空。稍后再点按刷新收件箱。",
  "ar": "صندوق البريد فارغ بعد. اضغط تحديث صندوق البريد بعد قليل."
 },
 "Baca Pesan ": {
  "en": "Read Message ",
  "zh": "阅读消息 ",
  "ar": "قراءة الرسالة "
 },
 "Dari: ": {
  "en": "From: ",
  "zh": "发件人：",
  "ar": "من: "
 },
 "Pengirim": {
  "en": "Sender",
  "zh": "发件人",
  "ar": "المرسل"
 },
 "Subjek": {
  "en": "Subject",
  "zh": "主题",
  "ar": "الموضوع"
 },
 "Waktu": {
  "en": "Time",
  "zh": "时间",
  "ar": "الوقت"
 },
 "Pesan terbaru": {
  "en": "Latest messages",
  "zh": "最新消息",
  "ar": "أحدث الرسائل"
 },
 "Tekan Baca Pesan untuk membuka isi, kode, dan link aktivasi.": {
  "en": "Tap Read Message to open the content, code, and activation link.",
  "zh": "点按阅读消息以打开内容、验证码和激活链接。",
  "ar": "اضغط قراءة الرسالة لفتح المحتوى والرمز ورابط التفعيل."
 },
 "Sesi inbox berakhir. Buka lagi dari riwayat.": {
  "en": "The inbox session has ended. Open it again from history.",
  "zh": "收件箱会话已结束，请从历史记录重新打开。",
  "ar": "انتهت جلسة البريد الوارد. افتحه مرة أخرى من السجل."
 },
 "Riwayat Saya": {
  "en": "My History",
  "zh": "我的历史记录",
  "ar": "سجلي"
 },
 "Membuka Pesan": {
  "en": "Opening Message",
  "zh": "正在打开消息",
  "ar": "جارٍ فتح الرسالة"
 },
 "Memuat isi pesan...": {
  "en": "Loading message content...",
  "zh": "正在加载消息内容…",
  "ar": "جارٍ تحميل محتوى الرسالة..."
 },
 "Pesan Belum Terbuka": {
  "en": "Message Not Opened Yet",
  "zh": "消息尚未打开",
  "ar": "لم تُفتح الرسالة بعد"
 },
 "Isi pesan belum bisa dibaca dari bot. Refresh inbox, atau buka lewat browser.": {
  "en": "The message content could not be read from the bot yet. Refresh the inbox, or open it in your browser.",
  "zh": "机器人尚无法读取消息内容。请刷新收件箱，或通过浏览器打开。",
  "ar": "لا يمكن قراءة محتوى الرسالة من البوت بعد. حدّث صندوق البريد أو افتحه عبر المتصفح."
 },
 "(isi pesan kosong)": {
  "en": "(message content is empty)",
  "zh": "（消息内容为空）",
  "ar": "(محتوى الرسالة فارغ)"
 },
 "Salin Kode ": {
  "en": "Copy Code ",
  "zh": "复制验证码 ",
  "ar": "نسخ الرمز "
 },
 "Buka Link Aktivasi": {
  "en": "Open Activation Link",
  "zh": "打开激活链接",
  "ar": "فتح رابط التفعيل"
 },
 "Salin Link Aktivasi": {
  "en": "Copy Activation Link",
  "zh": "复制激活链接",
  "ar": "نسخ رابط التفعيل"
 },
 "Salin Link Lainnya": {
  "en": "Copy Other Link",
  "zh": "复制其他链接",
  "ar": "نسخ رابط آخر"
 },
 "Kembali ke Inbox": {
  "en": "Back to Inbox",
  "zh": "返回收件箱",
  "ar": "العودة إلى صندوق البريد"
 },
 "Detail Pesan": {
  "en": "Message Details",
  "zh": "消息详情",
  "ar": "تفاصيل الرسالة"
 },
 "Dari": {
  "en": "From",
  "zh": "来自",
  "ar": "من"
 },
 "Kode": {
  "en": "Code",
  "zh": "验证码",
  "ar": "الرمز"
 },
 "Kode terdeteksi": {
  "en": "Detected code",
  "zh": "检测到的验证码",
  "ar": "الرمز المكتشف"
 },
 "Isi Pesan": {
  "en": "Message Content",
  "zh": "消息内容",
  "ar": "محتوى الرسالة"
 },
 "Link di pesan ini": {
  "en": "Links in this message",
  "zh": "此消息中的链接",
  "ar": "الروابط في هذه الرسالة"
 },
 "Kode: ": {
  "en": "Code: ",
  "zh": "验证码：",
  "ar": "الرمز: "
 },
 "No": {
  "en": "No.",
  "zh": "编号",
  "ar": "رقم"
 },
 "Sudah Join / Cek Lagi": {
  "en": "I Have Joined / Check Again",
  "zh": "已加入 / 重新检查",
  "ar": "لقد انضممت / التحقق مجددًا"
 },
 "Belum join": {
  "en": "Not joined yet",
  "zh": "尚未加入",
  "ar": "لم ينضم بعد"
 },
 "Sudah join": {
  "en": "Already joined",
  "zh": "已加入",
  "ar": "انضم بالفعل"
 },
 "Sebagian channel/group tidak bisa dicek bot (bot mungkin belum jadi admin di sana). Bila kamu sudah join semua tapi tetap tertahan, hubungi admin.": {
  "en": "Some channels/groups cannot be checked by the bot (the bot may not be an admin there yet). If you have joined everything but are still blocked, contact an admin.",
  "zh": "部分频道/群组无法由机器人检查（机器人可能尚不是那里的管理员）。如果你已全部加入但仍被拦截，请联系管理员。",
  "ar": "لا يستطيع البوت التحقق من بعض القنوات/المجموعات (ربما ليس مشرفًا هناك بعد). إذا انضممت إلى الكل وما زلت محظورًا، تواصل مع المشرف."
 },
 "Join semua channel/group di bawah, lalu tekan Sudah Join / Cek Lagi.": {
  "en": "Join all the channels/groups below, then tap I Have Joined / Check Again.",
  "zh": "加入下方所有频道/群组，然后点按已加入 / 重新检查。",
  "ar": "انضم إلى جميع القنوات/المجموعات أدناه، ثم اضغط لقد انضممت / التحقق مجددًا."
 },
 "Satpam Join": {
  "en": "Join Guard",
  "zh": "加入守卫",
  "ar": "حارس الانضمام"
 },
 "Sebelum memakai FIKMOTION, kamu wajib join channel/group berikut dulu.": {
  "en": "Before using FIKMOTION, you must join the following channels/groups first.",
  "zh": "使用 FIKMOTION 之前，你必须先加入以下频道/群组。",
  "ar": "قبل استخدام FIKMOTION، يجب عليك الانضمام أولًا إلى القنوات/المجموعات التالية."
 },
 "Channel / Group": {
  "en": "Channel / Group",
  "zh": "频道 / 群组",
  "ar": "القناة / المجموعة"
 },
 "Status": {
  "en": "Status",
  "zh": "状态",
  "ar": "الحالة"
 },
 "Wajib join": {
  "en": "Required to join",
  "zh": "必须加入",
  "ar": "الانضمام إلزامي"
 },
 "Join ": {
  "en": "Join ",
  "zh": "加入 ",
  "ar": "انضم إلى "
 },
 "Referral Baru": {
  "en": "New Referral",
  "zh": "新推荐",
  "ar": "إحالة جديدة"
 },
 "Diundang": {
  "en": "Invited",
  "zh": "受邀者",
  "ar": "المدعو"
 },
 "Poin sekarang": {
  "en": "Points now",
  "zh": "当前积分",
  "ar": "النقاط الآن"
 },
 " bergabung lewat link referral kamu. Kamu dapat 1 poin.": {
  "en": " joined through your referral link. You earned 1 point.",
  "zh": " 通过你的推荐链接加入了。你获得了 1 积分。",
  "ar": " انضم عبر رابط الإحالة الخاص بك. حصلت على نقطة واحدة."
 },
 "Kamu dapat ": {
  "en": "You earned ",
  "zh": "你获得了 ",
  "ar": "حصلت على "
 },
 "1 poin": {
  "en": "1 point",
  "zh": "1 积分",
  "ar": "نقطة واحدة"
 },
 "Jumlah diundang": {
  "en": "Number invited",
  "zh": "已邀请人数",
  "ar": "عدد المدعوين"
 },
 "Menu Referral": {
  "en": "Referral Menu",
  "zh": "推荐菜单",
  "ar": "قائمة الإحالة"
 },
 "Salin Link Referral": {
  "en": "Copy Referral Link",
  "zh": "复制推荐链接",
  "ar": "نسخ رابط الإحالة"
 },
 "Bagikan Link": {
  "en": "Share Link",
  "zh": "分享链接",
  "ar": "مشاركة الرابط"
 },
 "Generate Alight Motion Premium gratis di FIKMOTION": {
  "en": "Generate Alight Motion Premium for free on FIKMOTION",
  "zh": "在 FIKMOTION 免费生成 Alight Motion Premium",
  "ar": "أنشئ Alight Motion Premium مجانًا في FIKMOTION"
 },
 "Tukar ": {
  "en": "Exchange ",
  "zh": "兑换 ",
  "ar": "استبدال "
 },
 " Limit (": {
  "en": " Limit (",
  "zh": " 限额（",
  "ar": " حد ("
 },
 " Poin)": {
  "en": " Points)",
  "zh": " 积分）",
  "ar": " نقاط)"
 },
 "Referral FIKMOTION": {
  "en": "FIKMOTION Referral",
  "zh": "FIKMOTION 推荐",
  "ar": "إحالة FIKMOTION"
 },
 "Undang teman bergabung lewat link kamu. Setiap pengguna baru yang bergabung memberi kamu 1 poin.": {
  "en": "Invite friends to join through your link. Every new user who joins gives you 1 point.",
  "zh": "邀请朋友通过你的链接加入。每位新加入的用户都会给你 1 积分。",
  "ar": "ادعُ أصدقاءك للانضمام عبر رابطك. كل مستخدم جديد ينضم يمنحك نقطة واحدة."
 },
 "Undang teman bergabung lewat link kamu. Setiap pengguna baru memberi kamu 1 poin.": {
  "en": "Invite friends to join through your link. Every new user gives you 1 point.",
  "zh": "邀请朋友通过你的链接加入。每位新用户都会给你 1 积分。",
  "ar": "ادعُ أصدقاءك للانضمام عبر رابطك. كل مستخدم جديد يمنحك نقطة واحدة."
 },
 "Poin kamu": {
  "en": "Your points",
  "zh": "你的积分",
  "ar": "نقاطك"
 },
 "Bonus limit hari ini": {
  "en": "Today's bonus limit",
  "zh": "今日奖励限额",
  "ar": "حد المكافأة اليوم"
 },
 "Link referral kamu: ": {
  "en": "Your referral link: ",
  "zh": "你的推荐链接：",
  "ar": "رابط الإحالة الخاص بك: "
 },
 "Link referral: ": {
  "en": "Referral link: ",
  "zh": "推荐链接：",
  "ar": "رابط الإحالة: "
 },
 "Link referral belum tersedia, coba lagi sebentar.": {
  "en": "The referral link is not available yet; try again in a moment.",
  "zh": "推荐链接尚不可用，请稍后再试。",
  "ar": "رابط الإحالة غير متاح بعد، حاول مرة أخرى بعد قليل."
 },
 "Paket": {
  "en": "Package",
  "zh": "套餐",
  "ar": "الباقة"
 },
 "Harga poin": {
  "en": "Point price",
  "zh": "积分价格",
  "ar": "سعر النقاط"
 },
 " limit": {
  "en": " limit",
  "zh": " 限额",
  "ar": " حد"
 },
 " poin": {
  "en": " points",
  "zh": " 积分",
  "ar": " نقاط"
 },
 "Tukar poin jadi limit": {
  "en": "Exchange points for limit",
  "zh": "用积分兑换限额",
  "ar": "استبدال النقاط بحد"
 },
 "Bonus limit dari tukar poin berlaku hari ini dan reset 00.00 WIB.": {
  "en": "Bonus limit from exchanging points is valid today and resets at 00:00 WIB.",
  "zh": "兑换积分获得的奖励限额今日有效，并在 WIB 00:00 重置。",
  "ar": "حد المكافأة من استبدال النقاط صالح اليوم ويُعاد ضبطه الساعة 00:00 بتوقيت WIB."
 },
 "Paket tukar:": {
  "en": "Exchange packages:",
  "zh": "兑换套餐：",
  "ar": "باقات الاستبدال:"
 },
 "Poin Kurang": {
  "en": "Not Enough Points",
  "zh": "积分不足",
  "ar": "نقاط غير كافية"
 },
 " butuh ": {
  "en": " requires ",
  "zh": " 需要 ",
  "ar": " يحتاج إلى "
 },
 " poin. Poin kamu ": {
  "en": " points. Your points are ",
  "zh": " 积分。你的积分为 ",
  "ar": " نقاط. نقاطك "
 },
 ", kurang ": {
  "en": "; you need ",
  "zh": "，还差 ",
  "ar": "، ينقصك "
 },
 " poin lagi.": {
  "en": " more points.",
  "zh": " 积分。",
  "ar": " نقاط أخرى."
 },
 "Undang teman lagi lewat menu Referral.": {
  "en": "Invite more friends through the Referral menu.",
  "zh": "通过推荐菜单邀请更多朋友。",
  "ar": "ادعُ المزيد من الأصدقاء عبر قائمة الإحالة."
 },
 "Harga paket": {
  "en": "Package price",
  "zh": "套餐价格",
  "ar": "سعر الباقة"
 },
 "Kurang": {
  "en": "Short by",
  "zh": "还差",
  "ar": "النقص"
 },
 " poin menjadi ": {
  "en": " points into ",
  "zh": " 积分兑换为 ",
  "ar": " نقاط إلى "
 },
 "Poin dipakai": {
  "en": "Points used",
  "zh": "已用积分",
  "ar": "النقاط المستخدمة"
 },
 "Poin tersisa": {
  "en": "Points remaining",
  "zh": "剩余积分",
  "ar": "النقاط المتبقية"
 },
 "Tukar Poin Berhasil": {
  "en": "Point Exchange Successful",
  "zh": "积分兑换成功",
  "ar": "تم استبدال النقاط بنجاح"
 },
 "Bonus ": {
  "en": "Bonus ",
  "zh": "奖励 ",
  "ar": "مكافأة "
 },
 " limit hari ini sudah ditambahkan.": {
  "en": " limit for today has been added.",
  "zh": " 今日限额已添加。",
  "ar": " حد لليوم تمت إضافتها."
 },
 " limit hari ini ditambahkan.": {
  "en": " limit for today added.",
  "zh": " 今日限额已添加。",
  "ar": " حد لليوم تمت إضافتها."
 },
 "Sisa limit hari ini": {
  "en": "Remaining limit today",
  "zh": "今日剩余额度",
  "ar": "الحد المتبقي اليوم"
 },
 "Generate Sekarang": {
  "en": "Generate Now",
  "zh": "立即生成",
  "ar": "إنشاء الآن"
 },
 "bonus limit hari ini": {
  "en": "bonus limit today",
  "zh": "今日奖励限额",
  "ar": "حد مكافأة اليوم"
 },
 "Kedaluwarsa": {
  "en": "Expires",
  "zh": "到期时间",
  "ar": "انتهاء الصلاحية"
 },
 "Kuota habis": {
  "en": "Quota used up",
  "zh": "配额已用完",
  "ar": "نفدت الحصة"
 },
 "Aktif": {
  "en": "Active",
  "zh": "已激活",
  "ar": "نشط"
 },
 "Hadiah": {
  "en": "Reward",
  "zh": "奖励",
  "ar": "المكافأة"
 },
 "Terpakai": {
  "en": "Used",
  "zh": "已使用",
  "ar": "المستخدم"
 },
 "Kode Redeem": {
  "en": "Redeem Code",
  "zh": "兑换码",
  "ar": "رمز الاستبدال"
 },
 "Tukar Kode Lain": {
  "en": "Redeem Another Code",
  "zh": "兑换其他代码",
  "ar": "استرداد رمز آخر"
 },
 "Kode Tidak Ditemukan": {
  "en": "Code Not Found",
  "zh": "未找到代码",
  "ar": "لم يتم العثور على الرمز"
 },
 "Kode redeem tidak ditemukan. Periksa lagi tulisannya.": {
  "en": "The redeem code was not found. Check the spelling again.",
  "zh": "未找到兑换码。请再次检查拼写。",
  "ar": "لم يتم العثور على رمز الاسترداد. تحقق من كتابته مجددًا."
 },
 "Kode Sudah Dipakai": {
  "en": "Code Already Used",
  "zh": "代码已使用",
  "ar": "تم استخدام الرمز بالفعل"
 },
 "Kamu sudah menukar kode ini. Sekali per user per kode.": {
  "en": "You have already redeemed this code. Once per user per code.",
  "zh": "你已经兑换过此代码。每个代码每位用户只能兑换一次。",
  "ar": "لقد استرددت هذا الرمز بالفعل. مرة واحدة لكل مستخدم لكل رمز."
 },
 "Kode Kedaluwarsa": {
  "en": "Code Expired",
  "zh": "代码已过期",
  "ar": "انتهت صلاحية الرمز"
 },
 "Kode redeem ini sudah kedaluwarsa.": {
  "en": "This redeem code has expired.",
  "zh": "此兑换码已过期。",
  "ar": "انتهت صلاحية رمز الاسترداد هذا."
 },
 "Kuota Kode Habis": {
  "en": "Code Quota Used Up",
  "zh": "代码配额已用完",
  "ar": "نفدت حصة الرمز"
 },
 "Kuota pemakaian kode ini sudah habis.": {
  "en": "The usage quota for this code has run out.",
  "zh": "此代码的使用配额已用完。",
  "ar": "نفدت حصة استخدام هذا الرمز."
 },
 "Redeem Berhasil": {
  "en": "Redeem Successful",
  "zh": "兑换成功",
  "ar": "تم الاسترداد بنجاح"
 },
 " sudah ditambahkan.": {
  "en": " has been added.",
  "zh": " 已添加。",
  "ar": " تمت إضافتها."
 },
 " ditambahkan.": {
  "en": " added.",
  "zh": " 已添加。",
  "ar": " تمت إضافتها."
 },
 "Kode Redeem Baru": {
  "en": "New Redeem Code",
  "zh": "新兑换码",
  "ar": "رمز استرداد جديد"
 },
 "Admin membagikan kode redeem baru. Tekan button Copy Kode + Redeem manual di bawah untuk langsung menukar hadiah ": {
  "en": "An admin is sharing a new redeem code. Tap the Redeem Now button below to instantly redeem the reward ",
  "zh": "管理员分享了一个新兑换码。点按下方立即兑换按钮，即可兑换奖励 ",
  "ar": "يشارك المشرف رمز استرداد جديدًا. اضغط زر الاسترداد الآن أدناه لاسترداد مكافأة "
 },
 ", atau ketuk kodenya untuk menyalin.": {
  "en": ", or tap the code to copy it.",
  "zh": "，或点按代码复制。",
  "ar": "، أو اضغط الرمز لنسخه."
 },
 "Admin membagikan kode redeem baru.": {
  "en": "An admin is sharing a new redeem code.",
  "zh": "管理员分享了一个新兑换码。",
  "ar": "يشارك المشرف رمز استرداد جديدًا."
 },
 "Kode redeem: ": {
  "en": "Redeem code: ",
  "zh": "兑换码：",
  "ar": "رمز الاسترداد: "
 },
 "Kuota pakai": {
  "en": "Usage quota",
  "zh": "使用配额",
  "ar": "حصة الاستخدام"
 },
 " user": {
  "en": " users",
  "zh": " 位用户",
  "ar": " مستخدم"
 },
 "Sekali per user per kode. Kuota terbatas, siapa cepat dia dapat.": {
  "en": "Once per user per code. Quota is limited; first come, first served.",
  "zh": "每个代码每位用户只能兑换一次。配额有限，先到先得。",
  "ar": "مرة واحدة لكل مستخدم لكل رمز. الحصة محدودة، الأولوية لمن يأتي أولًا."
 },
 "Tekan Redeem Sekarang untuk langsung menukar. Sekali per user per kode.": {
  "en": "Tap Redeem Now to redeem instantly. Once per user per code.",
  "zh": "点按立即兑换即可兑换。每个代码每位用户只能兑换一次。",
  "ar": "اضغط الاسترداد الآن للاسترداد فورًا. مرة واحدة لكل مستخدم لكل رمز."
 },
 "Redeem Sekarang": {
  "en": "Redeem Now",
  "zh": "立即兑换",
  "ar": "استبدل الآن"
 },
 "Salin Kode": {
  "en": "Copy Code",
  "zh": "复制代码",
  "ar": "نسخ الرمز"
 },
 "Klaim Bonus Hari Ini": {
  "en": "Claim Today's Bonus",
  "zh": "领取今日奖励",
  "ar": "المطالبة بمكافأة اليوم"
 },
 "Leaderboard": {
  "en": "Leaderboard",
  "zh": "排行榜",
  "ar": "لوحة المتصدرين"
 },
 "Bonus Harian Diklaim": {
  "en": "Daily Bonus Claimed",
  "zh": "每日奖励已领取",
  "ar": "تمت المطالبة بالمكافأة اليومية"
 },
 "Klaim Bonus Harian": {
  "en": "Claim Daily Bonus",
  "zh": "领取每日奖励",
  "ar": "المطالبة بالمكافأة اليومية"
 },
 "Bonus hari ini sudah kamu klaim. Balik lagi besok setelah 00.00 WIB biar streak lanjut.": {
  "en": "You have already claimed today's bonus. Come back tomorrow after 00:00 WIB to keep your streak going.",
  "zh": "你已领取今日奖励。明天 WIB 00:00 后再来，以延续连签。",
  "ar": "لقد طالبت بمكافأة اليوم بالفعل. عد غدًا بعد الساعة 00:00 بتوقيت WIB لمواصلة السلسلة."
 },
 "Bonus hari ini sudah diklaim. Balik lagi besok setelah 00.00 WIB.": {
  "en": "Today's bonus has already been claimed. Come back tomorrow after 00:00 WIB.",
  "zh": "今日奖励已领取。明天 WIB 00:00 后再来。",
  "ar": "تمت المطالبة بمكافأة اليوم بالفعل. عد غدًا بعد الساعة 00:00 بتوقيت WIB."
 },
 "Klaim sekali sehari dapat bonus limit hari ini. Klaim tiap hari biar streak naik, hari ke-7 bonusnya lebih besar.": {
  "en": "Claim once a day to get today's bonus limit. Claim every day to build your streak; the day-7 bonus is bigger.",
  "zh": "每天领取一次即可获得今日奖励限额。每天领取可提升连签，第 7 天奖励更大。",
  "ar": "طالب مرة واحدة يوميًا للحصول على حد مكافأة اليوم. طالب كل يوم لزيادة سلسلتك، ومكافأة اليوم السابع أكبر."
 },
 "Klaim sekali sehari dapat bonus limit hari ini.": {
  "en": "Claim once a day to get today's bonus limit.",
  "zh": "每天领取一次即可获得今日奖励限额。",
  "ar": "طالب مرة واحدة يوميًا للحصول على حد مكافأة اليوم."
 },
 "Status hari ini": {
  "en": "Today's status",
  "zh": "今日状态",
  "ar": "حالة اليوم"
 },
 "Sudah klaim": {
  "en": "Already claimed",
  "zh": "已领取",
  "ar": "تمت المطالبة"
 },
 "Belum klaim": {
  "en": "Not claimed yet",
  "zh": "尚未领取",
  "ar": "لم تتم المطالبة بعد"
 },
 "Streak kamu": {
  "en": "Your streak",
  "zh": "你的连签",
  "ar": "سلسلتك"
 },
 " hari": {
  "en": " days",
  "zh": " 天",
  "ar": " أيام"
 },
 "Bonus klaim berikutnya": {
  "en": "Next claim bonus",
  "zh": "下次领取奖励",
  "ar": "مكافأة المطالبة التالية"
 },
 "Bonus diterima": {
  "en": "Bonus received",
  "zh": "已收到奖励",
  "ar": "المكافأة المستلمة"
 },
 "Bisa klaim lagi": {
  "en": "Can claim again",
  "zh": "可再次领取",
  "ar": "يمكن المطالبة مجددًا"
 },
 "Besok setelah 00.00 WIB": {
  "en": "Tomorrow after 00:00 WIB",
  "zh": "明天 WIB 00:00 后",
  "ar": "غدًا بعد الساعة 00:00 بتوقيت WIB"
 },
 "Sekarang": {
  "en": "Now",
  "zh": "现在",
  "ar": "الآن"
 },
 "Streak: ": {
  "en": "Streak: ",
  "zh": "连签：",
  "ar": "السلسلة: "
 },
 "Streak": {
  "en": "Streak",
  "zh": "连签",
  "ar": "السلسلة"
 },
 "Bonus": {
  "en": "Bonus",
  "zh": "奖励",
  "ar": "المكافأة"
 },
 "Referral": {
  "en": "Referral",
  "zh": "推荐",
  "ar": "الإحالة"
 },
 "diundang": {
  "en": "invited",
  "zh": "已邀请",
  "ar": "مدعو"
 },
 "Generate": {
  "en": "Generate",
  "zh": "生成",
  "ar": "إنشاء"
 },
 "aktivasi": {
  "en": "activations",
  "zh": "次激活",
  "ar": "عمليات تفعيل"
 },
 "Poin": {
  "en": "Points",
  "zh": "积分",
  "ar": "النقاط"
 },
 "poin": {
  "en": "points",
  "zh": "积分",
  "ar": "نقاط"
 },
 "(Kamu)": {
  "en": "(You)",
  "zh": "（你）",
  "ar": "(أنت)"
 },
 " - halaman ": {
  "en": " - page ",
  "zh": " - 第 ",
  "ar": " - صفحة "
 },
 "Peringkat": {
  "en": "Rank",
  "zh": "排名",
  "ar": "الترتيب"
 },
 "Nama": {
  "en": "Name",
  "zh": "名称",
  "ar": "الاسم"
 },
 "Belum ada data leaderboard.": {
  "en": "No leaderboard data yet.",
  "zh": "尚无排行榜数据。",
  "ar": "لا توجد بيانات لوحة متصدرين بعد."
 },
 "Halaman ": {
  "en": "Page ",
  "zh": "第 ",
  "ar": "صفحة "
 },
 "Halaman": {
  "en": "Page",
  "zh": "页码",
  "ar": "الصفحة"
 },
 "Leaderboard FIKMOTION": {
  "en": "FIKMOTION Leaderboard",
  "zh": "FIKMOTION 排行榜",
  "ar": "لوحة متصدرين FIKMOTION"
 },
 "Kategori aktif: ": {
  "en": "Active category: ",
  "zh": "当前类别：",
  "ar": "الفئة النشطة: "
 },
 ". Pilih kategori lain pakai tombol di bawah, pindah halaman pakai Back dan Next.": {
  "en": ". Choose another category with the buttons below, and change pages with Back and Next.",
  "zh": "。使用下方按钮选择其他类别，使用 Back 和 Next 翻页。",
  "ar": ". اختر فئة أخرى باستخدام الأزرار أدناه، وتنقّل بين الصفحات باستخدام Back و Next."
 },
 "Peringkat kamu": {
  "en": "Your rank",
  "zh": "你的排名",
  "ar": "ترتيبك"
 },
 " kamu": {
  "en": " yours",
  "zh": " 你的",
  "ar": " الخاص بك"
 },
 " (halaman ": {
  "en": " (page ",
  "zh": "（第 ",
  "ar": " (صفحة "
 },
 "Peringkat kamu: ": {
  "en": "Your rank: ",
  "zh": "你的排名：",
  "ar": "ترتيبك: "
 },
 "Nama: ": {
  "en": "Name: ",
  "zh": "名称：",
  "ar": "الاسم: "
 },
 "Limit hari ini: ": {
  "en": "Today's limit: ",
  "zh": "今日限额：",
  "ar": "حد اليوم: "
 },
 " dari ": {
  "en": " of ",
  "zh": " / ",
  "ar": " من "
 },
 " (reset 00.00 WIB)": {
  "en": " (resets at 00:00 WIB)",
  "zh": "（WIB 00:00 重置）",
  "ar": " (يُعاد ضبطه الساعة 00:00 بتوقيت WIB)"
 },
 "Cek Status Premium": {
  "en": "Check Premium Status",
  "zh": "查看 Premium 状态",
  "ar": "التحقق من حالة Premium"
 },
 "Profil & Limit": {
  "en": "Profile & Limit",
  "zh": "个人资料与限额",
  "ar": "الملف الشخصي والحد"
 },
 "Riwayat": {
  "en": "History",
  "zh": "历史记录",
  "ar": "السجل"
 },
 "Inbox": {
  "en": "Inbox",
  "zh": "收件箱",
  "ar": "صندوق البريد"
 },
 "Status Server": {
  "en": "Server Status",
  "zh": "服务器状态",
  "ar": "حالة الخادم"
 },
 "Cek ID": {
  "en": "Check ID",
  "zh": "查看 ID",
  "ar": "التحقق من المعرف"
 },
 "Transfer Limit": {
  "en": "Transfer Limit",
  "zh": "转账限额",
  "ar": "تحويل الحد"
 },
 "Panduan": {
  "en": "Guide",
  "zh": "指南",
  "ar": "الدليل"
 },
 "FAQ": {
  "en": "FAQ",
  "zh": "常见问题",
  "ar": "الأسئلة الشائعة"
 },
 "Naik Role": {
  "en": "Upgrade Role",
  "zh": "提升角色",
  "ar": "ترقية الدور"
 },
 "Web FIKMOTION": {
  "en": "FIKMOTION Web",
  "zh": "FIKMOTION 网站",
  "ar": "موقع FIKMOTION"
 },
 "Fitur FIKMOTION": {
  "en": "FIKMOTION Features",
  "zh": "FIKMOTION 功能",
  "ar": "ميزات FIKMOTION"
 },
 "Semua fitur lain ada di sini, menu utama tetap bersih.": {
  "en": "All other features are here, keeping the main menu clean.",
  "zh": "所有其他功能都在这里，主菜单保持简洁。",
  "ar": "جميع الميزات الأخرى موجودة هنا، لتبقى القائمة الرئيسية نظيفة."
 },
 "Keterangan": {
  "en": "Description",
  "zh": "说明",
  "ar": "الوصف"
 },
 "Periksa email di riwayat bot": {
  "en": "Check emails in the bot history",
  "zh": "查看机器人历史记录中的邮箱",
  "ar": "التحقق من رسائل البريد في سجل البوت"
 },
 "Role, sisa limit, total generate": {
  "en": "Role, remaining limit, total generated",
  "zh": "角色、剩余限额、生成总数",
  "ar": "الدور، الحد المتبقي، إجمالي الإنشاء"
 },
 "Akun tersimpan + export": {
  "en": "Saved accounts + export",
  "zh": "已保存账号 + 导出",
  "ar": "الحسابات المحفوظة + التصدير"
 },
 "Baca inbox akun terakhir langsung di bot": {
  "en": "Read the latest account's inbox directly in the bot",
  "zh": "直接在机器人中阅读最新账号的收件箱",
  "ar": "قراءة صندوق بريد أحدث حساب مباشرة في البوت"
 },
 "Server normal + up time": {
  "en": "Server normal + uptime",
  "zh": "服务器正常 + 运行时间",
  "ar": "الخادم طبيعي + وقت التشغيل"
 },
 "Kartu ID saya atau user lain via username: foto, DC, warna profil, estimasi buat": {
  "en": "My ID card or another user's via username: photo, DC, profile color, creation estimate",
  "zh": "我的 ID 卡或通过用户名查看其他用户：照片、DC、资料颜色、创建估算",
  "ar": "بطاقة معرّفي أو مستخدم آخر عبر اسم المستخدم: الصورة، DC، لون الملف الشخصي، تقدير الإنشاء"
 },
 "Kirim limit ke user lain, bebas tanpa batas": {
  "en": "Send limit to other users, freely with no cap",
  "zh": "向其他用户发送限额，自由无上限",
  "ar": "إرسال الحد إلى مستخدمين آخرين، بحرية دون سقف"
 },
 "Undang teman, kumpulkan poin, tukar limit": {
  "en": "Invite friends, collect points, exchange for limit",
  "zh": "邀请朋友、收集积分、兑换限额",
  "ar": "ادعُ الأصدقاء، واجمع النقاط، واستبدلها بحد"
 },
 "Bonus limit tiap hari + streak": {
  "en": "Daily bonus limit + streak",
  "zh": "每日奖励限额 + 连签",
  "ar": "حد مكافأة يومي + سلسلة"
 },
 "Tukar kode dari admin jadi poin/limit": {
  "en": "Redeem codes from admins for points/limit",
  "zh": "将管理员的代码兑换为积分/限额",
  "ar": "استرداد رموز المشرف مقابل نقاط/حد"
 },
 "Cara pakai lengkap": {
  "en": "Complete how-to guide",
  "zh": "完整使用方法",
  "ar": "طريقة الاستخدام الكاملة"
 },
 "Pertanyaan yang sering ditanya": {
  "en": "Frequently asked questions",
  "zh": "常见问题",
  "ar": "الأسئلة المتكررة"
 },
 "Minta limit lebih besar": {
  "en": "Request a larger limit",
  "zh": "申请更大的限额",
  "ar": "طلب حد أكبر"
 },
 "Buka versi web": {
  "en": "Open the web version",
  "zh": "打开网页版",
  "ar": "فتح نسخة الويب"
 },
 "Daftar fitur": {
  "en": "Feature list",
  "zh": "功能列表",
  "ar": "قائمة الميزات"
 },
 "Pilih fitur di bawah.": {
  "en": "Choose a feature below.",
  "zh": "在下方选择功能。",
  "ar": "اختر ميزة أدناه."
 },

 "Mini Game Gratis": {"en":"Free Mini Games","zh":"免费小游戏","ar":"ألعاب مصغرة مجانية"},
 "Info / Data": {"en":"Info / Data","zh":"信息 / 数据","ar":"المعلومات / البيانات"},
 "Akun": {"en":"Account","zh":"账户","ar":"الحساب"},
 "Paket / Limit": {"en":"Plan / Limit","zh":"套餐 / 限额","ar":"الخطة / الحد"},
 "Total Fitur": {"en":"Total Features","zh":"功能总数","ar":"إجمالي الميزات"},
 "Panduan singkat": {"en":"Quick guide","zh":"快速指南","ar":"دليل سريع"},
 "Generate: bot membuat akun baru yang Premium-nya langsung aktif. Tekan Generate, pilih provider, pilih jumlah, lalu simpan email hasil generate dan buka inbox-nya di bot untuk masuk Alight Motion.": {"en":"Generate: the bot creates a new account with Premium already active. Tap Generate, choose a provider and amount, then save the generated email and open its inbox in the bot to sign in to Alight Motion.","zh":"Generate：机器人会创建一个 Premium 已激活的新账户。点按 Generate，选择服务商和数量，然后保存生成的邮箱并在机器人中打开其收件箱，以登录 Alight Motion。","ar":"Generate: ينشئ البوت حسابًا جديدًا مع تفعيل Premium مباشرة. اضغط Generate، واختر المزود والعدد، ثم احفظ البريد الناتج وافتح صندوق بريده في البوت لتسجيل الدخول إلى Alight Motion."},
 "Aktivasi Email Sendiri: Premium diaktifkan ke email kamu sendiri. Tekan Aktivasi Email Sendiri, kirim email kamu, buka inbox atau spam, salin link aktivasi dari Alight Motion, lalu kirim link itu balik ke bot. Yang dikirim link, bukan kode.": {"en":"Activate Own Email: Premium is activated on your own email. Tap Activate Own Email, send your email, open your inbox or spam, copy the activation link from Alight Motion, then send that link back to the bot. You send a link, not a code.","zh":"激活自己的邮箱：Premium 会激活到你自己的邮箱。点按激活自己的邮箱，发送你的邮箱，打开收件箱或垃圾邮件，复制 Alight Motion 的激活链接，再把链接发回机器人。发送的是链接，不是验证码。","ar":"تفعيل بريدك الإلكتروني: يتم تفعيل Premium على بريدك الخاص. اضغط تفعيل بريدك الإلكتروني، وأرسل بريدك، وافتح صندوق الوارد أو البريد المزعج، وانسخ رابط التفعيل من Alight Motion، ثم أرسل الرابط إلى البوت. ترسل رابطًا وليس رمزًا."},
 "Bedanya: Generate adalah akun baru dari bot. Aktivasi Email Sendiri adalah email kamu sendiri yang menjadi Premium.": {"en":"The difference: Generate is a new account from the bot. Activate Own Email makes your own email Premium.","zh":"区别：Generate 是机器人给的新账户；激活自己的邮箱是让你的邮箱成为 Premium。","ar":"الفرق: Generate حساب جديد من البوت، وتفعيل بريدك الإلكتروني يجعل بريدك الخاص Premium."},
 "Download TikTok: kirim /tt diikuti link TikTok, lalu pilih Video, Audio, Foto, atau Foto+Audio sebelum download.": {"en":"TikTok Download: send /tt followed by a TikTok link, then choose Video, Audio, Photo, or Photo+Audio before downloading.","zh":"TikTok 下载：发送 /tt 加 TikTok 链接，然后在下载前选择视频、音频、照片或照片+音频。","ar":"تنزيل TikTok: أرسل /tt متبوعًا برابط TikTok، ثم اختر فيديو أو صوت أو صورة أو صورة+صوت قبل التنزيل."},
 "Download TikTok": {"en":"TikTok Download","zh":"TikTok 下载","ar":"تنزيل TikTok"},
 "Video, audio, foto, atau foto+audio dari link TikTok": {"en":"Video, audio, photos, or photo+audio from a TikTok link","zh":"从 TikTok 链接获取视频、音频、照片或照片+音频","ar":"فيديو أو صوت أو صور أو صورة+صوت من رابط TikTok"},
 "Kirim link TikTok ke chat ini, atau pakai perintah /tt diikuti link.": {"en":"Send a TikTok link to this chat, or use the /tt command followed by the link.","zh":"把 TikTok 链接发送到此聊天，或使用 /tt 命令加链接。","ar":"أرسل رابط TikTok إلى هذه المحادثة، أو استخدم أمر /tt متبوعًا بالرابط."},
 "Pilih yang mau didownload. File belum didownload sebelum kamu memilih.": {"en":"Choose what to download. Nothing is downloaded before you choose.","zh":"选择要下载的内容。你选择之前不会下载文件。","ar":"اختر ما تريد تنزيله. لن يتم تنزيل أي ملف قبل اختيارك."},
 "Foto": {"en":"Photo","zh":"照片","ar":"صورة"},
 "Foto+Audio": {"en":"Photo+Audio","zh":"照片+音频","ar":"صورة+صوت"},
 "Pilih resolusi video": {"en":"Choose video resolution","zh":"选择视频分辨率","ar":"اختر دقة الفيديو"},
 "Mengunduh dari TikTok...": {"en":"Downloading from TikTok...","zh":"正在从 TikTok 下载...","ar":"جارٍ التنزيل من TikTok..."},
 "Download selesai": {"en":"Download complete","zh":"下载完成","ar":"اكتمل التنزيل"},
 "Download Lagi": {"en":"Download Again","zh":"再次下载","ar":"تنزيل مجددًا"},
 "Link TikTok tidak valid. Kirim link video atau foto TikTok yang benar.": {"en":"Invalid TikTok link. Send a valid TikTok video or photo link.","zh":"TikTok 链接无效。请发送正确的 TikTok 视频或照片链接。","ar":"رابط TikTok غير صالح. أرسل رابط فيديو أو صورة TikTok صحيحًا."},
 "Sesi download kedaluwarsa. Kirim link TikTok lagi ya.": {"en":"Download session expired. Send the TikTok link again.","zh":"下载会话已过期。请重新发送 TikTok 链接。","ar":"انتهت جلسة التنزيل. أرسل رابط TikTok مجددًا."},
 "Pilih kategori di bawah untuk mulai.": {"en":"Choose a category below to start.","zh":"选择下方类别开始。","ar":"اختر فئة أدناه للبدء."},
 "Tekan Generate untuk membuat akun Premium, atau Aktivasi Email Sendiri untuk email kamu.": {"en":"Tap Generate to create a Premium account, or Activate Own Email for your email.","zh":"点按 Generate 创建 Premium 账户，或用激活自己的邮箱处理你的邮箱。","ar":"اضغط Generate لإنشاء حساب Premium، أو تفعيل بريدك الإلكتروني لبريدك."},
 "Semua fitur lain ada di tombol Fitur. Mini game gratis tanpa taruhan.": {"en":"All other features are in the Features button. Mini games are free with no stake.","zh":"其他功能都在功能按钮中。小游戏免费且无下注。","ar":"كل الميزات الأخرى في زر الميزات. الألعاب المصغرة مجانية دون رهان."},
 "Kategori Fitur": {"en":"Feature Categories","zh":"功能类别","ar":"فئات الميزات"},
 "Mini Game": {"en":"Mini Games","zh":"小游戏","ar":"ألعاب مصغرة"},
 "Main gratis, menang dapat bonus limit": {"en":"Play free and win bonus limit","zh":"免费游玩，获胜得奖励限额","ar":"العب مجانًا واربح حدًا إضافيًا"},
 "Main gratis tanpa taruhan. Menang dapat +2 bonus limit hari ini, kalah tidak mengurangi limit kamu.": {"en":"Play free with no stake. A win gives +2 bonus limit today, and losing never reduces your limit.","zh":"免费游玩，无需下注。获胜可得今日 +2 奖励限额，失败不会扣减限额。","ar":"العب مجانًا دون رهان. الفوز يمنحك +2 حد إضافي اليوم، والخسارة لا تنقص حدك أبدًا."},
 "Hadiah menang": {"en":"Win reward","zh":"获胜奖励","ar":"مكافأة الفوز"},
 "Menang berhadiah hari ini": {"en":"Rewarded wins today","zh":"今日有奖获胜","ar":"مرات الفوز بمكافأة اليوم"},
 "Sisa hadiah hari ini": {"en":"Rewards left today","zh":"今日剩余奖励","ar":"المكافآت المتبقية اليوم"},
 "Hadiah berikutnya": {"en":"Next reward","zh":"下一次奖励","ar":"المكافأة التالية"},
 "Sekarang": {"en":"Now","zh":"现在","ar":"الآن"},
 "Besok setelah 00.00 WIB": {"en":"Tomorrow after 00:00 WIB","zh":"明天 00:00 WIB 后","ar":"غدًا بعد 00:00 WIB"},
 "Total main": {"en":"Total plays","zh":"总游玩次数","ar":"إجمالي اللعب"},
 "Total menang": {"en":"Total wins","zh":"总获胜次数","ar":"إجمالي الفوز"},
 "Dadu Kecil/Besar": {"en":"Dice Small/Big","zh":"骰子大小","ar":"النرد صغير/كبير"},
 "Mahjong Tile": {"en":"Mahjong Tile","zh":"麻将牌","ar":"بلاطة الماهجونغ"},
 "Tebak Angka": {"en":"Guess the Number","zh":"猜数字","ar":"خمّن الرقم"},
 "Batu Gunting Kertas": {"en":"Rock Paper Scissors","zh":"石头剪刀布","ar":"حجر ورقة مقص"},
 "Kuis Kilat": {"en":"Quick Quiz","zh":"快速问答","ar":"اختبار سريع"},
 "Pilih Kecil untuk hasil dadu 1-3 atau Besar untuk hasil 4-6.": {"en":"Choose Small for a dice result of 1-3 or Big for 4-6.","zh":"选择小代表骰子结果 1-3，选择大代表 4-6。","ar":"اختر صغير لنتيجة نرد 1-3 أو كبير لنتيجة 4-6."},
 "Kecil 1-3": {"en":"Small 1-3","zh":"小 1-3","ar":"صغير 1-3"},
 "Besar 4-6": {"en":"Big 4-6","zh":"大 4-6","ar":"كبير 4-6"},
 "Satu tile mahjong disembunyikan bot. Pilih tile yang menurut kamu disembunyikan.": {"en":"The bot has hidden one mahjong tile. Pick the tile you think is hidden.","zh":"机器人藏起了一张麻将牌。选择你认为被藏起的那张。","ar":"أخفى البوت بلاطة ماهجونغ واحدة. اختر البلاطة التي تظن أنها المخفية."},
 "Bot sudah memilih satu angka dari 1 sampai 10. Tebak angkanya.": {"en":"The bot has picked a number from 1 to 10. Guess it.","zh":"机器人已从 1 到 10 中选了一个数字。猜猜看。","ar":"اختار البوت رقمًا من 1 إلى 10. خمّنه."},
 "Pilih Batu, Gunting, atau Kertas. Batu mengalahkan Gunting, Gunting mengalahkan Kertas, Kertas mengalahkan Batu.": {"en":"Choose Rock, Scissors, or Paper. Rock beats Scissors, Scissors beats Paper, and Paper beats Rock.","zh":"选择石头、剪刀或布。石头胜剪刀，剪刀胜布，布胜石头。","ar":"اختر حجرًا أو مقصًا أو ورقة. الحجر يهزم المقص، والمقص يهزم الورقة، والورقة تهزم الحجر."},
 "Batu": {"en":"Rock","zh":"石头","ar":"حجر"},
 "Gunting": {"en":"Scissors","zh":"剪刀","ar":"مقص"},
 "Kertas": {"en":"Paper","zh":"布","ar":"ورقة"},
 "Pilih jawaban yang benar.": {"en":"Choose the correct answer.","zh":"选择正确答案。","ar":"اختر الإجابة الصحيحة."},
 "Pertanyaan": {"en":"Question","zh":"问题","ar":"السؤال"},
 "Kamu menang": {"en":"You win","zh":"你赢了","ar":"لقد فزت"},
 "Kamu kalah": {"en":"You lose","zh":"你输了","ar":"لقد خسرت"},
 "Hasil seri": {"en":"Draw","zh":"平局","ar":"تعادل"},
 "Pilihan kamu": {"en":"Your choice","zh":"你的选择","ar":"اختيارك"},
 "Hasil": {"en":"Result","zh":"结果","ar":"النتيجة"},
 "Hadiah diterima": {"en":"Reward received","zh":"已收到奖励","ar":"تم استلام المكافأة"},
 "Limit kamu tidak berkurang.": {"en":"Your limit was not reduced.","zh":"你的限额没有减少。","ar":"لم ينقص حدك."},
 "Hadiah hari ini sudah habis, jadi kemenangan ini tanpa bonus limit. Limit kamu tetap tidak berkurang.": {"en":"Today's rewards are used up, so this win has no bonus limit. Your limit is still not reduced.","zh":"今日奖励已用完，因此本次获胜没有奖励限额。你的限额仍不会减少。","ar":"انتهت مكافآت اليوم، لذا لا يوجد حد إضافي لهذا الفوز. حدك لا ينقص."},
 "Hadiah berikutnya masih jeda, jadi kemenangan ini tanpa bonus limit. Limit kamu tetap tidak berkurang.": {"en":"The next reward is still cooling down, so this win has no bonus limit. Your limit is still not reduced.","zh":"下一次奖励仍在冷却中，因此本次获胜没有奖励限额。你的限额仍不会减少。","ar":"المكافأة التالية ما زالت في فترة انتظار، لذا لا يوجد حد إضافي لهذا الفوز. حدك لا ينقص."},
 "Main Lagi": {"en":"Play Again","zh":"再玩一次","ar":"العب مجددًا"},
 "Menu Mini Game": {"en":"Mini Games Menu","zh":"小游戏菜单","ar":"قائمة الألعاب المصغرة"},
 "Sesi game sudah selesai atau kedaluwarsa. Mulai lagi dari menu Mini Game.": {"en":"This game session has ended or expired. Start again from the Mini Games menu.","zh":"此游戏会话已结束或过期。请从小游戏菜单重新开始。","ar":"انتهت جلسة اللعبة أو انتهت صلاحيتها. ابدأ مجددًا من قائمة الألعاب المصغرة."},
 "Bambu": {"en":"Bamboo","zh":"条","ar":"خيزران"},
 "Lingkaran": {"en":"Circles","zh":"筒","ar":"دوائر"},
 "Karakter": {"en":"Characters","zh":"万","ar":"رموز"},
 "Angin Timur": {"en":"East Wind","zh":"东风","ar":"رياح شرقية"},
 "Naga Merah": {"en":"Red Dragon","zh":"红中","ar":"تنين أحمر"},
 "Bunga": {"en":"Flower","zh":"花","ar":"زهرة"},
 "Berapa hasil 7 + 8?": {"en":"What is 7 + 8?","zh":"7 + 8 等于多少？","ar":"كم يساوي 7 + 8؟"},
 "Planet apa yang paling dekat dengan Matahari?": {"en":"Which planet is closest to the Sun?","zh":"哪颗行星离太阳最近？","ar":"ما الكوكب الأقرب إلى الشمس؟"},
 "Merkurius": {"en":"Mercury","zh":"水星","ar":"عطارد"},
 "Venus": {"en":"Venus","zh":"金星","ar":"الزهرة"},
 "Mars": {"en":"Mars","zh":"火星","ar":"المريخ"},
 "Ibu kota Indonesia apa?": {"en":"What is the capital of Indonesia?","zh":"印度尼西亚的首都是什么？","ar":"ما عاصمة إندونيسيا؟"},
 "Jakarta": {"en":"Jakarta","zh":"雅加达","ar":"جاكرتا"},
 "Bandung": {"en":"Bandung","zh":"万隆","ar":"باندونغ"},
 "Surabaya": {"en":"Surabaya","zh":"泗水","ar":"سورابايا"},
 "Berapa sisi segitiga?": {"en":"How many sides does a triangle have?","zh":"三角形有几条边？","ar":"كم عدد أضلاع المثلث؟"},
 "Air membeku pada suhu berapa derajat Celsius?": {"en":"At what temperature in Celsius does water freeze?","zh":"水在摄氏多少度结冰？","ar":"عند أي درجة مئوية يتجمد الماء؟"},
 "Bahasa pemrograman apa yang berjalan langsung di browser?": {"en":"Which programming language runs directly in the browser?","zh":"哪种编程语言可直接在浏览器中运行？","ar":"ما لغة البرمجة التي تعمل مباشرة في المتصفح؟"},

 "Daftar mini game": {"en":"Mini game list","zh":"小游戏列表","ar":"قائمة الألعاب المصغرة"},
 "Tebak hasil dadu 1-3 atau 4-6": {"en":"Guess the dice result 1-3 or 4-6","zh":"猜骰子结果 1-3 或 4-6","ar":"خمّن نتيجة النرد 1-3 أو 4-6"},
 "Tebak satu tile yang disembunyikan": {"en":"Guess the hidden tile","zh":"猜被藏起的牌","ar":"خمّن البلاطة المخفية"},
 "Tebak angka 1 sampai 10": {"en":"Guess a number from 1 to 10","zh":"猜 1 到 10 的数字","ar":"خمّن رقمًا من 1 إلى 10"},
 "Lawan pilihan bot": {"en":"Play against the bot's choice","zh":"与机器人的选择对决","ar":"العب ضد اختيار البوت"},
 "Dadu": {"en":"Dice","zh":"骰子","ar":"النرد"},
 "Angka": {"en":"Number","zh":"数字","ar":"الرقم"},
 "menit lagi": {"en":"minutes left","zh":"分钟后","ar":"دقيقة متبقية"},
 "Hadiah diterima: +2 bonus limit hari ini.": {"en":"Reward received: +2 bonus limit today.","zh":"已收到奖励：今日 +2 奖励限额。","ar":"تم استلام المكافأة: +2 حد إضافي اليوم."},
 "Sesi game sudah selesai": {"en":"Game session ended","zh":"游戏会话已结束","ar":"انتهت جلسة اللعبة"},
 "Januari": {
  "en": "January",
  "zh": "一月",
  "ar": "يناير"
 },
 "Februari": {
  "en": "February",
  "zh": "二月",
  "ar": "فبراير"
 },
 "Maret": {
  "en": "March",
  "zh": "三月",
  "ar": "مارس"
 },
 "April": {
  "en": "April",
  "zh": "四月",
  "ar": "أبريل"
 },
 "Mei": {
  "en": "May",
  "zh": "五月",
  "ar": "مايو"
 },
 "Juni": {
  "en": "June",
  "zh": "六月",
  "ar": "يونيو"
 },
 "Juli": {
  "en": "July",
  "zh": "七月",
  "ar": "يوليو"
 },
 "Agustus": {
  "en": "August",
  "zh": "八月",
  "ar": "أغسطس"
 },
 "September": {
  "en": "September",
  "zh": "九月",
  "ar": "سبتمبر"
 },
 "Oktober": {
  "en": "October",
  "zh": "十月",
  "ar": "أكتوبر"
 },
 "November": {
  "en": "November",
  "zh": "十一月",
  "ar": "نوفمبر"
 },
 "Desember": {
  "en": "December",
  "zh": "十二月",
  "ar": "ديسمبر"
 },
 "Rendah (di luar data)": {
  "en": "Low (outside data)",
  "zh": "低（数据范围外）",
  "ar": "منخفض (خارج البيانات)"
 },
 "Tinggi": {
  "en": "High",
  "zh": "高",
  "ar": "مرتفع"
 },
 "Sedang": {
  "en": "Medium",
  "zh": "中",
  "ar": "متوسط"
 },
 "Rendah": {
  "en": "Low",
  "zh": "低",
  "ar": "منخفض"
 },
 "Merah": {
  "en": "Red",
  "zh": "红色",
  "ar": "أحمر"
 },
 "Oranye": {
  "en": "Orange",
  "zh": "橙色",
  "ar": "برتقالي"
 },
 "Ungu": {
  "en": "Purple",
  "zh": "紫色",
  "ar": "بنفسجي"
 },
 "Hijau": {
  "en": "Green",
  "zh": "绿色",
  "ar": "أخضر"
 },
 "Cyan": {
  "en": "Cyan",
  "zh": "青色",
  "ar": "سماوي"
 },
 "Biru": {
  "en": "Blue",
  "zh": "蓝色",
  "ar": "أزرق"
 },
 "Pink": {
  "en": "Pink",
  "zh": "粉色",
  "ar": "وردي"
 },
 "Warna ": {
  "en": "Color ",
  "zh": "颜色 ",
  "ar": "اللون "
 },
 "User Normal": {
  "en": "Normal User",
  "zh": "普通用户",
  "ar": "مستخدم عادي"
 },
 "DC tidak terdeteksi": {
  "en": "DC not detected",
  "zh": "未检测到数据中心",
  "ar": "لم يتم اكتشاف مركز البيانات"
 },
 "Tidak": {
  "en": "No",
  "zh": "否",
  "ar": "لا"
 },
 "Ya": {
  "en": "Yes",
  "zh": "是",
  "ar": "نعم"
 },
 "NAMA LENGKAP": {
  "en": "FULL NAME",
  "zh": "全名",
  "ar": "الاسم الكامل"
 },
 "WARNA PROFIL": {
  "en": "PROFILE COLOR",
  "zh": "资料颜色",
  "ar": "لون الملف الشخصي"
 },
 "STATUS AKUN": {
  "en": "ACCOUNT STATUS",
  "zh": "账号状态",
  "ar": "حالة الحساب"
 },
 "ESTIMASI BUAT": {
  "en": "ESTIMATED CREATION",
  "zh": "预估创建时间",
  "ar": "الإنشاء التقديري"
 },
 "Peringkat referral, generate, aktivasi email sendiri, poin": {
  "en": "Referral, generate, own-email activation, and point rankings",
  "zh": "推荐、生成、自己邮箱激活和积分排名",
  "ar": "ترتيب الإحالة والإنشاء وتفعيل البريد الخاص والنقاط"
 },
 "Kartu ID Telegram. Ketuk ID untuk menyalin, atau pakai tombol Salin di bawah.": {
  "en": "Telegram ID card. Tap the ID to copy it, or use the Copy button below.",
  "zh": "Telegram ID 卡。点按 ID 即可复制，或使用下方的复制按钮。",
  "ar": "بطاقة معرف تيليغرام. اضغط على المعرف لنسخه، أو استخدم زر النسخ بالأسفل."
 },
 "Ketuk ID untuk menyalin, atau pakai tombol Salin di bawah.": {
  "en": "Tap the ID to copy it, or use the Copy button below.",
  "zh": "点按 ID 即可复制，或使用下方的复制按钮。",
  "ar": "اضغط على المعرف لنسخه، أو استخدم زر النسخ بالأسفل."
 },
 "Cek ID Saya": {
  "en": "Check My ID",
  "zh": "查看我的 ID",
  "ar": "تحقق من معرفي"
 },
 "Cek ID User Lain": {
  "en": "Check Another User's ID",
  "zh": "查看其他用户的 ID",
  "ar": "تحقق من معرف مستخدم آخر"
 },
 "Pilih User / Bot / Group / Channel": {
  "en": "Choose User / Bot / Group / Channel",
  "zh": "选择用户 / 机器人 / 群组 / 频道",
  "ar": "اختر مستخدمًا / روبوتًا / مجموعة / قناة"
 },
 "Cek ID Telegram": {
  "en": "Check Telegram ID",
  "zh": "查看 Telegram ID",
  "ar": "تحقق من معرف تيليغرام"
 },
 "Lihat kartu ID kamu, atau cek kartu ID pengguna Telegram lain.": {
  "en": "View your ID card, or check another Telegram user's ID card.",
  "zh": "查看你的 ID 卡，或查看其他 Telegram 用户的 ID 卡。",
  "ar": "اعرض بطاقة معرفك، أو تحقق من بطاقة معرف مستخدم تيليغرام آخر."
 },
 "Kartu ID akun kamu": {
  "en": "Your account ID card",
  "zh": "你的账户 ID 卡",
  "ar": "بطاقة معرف حسابك"
 },
 "Kirim @username, ID Telegram, forward pesan target, atau share kontak target": {
  "en": "Send an @username, Telegram ID, forward the target's message, or share the target's contact",
  "zh": "发送 @用户名、Telegram ID、转发目标消息，或分享目标联系人",
  "ar": "أرسل @اسم المستخدم أو معرف تيليغرام، أو أعد توجيه رسالة الهدف، أو شارك جهة اتصال الهدف"
 },
 "Pilih Chat": {
  "en": "Choose Chat",
  "zh": "选择聊天",
  "ar": "اختر محادثة"
 },
 "Pilih user, bot, group, atau channel dari daftar kontak Telegram kamu": {
  "en": "Choose a user, bot, group, or channel from your Telegram contacts list",
  "zh": "从你的 Telegram 联系人列表中选择用户、机器人、群组或频道",
  "ar": "اختر مستخدمًا أو روبوتًا أو مجموعة أو قناة من قائمة جهات اتصال تيليغرام لديك"
 },
 "Kartu berisi foto profil, nama, ID, username, data center, warna profil, Premium, status akun, dan estimasi tanggal buat.": {
  "en": "The card contains the profile photo, name, ID, username, data center, profile color, Premium, account status, and estimated creation date.",
  "zh": "卡片包含头像、名称、ID、用户名、数据中心、资料颜色、Premium、账户状态和预估创建日期。",
  "ar": "تحتوي البطاقة على صورة الملف الشخصي والاسم والمعرف واسم المستخدم ومركز البيانات ولون الملف الشخصي وPremium وحالة الحساب وتاريخ الإنشاء التقديري."
 },
 "Lihat kartu ID kamu, atau cek pengguna lain.": {
  "en": "View your ID card, or check another user.",
  "zh": "查看你的 ID 卡，或查看其他用户。",
  "ar": "اعرض بطاقة معرفك، أو تحقق من مستخدم آخر."
 },
 "Pilih di bawah.": {
  "en": "Choose below.",
  "zh": "请在下方选择。",
  "ar": "اختر من الأسفل."
 },
 "Pilih User": {
  "en": "Choose User",
  "zh": "选择用户",
  "ar": "اختر مستخدمًا"
 },
 "Pilih Bot": {
  "en": "Choose Bot",
  "zh": "选择机器人",
  "ar": "اختر روبوتًا"
 },
 "Pilih Group": {
  "en": "Choose Group",
  "zh": "选择群组",
  "ar": "اختر مجموعة"
 },
 "Pilih Channel": {
  "en": "Choose Channel",
  "zh": "选择频道",
  "ar": "اختر قناة"
 },
 "Pilih user, bot, group, atau channel": {
  "en": "Choose a user, bot, group, or channel",
  "zh": "选择用户、机器人、群组或频道",
  "ar": "اختر مستخدمًا أو روبوتًا أو مجموعة أو قناة"
 },
 "Tekan tombol di bawah, lalu pilih dari daftar Telegram kamu:": {
  "en": "Press a button below, then choose from your Telegram list:",
  "zh": "按下方按钮，然后从你的 Telegram 列表中选择：",
  "ar": "اضغط على زر بالأسفل، ثم اختر من قائمة تيليغرام لديك:"
 },
 "untuk kontak,": {
  "en": "for contacts,",
  "zh": "用于联系人，",
  "ar": "لجهات الاتصال،"
 },
 "untuk bot,": {
  "en": "for bots,",
  "zh": "用于机器人，",
  "ar": "للروبوتات،"
 },
 "untuk group,": {
  "en": "for groups,",
  "zh": "用于群组，",
  "ar": "للمجموعات،"
 },
 "untuk channel.": {
  "en": "for channels.",
  "zh": "用于频道。",
  "ar": "للقنوات."
 },
 "Tekan": {
  "en": "Press",
  "zh": "按",
  "ar": "اضغط"
 },
 "untuk kembali.": {
  "en": "to go back.",
  "zh": "即可返回。",
  "ar": "للعودة."
 },
 "Picker ditutup.": {
  "en": "Picker closed.",
  "zh": "选择器已关闭。",
  "ar": "تم إغلاق أداة الاختيار."
 },
 "NAMA CHANNEL": {
  "en": "CHANNEL NAME",
  "zh": "频道名称",
  "ar": "اسم القناة"
 },
 "NAMA GROUP": {
  "en": "GROUP NAME",
  "zh": "群组名称",
  "ar": "اسم المجموعة"
 },
 "TIPE": {
  "en": "TYPE",
  "zh": "类型",
  "ar": "النوع"
 },
 "JUMLAH MEMBER": {
  "en": "MEMBER COUNT",
  "zh": "成员数量",
  "ar": "عدد الأعضاء"
 },
 "Salin ID": {
  "en": "Copy ID",
  "zh": "复制 ID",
  "ar": "نسخ المعرف"
 },
 "Salin Username": {
  "en": "Copy Username",
  "zh": "复制用户名",
  "ar": "نسخ اسم المستخدم"
 },
 "Tipe": {
  "en": "Type",
  "zh": "类型",
  "ar": "النوع"
 },
 "Member": {
  "en": "Members",
  "zh": "成员",
  "ar": "الأعضاء"
 },
 "Estimasi Buat": {
  "en": "Estimated Creation",
  "zh": "预估创建时间",
  "ar": "الإنشاء التقديري"
 },
 "Nama Channel": {
  "en": "Channel Name",
  "zh": "频道名称",
  "ar": "اسم القناة"
 },
 "Nama Group": {
  "en": "Group Name",
  "zh": "群组名称",
  "ar": "اسم المجموعة"
 },
 "Warna Profil": {
  "en": "Profile Color",
  "zh": "资料颜色",
  "ar": "لون الملف الشخصي"
 },
 "Jumlah Member": {
  "en": "Member Count",
  "zh": "成员数量",
  "ar": "عدد الأعضاء"
 },
 "Rentang Kemungkinan": {
  "en": "Possible Range",
  "zh": "可能范围",
  "ar": "النطاق المحتمل"
 },
 "Keyakinan Estimasi": {
  "en": "Estimate Confidence",
  "zh": "预估可信度",
  "ar": "ثقة التقدير"
 },
 "Memproses pilihan kamu...": {
  "en": "Processing your selection...",
  "zh": "正在处理你的选择...",
  "ar": "جارٍ معالجة اختيارك..."
 },
 "Pilihan user tidak terbaca. Coba Pilih Chat lagi.": {
  "en": "The user selection could not be read. Try Choose Chat again.",
  "zh": "无法读取所选用户。请再次尝试选择聊天。",
  "ar": "تعذر قراءة اختيار المستخدم. حاول اختيار محادثة مرة أخرى."
 },
 "Pilihan chat tidak terbaca. Coba Pilih Chat lagi.": {
  "en": "The chat selection could not be read. Try Choose Chat again.",
  "zh": "无法读取所选聊天。请再次尝试选择聊天。",
  "ar": "تعذر قراءة اختيار المحادثة. حاول اختيار محادثة مرة أخرى."
 },
 "Kirim salah satu cara ini ke chat ini:": {
  "en": "Send one of these to this chat:",
  "zh": "将以下任一内容发送到此聊天：",
  "ar": "أرسل أحد هذه إلى هذه المحادثة:"
 },
 "@username pengguna Telegram": {
  "en": "A Telegram user's @username",
  "zh": "Telegram 用户的 @用户名",
  "ar": "@اسم مستخدم تيليغرام"
 },
 "ID Telegram numerik": {
  "en": "Numeric Telegram ID",
  "zh": "数字 Telegram ID",
  "ar": "معرف تيليغرام الرقمي"
 },
 "Forward pesan dari target ke bot ini": {
  "en": "Forward a message from the target to this bot",
  "zh": "将目标的消息转发给此机器人",
  "ar": "أعد توجيه رسالة من الهدف إلى هذا الروبوت"
 },
 "Share kontak target ke bot ini": {
  "en": "Share the target's contact with this bot",
  "zh": "将目标联系人分享给此机器人",
  "ar": "شارك جهة اتصال الهدف مع هذا الروبوت"
 },
 "Contoh username": {
  "en": "Example username",
  "zh": "用户名示例",
  "ar": "مثال على اسم المستخدم"
 },
 "Contoh link": {
  "en": "Example link",
  "zh": "链接示例",
  "ar": "مثال على الرابط"
 },
 "Contoh ID": {
  "en": "Example ID",
  "zh": "ID 示例",
  "ar": "مثال على المعرف"
 },
 "Username user pribadi yang belum pernah interaksi dengan bot ini kadang tidak bisa di-resolve Telegram dari username saja. Kalau itu terjadi, forward pesan target atau share kontaknya, bot langsung bisa membuat kartunya.": {
  "en": "A private user's username who has never interacted with this bot sometimes cannot be resolved by Telegram from the username alone. If that happens, forward the target's message or share their contact and the bot can create the card right away.",
  "zh": "从未与此机器人互动过的私人用户，有时 Telegram 无法仅凭用户名解析。如遇此情况，请转发目标消息或分享其联系人，机器人即可立即生成卡片。",
  "ar": "أحيانًا لا يستطيع تيليغرام حل اسم مستخدم خاص لم يتفاعل من قبل مع هذا الروبوت من اسم المستخدم وحده. إذا حدث ذلك، أعد توجيه رسالة الهدف أو شارك جهة اتصاله وسيتمكن الروبوت من إنشاء البطاقة فورًا."
 },
 "Kirim": {
  "en": "Send",
  "zh": "发送",
  "ar": "أرسل"
 },
 ", ID Telegram, forward pesan dari target, atau share kontak target ke chat ini.": {
  "en": ", a Telegram ID, forward a message from the target, or share the target's contact to this chat.",
  "zh": "、Telegram ID、转发目标消息，或将目标联系人分享到此聊天。",
  "ar": "، أو معرف تيليغرام، أو أعد توجيه رسالة من الهدف، أو شارك جهة اتصال الهدف في هذه المحادثة."
 },
 "Contoh:": {
  "en": "Example:",
  "zh": "示例：",
  "ar": "مثال:"
 },
 "atau ID": {
  "en": "or ID",
  "zh": "或 ID",
  "ar": "أو المعرف"
 },
 "Itu channel atau grup, bukan akun pengguna. Kartu ID hanya bisa untuk pengguna atau bot Telegram.": {
  "en": "That is a channel or group, not a user account. ID cards are only for Telegram users or bots.",
  "zh": "那是频道或群组，不是用户账户。ID 卡仅适用于 Telegram 用户或机器人。",
  "ar": "هذا قناة أو مجموعة، وليس حساب مستخدم. بطاقات المعرف مخصصة لمستخدمي أو روبوتات تيليغرام فقط."
 },
 "Format tidak valid. Kirim @username, t.me/username, ID Telegram, forward pesan target, atau share kontak target.": {
  "en": "Invalid format. Send an @username, t.me/username, Telegram ID, forward the target's message, or share the target's contact.",
  "zh": "格式无效。请发送 @用户名、t.me/用户名、Telegram ID、转发目标消息，或分享目标联系人。",
  "ar": "تنسيق غير صالح. أرسل @اسم المستخدم أو t.me/اسم المستخدم أو معرف تيليغرام، أو أعد توجيه رسالة الهدف، أو شارك جهة اتصال الهدف."
 },
 "Pengguna dari pesan/kontak itu tidak bisa dibaca. Coba forward pesan lain dari target atau kirim ID Telegram-nya.": {
  "en": "The user from that message/contact could not be read. Try forwarding another message from the target or send their Telegram ID.",
  "zh": "无法读取该消息/联系人中的用户。请尝试转发目标的其他消息，或发送其 Telegram ID。",
  "ar": "تعذر قراءة المستخدم من تلك الرسالة/جهة الاتصال. حاول إعادة توجيه رسالة أخرى من الهدف أو أرسل معرف تيليغرام الخاص به."
 },
 "Pengguna tidak bisa diakses bot ini. Coba forward pesan target atau share kontaknya.": {
  "en": "This bot cannot access that user. Try forwarding the target's message or sharing their contact.",
  "zh": "此机器人无法访问该用户。请尝试转发目标消息或分享其联系人。",
  "ar": "لا يستطيع هذا الروبوت الوصول إلى ذلك المستخدم. حاول إعادة توجيه رسالة الهدف أو مشاركة جهة اتصاله."
 },
 "Pesan itu diteruskan dengan privasi forward tersembunyi, jadi pengirim aslinya tidak diberikan Telegram ke bot. Solusinya: share kontak target, kirim ID Telegram numeriknya, atau target pernah start bot ini dulu.": {
  "en": "That message was forwarded with hidden forwarding privacy, so Telegram does not give the original sender to the bot. Solution: share the target's contact, send their numeric Telegram ID, or have the target start this bot first.",
  "zh": "该消息以隐藏转发隐私方式转发，因此 Telegram 不会向机器人提供原始发送者。解决方法：分享目标联系人、发送其数字 Telegram ID，或让目标先启动此机器人。",
  "ar": "أُعيد توجيه تلك الرسالة مع إخفاء خصوصية إعادة التوجيه، لذا لا يعطي تيليغرام المرسل الأصلي للروبوت. الحل: شارك جهة اتصال الهدف، أو أرسل معرف تيليغرام الرقمي الخاص به، أو اجعل الهدف يبدأ هذا الروبوت أولًا."
 },
 "Pesan itu berasal dari channel atau grup, bukan akun pengguna. Forward pesan yang dikirim langsung oleh target, atau share kontak target.": {
  "en": "That message came from a channel or group, not a user account. Forward a message sent directly by the target, or share the target's contact.",
  "zh": "该消息来自频道或群组，不是用户账户。请转发目标直接发送的消息，或分享目标联系人。",
  "ar": "جاءت تلك الرسالة من قناة أو مجموعة، وليس من حساب مستخدم. أعد توجيه رسالة أرسلها الهدف مباشرة، أو شارك جهة اتصال الهدف."
 },
 "Kontak itu tidak punya ID Telegram yang bisa dibaca bot, kemungkinan hanya kontak nomor telepon. Solusinya: forward pesan target ke bot ini atau kirim ID Telegram numeriknya.": {
  "en": "That contact has no Telegram ID the bot can read; it is probably only a phone-number contact. Solution: forward the target's message to this bot or send their numeric Telegram ID.",
  "zh": "该联系人没有机器人可读取的 Telegram ID，可能只是电话号码联系人。解决方法：将目标消息转发给此机器人，或发送其数字 Telegram ID。",
  "ar": "ليس لدى جهة الاتصال تلك معرف تيليغرام يمكن للروبوت قراءته؛ ربما هي جهة اتصال برقم هاتف فقط. الحل: أعد توجيه رسالة الهدف إلى هذا الروبوت أو أرسل معرف تيليغرام الرقمي الخاص به."
 },
 "Coba Lagi": {
  "en": "Try Again",
  "zh": "重试",
  "ar": "حاول مرة أخرى"
 },
 "Nama Lengkap": {
  "en": "Full Name",
  "zh": "全名",
  "ar": "الاسم الكامل"
 },
 "Status Akun": {
  "en": "Account Status",
  "zh": "账户状态",
  "ar": "حالة الحساب"
 },
 "Pengguna:": {
  "en": "User:",
  "zh": "用户：",
  "ar": "المستخدم:"
 },
 "Owner/Admin tanpa batas: kamu bisa transfer berapa pun, saldo tidak berkurang. Limit yang diterima penerima berlaku hari ini dan reset 00.00 WIB.": {
  "en": "Owner/Admin unlimited: you can transfer any amount and your balance is not deducted. Limit received by the recipient is valid today and resets at 00:00 WIB.",
  "zh": "所有者/管理员无限制：你可以转移任意数量，余额不会扣除。接收者收到的额度今日有效，并在 00:00 WIB 重置。",
  "ar": "المالك/المشرف غير محدود: يمكنك تحويل أي مبلغ دون خصم من رصيدك. الحد الذي يتلقاه المستلم صالح اليوم ويُعاد تعيينه في 00:00 WIB."
 },
 "Tanpa batas (Unlimited)": {
  "en": "Unlimited",
  "zh": "无限制",
  "ar": "غير محدود"
 },
 "Langkah 1: kirim username atau ID Telegram penerima saja.": {
  "en": "Step 1: send only the recipient's username or Telegram ID.",
  "zh": "第 1 步：只发送接收者的用户名或 Telegram ID。",
  "ar": "الخطوة 1: أرسل اسم مستخدم المستلم أو معرف تيليغرام فقط."
 },
 "Langkah 2: kirim jumlah limit saja.": {
  "en": "Step 2: send only the limit amount.",
  "zh": "第 2 步：只发送额度数量。",
  "ar": "الخطوة 2: أرسل مبلغ الحد فقط."
 },
 "Penerima ditemukan. Sekarang kirim jumlah limit yang mau ditransfer.": {
  "en": "Recipient found. Now send the limit amount to transfer.",
  "zh": "已找到接收者。现在发送要转移的额度数量。",
  "ar": "تم العثور على المستلم. الآن أرسل مبلغ الحد المراد تحويله."
 },
 "Contoh jumlah: 100": {
  "en": "Example amount: 100",
  "zh": "数量示例：100",
  "ar": "مثال على المبلغ: 100"
 },
 "Jumlah tidak valid. Kirim angka bulat positif saja, contoh 100.": {
  "en": "Invalid amount. Send a positive whole number only, e.g. 100.",
  "zh": "数量无效。只发送正整数，例如 100。",
  "ar": "مبلغ غير صالح. أرسل رقمًا صحيحًا موجبًا فقط، مثال 100."
 },
 "Submit": {
  "en": "Submit",
  "zh": "提交",
  "ar": "إرسال"
 },
 "Periksa penerima dan jumlahnya, lalu tekan Submit. Transfer yang sudah terkirim tidak bisa dibatalkan.": {
  "en": "Check the recipient and amount, then press Submit. A sent transfer cannot be cancelled.",
  "zh": "检查接收者和数量，然后按提交。已发送的转移无法取消。",
  "ar": "تحقق من المستلم والمبلغ، ثم اضغط إرسال. لا يمكن إلغاء تحويل تم إرساله."
 },
 "Role kamu tanpa batas, jadi yang bisa ditransfer hanya bonus limit hari ini yang benar-benar kamu miliki. Kuota tanpa batas tidak bisa dicetak jadi saldo transfer.": {
  "en": "Your role is unlimited, so only today's bonus limit that you actually have can be transferred. Unlimited quota cannot be turned into transfer balance.",
  "zh": "你的角色为无限制，因此只能转移你实际拥有的今日奖励额度。无限制配额不能变成可转移余额。",
  "ar": "دورك غير محدود، لذا لا يمكن تحويل سوى حد المكافأة لليوم الذي تمتلكه فعليًا. لا يمكن تحويل الحصة غير المحدودة إلى رصيد قابل للتحويل."
 },
 "Saldo transfer adalah sisa limit hari ini kamu. Limit yang diterima penerima berlaku hari ini dan reset 00.00 WIB.": {
  "en": "Your transfer balance is your remaining limit today. Limit received by the recipient is valid today and resets at 00:00 WIB.",
  "zh": "可转移余额是你今日的剩余额度。接收者收到的额度今日有效，并在 00:00 WIB 重置。",
  "ar": "رصيد التحويل هو حدك المتبقي اليوم. الحد الذي يتلقاه المستلم صالح اليوم ويُعاد تعيينه في 00:00 WIB."
 },
 "Kirim limit ke pengguna lain bebas tanpa batas jumlah, frekuensi, biaya, dan jeda.": {
  "en": "Send limit to other users freely with no limit on amount, frequency, fees, or cooldown.",
  "zh": "可自由向其他用户发送额度，不限金额、次数、费用和冷却时间。",
  "ar": "أرسل الحد إلى مستخدمين آخرين بحرية دون حد للمبلغ أو التكرار أو الرسوم أو فترة الانتظار."
 },
 "Saldo bisa ditransfer": {
  "en": "Transferable balance",
  "zh": "可转移余额",
  "ar": "الرصيد القابل للتحويل"
 },
 "Cara Transfer": {
  "en": "How to Transfer",
  "zh": "转移方法",
  "ar": "طريقة التحويل"
 },
 "Kirim ID Telegram atau username penerima dan jumlahnya.": {
  "en": "Send the recipient's Telegram ID or username and the amount.",
  "zh": "发送接收者的 Telegram ID 或用户名及金额。",
  "ar": "أرسل معرف تيليغرام للمستلم أو اسم المستخدم والمبلغ."
 },
 "Contoh: 123456789 5": {
  "en": "Example: 123456789 5",
  "zh": "示例：123456789 5",
  "ar": "مثال: 123456789 5"
 },
 "Contoh: @username 10": {
  "en": "Example: @username 10",
  "zh": "示例：@username 10",
  "ar": "مثال: @username 10"
 },
 "Penerima harus sudah pernah membuka bot ini.": {
  "en": "The recipient must have opened this bot before.",
  "zh": "接收者必须曾经打开过此机器人。",
  "ar": "يجب أن يكون المستلم قد فتح هذا الروبوت من قبل."
 },
 "Periksa layar konfirmasi, lalu tekan Kirim Sekarang.": {
  "en": "Check the confirmation screen, then press Send Now.",
  "zh": "检查确认界面，然后按立即发送。",
  "ar": "تحقق من شاشة التأكيد، ثم اضغط إرسال الآن."
 },
 "Kirim ID Telegram atau username penerima dan jumlahnya.\\nContoh:": {
  "en": "Send the recipient's Telegram ID or username and the amount.\\nExample:",
  "zh": "发送接收者的 Telegram ID 或用户名及金额。\\n示例：",
  "ar": "أرسل معرف تيليغرام للمستلم أو اسم المستخدم والمبلغ.\\nمثال:"
 },
 "Penerima tidak ditemukan. Penerima harus sudah pernah membuka bot ini, lalu kirim ID Telegram atau username-nya yang benar.": {
  "en": "Recipient not found. The recipient must have opened this bot before; then send their correct Telegram ID or username.",
  "zh": "未找到接收者。接收者必须曾经打开过此机器人，然后发送其正确的 Telegram ID 或用户名。",
  "ar": "لم يتم العثور على المستلم. يجب أن يكون المستلم قد فتح هذا الروبوت من قبل، ثم أرسل معرف تيليغرام أو اسم المستخدم الصحيح."
 },
 "Tidak bisa transfer ke diri sendiri.": {
  "en": "You cannot transfer to yourself.",
  "zh": "不能转账给自己。",
  "ar": "لا يمكنك التحويل إلى نفسك."
 },
 "Penerima sedang diblokir admin.": {
  "en": "The recipient is currently blocked by the admin.",
  "zh": "接收者目前已被管理员封禁。",
  "ar": "المستلم محظور حاليًا من قبل المشرف."
 },
 "Kirim Sekarang": {
  "en": "Send Now",
  "zh": "立即发送",
  "ar": "إرسال الآن"
 },
 "Konfirmasi Transfer Limit": {
  "en": "Confirm Limit Transfer",
  "zh": "确认转移额度",
  "ar": "تأكيد تحويل الحد"
 },
 "Ke": {
  "en": "To",
  "zh": "至",
  "ar": "إلى"
 },
 "Jumlah": {
  "en": "Amount",
  "zh": "数量",
  "ar": "المبلغ"
 },
 "Saldo kamu sekarang": {
  "en": "Your current balance",
  "zh": "你当前的余额",
  "ar": "رصيدك الحالي"
 },
 "Saldo kamu setelah transfer": {
  "en": "Your balance after transfer",
  "zh": "转移后你的余额",
  "ar": "رصيدك بعد التحويل"
 },
 "Berlaku penerima": {
  "en": "Valid for recipient",
  "zh": "接收者有效期",
  "ar": "صالح للمستلم"
 },
 "Hari ini, reset 00.00 WIB": {
  "en": "Today, resets at 00:00 WIB",
  "zh": "今天，00:00 WIB 重置",
  "ar": "اليوم، يُعاد ضبطه في 00:00 WIB"
 },
 "Periksa penerima dan jumlahnya. Transfer yang sudah terkirim tidak bisa dibatalkan.": {
  "en": "Check the recipient and amount. A sent transfer cannot be cancelled.",
  "zh": "请检查接收者和金额。已发送的转移无法取消。",
  "ar": "تحقق من المستلم والمبلغ. لا يمكن إلغاء تحويل تم إرساله."
 },
 "Saldo kamu:": {
  "en": "Your balance:",
  "zh": "你的余额：",
  "ar": "رصيدك:"
 },
 "menjadi": {
  "en": "becomes",
  "zh": "变为",
  "ar": "يصبح"
 },
 "Transfer yang sudah terkirim tidak bisa dibatalkan.": {
  "en": "A sent transfer cannot be cancelled.",
  "zh": "已发送的转移无法取消。",
  "ar": "لا يمكن إلغاء تحويل تم إرساله."
 },
 "Format tidak valid. Kirim ID Telegram atau username penerima dan jumlahnya, contoh 123456789 5 atau @username 10.": {
  "en": "Invalid format. Send the recipient's Telegram ID or username and the amount, e.g. 123456789 5 or @username 10.",
  "zh": "格式无效。请发送接收者的 Telegram ID 或用户名及金额，例如 123456789 5 或 @username 10。",
  "ar": "تنسيق غير صالح. أرسل معرف تيليغرام للمستلم أو اسم المستخدم والمبلغ، مثال 123456789 5 أو @username 10."
 },
 "Minggu": {
  "en": "Sunday",
  "zh": "星期日",
  "ar": "الأحد"
 },
 "Senin": {
  "en": "Monday",
  "zh": "星期一",
  "ar": "الاثنين"
 },
 "Selasa": {
  "en": "Tuesday",
  "zh": "星期二",
  "ar": "الثلاثاء"
 },
 "Rabu": {
  "en": "Wednesday",
  "zh": "星期三",
  "ar": "الأربعاء"
 },
 "Kamis": {
  "en": "Thursday",
  "zh": "星期四",
  "ar": "الخميس"
 },
 "Jumat": {
  "en": "Friday",
  "zh": "星期五",
  "ar": "الجمعة"
 },
 "Sabtu": {
  "en": "Saturday",
  "zh": "星期六",
  "ar": "السبت"
 },
 "pukul": {
  "en": "at",
  "zh": "于",
  "ar": "في الساعة"
 },
 "dari": {
  "en": "of",
  "zh": "/",
  "ar": "من"
 },
 "Riwayat:": {
  "en": "History:",
  "zh": "记录：",
  "ar": "السجل:"
 },
 "Cara Penggunaan": {
  "en": "How to Use",
  "zh": "使用方法",
  "ar": "طريقة الاستخدام"
 },
 "1. Generate Akun Premium": {
  "en": "1. Generate a Premium Account",
  "zh": "1. 生成 Premium 账户",
  "ar": "1. إنشاء حساب Premium"
 },
 "Tekan Generate, pilih provider, pilih jumlah (1 sampai": {
  "en": "Press Generate, choose a provider, choose the amount (1 to",
  "zh": "按生成，选择提供商，选择数量（1 到",
  "ar": "اضغط إنشاء، واختر مزودًا، واختر العدد (من 1 إلى"
 },
 "Akun dibuat dan Premium langsung aktif. Hasil berisi email dan tombol Buka Inbox di Bot, Buka di Provider, Salin Email, dan Salin Link Inbox. Inbox bisa dibaca langsung di Telegram, lengkap dengan kode dan link aktivasi. Simpan emailnya, itu akun kamu.": {
  "en": "The account is created and Premium is active immediately. The result contains the email and Open Inbox in Bot, Open at Provider, Copy Email, and Copy Inbox Link buttons. The inbox can be read directly in Telegram, complete with codes and activation links. Save the email; it is your account.",
  "zh": "账户创建后 Premium 立即激活。结果包含邮箱以及在机器人中打开收件箱、在提供商处打开、复制邮箱和复制收件箱链接按钮。收件箱可直接在 Telegram 中阅读，包含验证码和激活链接。请保存邮箱，那是你的账户。",
  "ar": "يتم إنشاء الحساب ويصبح Premium نشطًا فورًا. تحتوي النتيجة على البريد الإلكتروني وأزرار فتح صندوق الوارد في الروبوت، والفتح لدى المزود، ونسخ البريد، ونسخ رابط صندوق الوارد. يمكن قراءة صندوق الوارد مباشرة في تيليغرام، مع الرموز وروابط التفعيل. احفظ البريد الإلكتروني؛ إنه حسابك."
 },
 "2. Aktivasi Email Sendiri": {
  "en": "2. Activate Own Email",
  "zh": "2. 激活自己的邮箱",
  "ar": "2. تفعيل بريدك الإلكتروني"
 },
 "Tekan Aktivasi, kirim alamat email kamu.": {
  "en": "Tap Activate and send your email address.",
  "zh": "点击激活，发送你的邮箱地址。",
  "ar": "اضغط تفعيل وأرسل عنوان بريدك الإلكتروني."
 },
 "Aktivasi email sendiri dikirim ke email itu.": {
  "en": "The magic link is sent to that email.",
  "zh": "魔法链接会发送到该邮箱。",
  "ar": "يُرسل الرابط السحري إلى ذلك البريد."
 },
 "Buka inbox atau spam, salin link-nya, kirim balik ke bot ini. Premium langsung aktif di email kamu.": {
  "en": "Open the inbox or spam folder, copy the link, and send it back to this bot. Premium becomes active on your email immediately.",
  "zh": "打开收件箱或垃圾邮件，复制链接，并将其发回此机器人。Premium 会立即在你的邮箱上激活。",
  "ar": "افتح صندوق الوارد أو البريد المزعج، وانسخ الرابط، وأرسله مرة أخرى إلى هذا الروبوت. يصبح Premium نشطًا على بريدك فورًا."
 },
 "3. Cek Status Premium": {
  "en": "3. Check Premium Status",
  "zh": "3. 查看 Premium 状态",
  "ar": "3. التحقق من حالة Premium"
 },
 "Kirim alamat email, bot memeriksa riwayat akun kamu di bot ini.": {
  "en": "Send an email address and the bot checks your account history in this bot.",
  "zh": "发送邮箱地址，机器人会检查你在此机器人中的账户记录。",
  "ar": "أرسل عنوان بريد إلكتروني وسيتحقق الروبوت من سجل حسابك في هذا الروبوت."
 },
 "4. Bonus Harian, Redeem, Leaderboard": {
  "en": "4. Daily Bonus, Redeem, Leaderboard",
  "zh": "4. 每日奖励、兑换、排行榜",
  "ar": "4. المكافأة اليومية والاستبدال ولوحة الصدارة"
 },
 "Di menu Fitur ada Klaim Bonus Harian untuk bonus limit tiap hari plus streak, Kode Redeem untuk menukar kode dari admin jadi poin atau bonus limit (kode baru diumumkan otomatis ke semua user dengan button Copy Kode + Redeem manual), dan Leaderboard peringkat Referral, Generate, Aktivasi Email Sendiri, dan Poin dengan tombol kategori serta Back dan Next.": {
  "en": "In the Features menu there is Claim Daily Bonus for a daily limit bonus plus streak, Redeem Code to exchange admin codes for points or bonus limit (new codes are announced automatically to all users with a one-tap Redeem Now button), and a Leaderboard for Referral, Generate, Activate Own Email, and Points rankings with category buttons plus Back and Next.",
  "zh": "功能菜单中有领取每日奖励，可获得每日额度奖励和连续签到；兑换码可将管理员代码兑换为积分或奖励额度（新代码会自动通知所有用户，并带一键立即兑换按钮）；排行榜包含推荐、生成、激活自己的邮箱和积分排名，并有类别按钮以及返回和下一页。",
  "ar": "في قائمة الميزات يوجد المطالبة بالمكافأة اليومية للحصول على مكافأة حد يومية بالإضافة إلى سلسلة، ورمز الاسترداد لاستبدال رموز المسؤول بنقاط أو حد إضافي (تُعلن الرموز الجديدة تلقائيًا لجميع المستخدمين مع زر استرد الآن بضغطة واحدة)، ولوحة صدارة لتصنيفات الإحالة والإنشاء وتفعيل بريدك الإلكتروني والنقاط مع أزرار فئات بالإضافة إلى رجوع والتالي."
 },
 "5. Transfer Limit dan Cek ID": {
  "en": "5. Transfer Limit and Check ID",
  "zh": "5. 转账限额与查看 ID",
  "ar": "5. تحويل الحد والتحقق من المعرف"
 },
 "Di menu Fitur ada Transfer Limit untuk mengirim limit ke pengguna lain bebas tanpa batas jumlah, frekuensi, biaya, dan jeda.": {
  "en": "In the Features menu there is Transfer Limit to send limit to other users freely with no limit on amount, frequency, fees, or cooldown.",
  "zh": "功能菜单中有转移额度，可自由向其他用户发送额度，不限金额、次数、费用和冷却时间。",
  "ar": "في قائمة الميزات يوجد تحويل الحد لإرسال الحد إلى مستخدمين آخرين بحرية دون حد للمبلغ أو التكرار أو الرسوم أو فترة الانتظار."
 },
 "Kirim username atau ID Telegram penerima, lalu kirim jumlahnya, periksa preview, lalu tekan Submit.": {
  "en": "Send the recipient's Telegram ID or username and the amount, e.g. 123456789 5.",
  "zh": "发送接收者的 Telegram ID 或用户名及金额，例如 123456789 5。",
  "ar": "أرسل معرف تيليغرام للمستلم أو اسم المستخدم والمبلغ، مثال 123456789 5."
 },
 "Cek ID menampilkan kartu ID kamu atau pengguna lain via username, berisi foto profil, nama, ID, username, data center, warna profil, status Premium, status akun, dan estimasi tanggal buat.": {
  "en": "Check ID shows your ID card or another user's via username, containing profile photo, name, ID, username, data center, profile color, Premium status, account status, and estimated creation date.",
  "zh": "查看 ID 会通过用户名显示你或其他用户的 ID 卡，包含头像、名称、ID、用户名、数据中心、资料颜色、Premium 状态、账户状态和预估创建日期。",
  "ar": "يعرض التحقق من المعرف بطاقة معرفك أو مستخدم آخر عبر اسم المستخدم، وتحتوي على صورة الملف الشخصي والاسم والمعرف واسم المستخدم ومركز البيانات ولون الملف الشخصي وحالة Premium وحالة الحساب وتاريخ الإنشاء التقديري."
 },
 "Saat maintenance aktif, semua fitur ditahan total untuk user biasa sampai selesai, hanya tombol Coba Lagi dan pilihan bahasa yang bisa dipakai. Admin tetap bisa memakai bot.": {
  "en": "When maintenance is active, generate and Activate Own Email are held until it finishes; admins can still use the bot.",
  "zh": "维护期间，生成和激活自己的邮箱会暂停至维护结束；管理员仍可使用机器人。",
  "ar": "عند نشاط الصيانة، يتوقف الإنشاء وتفعيل بريدك الإلكتروني حتى تنتهي؛ ولا يزال بإمكان المسؤولين استخدام الروبوت."
 },
 "Limit": {
  "en": "Limit",
  "zh": "限额",
  "ar": "الحد"
 },
 "User 10 per hari, Reseller 500 per hari, Partner 1.500 per hari, Admin tanpa batas.": {
  "en": "User 10 per day, Reseller 500 per day, Partner 1,500 per day, Admin unlimited.",
  "zh": "用户每天 10，经销商每天 500，合作伙伴每天 1,500，管理员无限制。",
  "ar": "المستخدم 10 يوميًا، والموزع 500 يوميًا، والشريك 1500 يوميًا، والمسؤول غير محدود."
 },
 "Sekali generate maksimal": {
  "en": "Maximum per generate",
  "zh": "每次生成最多",
  "ar": "الحد الأقصى لكل إنشاء"
 },
 "akun, jeda antar generate": {
  "en": "accounts, cooldown between generates",
  "zh": "个账户，生成间隔",
  "ar": "حسابات، فترة الانتظار بين عمليات الإنشاء"
 },
 "detik. Limit reset 00.00 WIB.": {
  "en": "seconds. Limit resets at 00:00 WIB.",
  "zh": "秒。额度在 00:00 WIB 重置。",
  "ar": "ثانية. يُعاد تعيين الحد في 00:00 WIB."
 },
 "Catatan": {
  "en": "Notes",
  "zh": "备注",
  "ar": "ملاحظات"
 },
 "Proses generate biasanya sekitar 30-60 detik per akun. Akun hasil generate tidak memakai kata sandi, masuk Alight Motion memakai email tersebut dan kode atau link dari inbox-nya. Jangan bagikan inbox kamu ke orang lain.": {
  "en": "Generating usually takes about 30-60 seconds per account. Generated accounts have no password; sign in to Alight Motion using that email and the code or link from its inbox. Do not share your inbox with anyone.",
  "zh": "生成通常每个账户约 30-60 秒。生成的账户没有密码；使用该邮箱及其收件箱中的验证码或链接登录 Alight Motion。不要与他人分享你的收件箱。",
  "ar": "يستغرق الإنشاء عادة حوالي 30-60 ثانية لكل حساب. الحسابات المنشأة ليس لها كلمة مرور؛ سجّل الدخول إلى Alight Motion باستخدام ذلك البريد والرمز أو الرابط من صندوق الوارد. لا تشارك صندوق الوارد مع أي شخص."
 },
 "Tanya Jawab": {
  "en": "Questions and Answers",
  "zh": "问答",
  "ar": "الأسئلة والأجوبة"
 },
 "Apakah gratis?": {
  "en": "Is it free?",
  "zh": "是免费的吗？",
  "ar": "هل هو مجاني؟"
 },
 "Ya. FIKMOTION gratis untuk user.": {
  "en": "Yes. FIKMOTION is free for users.",
  "zh": "是的，FIKMOTION 对用户免费。",
  "ar": "نعم. FIKMOTION مجاني للمستخدمين."
 },
 "Provider apa yang dipilih?": {
  "en": "Which provider should I choose?",
  "zh": "应该选择哪个服务商？",
  "ar": "ما المزود الذي يجب اختياره؟"
 },
 "Semua provider sama-sama menghasilkan akun Premium. Kalau satu provider gagal, coba provider lain atau Random.": {
  "en": "All providers produce Premium accounts equally. If one provider fails, try another provider or Random.",
  "zh": "所有提供商都能生成 Premium 账户。如果某个提供商失败，请尝试其他提供商或随机。",
  "ar": "جميع المزودين ينتجون حسابات Premium بالتساوي. إذا فشل مزود، جرّب مزودًا آخر أو عشوائي."
 },
 "Generate gagal, limit kepotong?": {
  "en": "If generation fails, is my limit deducted?",
  "zh": "生成失败会扣限额吗？",
  "ar": "إذا فشل الإنشاء، هل يُخصم حدي؟"
 },
 "Tidak. Limit hanya berkurang untuk akun yang berhasil dibuat.": {
  "en": "No. The limit is only reduced for accounts that are successfully created.",
  "zh": "不会。限额只会因成功创建的账户而减少。",
  "ar": "لا. ينخفض الحد فقط مقابل الحسابات التي تُنشأ بنجاح."
 },
 "Aktivasi email sendiri tidak masuk?": {
  "en": "The magic link did not arrive?",
  "zh": "魔法链接没有收到？",
  "ar": "لم يصل الرابط السحري؟"
 },
 "Periksa folder spam atau promosi, tunggu 1 sampai 2 menit, lalu kirim ulang dari menu Aktivasi.": {
  "en": "Check your spam or promotions folder, wait 1 to 2 minutes, then resend it from the Activation menu.",
  "zh": "检查垃圾邮件或促销文件夹，等待 1 到 2 分钟，然后从激活菜单重新发送。",
  "ar": "تحقق من مجلد البريد المزعج أو العروض الترويجية، انتظر من دقيقة إلى دقيقتين، ثم أعد الإرسال من قائمة التفعيل."
 },
 "Mau limit lebih besar?": {
  "en": "Want a larger limit?",
  "zh": "想要更大的限额？",
  "ar": "هل تريد حدًا أكبر؟"
 },
 "Tekan Minta Naik Role. Admin memeriksa dan memutuskan.": {
  "en": "Tap Request Role Upgrade. The admin will review and decide.",
  "zh": "点击申请提升角色，管理员会审核并决定。",
  "ar": "اضغط طلب ترقية الدور. سيراجع المشرف ويقرر."
 },
 "Akun bisa dipakai di berapa perangkat?": {
  "en": "How many devices can the account be used on?",
  "zh": "账户可在多少台设备上使用？",
  "ar": "على كم جهاز يمكن استخدام الحساب؟"
 },
 "Ikuti ketentuan Alight Motion. Simpan email dan inbox kamu baik-baik.": {
  "en": "Follow Alight Motion's terms. Keep your email and inbox safe.",
  "zh": "请遵循 Alight Motion 的条款。妥善保管你的邮箱和收件箱。",
  "ar": "اتبع شروط Alight Motion. حافظ على بريدك وصندوق الوارد بأمان."
 },
 "Masih Diproses": {
  "en": "Still Processing",
  "zh": "仍在处理中",
  "ar": "لا يزال قيد المعالجة"
 },
 "Generate kamu sebelumnya masih berjalan. Tunggu sampai selesai ya.": {
  "en": "Your previous generate is still running. Please wait until it finishes.",
  "zh": "你之前的生成仍在进行。请等待完成。",
  "ar": "لا يزال إنشاؤك السابق قيد التشغيل. يرجى الانتظار حتى ينتهي."
 },
 "Server Sibuk": {
  "en": "Server Busy",
  "zh": "服务器繁忙",
  "ar": "الخادم مشغول"
 },
 "Banyak pengguna sedang generate. Coba lagi sebentar lagi.": {
  "en": "Many users are generating. Try again shortly.",
  "zh": "许多用户正在生成。请稍后重试。",
  "ar": "يقوم العديد من المستخدمين بالإنشاء. حاول مرة أخرى بعد قليل."
 },
 "sedang dinonaktifkan admin. Pilih provider lain.": {
  "en": "is disabled by the admin. Choose another provider.",
  "zh": "已被管理员禁用。请选择其他提供商。",
  "ar": "معطل من قبل المسؤول. اختر مزودًا آخر."
 },
 "Pilih Provider Lain": {
  "en": "Choose Another Provider",
  "zh": "选择其他服务商",
  "ar": "اختر مزودًا آخر"
 },
 "Tunggu": {
  "en": "Wait",
  "zh": "等待",
  "ar": "انتظر"
 },
 "detik": {
  "en": "seconds",
  "zh": "秒",
  "ar": "ثوانٍ"
 },
 "sebelum generate lagi.": {
  "en": "before generating again.",
  "zh": "后再生成。",
  "ar": "قبل الإنشاء مرة أخرى."
 },
 "Limit tidak cukup. Sisa hari ini": {
  "en": "Insufficient limit. Remaining today",
  "zh": "额度不足。今日剩余",
  "ar": "الحد غير كافٍ. المتبقي اليوم"
 },
 ", kamu meminta": {
  "en": ", you requested",
  "zh": "，你请求了",
  "ar": "، طلبت"
 },
 "Layanan belum dikonfigurasi admin. Coba lagi nanti.": {
  "en": "The service has not been configured by the admin. Try again later.",
  "zh": "管理员尚未配置服务。请稍后重试。",
  "ar": "لم يقم المسؤول بتكوين الخدمة بعد. حاول مرة أخرى لاحقًا."
 },
 "Semua provider sedang dinonaktifkan admin.": {
  "en": "All providers are disabled by the admin.",
  "zh": "所有提供商均已被管理员禁用。",
  "ar": "جميع المزودين معطلون من قبل المسؤول."
 },
 "Memproses...": {
  "en": "Processing...",
  "zh": "处理中...",
  "ar": "جارٍ المعالجة..."
 },
 "Biasanya 30-60 detik per akun.": {
  "en": "Usually 30-60 seconds per account.",
  "zh": "通常每个账户 30-60 秒。",
  "ar": "عادة 30-60 ثانية لكل حساب."
 },
 "Memproses Generate": {
  "en": "Processing Generate",
  "zh": "正在处理生成",
  "ar": "معالجة الإنشاء"
 },
 "Stop / Batal": {
  "en": "Stop / Cancel",
  "zh": "停止 / 取消",
  "ar": "إيقاف / إلغاء"
 },
 "Stop menghentikan akun berikutnya. Akun yang sedang diproses tidak bisa dibatalkan dan tetap ditunggu hasilnya.": {
  "en": "Stop cancels the next accounts. The account currently processing cannot be cancelled and its result will still be awaited.",
  "zh": "停止会取消后续账户。正在处理的账户无法取消，仍会等待其结果。",
  "ar": "الإيقاف يلغي الحسابات التالية. لا يمكن إلغاء الحساب قيد المعالجة وسيتم انتظار نتيجته."
 },
 "Stop diterima. Akun yang sedang diproses tetap ditunggu, sisanya dibatalkan.": {
  "en": "Stop received. The current account will finish, the rest are cancelled.",
  "zh": "已收到停止。当前账户会完成，其余已取消。",
  "ar": "تم استلام الإيقاف. سيكتمل الحساب الحالي ويُلغى الباقي."
 },
 "Generate Dibatalkan": {
  "en": "Generate Cancelled",
  "zh": "生成已取消",
  "ar": "تم إلغاء الإنشاء"
 },
 "Dibatalkan": {
  "en": "Cancelled",
  "zh": "已取消",
  "ar": "ملغى"
 },
 "Progress": {
  "en": "Progress",
  "zh": "进度",
  "ar": "التقدم"
 },
 "Stop diterima, menunggu akun yang sedang diproses...": {
  "en": "Stop received, waiting for the account currently processing...",
  "zh": "已收到停止，正在等待当前账户完成...",
  "ar": "تم استلام الإيقاف، بانتظار الحساب قيد المعالجة..."
 },
 "Generate sudah selesai.": {
  "en": "Generate already finished.",
  "zh": "生成已完成。",
  "ar": "انتهى الإنشاء بالفعل."
 },
 "tersisa dari": {
  "en": "remaining of",
  "zh": "剩余 / 总计",
  "ar": "متبقي من"
 },
 "Estimasi": {
  "en": "Estimate",
  "zh": "预计",
  "ar": "المدة التقديرية"
 },
 "30-60 detik per akun": {
  "en": "30-60 seconds per account",
  "zh": "每个账户 30-60 秒",
  "ar": "30-60 ثانية لكل حساب"
 },
 "Generate Gagal": {
  "en": "Generate Failed",
  "zh": "生成失败",
  "ar": "فشل الإنشاء"
 },
 "Koneksi timeout. Bot tidak mencoba ulang otomatis karena akun mungkin tetap terproses. Periksa dulu sebelum mencoba lagi.": {
  "en": "Connection timed out. The bot does not retry automatically because the account may still be processing. Check first before trying again.",
  "zh": "连接超时。机器人不会自动重试，因为账户可能仍在处理中。重试前请先检查。",
  "ar": "انتهت مهلة الاتصال. لا يعيد الروبوت المحاولة تلقائيًا لأن الحساب قد لا يزال قيد المعالجة. تحقق أولًا قبل المحاولة مرة أخرى."
 },
 "Gagal": {
  "en": "Failed",
  "zh": "失败",
  "ar": "فشل"
 },
 "Koneksi timeout. Bot tidak mencoba ulang otomatis karena akun mungkin tetap terproses.": {
  "en": "Connection timed out. The bot does not retry automatically because the account may still be processing.",
  "zh": "连接超时。机器人不会自动重试，因为账户可能仍在处理中。",
  "ar": "انتهت مهلة الاتصال. لا يعيد الروبوت المحاولة تلقائيًا لأن الحساب قد لا يزال قيد المعالجة."
 },
 "Limit bot tidak dipotong. Bot tidak retry otomatis.": {
  "en": "Bot limit was not deducted. The bot does not retry automatically.",
  "zh": "未扣除机器人额度。机器人不会自动重试。",
  "ar": "لم يُخصم حد الروبوت. لا يعيد الروبوت المحاولة تلقائيًا."
 },
 "Limit bot tidak dipotong.": {
  "en": "Bot limit was not deducted.",
  "zh": "未扣除机器人额度。",
  "ar": "لم يُخصم حد الروبوت."
 },
 "Provider Lain": {
  "en": "Other Provider",
  "zh": "其他提供商",
  "ar": "مزود آخر"
 },
 "Akun Premium Aktif": {
  "en": "Premium Accounts Active",
  "zh": "个 Premium 账户已激活",
  "ar": "حسابات Premium نشطة"
 },
 "Simpan email di bawah, jangan dibagikan.": {
  "en": "Save the email below; do not share it.",
  "zh": "保存下方邮箱，不要分享。",
  "ar": "احفظ البريد الإلكتروني بالأسفل؛ لا تشاركه."
 },
 "Kata sandi:": {
  "en": "Password:",
  "zh": "密码：",
  "ar": "كلمة المرور:"
 },
 "Buka Inbox di Bot": {
  "en": "Open Inbox in Bot",
  "zh": "在机器人中打开收件箱",
  "ar": "فتح البريد الوارد في البوت"
 },
 "Sisa limit hari ini:": {
  "en": "Remaining limit today:",
  "zh": "今日剩余额度：",
  "ar": "الحد المتبقي اليوم:"
 },
 "Hasil generate": {
  "en": "Generate results",
  "zh": "生成结果",
  "ar": "نتائج الإنشاء"
 },
 "Kata sandi akun": {
  "en": "Account passwords",
  "zh": "账户密码",
  "ar": "كلمات مرور الحساب"
 },
 "Berhasil": {
  "en": "Succeeded",
  "zh": "成功",
  "ar": "نجح"
 },
 "Generate Lagi": {
  "en": "Generate Again",
  "zh": "再次生成",
  "ar": "إنشاء مرة أخرى"
 },
 "Akun kamu diblokir admin.": {
  "en": "Your account has been blocked by the admin.",
  "zh": "你的账户已被管理员封禁。",
  "ar": "تم حظر حسابك من قبل المشرف."
 },
 "Pendaftaran pengguna baru sedang ditutup admin.": {
  "en": "New user registration is closed by the admin.",
  "zh": "管理员已关闭新用户注册。",
  "ar": "تسجيل المستخدمين الجدد مغلق من قبل المسؤول."
 },
 "Alamat email tidak valid.": {
  "en": "Invalid email address.",
  "zh": "邮箱地址无效。",
  "ar": "عنوان البريد الإلكتروني غير صالح."
 },
 "Sedang maintenance. Coba lagi nanti.": {
  "en": "Under maintenance. Try again later.",
  "zh": "正在维护。请稍后重试。",
  "ar": "قيد الصيانة. حاول مرة أخرى لاحقًا."
 },
 "Mengirim Aktivasi Email Sendiri": {
  "en": "Sending Activate Own Email Link",
  "zh": "正在发送激活自己的邮箱链接",
  "ar": "إرسال رابط تفعيل بريدك الإلكتروني"
 },
 "Aktivasi Gagal": {
  "en": "Activation Failed",
  "zh": "激活失败",
  "ar": "فشل التفعيل"
 },
 "Aktivasi Email Sendiri Terkirim": {
  "en": "Activate Own Email Link Sent",
  "zh": "激活自己的邮箱链接已发送",
  "ar": "تم إرسال رابط تفعيل بريدك الإلكتروني"
 },
 "Menunggu link aktivasi": {
  "en": "Waiting for activation link",
  "zh": "等待激活链接",
  "ar": "بانتظار رابط التفعيل"
 },
 "Langkah Berikutnya": {
  "en": "Next Steps",
  "zh": "下一步",
  "ar": "الخطوات التالية"
 },
 "Buka inbox atau spam email tersebut.": {
  "en": "Open that email's inbox or spam folder.",
  "zh": "打开该邮箱的收件箱或垃圾邮件文件夹。",
  "ar": "افتح صندوق وارد ذلك البريد أو مجلد البريد المزعج."
 },
 "Salin link aktivasi dari Alight Motion.": {
  "en": "Copy the activation link from Alight Motion.",
  "zh": "复制 Alight Motion 的激活链接。",
  "ar": "انسخ رابط التفعيل من Alight Motion."
 },
 "Kirim link-nya ke chat ini.": {
  "en": "Send the link to this chat.",
  "zh": "将链接发送到此聊天。",
  "ar": "أرسل الرابط إلى هذه المحادثة."
 },
 "Buka inbox atau spam email itu, salin link aktivasi dari Alight Motion, lalu": {
  "en": "Open that email's inbox or spam, copy the activation link from Alight Motion, then",
  "zh": "打开该邮箱的收件箱或垃圾邮件，复制 Alight Motion 的激活链接，然后",
  "ar": "افتح صندوق وارد ذلك البريد أو البريد المزعج، وانسخ رابط التفعيل من Alight Motion، ثم"
 },
 "kirim link-nya ke chat ini": {
  "en": "send the link to this chat",
  "zh": "将链接发送到此聊天",
  "ar": "أرسل الرابط إلى هذه المحادثة"
 },
 "Koneksi timeout. Bot tidak mencoba ulang otomatis.": {
  "en": "Connection timed out. The bot does not retry automatically.",
  "zh": "连接超时。机器人不会自动重试。",
  "ar": "انتهت مهلة الاتصال. لا يعيد الروبوت المحاولة تلقائيًا."
 },
 "Itu bukan link. Salin link aktivasi dari email kamu lalu kirim ke sini.": {
  "en": "That is not a link. Copy the activation link from your email and send it here.",
  "zh": "那不是链接。请复制邮箱中的激活链接并发送到这里。",
  "ar": "هذا ليس رابطًا. انسخ رابط التفعيل من بريدك وأرسله هنا."
 },
 "Limit hari ini habis. Reset 00.00 WIB.": {
  "en": "Today's limit is used up. Resets at 00:00 WIB.",
  "zh": "今日额度已用完。00:00 WIB 重置。",
  "ar": "انتهى حد اليوم. يُعاد تعيينه في 00:00 WIB."
 },
 "Memverifikasi Aktivasi": {
  "en": "Verifying Activation",
  "zh": "正在验证激活",
  "ar": "التحقق من التفعيل"
 },
 "Minta Link Baru": {
  "en": "Request New Link",
  "zh": "请求新链接",
  "ar": "طلب رابط جديد"
 },
 "Premium Aktif": {
  "en": "Premium Active",
  "zh": "Premium 已激活",
  "ar": "Premium نشط"
 },
 "Premium aktif": {
  "en": "Premium active",
  "zh": "Premium 已激活",
  "ar": "Premium نشط"
 },
 "Berlaku sampai": {
  "en": "Valid until",
  "zh": "有效期至",
  "ar": "صالح حتى"
 },
 "Masuk Alight Motion memakai email ini.": {
  "en": "Sign in to Alight Motion using this email.",
  "zh": "使用此邮箱登录 Alight Motion。",
  "ar": "سجّل الدخول إلى Alight Motion باستخدام هذا البريد."
 },
 "Koneksi timeout. Bot tidak mencoba ulang otomatis karena aktivasi mungkin tetap terproses.": {
  "en": "Connection timed out. The bot does not retry automatically because activation may still be processing.",
  "zh": "连接超时。机器人不会自动重试，因为激活可能仍在处理中。",
  "ar": "انتهت مهلة الاتصال. لا يعيد الروبوت المحاولة تلقائيًا لأن التفعيل قد لا يزال قيد المعالجة."
 },
 "Status Premium": {
  "en": "Premium Status",
  "zh": "Premium 状态",
  "ar": "حالة Premium"
 },
 "Tercatat": {
  "en": "Recorded",
  "zh": "已记录",
  "ar": "مسجل"
 },
 "Tidak aktif": {
  "en": "Inactive",
  "zh": "未激活",
  "ar": "غير نشط"
 },
 "Premium tercatat aktif.": {
  "en": "Premium is recorded as active.",
  "zh": "Premium 记录为已激活。",
  "ar": "Premium مسجل كنشط."
 },
 "Premium tidak tercatat aktif.": {
  "en": "Premium is not recorded as active.",
  "zh": "Premium 未记录为已激活。",
  "ar": "Premium غير مسجل كنشط."
 },
 "Cek Email Lain": {
  "en": "Check Another Email",
  "zh": "查看其他邮箱",
  "ar": "التحقق من بريد آخر"
 },
 "Email ini tercatat di riwayat bot kamu sebagai akun Premium.": {
  "en": "This email is recorded in your bot history as a Premium account.",
  "zh": "此邮箱在你的机器人记录中登记为 Premium 账户。",
  "ar": "هذا البريد مسجل في سجل الروبوت لديك كحساب Premium."
 },
 "Email ini tidak tercatat di riwayat bot kamu, jadi bot tidak bisa memastikan status email di luar riwayat ini.": {
  "en": "This email is not recorded in your bot history, so the bot cannot confirm the status of emails outside this history.",
  "zh": "此邮箱未记录在你的机器人记录中，因此机器人无法确认此记录之外邮箱的状态。",
  "ar": "هذا البريد غير مسجل في سجل الروبوت لديك، لذا لا يستطيع الروبوت تأكيد حالة البريد خارج هذا السجل."
 },
 "Tercatat di riwayat bot": {
  "en": "Recorded in bot history",
  "zh": "已记录在机器人记录中",
  "ar": "مسجل في سجل الروبوت"
 },
 "Premium menurut riwayat bot": {
  "en": "Premium according to bot history",
  "zh": "根据机器人记录的 Premium",
  "ar": "Premium وفقًا لسجل الروبوت"
 },
 "Tidak tercatat": {
  "en": "Not recorded",
  "zh": "未记录",
  "ar": "غير مسجل"
 },
 "Dicatat": {
  "en": "Recorded on",
  "zh": "记录于",
  "ar": "سُجل في"
 },
 "AKTIF (manual)": {
  "en": "ACTIVE (manual)",
  "zh": "已开启（手动）",
  "ar": "نشط (يدوي)"
 },
 "AKTIF (jadwal, selesai ${nowWIB(sch.endAt)})": {
  "en": "ACTIVE (scheduled, ends ${nowWIB(sch.endAt)})",
  "zh": "已开启（定时，结束于 ${nowWIB(sch.endAt)}）",
  "ar": "نشط (مجدول، ينتهي في ${nowWIB(sch.endAt)})"
 },
 "Terjadwal ${nowWIB(sch.startAt)} sampai ${nowWIB(sch.endAt)}": {
  "en": "Scheduled ${nowWIB(sch.startAt)} to ${nowWIB(sch.endAt)}",
  "zh": "已安排 ${nowWIB(sch.startAt)} 至 ${nowWIB(sch.endAt)}",
  "ar": "مجدول من ${nowWIB(sch.startAt)} إلى ${nowWIB(sch.endAt)}"
 },
 "Mati": {
  "en": "Off",
  "zh": "关闭",
  "ar": "متوقف"
 },
 "Layanan sedang dirawat. Coba lagi nanti.": {
  "en": "The service is under maintenance. Please try again later.",
  "zh": "服务正在维护中，请稍后再试。",
  "ar": "الخدمة قيد الصيانة. حاول مرة أخرى لاحقًا."
 },
 "Penerima tidak ditemukan. Penerima harus sudah pernah membuka bot ini.": {
  "en": "Recipient not found. The recipient must have opened this bot before.",
  "zh": "未找到接收者。接收者必须曾经打开过此机器人。",
  "ar": "لم يتم العثور على المستلم. يجب أن يكون المستلم قد فتح هذا البوت من قبل."
 },
 "Jumlah harus angka bulat positif.": {
  "en": "The amount must be a positive whole number.",
  "zh": "数量必须是正整数。",
  "ar": "يجب أن يكون المبلغ عددًا صحيحًا موجبًا."
 },
 "Saldo limit yang bisa ditransfer tidak cukup. Saldo kamu ${balance}, kamu mau transfer ${amt}.": {
  "en": "Your transferable limit balance is insufficient. Your balance is ${balance}, and you want to transfer ${amt}.",
  "zh": "可转限额余额不足。你的余额为 ${balance}，你想转账 ${amt}。",
  "ar": "رصيد الحد القابل للتحويل غير كافٍ. رصيدك ${balance}، وتريد تحويل ${amt}."
 },
 "Kunci layanan tidak diterima. Hubungi admin.": {
  "en": "The service key was not accepted. Please contact the admin.",
  "zh": "服务密钥未被接受，请联系管理员。",
  "ar": "لم يتم قبول مفتاح الخدمة. تواصل مع المشرف."
 },
 "Limit layanan habis. Coba lagi nanti.": {
  "en": "The service limit has run out. Please try again later.",
  "zh": "服务限额已用完，请稍后再试。",
  "ar": "نفد حد الخدمة. حاول مرة أخرى لاحقًا."
 },
 "Server sibuk.": {
  "en": "The server is busy.",
  "zh": "服务器繁忙。",
  "ar": "الخادم مشغول."
 },
 "Tunggu ${retry} detik sebelum mencoba lagi.": {
  "en": "Wait ${retry} seconds before trying again.",
  "zh": "请等待 ${retry} 秒后再试。",
  "ar": "انتظر ${retry} ثانية قبل المحاولة مرة أخرى."
 },
 "Coba lagi nanti.": {
  "en": "Please try again later.",
  "zh": "请稍后再试。",
  "ar": "حاول مرة أخرى لاحقًا."
 },
 "Server sedang maintenance. Coba lagi nanti.": {
  "en": "The server is under maintenance. Please try again later.",
  "zh": "服务器正在维护中，请稍后再试。",
  "ar": "الخادم قيد الصيانة. حاول مرة أخرى لاحقًا."
 },
 "Server gangguan. Coba lagi nanti.": {
  "en": "The server is having trouble. Please try again later.",
  "zh": "服务器出现故障，请稍后再试。",
  "ar": "الخادم يواجه مشكلة. حاول مرة أخرى لاحقًا."
 },
 "Belum join semua. Join dulu ya.": {
  "en": "You have not joined everything yet. Please join first.",
  "zh": "你还没有加入全部，请先加入。",
  "ar": "لم تنضم إلى الكل بعد. انضم أولاً."
 },
 "Sudah join. Selamat memakai FIKMOTION.": {
  "en": "You have joined. Enjoy using FIKMOTION.",
  "zh": "已加入，欢迎使用 FIKMOTION。",
  "ar": "لقد انضممت. استمتع باستخدام FIKMOTION."
 },
 "Join dulu ya.": {
  "en": "Please join first.",
  "zh": "请先加入。",
  "ar": "انضم أولاً من فضلك."
 },
 "Transfer dibatalkan.": {
  "en": "Transfer cancelled.",
  "zh": "转账已取消。",
  "ar": "تم إلغاء التحويل."
 },
 "Konfirmasi kedaluwarsa. Ulangi transfer ya.": {
  "en": "The confirmation has expired. Please repeat the transfer.",
  "zh": "确认已过期，请重新转账。",
  "ar": "انتهت صلاحية التأكيد. كرر التحويل من فضلك."
 },
 "Transfer gagal.": {
  "en": "Transfer failed.",
  "zh": "转账失败。",
  "ar": "فشل التحويل."
 },
 "Transfer Limit Gagal": {
  "en": "Limit Transfer Failed",
  "zh": "限额转账失败",
  "ar": "فشل تحويل الحد"
 },
 "Transfer terkirim.": {
  "en": "Transfer sent.",
  "zh": "转账已发送。",
  "ar": "تم إرسال التحويل."
 },
 "Limit Diterima": {
  "en": "Limit Received",
  "zh": "已收到限额",
  "ar": "تم استلام الحد"
 },
 "Sisa limit kamu hari ini": {
  "en": "Your remaining limit today",
  "zh": "你今天的剩余限额",
  "ar": "حدك المتبقي اليوم"
 },
 "Berlaku": {
  "en": "Valid",
  "zh": "有效期",
  "ar": "صالح"
 },
 "Kamu menerima": {
  "en": "You received",
  "zh": "你收到了",
  "ar": "لقد استلمت"
 },
 "Berlaku hari ini, reset 00.00 WIB.": {
  "en": "Valid today, resets at 00:00 WIB.",
  "zh": "今天有效，00:00 WIB 重置。",
  "ar": "صالح اليوم، ويُعاد ضبطه في 00:00 WIB."
 },
 "Transfer Limit Terkirim": {
  "en": "Limit Transfer Sent",
  "zh": "限额转账已发送",
  "ar": "تم إرسال تحويل الحد"
 },
 "Saldo bisa ditransfer sekarang": {
  "en": "Balance available to transfer now",
  "zh": "当前可转余额",
  "ar": "الرصيد القابل للتحويل الآن"
 },
 "Transfer Lagi": {
  "en": "Transfer Again",
  "zh": "再次转账",
  "ar": "حوّل مرة أخرى"
 },
 "terkirim ke": {
  "en": "sent to",
  "zh": "已发送给",
  "ar": "أُرسل إلى"
 },
 "Mengklaim bonus...": {
  "en": "Claiming bonus...",
  "zh": "正在领取奖励...",
  "ar": "جارٍ المطالبة بالمكافأة..."
 },
 "Menukar kode...": {
  "en": "Redeeming code...",
  "zh": "正在兑换代码...",
  "ar": "جارٍ استبدال الرمز..."
 },
 "Kirim kode redeem kamu ke chat ini.": {
  "en": "Send your redeem code to this chat.",
  "zh": "将你的兑换码发送到此聊天。",
  "ar": "أرسل رمز الاستبدال الخاص بك إلى هذه المحادثة."
 },
 "Hadiah poin atau bonus limit langsung ditambahkan bila kode valid.": {
  "en": "Point rewards or limit bonuses are added immediately if the code is valid.",
  "zh": "如果代码有效，积分奖励或限额奖励会立即添加。",
  "ar": "تُضاف مكافآت النقاط أو حد إضافي فورًا إذا كان الرمز صالحًا."
 },
 "Membuka inbox...": {
  "en": "Opening inbox...",
  "zh": "正在打开收件箱...",
  "ar": "جارٍ فتح البريد الوارد..."
 },
 "Belum ada akun di riwayat. Generate dulu, lalu inbox bisa dibuka dari sini, hasil generate, atau Riwayat.": {
  "en": "There are no accounts in your history yet. Generate one first, then the inbox can be opened from here, the generation result, or History.",
  "zh": "历史记录中还没有账户。先生成一个，然后可从这里、生成结果或历史记录打开收件箱。",
  "ar": "لا توجد حسابات في سجلك بعد. أنشئ حسابًا أولاً، ثم يمكن فتح البريد الوارد من هنا أو من نتيجة الإنشاء أو السجل."
 },
 "Belum ada akun di riwayat. Generate dulu ya.": {
  "en": "There are no accounts in your history yet. Please generate one first.",
  "zh": "历史记录中还没有账户，请先生成一个。",
  "ar": "لا توجد حسابات في سجلك بعد. أنشئ حسابًا أولاً."
 },
 "Generate Akun Premium": {
  "en": "Generate Premium Account",
  "zh": "生成 Premium 账户",
  "ar": "إنشاء حساب Premium"
 },
 "Pilih provider. Semua menghasilkan akun Premium aktif, inbox bisa dibuka langsung di bot.": {
  "en": "Choose a provider. All of them produce active Premium accounts, and the inbox can be opened directly in the bot.",
  "zh": "选择服务商。所有服务商都会生成已激活的 Premium 账户，收件箱可直接在机器人中打开。",
  "ar": "اختر مزودًا. جميعها تنتج حسابات Premium نشطة، ويمكن فتح البريد الوارد مباشرة في البوت."
 },
 "Pilih provider. Semua menghasilkan akun Premium aktif.": {
  "en": "Choose a provider. All of them produce active Premium accounts.",
  "zh": "选择服务商。所有服务商都会生成已激活的 Premium 账户。",
  "ar": "اختر مزودًا. جميعها تنتج حسابات Premium نشطة."
 },
 "Provider": {
  "en": "Provider",
  "zh": "服务商",
  "ar": "المزود"
 },
 "Maksimal sekali generate": {
  "en": "Maximum per generation",
  "zh": "单次生成上限",
  "ar": "الحد الأقصى لكل إنشاء"
 },
 "Pilih jumlah akun di bawah.": {
  "en": "Choose the number of accounts below.",
  "zh": "在下方选择账户数量。",
  "ar": "اختر عدد الحسابات أدناه."
 },
 "Pilih jumlah akun": {
  "en": "Choose the number of accounts",
  "zh": "选择账户数量",
  "ar": "اختر عدد الحسابات"
 },
 "Kirim alamat email kamu ke chat ini. Aktivasi email sendiri akan dikirim ke email tersebut.": {
  "en": "Send your email address to this chat. A magic link will be sent to that email.",
  "zh": "将你的邮箱地址发送到此聊天，魔法链接将发送到该邮箱。",
  "ar": "أرسل عنوان بريدك الإلكتروني إلى هذه المحادثة. سيتم إرسال رابط سحري إلى ذلك البريد."
 },
 "Kirim alamat email yang mau diperiksa.": {
  "en": "Send the email address you want to check.",
  "zh": "发送你要检查的邮箱地址。",
  "ar": "أرسل عنوان البريد الإلكتروني الذي تريد التحقق منه."
 },
 "Limit dan Profil": {
  "en": "Limit and Profile",
  "zh": "限额与个人资料",
  "ar": "الحد والملف الشخصي"
 },
 "Pengguna": {
  "en": "User",
  "zh": "用户",
  "ar": "المستخدم"
 },
 "ID Telegram": {
  "en": "Telegram ID",
  "zh": "Telegram ID",
  "ar": "معرف Telegram"
 },
 "Username": {
  "en": "Username",
  "zh": "用户名",
  "ar": "اسم المستخدم"
 },
 "Role": {
  "en": "Role",
  "zh": "角色",
  "ar": "الدور"
 },
 "Limit harian": {
  "en": "Daily limit",
  "zh": "每日限额",
  "ar": "الحد اليومي"
 },
 "Sisa": {
  "en": "Remaining",
  "zh": "剩余",
  "ar": "المتبقي"
 },
 "Poin referral": {
  "en": "Referral points",
  "zh": "推荐积分",
  "ar": "نقاط الإحالة"
 },
 "Bergabung": {
  "en": "Joined",
  "zh": "加入时间",
  "ar": "انضم في"
 },
 "Minta Naik Role": {
  "en": "Request Role Upgrade",
  "zh": "申请提升角色",
  "ar": "طلب ترقية الدور"
 },
 "Belum ada akun. Generate dulu dari menu utama.": {
  "en": "There are no accounts yet. Generate one first from the main menu.",
  "zh": "还没有账户，请先从主菜单生成。",
  "ar": "لا توجد حسابات بعد. أنشئ حسابًا أولاً من القائمة الرئيسية."
 },
 "10 terbaru dari": {
  "en": "Latest 10 of",
  "zh": "最新 10 个，共",
  "ar": "أحدث 10 من"
 },
 "Riwayat akun": {
  "en": "Account history",
  "zh": "账户历史记录",
  "ar": "سجل الحسابات"
 },
 "Export Riwayat (.txt)": {
  "en": "Export History (.txt)",
  "zh": "导出历史记录 (.txt)",
  "ar": "تصدير السجل (.txt)"
 },
 "Menyiapkan file...": {
  "en": "Preparing file...",
  "zh": "正在准备文件...",
  "ar": "جارٍ تجهيز الملف..."
 },
 "Kosong": {
  "en": "Empty",
  "zh": "空",
  "ar": "فارغ"
 },
 "Riwayat akun FIKMOTION kamu.": {
  "en": "Your FIKMOTION account history.",
  "zh": "你的 FIKMOTION 账户历史记录。",
  "ar": "سجل حسابات FIKMOTION الخاص بك."
 },
 "Memeriksa...": {
  "en": "Checking...",
  "zh": "正在检查...",
  "ar": "جارٍ التحقق..."
 },
 "Server": {
  "en": "Server",
  "zh": "服务器",
  "ar": "الخادم"
 },
 "Selesai": {
  "en": "Finished",
  "zh": "结束",
  "ar": "ينتهي"
 },
 "Periksa Lagi": {
  "en": "Check Again",
  "zh": "再次检查",
  "ar": "تحقق مرة أخرى"
 },
 "gangguan": {
  "en": "having trouble",
  "zh": "故障",
  "ar": "يواجه مشكلة"
 },
 "Server gangguan": {
  "en": "Server trouble",
  "zh": "服务器故障",
  "ar": "مشكلة في الخادم"
 },
 "Layanan Premium berjalan normal.": {
  "en": "The Premium service is running normally.",
  "zh": "Premium 服务运行正常。",
  "ar": "خدمة Premium تعمل بشكل طبيعي."
 },
 "normal": {
  "en": "normal",
  "zh": "正常",
  "ar": "طبيعي"
 },
 "Server normal": {
  "en": "Server normal",
  "zh": "服务器正常",
  "ar": "الخادم طبيعي"
 },
 "Maintenance": {
  "en": "Maintenance",
  "zh": "维护",
  "ar": "الصيانة"
 },
 "Tekan Generate, pilih provider, pilih jumlah (1 sampai ${MAX_BULK}).": {
  "en": "Tap Generate, choose a provider, choose the quantity (1 to ${MAX_BULK}).",
  "zh": "点击生成，选择服务商，选择数量（1 到 ${MAX_BULK}）。",
  "ar": "اضغط إنشاء، اختر مزودًا، اختر العدد (1 إلى ${MAX_BULK})."
 },
 "Akun dibuat dan Premium langsung aktif.": {
  "en": "The account is created and Premium is activated immediately.",
  "zh": "账户创建后 Premium 会立即激活。",
  "ar": "يُنشأ الحساب ويُفعَّل Premium فورًا."
 },
 "Hasil berisi email dengan tombol Buka Inbox di Bot, Buka di Provider, Salin Email, dan Salin Link Inbox.": {
  "en": "The result contains the email with Open Inbox in Bot, Open at Provider, Copy Email, and Copy Inbox Link buttons.",
  "zh": "结果包含邮箱，以及在机器人中打开收件箱、在服务商处打开、复制邮箱和复制收件箱链接按钮。",
  "ar": "تحتوي النتيجة على البريد الإلكتروني مع أزرار فتح البريد الوارد في البوت، والفتح لدى المزود، ونسخ البريد الإلكتروني، ونسخ رابط البريد الوارد."
 },
 "2. Inbox di Bot": {
  "en": "2. Inbox in the Bot",
  "zh": "2. 机器人中的收件箱",
  "ar": "2. البريد الوارد في البوت"
 },
 "Tekan Buka Inbox di Bot untuk membaca pesan langsung di Telegram.": {
  "en": "Tap Open Inbox in Bot to read messages directly in Telegram.",
  "zh": "点击在机器人中打开收件箱，直接在 Telegram 中阅读消息。",
  "ar": "اضغط فتح البريد الوارد في البوت لقراءة الرسائل مباشرة في Telegram."
 },
 "Ada Refresh Inbox, Baca Pesan, Salin Kode, Salin Link Aktivasi, dan tombol kembali.": {
  "en": "There are Refresh Inbox, Read Message, Copy Code, Copy Activation Link, and a back button.",
  "zh": "有刷新收件箱、阅读消息、复制代码、复制激活链接和返回按钮。",
  "ar": "توجد أزرار تحديث البريد الوارد، وقراءة الرسالة، ونسخ الرمز، ونسخ رابط التفعيل، وزر الرجوع."
 },
 "Riwayat lama juga bisa membuka inbox yang sama.": {
  "en": "Old history entries can also open the same inbox.",
  "zh": "旧历史记录也可以打开同一个收件箱。",
  "ar": "يمكن للسجلات القديمة أيضًا فتح البريد الوارد نفسه."
 },
 "3. Aktivasi Email Sendiri": {
  "en": "3. Activate Your Own Email",
  "zh": "3. 激活你自己的邮箱",
  "ar": "3. تفعيل بريدك الإلكتروني"
 },
 "Buka inbox atau spam, salin link-nya, kirim balik ke bot ini.": {
  "en": "Open your inbox or spam folder, copy the link, and send it back to this bot.",
  "zh": "打开收件箱或垃圾邮件，复制链接，再发回此机器人。",
  "ar": "افتح البريد الوارد أو البريد المزعج، انسخ الرابط، وأرسله مرة أخرى إلى هذا البوت."
 },
 "Di menu Fitur ada Klaim Bonus Harian, Kode Redeem (kode baru diumumkan otomatis dengan button Copy Kode + Redeem manual), dan Leaderboard peringkat Referral, Generate, Aktivasi Email Sendiri, dan Poin dengan tombol kategori serta Back dan Next.": {
  "en": "In the Features menu there are Claim Daily Bonus, Redeem Code (new codes are announced automatically with a Redeem Now button), and a Leaderboard for Referral, Generate, Magic Link, and Points rankings with category buttons plus Back and Next.",
  "zh": "功能菜单中有领取每日奖励、兑换码（新代码会通过立即兑换按钮自动公布），以及推荐、生成、魔法链接和积分排行榜，带有类别按钮以及返回和下一页。",
  "ar": "في قائمة الميزات توجد المطالبة بالمكافأة اليومية ورمز الاستبدال (تُعلن الرموز الجديدة تلقائيًا بزر الاستبدال الآن) ولوحة صدارة لتصنيفات الإحالة والإنشاء والرابط السحري والنقاط مع أزرار الفئات وزرَّي الرجوع والتالي."
 },
 "Di menu Fitur ada Transfer Limit untuk mengirim limit ke pengguna lain bebas tanpa batas jumlah, frekuensi, biaya, dan jeda, serta Cek ID untuk kartu ID kamu atau pengguna lain via username berisi foto profil, ID, data center, warna profil, estimasi tanggal buat, status Premium, dan status akun.": {
  "en": "In the Features menu there is Transfer Limit to send limit to other users freely with no limits on amount, frequency, fees, or cooldown, and Check ID for your ID card or another user's via username, containing profile photo, ID, data center, profile color, estimated creation date, Premium status, and account status.",
  "zh": "功能菜单中有转账限额，可自由向其他用户发送限额，数量、频率、费用和间隔均无限制；还有通过用户名查看你或其他用户的 ID 卡，包含头像、ID、数据中心、个人资料颜色、预计创建日期、Premium 状态和账户状态。",
  "ar": "في قائمة الميزات يوجد تحويل الحد لإرسال الحد إلى مستخدمين آخرين بحرية دون حدود على المبلغ أو التكرار أو الرسوم أو فترة الانتظار، والتحقق من المعرف لبطاقة هويتك أو هوية مستخدم آخر عبر اسم المستخدم، وتشمل صورة الملف الشخصي والمعرف ومركز البيانات ولون الملف الشخصي وتاريخ الإنشاء التقديري وحالة Premium وحالة الحساب."
 },
 "Saat maintenance aktif, semua fitur ditahan total untuk user biasa sampai selesai, hanya Coba Lagi dan pilihan bahasa yang bisa dipakai.": {
  "en": "While maintenance is active, generation and magic links are held until it finishes.",
  "zh": "维护期间，生成和魔法链接会暂停，直到维护结束。",
  "ar": "أثناء الصيانة، يتوقف الإنشاء والروابط السحرية حتى تنتهي."
 },
 "Limit per hari": {
  "en": "Limit per day",
  "zh": "每日限额",
  "ar": "الحد اليومي"
 },
 "Sekali generate maksimal ${MAX_BULK} akun.": {
  "en": "A maximum of ${MAX_BULK} accounts per generation.",
  "zh": "单次生成最多 ${MAX_BULK} 个账户。",
  "ar": "الحد الأقصى ${MAX_BULK} حساب في كل إنشاء."
 },
 "Limit reset 00.00 WIB.": {
  "en": "The limit resets at 00:00 WIB.",
  "zh": "限额在 00:00 WIB 重置。",
  "ar": "يُعاد ضبط الحد في 00:00 WIB."
 },
 "Proses generate biasanya 30-60 detik per akun.": {
  "en": "The generation process usually takes 30-60 seconds per account.",
  "zh": "生成过程通常每个账户需要 30-60 秒。",
  "ar": "تستغرق عملية الإنشاء عادة 30-60 ثانية لكل حساب."
 },
 "Jangan bagikan inbox kamu ke orang lain.": {
  "en": "Do not share your inbox with other people.",
  "zh": "不要将你的收件箱分享给他人。",
  "ar": "لا تشارك بريدك الوارد مع أشخاص آخرين."
 },
 "Baca Pesan": {
  "en": "Read Message",
  "zh": "阅读消息",
  "ar": "قراءة الرسالة"
 },
 "Bonus Harian": {
  "en": "Daily Bonus",
  "zh": "每日奖励",
  "ar": "المكافأة اليومية"
 },
 "foto profil": {
  "en": "profile photo",
  "zh": "头像",
  "ar": "صورة الملف الشخصي"
 },
 "warna profil": {
  "en": "profile color",
  "zh": "个人资料颜色",
  "ar": "لون الملف الشخصي"
 },
 "estimasi tanggal buat": {
  "en": "estimated creation date",
  "zh": "预计创建日期",
  "ar": "تاريخ الإنشاء التقديري"
 },
 "status Premium": {
  "en": "Premium status",
  "zh": "Premium 状态",
  "ar": "حالة Premium"
 },
 "status akun": {
  "en": "account status",
  "zh": "账户状态",
  "ar": "حالة الحساب"
 },
 "Inbox bisa dibuka di bot?": {
  "en": "Can the inbox be opened in the bot?",
  "zh": "收件箱可以在机器人中打开吗？",
  "ar": "هل يمكن فتح البريد الوارد في البوت؟"
 },
 "Bisa. Tekan Buka Inbox di Bot pada hasil generate atau riwayat, lalu Baca Pesan untuk melihat isi, kode, dan link aktivasi.": {
  "en": "Yes. Tap Open Inbox in Bot on the generation result or history, then Read Message to see the contents, code, and activation link.",
  "zh": "可以。在生成结果或历史记录中点击在机器人中打开收件箱，然后点击阅读消息查看内容、代码和激活链接。",
  "ar": "نعم. اضغط فتح البريد الوارد في البوت في نتيجة الإنشاء أو السجل، ثم قراءة الرسالة لرؤية المحتوى والرمز ورابط التفعيل."
 },
 "Bila inbox belum terbaca, ada Refresh Inbox dan Buka di Provider sebagai cadangan.": {
  "en": "If the inbox cannot be read yet, Refresh Inbox and Open at Provider are available as backups.",
  "zh": "如果收件箱还无法读取，可用刷新收件箱和在服务商处打开作为备用。",
  "ar": "إذا لم يُقرأ البريد الوارد بعد، يتوفر تحديث البريد الوارد والفتح لدى المزود كخيارين احتياطيين."
 },
 "Semua provider sama-sama menghasilkan akun Premium.": {
  "en": "All providers produce Premium accounts equally.",
  "zh": "所有服务商都会生成 Premium 账户。",
  "ar": "جميع المزودين ينتجون حسابات Premium على حد سواء."
 },
 "Kalau satu provider gagal, coba provider lain atau Random.": {
  "en": "If one provider fails, try another provider or Random.",
  "zh": "如果一个服务商失败，请尝试其他服务商或随机。",
  "ar": "إذا فشل أحد المزودين، جرّب مزودًا آخر أو عشوائي."
 },
 "Role kamu sudah": {
  "en": "Your role is already",
  "zh": "你的角色已经是",
  "ar": "دورك بالفعل"
 },
 "Permintaan kamu sedang menunggu keputusan admin.": {
  "en": "Your request is waiting for the admin's decision.",
  "zh": "你的申请正在等待管理员决定。",
  "ar": "طلبك بانتظار قرار المشرف."
 },
 "per hari": {
  "en": "per day",
  "zh": "每天",
  "ar": "يوميًا"
 },
 "Kirim permintaan ke admin?": {
  "en": "Send the request to the admin?",
  "zh": "将申请发送给管理员？",
  "ar": "هل ترسل الطلب إلى المشرف؟"
 },
 "Minta Reseller": {
  "en": "Request Reseller",
  "zh": "申请 Reseller",
  "ar": "طلب Reseller"
 },
 "Minta Partner": {
  "en": "Request Partner",
  "zh": "申请 Partner",
  "ar": "طلب Partner"
 },
 "Permintaan terkirim.": {
  "en": "Request sent.",
  "zh": "申请已发送。",
  "ar": "تم إرسال الطلب."
 },
 "Permintaan terkirim. Admin akan memeriksa. Kamu diberi tahu hasilnya di sini.": {
  "en": "Request sent. The admin will review it. You will be notified of the result here.",
  "zh": "申请已发送，管理员会审核，结果会在这里通知你。",
  "ar": "تم إرسال الطلب. سيراجعه المشرف، وسيتم إعلامك بالنتيجة هنا."
 },
 "Akun tidak ditemukan di riwayat.": {
  "en": "Account not found in history.",
  "zh": "历史记录中未找到该账户。",
  "ar": "لم يتم العثور على الحساب في السجل."
 },
 "Refresh inbox...": {
  "en": "Refreshing inbox...",
  "zh": "正在刷新收件箱...",
  "ar": "جارٍ تحديث البريد الوارد..."
 },
 "Membuka pesan...": {
  "en": "Opening message...",
  "zh": "正在打开消息...",
  "ar": "جارٍ فتح الرسالة..."
 }
};
const I18N_SORTED = Object.keys(I18N_PHRASES).sort((a, b) => b.length - a.length);
function translateText(lang, text) {
  let out = String(text ?? "");
  if (!LANGS.includes(lang) || lang === "id" || !out) return out;
  for (const idPhrase of I18N_SORTED) {
    if (!out.includes(idPhrase)) continue;
    const rep = I18N_PHRASES[idPhrase][lang];
    if (!rep) continue;
    const escRe = idPhrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escRe}(?![\\p{L}\\p{N}_])`, "gu"), rep);
  }
  return out;
}
const tr = (text) => translateText(curLang(), text);
function translateRows(rows) {
  const lang = curLang();
  if (lang === "id" || !Array.isArray(rows)) return rows;
  return rows.map((row) => (Array.isArray(row) ? row.map((b) => {
    if (!b || typeof b !== "object" || !b.text) return b;
    if (b.callback_data === "lang" || String(b.callback_data || "").startsWith("lang:")) return b;
    return { ...b, text: translateText(lang, b.text) };
  }) : row));
}
const LANG_FLAGS = { id: "🇮🇩", en: "🇬🇧", zh: "🇨🇳", ar: "🌐" };
const langButtonLabel = (u) => {
  const lang = LANGS.includes(u?.lang) ? u.lang : "id";
  return `${LANG_FLAGS[lang]} ${t(lang, "language")}: ${lang.toUpperCase()}`;
};
async function showLanguage(chatId, msgId, u, backData = "menu") {
  const lang = LANGS.includes(u.lang) ? u.lang : "id";
  const rows = LANGS.map((l) => [btn(`${l === lang ? "• " : ""}${LANG_NAMES[l]}`, `lang:${l}`, l === lang ? "success" : "primary")]);
  rows.push([btn(translateText(lang, "Kembali"), backData)]);
  const rich = richDoc(richTitle(t(lang, "chooseLanguage")),
    richQuote("Bahasa Indonesia / English / 中文（简体） / العربية"),
    richKv([[t(lang, "language"), LANG_NAMES[lang]]]), richFooter(nowWIB(Date.now())));
  const text = `<b>${t(lang, "chooseLanguage")}</b>`;
  // Layar picker tampil apa adanya (label bahasa tidak diterjemahkan).
  return langAls.run({ lang: "id" }, () =>
    msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows));
}
// Menu command "/" dihapus di SEMUA scope dan bahasa: Telegram menyimpan
// daftar command terpisah per scope (default/private/group/admin) dan per
// language_code, jadi hapus scope default saja tidak cukup (menu lama tetap
// tampil di private chat / bahasa tertentu). Bot full tombol, command
// ketik manual tetap jalan.
const COMMAND_MENU_SCOPES = ["default", "all_private_chats", "all_group_chats", "all_chat_administrators"];
const COMMAND_MENU_LANGS = ["", "id", "en", "zh", "ar"];
async function deleteCommandMenu(apiFn) {
  const fn = apiFn || tg;
  let deleted = 0, fallback = 0, failed = 0;
  for (const type of COMMAND_MENU_SCOPES) {
    for (const language_code of COMMAND_MENU_LANGS) {
      const body = { scope: { type } };
      if (language_code) body.language_code = language_code;
      try { await fn("deleteMyCommands", body); deleted++; }
      catch {
        try { await fn("setMyCommands", { commands: [], ...body }); fallback++; }
        catch { failed++; }
      }
    }
  }
  const total = COMMAND_MENU_SCOPES.length * COMMAND_MENU_LANGS.length;
  console.log(`[command-menu] dihapus ${deleted}/${total} kombinasi scope+bahasa` +
    (fallback ? `, fallback setMyCommands kosong ${fallback}` : "") +
    (failed ? `, gagal ${failed}` : ""));
  return { total, deleted, fallback, failed };
}

// ---------- database JSON ----------
const DB_FILE = path.join(__dirname, "data.json");
let db = { users: {}, knownUsers: {}, langPrefs: {}, maintenancePending: {}, logs: [], settings: { maintenance: false, maintenanceMsg: "", maintenanceSchedule: null, announcement: "", cooldownSec: 30, providers: {}, registrationOpen: true, forceJoin: [], apiSettings: {}, backup: {} }, requests: [], redeemCodes: [], transfers: [] };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, "utf8"))); } catch {}
db.settings = db.settings || {};
db.settings.providers = db.settings.providers || {};
db.settings.forceJoin = normalizeForceJoin(db.settings.forceJoin);
db.settings.apiSettings = normalizeApiSettings(db.settings.apiSettings);
db.langPrefs = db.langPrefs && typeof db.langPrefs === "object" ? db.langPrefs : {};
db.maintenancePending = db.maintenancePending && typeof db.maintenancePending === "object" ? db.maintenancePending : {};
db.settings.backup = normalizeBackupSettings(db.settings.backup);
db.knownUsers = db.knownUsers && typeof db.knownUsers === "object" && !Array.isArray(db.knownUsers) ? db.knownUsers : {};
db.redeemCodes = Array.isArray(db.redeemCodes) ? db.redeemCodes : [];
db.transfers = Array.isArray(db.transfers) ? db.transfers : [];
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DB_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DB_FILE);
  }, 150);
}
// Sebelum restart/exit, tulis data.json sekarang juga (jangan tunggu
// debounce save) supaya proses baru membaca data paling akhir.
function flushSaveSync() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, DB_FILE);
}
const todayWIB = (ts = Date.now()) => new Date(ts + 7 * 3600e3).toISOString().slice(0, 10);
const nowWIB = (ts) => new Date(ts + 7 * 3600e3).toISOString().replace("T", " ").slice(0, 19) + " WIB";
// Tampilan bot tidak pernah menyebut nama layanan upstream atau istilah
// teknisnya, termasuk bila teks lama tersimpan di log/pengumuman. Alamat
// email yang kebetulan mengandung kata tersebut tidak diubah.
const cleanDisplay = (s) => {
  // Label menu admin saja yang boleh menyebut istilah ini persis;
  // tampilan user biasa tetap dibersihkan total.
  const keep = [];
  let out = String(s ?? "").replace(/FIKMOTION API|Pengaturan API (?:&|&amp;) Token/g, (m) => {
    keep.push(m); return `\uE000${keep.length - 1}\uE001`;
  });
  out = out.replace(/<\/?blockquote[^>]*>/gi, "")
    .replace(/dsmotion/gi, "layanan")
    .replace(/(?<![\w@.-])api(?![\w@])/gi, "layanan")
    .replace(/\blayanan\s+layanan\b/gi, "layanan");
  return out.replace(/\uE000(\d+)\uE001/g, (_, i) => keep[Number(i)] || "");
};
const esc = (s) => cleanDisplay(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Bandingkan sebagai string digit supaya id update number/string dan
// ADMIN_IDS config string/number selalu cocok. Role admin/owner yang
// sudah tersimpan di db juga bypass, jaga-jaga config panel berubah
// format; role itu hanya bisa lahir dari ADMIN_IDS / promosi admin.
const isAdmin = (id) => {
  const key = String(id ?? "").replace(/\D/g, "");
  if (!key) return false;
  if (cfg.adminIds.some((x) => String(x) === key)) return true;
  const role = db.users?.[key]?.role;
  return role === "admin" || role === "owner";
};

// ---------- Pengaturan API & Token (admin, tersimpan di data.json) ----------
// Override dari bot mengalahkan config.js. Nilai penuh tidak pernah
// ditampilkan: menu admin hanya hint 4 karakter terakhir + sumbernya.
function normalizeApiSettings(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const clean = (v) => { const x = String(v || "").trim(); return x.startsWith("ISI_") ? "" : x.slice(0, 500); };
  let fikBaseUrl = clean(r.fikBaseUrl).replace(/\/$/, "");
  if (fikBaseUrl && !/^https:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[^\s]*)?$/.test(fikBaseUrl)) fikBaseUrl = "";
  return {
    mode: r.mode === "fikmotion" ? "fikmotion" : "direct",
    githubToken: clean(r.githubToken),
    serviceKey: clean(r.serviceKey),
    fikKey: clean(r.fikKey),
    fikBaseUrl,
  };
}
function apiSettings() {
  db.settings.apiSettings = normalizeApiSettings(db.settings.apiSettings);
db.langPrefs = db.langPrefs && typeof db.langPrefs === "object" ? db.langPrefs : {};
db.maintenancePending = db.maintenancePending && typeof db.maintenancePending === "object" ? db.maintenancePending : {};
  return db.settings.apiSettings;
}
const secretHint = (v) => { const x = String(v || "").trim(); return x ? `****${x.slice(-4)}` : "belum diisi"; };
function resolveServiceConfig(rawSettings, cfgLike) {
  const st = normalizeApiSettings(rawSettings === undefined ? db.settings.apiSettings : rawSettings);
  const c = cfgLike || cfg;
  return {
    mode: st.mode,
    githubToken: st.githubToken || c.githubToken || "",
    githubTokenSource: st.githubToken ? "bot" : (c.githubToken ? "config" : "-"),
    serviceKey: st.serviceKey || c.serviceKey || "",
    serviceKeySource: st.serviceKey ? "bot" : (c.serviceKey ? "config" : "-"),
    fikKey: st.fikKey || c.fikKey || "",
    fikKeySource: st.fikKey ? "bot" : (c.fikKey ? "config" : "-"),
    fikBaseUrl: (st.fikBaseUrl || c.fikBaseUrl || "https://fikmotion.my.id").replace(/\/$/, ""),
    fikBaseUrlSource: st.fikBaseUrl ? "bot" : "config",
    overrides: st,
  };
}
const effGithubToken = () => resolveServiceConfig().githubToken;
const serviceConfigured = (conf) => {
  const c = conf || resolveServiceConfig();
  return c.mode === "fikmotion" ? Boolean(c.fikKey) : Boolean(c.serviceKey);
};

// ---------- auto-update dari GitHub ----------
// Saat bot start (mis. panel di-restart), cek repo di config.js. Bila
// index.js/test.js/package.json di GitHub beda dari file lokal, file
// baru divalidasi, file lama di-backup, lalu bot restart sendiri
// sekali. config.js dan data.json tidak pernah ditimpa. Bila
// dependencies package.json berubah (atau paket wajib belum ada di
// node_modules), bot menjalankan npm install sebelum restart dengan
// timeout; install gagal TIDAK membatalkan update/restart karena
// dependency opsional (telegram/GramJS) hanya di-require lazy di
// dalam resolver MTProto. Bila GitHub gagal atau repo belum diisi,
// bot tetap jalan memakai versi lama.
const VERSION_FILE = path.join(__dirname, ".bot-version.json");
const UPDATE_MARKER_FILE = path.join(__dirname, ".autoupdate-marker.json");
const readJsonSafe = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
let versionInfo = readJsonSafe(VERSION_FILE) || {};
const hashContent = (content) => crypto.createHash("sha256").update(content).digest("hex");
const validGithubRepo = (repo) => /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(repo || ""));
function validateBotFile(name, content) {
  const text = String(content || "");
  if (text.length < (name === "index.js" ? 5000 : 50)) return "file terlalu kecil, kemungkinan terpotong";
  if (text.length > 2 * 1024 * 1024) return "file terlalu besar";
  if (name === "index.js" && !text.includes("FIKMOTION Telegram Bot")) return "penanda bot tidak ditemukan";
  try { new vm.Script(text, { filename: name }); } catch (e) { return "syntax error: " + e.message; }
  return "";
}
function writeFileAtomic(file, content) {
  const tmp = file + ".update-tmp";
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}
async function githubFetchText(fetchImpl, url, token, accept) {
  const headers = { "User-Agent": "FIKMOTION-Telegram-Bot", Accept: accept };
  if (token) headers.Authorization = "Bearer " + token;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetchImpl(url, { headers, signal: ctrl.signal });
    if (!r.ok) throw new Error("GitHub menjawab " + r.status);
    return await r.text();
  } finally { clearTimeout(timer); }
}
function parsePackageJson(text) {
  try {
    const obj = JSON.parse(String(text || ""));
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    const deps = obj.dependencies && typeof obj.dependencies === "object" && !Array.isArray(obj.dependencies)
      ? obj.dependencies : {};
    return { obj, dependencies: deps };
  } catch { return null; }
}
function dependenciesChanged(localText, remoteText) {
  const local = parsePackageJson(localText);
  const remote = parsePackageJson(remoteText);
  if (!remote) return false;
  const a = local ? local.dependencies : {};
  const b = remote.dependencies;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (String(a[k] || "") !== String(b[k] || "")) return true;
  return false;
}
// npm install dependency sebelum restart update. Selalu resolve
// (tidak pernah throw): gagal install tidak boleh membunuh bot.
function runNpmInstall(dir, timeoutMs = 180000, spawnImpl, extraArgs) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (!done) { done = true; resolve(r); } };
    try {
      const spawn = spawnImpl || require("child_process").spawn;
      const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
      const args = ["install", ...(Array.isArray(extraArgs) ? extraArgs : []),
        "--omit=dev", "--no-audit", "--no-fund"];
      const child = spawn(npmCmd, args,
        { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
      let tail = "";
      const onData = (d) => { tail = (tail + String(d)).slice(-2000); };
      child.stdout?.on("data", onData);
      child.stderr?.on("data", onData);
      const timer = setTimeout(() => {
        try { child.kill("SIGKILL"); } catch {}
        finish({ ok: false, error: `npm install timeout ${Math.round(timeoutMs / 1000)} detik` });
      }, timeoutMs);
      timer.unref?.();
      child.once("error", (e) => { clearTimeout(timer); finish({ ok: false, error: String(e?.message || e).slice(0, 200) }); });
      child.once("close", (code) => {
        clearTimeout(timer);
        if (code === 0) finish({ ok: true });
        else finish({ ok: false, error: `npm install exit ${code}: ${tail.trim().split("\n").pop() || ""}`.slice(0, 200) });
      });
    } catch (e) { finish({ ok: false, error: String(e?.message || e).slice(0, 200) }); }
  });
}
// ---------- paket Premium (telegram/GramJS) auto-install ----------
// Console panel bisa rusak (websocket gagal) sehingga admin tidak bisa
// npm install manual. Bot memasang paketnya sendiri: saat start bila
// konfigurasi MTProto terisi tapi paket telegram belum ada, bot
// menjalankan npm install telegram@^2.26.22 sekali lalu restart sekali
// supaya paket ter-load. Marker cooldown 1 jam + lock file mencegah
// loop restart/install; install gagal = bot tetap jalan normal dan
// catatan admin tetap tampil. Admin juga bisa memicu manual dari
// Menu Admin > Pasang Paket Premium (bypass cooldown, tetap lock).
const TELEGRAM_PACKAGE_SPEC = "telegram@^2.26.22";
const PREMIUM_INSTALL_MARKER_FILE = ".premium-package-install.json";
const PREMIUM_INSTALL_LOCK_FILE = ".premium-package-install.lock";
const PREMIUM_INSTALL_COOLDOWN_MS = 3600e3;
let premiumInstallInProgress = null;
let premiumInstallImplForTest = null;
const _setPremiumInstallForTest = (fn) => { premiumInstallImplForTest = fn || null; };
function premiumInstallMarker(dir) {
  return readJsonSafe(path.join(dir || __dirname, PREMIUM_INSTALL_MARKER_FILE)) || {};
}
function writePremiumInstallMarker(dir, data) {
  try {
    writeFileAtomic(path.join(dir || __dirname, PREMIUM_INSTALL_MARKER_FILE),
      JSON.stringify({ ...premiumInstallMarker(dir), ...data }, null, 1));
  } catch {}
}
function telegramPackagePresentIn(dir) {
  // Untuk folder update/test: cek node_modules folder itu. Untuk folder
  // bot sendiri pakai telegramPackagePresent() (hormati hook test).
  if (!dir || path.resolve(dir) === path.resolve(__dirname)) {
    try { return telegramPackagePresent(); } catch { return false; }
  }
  return fs.existsSync(path.join(dir, "node_modules", "telegram", "package.json"));
}
async function ensureTelegramPackageInstalled(opts = {}) {
  const dir = opts.dir || __dirname;
  const now = Number(opts.now || Date.now());
  const log = opts.log || ((m) => console.log(m));
  const packagePresent = opts.packagePresentImpl || (() => telegramPackagePresentIn(dir));
  if (packagePresent()) return { status: "already-installed", installed: true, restart: false };
  const configPresent = opts.configPresent !== undefined
    ? !!opts.configPresent : !!(cfg.telegramApiId && cfg.telegramApiHash);
  if (!configPresent && !opts.force)
    return { status: "skipped-no-config", installed: false, restart: false };
  const marker = premiumInstallMarker(dir);
  const lastAttemptAt = Number(marker.lastAttemptAt || 0);
  if (!opts.force && lastAttemptAt && now - lastAttemptAt < PREMIUM_INSTALL_COOLDOWN_MS) {
    log("[premium-package] Paket telegram belum ada, percobaan install terakhir " +
      "belum 1 jam lalu; dilewati supaya tidak loop. Bot tetap jalan.");
    return { status: "cooldown", installed: false, restart: false,
      retryAt: lastAttemptAt + PREMIUM_INSTALL_COOLDOWN_MS };
  }
  if (premiumInstallInProgress && !opts.allowConcurrent)
    return { status: "locked", installed: false, restart: false };
  const lockFile = path.join(dir, PREMIUM_INSTALL_LOCK_FILE);
  let lockFd = null;
  const acquireLock = () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        lockFd = fs.openSync(lockFile, "wx");
        fs.writeFileSync(lockFd, JSON.stringify({ pid: process.pid, ts: now }));
        return true;
      } catch (e) {
        if (!e || e.code !== "EEXIST") return false;
        const existing = readJsonSafe(lockFile) || {};
        const stale = !existing.ts || now - Number(existing.ts) > 10 * 60e3 ||
          (existing.pid && existing.pid !== process.pid && !isPidAlive(existing.pid));
        if (!stale) return false;
        try { fs.unlinkSync(lockFile); } catch { return false; }
      }
    }
    return false;
  };
  if (!acquireLock()) {
    log("[premium-package] Install paket telegram sedang berjalan di proses lain; dilewati.");
    return { status: "locked", installed: false, restart: false };
  }
  const run = (async () => {
    // Marker ditulis SEBELUM install: crash/timeout di tengah install
    // tetap kena cooldown, tidak jadi loop install+restart.
    writePremiumInstallMarker(dir, { lastAttemptAt: now, status: "installing",
      spec: TELEGRAM_PACKAGE_SPEC, source: opts.source || "startup" });
    log(`[premium-package] Paket telegram belum terpasang, menjalankan npm install ${TELEGRAM_PACKAGE_SPEC} otomatis...`);
    let install;
    try {
      const installImpl = opts.installImpl || premiumInstallImplForTest ||
        ((d, t) => runNpmInstall(d, t, opts.spawnImpl, [TELEGRAM_PACKAGE_SPEC]));
      install = await installImpl(dir, Number(opts.installTimeoutMs || 180000));
    } catch (e) {
      install = { ok: false, error: String(e?.message || e).slice(0, 200) };
    }
    const presentNow = packagePresent();
    if (install && install.ok && presentNow) {
      writePremiumInstallMarker(dir, { lastAttemptAt: now, status: "installed",
        installedAt: Date.now(), error: "" });
      log("[premium-package] Paket telegram terpasang, bot restart sekali supaya paket ter-load.");
      const restartImpl = opts.restartImpl || restartImplForTest ||
        (() => restartSelf({ reason: "Paket Premium telegram terpasang" }));
      await restartImpl();
      return { status: "installed", installed: true, restart: true, install };
    }
    const error = install && install.ok && !presentNow
      ? "npm install selesai tapi paket telegram tidak ditemukan"
      : String(install?.error || "npm install gagal").slice(0, 200);
    writePremiumInstallMarker(dir, { lastAttemptAt: now, status: "failed", error });
    log("[premium-package] Install paket telegram gagal (" + error +
      "), bot tetap jalan normal. Coba lagi otomatis setelah cooldown 1 jam atau Menu Admin > Pasang Paket Premium.");
    return { status: "failed", installed: false, restart: false, install, error };
  })();
  premiumInstallInProgress = run;
  try { return await run; }
  finally {
    if (premiumInstallInProgress === run) premiumInstallInProgress = null;
    try { if (lockFd !== null) fs.closeSync(lockFd); } catch {}
    try { fs.unlinkSync(lockFile); } catch {}
  }
}
async function checkForUpdateUsing(fetchImpl, opts = {}) {
  const dir = opts.dir || __dirname;
  const repo = String(opts.repo ?? cfg.githubRepo ?? "").trim();
  const branch = String(opts.branch ?? cfg.githubBranch ?? "main").trim() || "main";
  const token = String(opts.token ?? effGithubToken() ?? "").trim();
  const log = opts.log || ((m) => console.log(m));
  const markerFile = path.join(dir, ".autoupdate-marker.json");
  const versionFile = path.join(dir, ".bot-version.json");
  const safeMsg = (e) => { const m = String(e?.message || e); return (token ? m.split(token).join("***") : m).slice(0, 200); };
  if (opts.autoUpdate === false || (opts.autoUpdate === undefined && !cfg.autoUpdate)) {
    log("[auto-update] AUTO_UPDATE mati di config.js, cek update dilewati.");
    return { status: "skipped", reason: "auto-update-off" };
  }
  if (!opts.force && fs.existsSync(markerFile)) {
    const marker = readJsonSafe(markerFile) || {};
    try { fs.unlinkSync(markerFile); } catch {}
    log(`[auto-update] Baru selesai update ke commit ${String(marker.commit || "-").slice(0, 7)}, cek update dilewati sekali supaya tidak loop.`);
    return { status: "skipped-after-update", commit: marker.commit || "" };
  }
  if (!validGithubRepo(repo)) {
    log("[auto-update] GITHUB_REPO belum diisi format owner/repo di config.js, bot jalan versi sekarang.");
    return { status: "skipped", reason: "repo-belum-diisi" };
  }
  try {
    log(`[auto-update] Cek update dari GitHub ${repo} branch ${branch}...`);
    const commitJson = JSON.parse(await githubFetchText(fetchImpl,
      `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`, token, "application/vnd.github+json"));
    const commit = String(commitJson.sha || "");
    if (!/^[0-9a-f]{7,40}$/i.test(commit)) throw new Error("commit GitHub tidak valid");
    const files = {};
    for (const name of ["index.js", "test.js"]) {
      files[name] = await githubFetchText(fetchImpl,
        `https://api.github.com/repos/${repo}/contents/${name}?ref=${commit}`, token, "application/vnd.github.raw");
    }
    // package.json ikut diambil supaya dependency baru (mis. telegram)
    // terpasang otomatis. Gagal ambil package.json tidak membatalkan
    // update index/test; bot tetap jalan (dependency opsional lazy).
    let remotePackage = null;
    try {
      remotePackage = await githubFetchText(fetchImpl,
        `https://api.github.com/repos/${repo}/contents/package.json?ref=${commit}`, token, "application/vnd.github.raw");
      if (!parsePackageJson(remotePackage)) {
        log("[auto-update] package.json dari GitHub tidak valid, dilewati; update index/test tetap jalan.");
        remotePackage = null;
      }
    } catch (e) {
      log("[auto-update] package.json tidak terambil (" + safeMsg(e) + "), update index/test tetap jalan.");
      remotePackage = null;
    }
    const localHash = (name) => {
      try { return hashContent(fs.readFileSync(path.join(dir, name), "utf8")); } catch { return ""; }
    };
    const localPackageText = (() => {
      try { return fs.readFileSync(path.join(dir, "package.json"), "utf8"); } catch { return ""; }
    })();
    const packageChanged = remotePackage != null && hashContent(localPackageText) !== hashContent(remotePackage);
    const depsChanged = remotePackage != null && dependenciesChanged(localPackageText, remotePackage);
    const remoteDeps = remotePackage != null ? parsePackageJson(remotePackage).dependencies : {};
    const missingRequiredPackage = Object.keys(remoteDeps).some((name) =>
      !fs.existsSync(path.join(dir, "node_modules", name, "package.json")));
    // Paket telegram hilang = install wajib, walau index/test/package
    // sudah sama persis dengan GitHub (kasus update terpasang tapi
    // npm install di panel tidak pernah jalan).
    const localDeps = parsePackageJson(localPackageText)?.dependencies || {};
    const telegramDeclared = Boolean(remoteDeps.telegram || localDeps.telegram);
    const telegramMissing = telegramDeclared && !telegramPackagePresentIn(dir);
    const needsInstall = depsChanged || missingRequiredPackage || telegramMissing;
    const filesSame = localHash("index.js") === hashContent(files["index.js"]) &&
      localHash("test.js") === hashContent(files["test.js"]) && !packageChanged;
    if (filesSame && !needsInstall) {
      versionInfo = { ...(readJsonSafe(versionFile) || {}), commit, checkedAt: Date.now(), status: "terbaru" };
      writeFileAtomic(versionFile, JSON.stringify(versionInfo, null, 1));
      log(`[auto-update] Sudah versi terbaru (commit ${commit.slice(0, 7)}).`);
      return { status: "no-update", commit, needsInstall: false, telegramMissing: false };
    }
    if (filesSame && needsInstall && opts.checkOnly) {
      log("[auto-update] Sudah versi terbaru, tapi paket telegram belum terpasang; " +
        "Update Sekarang akan memasang dependency lalu restart.");
      return { status: "update-available", commit, packageChanged, depsChanged,
        needsInstall: true, telegramMissing, dependencyOnly: true };
    }
    if (filesSame && needsInstall && !opts.force) {
      // Jalur start otomatis: hormati cooldown install 1 jam supaya
      // install yang terus gagal tidak jadi loop install+restart.
      // ensureTelegramPackageInstalled saat start yang menangani.
      const marker = premiumInstallMarker(dir);
      if (marker.lastAttemptAt && Date.now() - Number(marker.lastAttemptAt) < PREMIUM_INSTALL_COOLDOWN_MS) {
        log("[auto-update] Paket telegram belum ada tapi install baru dicoba <1 jam lalu; dilewati (cooldown).");
        return { status: "no-update", commit, needsInstall: true, telegramMissing,
          dependencyOnly: true, cooldown: true };
      }
    }
    for (const name of ["index.js", "test.js"]) {
      const problem = validateBotFile(name, files[name]);
      if (problem) {
        log(`[auto-update] File ${name} dari GitHub tidak valid (${problem}), update dibatalkan, versi lama tetap jalan.`);
        return { status: "invalid", commit, file: name, reason: problem };
      }
    }
    if (opts.checkOnly) {
      // Cek manual admin: hanya lapor ada update, TIDAK memasang file.
      // Pemasangan baru jalan setelah admin klik button Update Sekarang.
      log(`[auto-update] Ada update tersedia (commit ${commit.slice(0, 7)}), menunggu konfirmasi admin.`);
      return { status: "update-available", commit, packageChanged, depsChanged, needsInstall, telegramMissing };
    }
    const updateNames = remotePackage != null ? ["index.js", "test.js", "package.json"] : ["index.js", "test.js"];
    const backups = {};
    for (const name of updateNames) {
      const file = path.join(dir, name);
      backups[name] = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
      if (backups[name] !== null) fs.writeFileSync(file + ".bak", backups[name]);
    }
    try {
      writeFileAtomic(path.join(dir, "index.js"), files["index.js"]);
      writeFileAtomic(path.join(dir, "test.js"), files["test.js"]);
      if (remotePackage != null) writeFileAtomic(path.join(dir, "package.json"), remotePackage);
    } catch (e) {
      for (const name of updateNames)
        if (backups[name] !== null) writeFileAtomic(path.join(dir, name), backups[name]);
      log("[auto-update] Gagal menulis file baru, sudah rollback ke backup: " + safeMsg(e));
      return { status: "failed", commit, reason: safeMsg(e) };
    }
    // Dependency berubah / paket belum ada: npm install SEBELUM
    // restart. Gagal install tidak membatalkan apa pun; bot tetap
    // restart dan jalan tanpa dependency opsional itu.
    let install = null;
    if (needsInstall) {
      if (telegramMissing) writePremiumInstallMarker(dir,
        { lastAttemptAt: Date.now(), status: "installing", spec: TELEGRAM_PACKAGE_SPEC, source: "auto-update" });
      log("[auto-update] Dependency berubah/belum terpasang, menjalankan npm install --omit=dev sebelum restart...");
      const installImpl = opts.installImpl || ((d, t) => runNpmInstall(d, t, opts.spawnImpl));
      try {
        install = await installImpl(dir, Number(opts.installTimeoutMs || 180000));
      } catch (e) {
        install = { ok: false, error: safeMsg(e) };
      }
      if (telegramMissing) writePremiumInstallMarker(dir, install && install.ok
        ? { status: "installed", installedAt: Date.now(), error: "" }
        : { status: "failed", error: String(install?.error || "npm install gagal").slice(0, 200) });
      if (install && install.ok) log("[auto-update] npm install berhasil.");
      else log("[auto-update] npm install gagal (" + String(install?.error || "tidak diketahui").slice(0, 200) +
        "), bot tetap restart dan jalan tanpa dependency opsional.");
    }
    versionInfo = { commit, updatedAt: Date.now(), checkedAt: Date.now(), status: "updated", version: BOT_VERSION,
      packageChanged, depsChanged,
      installOk: install ? !!install.ok : null,
      installError: install && !install.ok ? String(install.error || "").slice(0, 200) : "" };
    writeFileAtomic(versionFile, JSON.stringify(versionInfo, null, 1));
    writeFileAtomic(markerFile, JSON.stringify({ commit, ts: Date.now(),
      installOk: versionInfo.installOk, installError: versionInfo.installError }, null, 1));
    log(`[auto-update] Update terpasang dari commit ${commit.slice(0, 7)}, backup file lama tersimpan sebagai .bak, bot restart sekali.`);
    return { status: "updated", commit, restart: true, packageChanged, depsChanged, needsInstall, telegramMissing, install };
  } catch (e) {
    log("[auto-update] Cek update gagal (" + safeMsg(e) + "), bot tetap jalan versi sekarang.");
    return { status: "failed", reason: safeMsg(e) };
  }
}
const checkForUpdate = (opts = {}) => checkForUpdateUsing(fetch, { dir: updateDir(), ...opts });
// ---------- single-instance guard + restart bersih ----------
// Restart setelah update tidak boleh spawn detached dari terminal:
// di Windows PowerShell prompt langsung kembali sementara bot jalan
// detached, log proses baru tidak mengalir di terminal yang sama dan
// user mengira bot mati / menjalankan npm start lagi.
//
// Mode sekarang:
// 1. npm run supervisor di terminal menjalankan supervisor start.js. Supervisor
//    spawn index.js stdio inherit di terminal yang sama dan menunggu.
//    Setelah update index.js berhenti polling bersih, simpan data,
//    lepas lock, lalu exit kode khusus 75. Supervisor langsung spawn
//    ulang index.js di terminal yang sama, log tetap mengalir.
// 2. Panel Pterodactyl MAIN_FILE index.js: tidak spawn, berhenti
//    polling bersih lalu exit 0 sekali supaya panel auto-restart.
// 3. index.js dijalankan langsung tanpa supervisor di Windows:
//    fallback membuka jendela terminal baru (cmd start) untuk proses
//    baru; di platform lain berhenti dengan pesan npm start manual.
// Lock file PID di folder bot mencegah instance kedua dari folder yang
// sama ikut polling; instance kedua berhenti dengan pesan jelas.
const INSTANCE_LOCK_FILE = ".bot-instance.lock";
const RESTART_EXIT_CODE = 75;
const SUPERVISOR_ENV = "FIKMOTION_BOT_SUPERVISOR";
const activeLockFiles = new Set();
let currentInstanceLock = null;
let pollingController = null;
let restartInProgress = null;

function isPidAlive(pid, killImpl) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    (killImpl || process.kill.bind(process))(n, 0);
    return true;
  } catch (e) {
    // EPERM = proses ada tapi tidak boleh disinyal; ESRCH = tidak ada.
    return Boolean(e && e.code === "EPERM");
  }
}
function acquireInstanceLock(opts = {}) {
  const dir = opts.dir || __dirname;
  const pid = Number(opts.pid || process.pid);
  const instanceId = String(opts.instanceId || crypto.randomBytes(8).toString("hex"));
  const lockFile = path.join(dir, INSTANCE_LOCK_FILE);
  const aliveImpl = opts.isPidAliveImpl || ((p) => isPidAlive(p, opts.killImpl));
  if (activeLockFiles.has(lockFile)) {
    const existing = readJsonSafe(lockFile) || {};
    return { ok: false, reason: "already-running", lockFile, pid,
      existingPid: Number(existing.pid || pid), existing };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockFile, "wx");
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid, instanceId, startedAt: Date.now(), version: BOT_VERSION }, null, 1));
      } finally { fs.closeSync(fd); }
      activeLockFiles.add(lockFile);
      return { ok: true, lockFile, pid, instanceId };
    } catch (e) {
      if (!e || e.code !== "EEXIST") throw e;
      const existing = readJsonSafe(lockFile) || {};
      const existingPid = Number(existing.pid || 0);
      const stale = !existingPid || existingPid === pid || !aliveImpl(existingPid);
      if (!stale)
        return { ok: false, reason: "already-running", lockFile, pid, existingPid, existing };
      try { fs.unlinkSync(lockFile); } catch {}
    }
  }
  return { ok: false, reason: "lock-race", lockFile, pid, existingPid: 0 };
}
function releaseInstanceLock(lock) {
  const target = lock || currentInstanceLock;
  if (!target || !target.lockFile) return false;
  activeLockFiles.delete(target.lockFile);
  if (currentInstanceLock && currentInstanceLock.lockFile === target.lockFile)
    currentInstanceLock = null;
  try {
    const existing = readJsonSafe(target.lockFile) || {};
    if (existing.instanceId && target.instanceId && existing.instanceId !== target.instanceId)
      return false;
    fs.unlinkSync(target.lockFile);
    return true;
  } catch { return false; }
}
// Kompatibilitas proses lama hasil restart detached v1.19: proses baru
// menunggu proses lama exit dulu sebelum lock dan polling.
async function waitForParentExit(opts = {}) {
  const env = opts.env || process.env;
  const parentPid = Number(opts.parentPid ?? env.FIKMOTION_BOT_RESTARTED_FROM_PID ?? 0);
  const ownPid = Number(opts.pid || process.pid);
  if (!parentPid || parentPid === ownPid) return { waited: false, parentPid: 0 };
  const aliveImpl = opts.isPidAliveImpl || ((p) => isPidAlive(p, opts.killImpl));
  const sleepImpl = opts.sleepImpl || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const timeoutMs = Number(opts.timeoutMs ?? 15000);
  const intervalMs = Number(opts.intervalMs ?? 100);
  const started = Date.now();
  while (aliveImpl(parentPid)) {
    if (Date.now() - started >= timeoutMs)
      return { waited: true, parentPid, timeout: true, waitedMs: Date.now() - started };
    await sleepImpl(intervalMs);
  }
  return { waited: true, parentPid, timeout: false, waitedMs: Date.now() - started };
}
function detectPanelRuntime(env = process.env) {
  const e = env || {};
  return Boolean(
    e.P_SERVER_UUID || e.P_SERVER_LOCATION || e.PTERODACTYL_SERVER_UUID ||
    (e.SERVER_MEMORY && e.SERVER_IP && e.SERVER_PORT));
}
function restartModeFor(opts = {}) {
  const env = opts.env || process.env;
  const forced = String(opts.mode || cfg.restartMode || env.FIKMOTION_BOT_RESTART_MODE || "").trim().toLowerCase();
  if (forced === "exit" || forced === "supervisor") return forced;
  if (forced === "terminal" || forced === "spawn") return "terminal";
  if (detectPanelRuntime(env)) return "exit";
  if (String(env[SUPERVISOR_ENV] || "") === "1") return "supervisor";
  return "terminal";
}
function restartModeLabel(mode) {
  return {
    exit: "Panel (exit, panel auto-restart)",
    supervisor: "Terminal supervisor (exit 75, log terminal sama)",
    terminal: "Terminal langsung (fallback jendela baru/manual)",
  }[mode] || mode;
}
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
// Controller polling yang bisa dihentikan bersih: stop() meng-abort
// getUpdates yang sedang long-polling dan menunggu loop benar-benar
// keluar, jadi tidak ada getUpdates kedua dari proses yang sama.
function createPollingController(opts = {}) {
  const tgFn = opts.tgFn || ((method, body, opts) => tg(method, body, opts));
  const dispatchFn = opts.dispatchFn || ((up) => dispatchUpdate(up));
  const logError = opts.logError || ((e) => console.error("polling error:", e.message));
  const state = {
    running: false, stopping: false, offset: 0, loopPromise: null,
    abortController: null, sleepResolve: null, sleepTimer: null, conflicts: 0,
  };
  const interruptibleSleep = (ms) => new Promise((resolve) => {
    state.sleepResolve = resolve;
    state.sleepTimer = setTimeout(() => {
      state.sleepTimer = null; state.sleepResolve = null; resolve();
    }, ms);
  });
  async function start(initialOffset = 0) {
    if (state.running) return state.loopPromise;
    state.stopping = false;
    state.running = true;
    state.offset = Number(initialOffset || 0);
    state.loopPromise = (async () => {
      try {
        while (!state.stopping) {
          const ctrl = new AbortController();
          state.abortController = ctrl;
          try {
            const updates = await tgFn("getUpdates",
              { offset: state.offset, timeout: 50, allowed_updates: ["message", "callback_query"] },
              { signal: ctrl.signal });
            if (state.stopping) break;
            state.conflicts = 0;
            for (const up of updates || []) {
              state.offset = up.update_id + 1;
              dispatchFn(up);
            }
          } catch (e) {
            if (state.stopping || ctrl.signal.aborted || e?.name === "AbortError") break;
            const conflict = /conflict|terminated by other getupdates/i.test(String(e?.message || e));
            if (conflict) state.conflicts++;
            logError(e, { conflict, conflicts: state.conflicts });
            await interruptibleSleep(conflict ? 10000 : 3000);
          } finally {
            if (state.abortController === ctrl) state.abortController = null;
          }
        }
      } finally {
        state.running = false;
        state.abortController = null;
      }
      return { offset: state.offset };
    })();
    return state.loopPromise;
  }
  async function stop() {
    const wasRunning = state.running;
    state.stopping = true;
    try { state.abortController?.abort(); } catch {}
    if (state.sleepTimer) { clearTimeout(state.sleepTimer); state.sleepTimer = null; }
    if (state.sleepResolve) { const r = state.sleepResolve; state.sleepResolve = null; r(); }
    if (state.loopPromise) await state.loopPromise.catch(() => {});
    return { wasRunning, offset: state.offset };
  }
  return { state, start, stop };
}
async function waitForInflight(opts = {}) {
  const pending = opts.pending || [...inflight];
  if (!pending.length) return { waited: 0, timedOut: false };
  const timeoutMs = Number(opts.timeoutMs ?? 30000);
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  const done = Promise.allSettled(pending).then(() => "done");
  const result = await Promise.race([done, timeout]);
  if (timer) clearTimeout(timer);
  return { waited: pending.length, timedOut: result === "timeout" };
}
async function stopPollingCleanly(opts = {}) {
  const logStage = opts.logStageImpl || logRestartConsole;
  const controller = opts.controller || pollingController;
  logStage("proses", "Menghentikan polling proses lama", [
    ["Tahap", "Stop getUpdates"], ["PID lama", String(process.pid)],
  ]);
  let stopped = { wasRunning: false };
  if (controller) stopped = await controller.stop();
  const inflightResult = await waitForInflight({
    pending: opts.pending, timeoutMs: opts.inflightTimeoutMs,
  });
  logStage(inflightResult.timedOut ? "peringatan" : "sukses",
    inflightResult.timedOut ? "Polling berhenti, handler lama melewati batas tunggu" : "Polling proses lama berhenti bersih", [
      ["Polling aktif", stopped.wasRunning ? "Ya, sudah dihentikan" : "Tidak sedang polling"],
      ["Handler ditunggu", String(inflightResult.waited)],
      ["Status", inflightResult.timedOut ? "Lanjut restart, polling sudah berhenti" : "Siap restart satu instance"],
    ]);
  return { ...stopped, inflight: inflightResult };
}
function waitForSpawn(child, timeoutMs = 5000) {
  if (!child || typeof child.once !== "function") return Promise.resolve(child);
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("proses baru tidak terkonfirmasi jalan"));
    }, timeoutMs);
    child.once("error", (e) => {
      if (settled) return;
      settled = true; clearTimeout(timer); reject(e);
    });
    child.once("spawn", () => {
      if (settled) return;
      settled = true; clearTimeout(timer); resolve(child);
    });
  });
}
async function restartSelfOnce(opts = {}) {
  const env = opts.env || process.env;
  const mode = restartModeFor({ ...opts, env });
  const logStage = opts.logStageImpl || logRestartConsole;
  const exitImpl = opts.exitImpl || ((code) => process.exit(code));
  const releaseLock = opts.releaseLockImpl || (() => releaseInstanceLock(opts.lock || currentInstanceLock));
  const reason = opts.reason || "Update terpasang";
  logStage("proses", "Restart bot satu instance", [
    ["Alasan", reason], ["Mode", restartModeLabel(mode)],
    ["PID lama", String(process.pid)], ["Versi", BOT_VERSION],
  ]);
  try { (opts.flushSaveImpl || flushSaveSync)(); } catch {}
  // Wajib: polling lama berhenti dulu sebelum exit/spawn apa pun.
  await (opts.stopPollingImpl || (() => stopPollingCleanly({ logStageImpl: logStage, inflightTimeoutMs: opts.inflightTimeoutMs })))();

  if (mode === "exit") {
    releaseLock();
    logStage("sukses", "Bot berhenti bersih, panel akan auto-restart", [
      ["Tahap", "Exit sekali"], ["Status", "Tidak spawn proses yatim"],
    ]);
    exitImpl(0);
    return { ok: true, mode, exitCode: 0 };
  }

  if (mode === "supervisor") {
    releaseLock();
    logStage("sukses", "Exit kode restart, supervisor spawn ulang di terminal sama", [
      ["Tahap", "Exit " + RESTART_EXIT_CODE],
      ["Status", "Log proses baru tetap mengalir di terminal ini"],
    ]);
    exitImpl(RESTART_EXIT_CODE);
    return { ok: true, mode, exitCode: RESTART_EXIT_CODE };
  }

  // index.js langsung tanpa supervisor. Di Windows buka jendela
  // terminal baru yang terlihat; jangan detached tanpa jendela.
  const platform = opts.platform || process.platform;
  const dir = opts.dir || __dirname;
  if (platform !== "win32") {
    releaseLock();
    logStage("peringatan", "Update terpasang, jalankan npm run supervisor manual", [
      ["Tahap", "Tanpa supervisor"],
      ["Tindakan", "Jalankan npm run supervisor supaya restart berikutnya otomatis di terminal sama"],
    ]);
    console.error("[auto-update] Update sudah terpasang. Jalankan npm run supervisor manual sekali; sesudah itu restart update otomatis di terminal yang sama.");
    exitImpl(1);
    return { ok: false, mode, exitCode: 1, manual: true };
  }
  const spawnImpl = opts.spawnImpl || require("child_process").spawn;
  const childEnv = {
    ...env,
    FIKMOTION_BOT_SINGLE_INSTANCE: "1",
    FIKMOTION_BOT_RESTARTED_FROM_PID: String(process.pid),
    FIKMOTION_BOT_RESTART_COUNT: String(Number(env.FIKMOTION_BOT_RESTART_COUNT || 0) + 1),
  };
  delete childEnv[SUPERVISOR_ENV];
  let child;
  try {
    child = spawnImpl("cmd.exe",
      ["/c", "start", "FIKMOTION Bot", "/D", dir, opts.execPath || process.execPath, path.join(dir, "index.js")],
      {
        detached: true,
        stdio: "ignore",
        cwd: dir,
        env: childEnv,
        windowsHide: false,
      });
    await waitForSpawn(child, Number(opts.spawnTimeoutMs ?? 5000));
  } catch (e) {
    releaseLock();
    logStage("gagal", "Restart otomatis gagal, jalankan manual", [
      ["Tahap", "Buka jendela terminal baru gagal"],
      ["Penyebab", cleanConsoleText(e?.message || e)],
      ["Tindakan", "Jalankan npm run supervisor manual sekali"],
    ]);
    console.error("[auto-update] Buka terminal baru gagal: " + String(e?.message || e) +
      ". Update sudah terpasang, jalankan npm run supervisor manual sekali.");
    exitImpl(1);
    return { ok: false, mode, exitCode: 1, error: e };
  }
  if (child && child.unref) child.unref();
  releaseLock();
  logStage("sukses", "Jendela terminal baru dibuka, proses lama exit", [
    ["PID lama", String(process.pid)],
    ["Status", "Log bot lanjut di jendela FIKMOTION Bot; berikutnya pakai npm run supervisor"],
  ]);
  exitImpl(0);
  return { ok: true, mode, exitCode: 0, child };
}
function restartSelf(opts = {}) {
  if (restartInProgress) return restartInProgress;
  restartInProgress = restartSelfOnce(opts).finally(() => { restartInProgress = null; });
  return restartInProgress;
}

// Penanda notifikasi update manual: ditulis sebelum update dipasang,
// selamat dari restart bot, lalu pesan sukses/gagal dikirim sekali ke
// admin yang klik button Update Sekarang dan penanda dihapus.
let updateDirForTest = null;
let restartImplForTest = null;
const _setUpdateDirForTest = (dir) => { updateDirForTest = dir || null; };
const _setRestartForTest = (fn) => { restartImplForTest = fn || null; };
const updateDir = () => updateDirForTest || __dirname;
const updateNotifyFile = (dir) => path.join(dir || updateDir(), ".update-notify.json");
function writeUpdateNotify(data, dir) {
  writeFileAtomic(updateNotifyFile(dir), JSON.stringify({ ...data, ts: Date.now() }, null, 1));
}
function readUpdateNotify(dir) { return readJsonSafe(updateNotifyFile(dir)); }
function clearUpdateNotify(dir) { try { fs.unlinkSync(updateNotifyFile(dir)); } catch {} }
// Dipanggil sekali setelah bot versi baru start (getMe berhasil). Kirim
// pesan sukses update ke admin yang klik; bila commit target tidak
// terpasang, kirim pesan gagal. Penanda selalu dihapus setelah terkirim.
async function notifyPendingUpdateUsing(apiFn, dir) {
  const pending = readUpdateNotify(dir);
  if (!pending || !pending.adminId) return null;
  const version = readJsonSafe(path.join(dir || updateDir(), ".bot-version.json")) || versionInfo;
  const ok = pending.targetCommit
    ? String(version.commit || "") === String(pending.targetCommit)
    : BOT_VERSION !== pending.fromVersion;
  const rich = richDoc(
    richTitle(ok ? "Update Berhasil" : "Update Gagal"),
    richQuote(ok
      ? "Bot sudah restart dengan versi baru dan siap dipakai."
      : "Update tidak terpasang. Bot tetap jalan memakai versi sebelumnya."),
    richKv([["Versi bot", BOT_VERSION],
      ["Commit", version.commit ? String(version.commit).slice(0, 7) : "-"],
      ["Status", ok ? "Sukses update" : "Gagal update"],
      ...(ok && version.installOk === false
        ? [["Catatan", "npm install dependency gagal, bot tetap jalan. Premium user lain bisa tampil Tidak diketahui sampai paket telegram terpasang."]]
        : [])]),
    richFooter(nowWIB(Date.now())));
  const text = ok
    ? `<b>Update Berhasil</b>\nBot sudah restart dengan versi baru <b>${esc(BOT_VERSION)}</b> dan siap dipakai.` +
      (version.installOk === false ? `\nCatatan: npm install dependency gagal, bot tetap jalan. Premium user lain bisa tampil Tidak diketahui sampai paket telegram terpasang.` : "")
    : `<b>Update Gagal</b>\nUpdate tidak terpasang. Bot tetap jalan memakai versi sebelumnya.`;
  const rows = [[btn("Menu Utama", "menu", "success")], [btn("Menu Admin", "adm", "danger")]];
  let sent;
  try {
    sent = await apiFn("sendRichMessage", {
      chat_id: pending.chatId || pending.adminId,
      rich_message: richScreenMessage(rich, rows),
    });
  } catch {
    sent = await apiFn("sendMessage", {
      chat_id: pending.chatId || pending.adminId, text: cleanDisplay(text),
      parse_mode: "HTML", disable_web_page_preview: true, reply_markup: kb(rows),
    });
  }
  clearUpdateNotify(dir);
  return { ok, sent };
}
const notifyPendingUpdate = () => notifyPendingUpdateUsing(tg);

// ---------- Rich Messages (InputRichMessage html) ----------
// Semua data dinamis di-escape di builder ini. Sel tabel hanya inline formatting.
const richTitle = (t) => `<h3>FIKMOTION PREMIUM</h3><h2>${esc(t)}</h2>`;
const richSub = (t) => `<h3>${esc(t)}</h3>`;
const richP = (t) => `<p>${esc(t)}</p>`;
// Tanpa elemen quote/blockquote sama sekali: bekas richQuote jadi paragraf biasa.
const richQuote = (t) => `<p>${esc(t)}</p>`;
const richList = (items, ordered = false) =>
  `<${ordered ? "ol" : "ul"}>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`;
const richTable = (headers, rows, caption) =>
  `<table bordered striped compact>${caption ? `<caption>${esc(caption)}</caption>` : ""}` +
  `<tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>` +
  rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("") +
  `</table>`;
// Tabel label-nilai untuk log/output ringkas.
const richKv = (pairs, caption) => richTable(["Item", "Nilai"], pairs, caption);
const richDetails = (title, bodyHtml, open = false) =>
  `<details${open ? " open" : ""}><summary>${esc(title)}</summary>${bodyHtml}</details>`;
const richCode = (t) => `<pre><code>${esc(t)}</code></pre>`;
const richFooter = (t) => `<footer>${esc(t)}</footer>`;
const richDoc = (...parts) => parts.filter(Boolean).join("");
const richMessage = (html, media) => ({ html, skip_entity_detection: true,
  ...(Array.isArray(media) && media.length ? { media } : {}) });
// Konverter teks HTML lama -> Rich Message penuh (v1.24.0): semua layar
// yang dulu sendMessage/editMessageText plain sekarang rich-first.
// Baris "Kunci: nilai" jadi tabel, daftar jadi list, sisanya quote/paragraf.
const richDecodeEntities = (s) => String(s || "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
const stripHtml = (s) => richDecodeEntities(String(s || "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""));
function richFromPlainHtml(text) {
  const rawLines = String(text || "").split("\n");
  const lines = rawLines.map((l) => stripHtml(l).trim()).filter(Boolean).slice(0, 60);
  if (!lines.length) return richDoc(richTitle("FIKMOTION"), richP("-"), richFooter(nowWIB(Date.now())));
  const firstBold = /^\s*<b>/.test(rawLines.find((l) => l.trim()) || "");
  let title = "FIKMOTION", body = lines;
  if (lines.length > 1 && (firstBold || lines[0].length <= 48)) {
    title = lines[0].replace(/\s*\(\d+.*\)\s*$/, "").slice(0, 64);
    body = lines.slice(1);
  } else if (lines.length === 1 && lines[0].length <= 64) {
    title = lines[0].replace(/[.!]+$/, ""); body = [];
  }
  const kv = [], list = [], paras = [];
  for (const line of body) {
    const m = line.match(/^([^:]{2,40}):\s+(.+)$/);
    if (m && !/^https?$/i.test(m[1])) kv.push([m[1], m[2].slice(0, 180)]);
    else if (/^[-•]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) list.push(line.replace(/^[-•]\s+|^\d+[.)]\s+/, "").slice(0, 220));
    else paras.push(line.slice(0, 600));
  }
  return richDoc(
    richTitle(title),
    paras.length === 1 && !kv.length && !list.length ? richQuote(paras[0])
      : paras.map((p) => richP(p)).join(""),
    kv.length ? richKv(kv.slice(0, 20)) : "",
    list.length ? richList(list.slice(0, 20)) : "",
    richFooter(nowWIB(Date.now())));
}
// Nama/username pengguna yang bisa diklik (mention Telegram).
const mentionLink = (id, name, username) => {
  const label = username ? `${name || "Pengguna"} (@${username})` : (name || "Pengguna");
  return `<a href="tg://user?id=${Number(id)}">${esc(label)}</a>`;
};
const maskEmail = (email) => {
  const [local, domain] = String(email || "").split("@");
  return domain ? `${(local || "").slice(0, 1)}***@${domain}` : "***";
};
// Username bot untuk button "Generate Sekarang" di log channel: dari
// config BOT_USERNAME bila diisi, selain itu dari getMe saat bot start
// (atau diambil sekali secara malas bila log pertama datang lebih dulu).
let botUsername = cfg.botUsername || "";
let botIdentity = null;
let botIdentityPromise = null;
const setBotUsername = (name) => {
  const clean = String(name || "").trim().replace(/^@/, "");
  if (/^[A-Za-z0-9_]{5,}$/.test(clean)) botUsername = clean;
  return botUsername;
};
function setBotIdentity(me) {
  if (me && Number(me.id) > 0) {
    botIdentity = { id: Number(me.id), first_name: me.first_name || "Bot", last_name: me.last_name || "",
      username: String(me.username || "").replace(/^@/, ""), is_bot: true,
      is_premium: me.is_premium, accent_color_id: me.accent_color_id,
      profile_accent_color_id: me.profile_accent_color_id };
    setBotUsername(botIdentity.username);
  }
  return botIdentity;
}
async function ensureBotIdentity() {
  if (botIdentity) return botIdentity;
  if (!botIdentityPromise) {
    botIdentityPromise = tg("getMe")
      .then((me) => setBotIdentity(me))
      .catch(() => null)
      .finally(() => { botIdentityPromise = null; });
  }
  return botIdentityPromise;
}
async function ensureBotUsername() {
  if (botUsername) return botUsername;
  const me = await ensureBotIdentity();
  return me?.username || botUsername;
}
function _setBotIdentityForTest(me) { botIdentity = null; botIdentityPromise = null; return setBotIdentity(me); }
const generateNowRows = () => botUsername
  ? [[urlBtn("Generate Sekarang", `https://t.me/${botUsername}`, "success")]]
  : undefined;
// Pengumuman kode redeem BARU bersifat manual (v1.41): tidak ada
// auto-redeem / deep link penukar otomatis. User menyalin kode lalu
// menempel/mengetik sendiri di menu Redeem (Fitur > Kode Redeem).
const redeemDeepLink = () => "";
const redeemNowRows = (code) => {
  const rows = [[copyBtn("Copy Kode", String(code || "").trim().toUpperCase())]];
  if (botUsername) rows[0].push(urlBtn("Redeem", `https://t.me/${botUsername}`, "success"));
  return rows;
};
// Button ke channel log (menu utama + hasil generate). Hanya tampil bila
// LOG_CHANNEL_URL diisi link https://t.me/... yang valid di config.
const validLogChannelUrl = (url) => /^https:\/\/t\.me\/[A-Za-z0-9_+\/-]+$/.test(String(url || "").trim());
const channelLogRow = () => validLogChannelUrl(cfg.logChannelUrl)
  ? [urlBtn("Channel Log", String(cfg.logChannelUrl).trim())]
  : null;
// Log channel: WAJIB rich message + button ke bot. Default button
// Generate Sekarang; khusus Kode Redeem Baru button Copy Kode +
// Redeem manual (buka bot, user tempel kode sendiri di menu Redeem).
// Rows boleh berupa fungsi supaya button
// dibangun setelah username bot diketahui (getMe). Kosong di config =
// mati. Gagal kirim hanya dicatat di console, tidak pernah
// memblokir/menggagalkan pengguna.
async function sendLogChannelRich(richHtml, rows) {
  if (!cfg.logChannelId) return null;
  try {
    if ((!rows || typeof rows === "function") && !botUsername) await ensureBotUsername();
    // Log channel SELALU Bahasa Indonesia, apa pun bahasa user yang
    // memicu event: bahasa bot hanya untuk user, bukan untuk log.
    // Konteks id dipaksa di sini supaya tombol (Generate Sekarang dll)
    // dan isi rich tidak ikut diterjemahkan ke en/zh/ar.
    return await langAls.run({ lang: "id" }, async () => {
      const finalRows = typeof rows === "function" ? rows() : (rows || generateNowRows());
      return tg("sendRichMessage", {
        chat_id: cfg.logChannelId, rich_message: richMessage(richWithButtons(richHtml, finalRows)),
      });
    });
  } catch (e) {
    console.error("[log-channel] gagal kirim log:", e.message);
    return null;
  }
}
const logChannelBg = (richHtml, rows) => { sendLogChannelRich(richHtml, rows).catch(() => {}); };
// Log event pengguna: cukup NAMA saja (tanpa username), nama bisa diklik
// ke akun pengguna itu (tg://user?id=...), + tabel detail + footer WIB.
const userEventLog = (title, u, pairs = []) => richDoc(
  richTitle(title),
  `<p>Pengguna: ${mentionLink(u.id, u.name)}</p>`,
  richKv([["ID Telegram", String(u.id)], ["Role", ROLE_LABEL[u.role] || u.role], ...pairs]),
  richFooter(nowWIB(Date.now())));

// Cache username -> ID dari user yang pernah terlihat bot. Telegram
// tidak bisa resolve username user pribadi yang belum pernah interaksi
// lewat jalur bot biasa, jadi cache ini + forward pesan/kontak adalah
// jalur yang selalu tersedia tanpa dependency tambahan.
function normalizeKnownUser(raw, source = "") {
  if (!raw || typeof raw !== "object") return null;
  const id = Number(raw.id ?? raw.user_id ?? raw.userId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const username = String(raw.username || "").trim().replace(/^@/, "");
  const name = [raw.first_name || raw.firstName, raw.last_name || raw.lastName].filter(Boolean).join(" ") ||
    raw.name || "";
  const premiumSignal = premiumSignalFrom(raw);
  return { id, name, username, isBot: !!(raw.is_bot ?? raw.isBot ?? raw.bot),
    isPremium: premiumSignal === true, premiumSignal,
    premiumKnown: premiumSignal != null,
    premiumCheckedAt: Number(raw.premiumCheckedAt) || (source === "mtproto" && premiumSignal != null ? Date.now() : 0),
    accentColorId: raw.accentColorId ?? raw.accent_color_id ?? null,
    profileAccentColorId: raw.profileAccentColorId ?? raw.profile_accent_color_id ?? null,
    verified: !!(raw.verified || raw.is_verified),
    emojiStatus: !!(raw.emojiStatus || raw.emoji_status || raw.emoji_status_custom_emoji_id),
    dcId: Number(raw.dcId || raw.photo?.dcId || raw.photo?.dc_id) || null,
    status: raw.status || "", source: source || raw.source || "", lastSeen: Date.now() };
}
function rememberKnownUser(raw, source = "") {
  const known = normalizeKnownUser(raw, source);
  if (!known || !known.username) return null;
  db.knownUsers = db.knownUsers && typeof db.knownUsers === "object" ? db.knownUsers : {};
  const key = known.username.toLowerCase();
  // Username lama milik ID yang sama dibersihkan supaya tidak basi.
  for (const [k, v] of Object.entries(db.knownUsers))
    if (k !== key && Number(v?.id) === known.id) delete db.knownUsers[k];
  const prev = db.knownUsers[key];
  // Hasil MTProto eksplisit (true/false) menang atas cache lama,
  // termasuk true lama yang sudah kedaluwarsa Premium-nya.
  const premiumSignal = source === "mtproto" && known.premiumSignal != null ? known.premiumSignal
    : known.premiumSignal === true || prev?.premiumSignal === true ? true
    : known.premiumSignal != null ? known.premiumSignal
    : prev?.premiumSignal != null ? prev.premiumSignal
    : prev?.premiumKnown ? !!prev.isPremium : null;
  db.knownUsers[key] = { ...prev, ...known,
    name: known.name || prev?.name || "", dcId: known.dcId || prev?.dcId || null,
    status: known.status || prev?.status || "",
    accentColorId: known.accentColorId ?? prev?.accentColorId ?? null,
    profileAccentColorId: known.profileAccentColorId ?? prev?.profileAccentColorId ?? null,
    premiumCheckedAt: known.premiumCheckedAt || prev?.premiumCheckedAt || 0,
    isPremium: premiumSignal === true, premiumSignal, premiumKnown: premiumSignal != null };
  const keys = Object.keys(db.knownUsers);
  if (keys.length > 5000) {
    keys.sort((a, b) => (db.knownUsers[a]?.lastSeen || 0) - (db.knownUsers[b]?.lastSeen || 0));
    for (const k of keys.slice(0, keys.length - 5000)) delete db.knownUsers[k];
  }
  save();
  return db.knownUsers[key];
}
function findKnownUserByUsername(username) {
  const key = String(username || "").trim().replace(/^@/, "").toLowerCase();
  if (!key) return null;
  const cached = db.knownUsers?.[key];
  if (cached?.id) return normalizeKnownUser(cached, cached.source || "cache");
  const registered = Object.values(db.users || {}).find((x) =>
    String(x?.username || "").toLowerCase() === key);
  return registered ? normalizeKnownUser({ ...registered, premiumKnown: true }, "terdaftar") : null;
}
function rememberSeenUsers(value, source = "update", depth = 0, seen = new Set()) {
  if (!value || typeof value !== "object" || depth > 8 || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) { for (const item of value) rememberSeenUsers(item, source, depth + 1, seen); return; }
  // Objek user Telegram punya first_name + id; kontak punya user_id.
  if ((value.first_name || value.firstName) && (value.id || value.user_id)) rememberKnownUser(value, source);
  for (const [key, item] of Object.entries(value)) {
    if (item && typeof item === "object")
      rememberSeenUsers(item, key === "forward_origin" || key === "forward_from" ? "forward" :
        key === "contact" ? "kontak" : source, depth + 1, seen);
  }
}
function getUser(from) {
  rememberKnownUser(from, "interaksi");
  const id = String(from.id);
  if (!db.users[id]) {
    db.users[id] = {
      id: from.id, name: [from.first_name, from.last_name].filter(Boolean).join(" "),
      username: from.username || "", isPremium: !!from.is_premium, role: isAdmin(from.id) ? "admin" : "user",
      banned: false, bonus: 0, usedToday: 0, quotaDate: todayWIB(), totalUsed: 0,
      refPoints: 0, refCount: 0, referredBy: null, refBonus: 0, refBonusDate: "",
      generateCount: 0, magicCount: 0, dailyClaimDate: "", dailyStreak: 0, dailyBonus: 0, dailyBonusDate: "", redeemBonus: 0, redeemBonusDate: "", gameBonus: 0, gameBonusDate: "", miniGame: null, miniGameSession: null,
      lastGenerateAt: 0, history: [], lang: LANGS.includes(db.langPrefs?.[id]) ? db.langPrefs[id] : "id", createdAt: Date.now(), lastSeen: Date.now(),
    };
    save();
    // Pengguna baru hanya dinotifikasi ke admin, TIDAK masuk log channel.
    notifyAdminsRich(
      userEventLog("Pengguna Baru", db.users[id]),
      `<b>Pengguna baru</b>\n${mentionLink(from.id, db.users[id].name, from.username)}\nID: <code>${from.id}</code>`);
  }
  const u = db.users[id];
  u.refPoints = u.refPoints || 0; u.refCount = u.refCount || 0;
  u.history = Array.isArray(u.history) ? u.history : [];
  if (u.generateCount === undefined) u.generateCount = u.history.filter((h) => h.provider !== "aktivasi").length;
  if (u.magicCount === undefined) u.magicCount = u.history.filter((h) => h.provider === "aktivasi").length;
  u.dailyClaimDate = u.dailyClaimDate || ""; u.dailyStreak = u.dailyStreak || 0;
  u.dailyBonus = u.dailyBonus || 0; u.dailyBonusDate = u.dailyBonusDate || "";
  u.redeemBonus = u.redeemBonus || 0; u.redeemBonusDate = u.redeemBonusDate || "";
  u.gameBonus = u.gameBonus || 0; u.gameBonusDate = u.gameBonusDate || "";
  u.referredBy = u.referredBy ?? null; u.refBonus = u.refBonus || 0; u.refBonusDate = u.refBonusDate || "";
  u.lang = LANGS.includes(u.lang) ? u.lang : "id";
  u.name = [from.first_name, from.last_name].filter(Boolean).join(" ") || u.name;
  u.isPremium = !!from.is_premium;
  u.username = from.username || u.username;
  u.lastSeen = Date.now();
  if (isAdmin(from.id)) u.role = "admin";
  if (u.quotaDate !== todayWIB()) { u.quotaDate = todayWIB(); u.usedToday = 0; }
  if (u.refBonusDate && u.refBonusDate !== todayWIB()) { u.refBonus = 0; u.refBonusDate = ""; }
  if (u.dailyBonusDate && u.dailyBonusDate !== todayWIB()) { u.dailyBonus = 0; u.dailyBonusDate = ""; }
  if (u.redeemBonusDate && u.redeemBonusDate !== todayWIB()) { u.redeemBonus = 0; u.redeemBonusDate = ""; }
  if (u.gameBonusDate && u.gameBonusDate !== todayWIB()) { u.gameBonus = 0; u.gameBonusDate = ""; }
  return u;
}
function quotaOf(u) {
  const base = ROLE_QUOTA[u.role] ?? 10;
  if (base < 0) return { unlimited: true, daily: -1, used: u.usedToday, remaining: -1 };
  const bonusToday = (amount, date) => (!date || date === todayWIB()) ? (amount || 0) : 0;
  const daily = base + (u.bonus || 0) + bonusToday(u.refBonus, u.refBonusDate) +
    bonusToday(u.dailyBonus, u.dailyBonusDate) + bonusToday(u.redeemBonus, u.redeemBonusDate) +
    bonusToday(u.gameBonus, u.gameBonusDate);
  return { unlimited: false, daily, used: u.usedToday, remaining: Math.max(0, daily - u.usedToday) };
}

// ---------- maintenance terjadwal (v1.22) ----------
// Manual (settings.maintenance) ATAU jadwal aktif membuat maintenance
// menyala. Jadwal tersimpan di data.json settings.maintenanceSchedule
// {startAt,endAt,msg}; nyala/mati otomatis mengikuti waktu, admin bypass.
function normalizeMaintenanceSchedule(raw) {
  if (!raw || typeof raw !== "object") return null;
  const startAt = Number(raw.startAt), endAt = Number(raw.endAt);
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) return null;
  return { startAt, endAt, msg: String(raw.msg || "").slice(0, 500) };
}
const maintenanceSchedule = () => normalizeMaintenanceSchedule(db.settings.maintenanceSchedule);
function isMaintenanceActive(now = Date.now()) {
  if (db.settings.maintenance) return true;
  const sch = maintenanceSchedule();
  return !!sch && now >= sch.startAt && now < sch.endAt;
}
function maintenanceMessage(now = Date.now()) {
  const sch = maintenanceSchedule();
  if (sch && now >= sch.startAt && now < sch.endAt && sch.msg) return sch.msg;
  return db.settings.maintenanceMsg || "Layanan sedang dirawat. Coba lagi nanti.";
}
function maintenanceStatusLabel(now = Date.now()) {
  const sch = maintenanceSchedule();
  if (db.settings.maintenance) return "AKTIF (manual)";
  if (sch && now >= sch.startAt && now < sch.endAt) return `AKTIF (jadwal, selesai ${nowWIB(sch.endAt)})`;
  if (sch && sch.startAt > now) return `Terjadwal ${nowWIB(sch.startAt)} sampai ${nowWIB(sch.endAt)}`;
  return "Mati";
}
// Input admin: "2 jam | pesan", "120 menit | pesan",
// "01:00-03:00 | pesan" (WIB, hari ini/besok), atau
// "2026-12-26 01:00 - 2026-12-26 03:00 | pesan" (WIB).
function parseMaintenanceScheduleInput(text, now = Date.now()) {
  const raw = String(text || "").trim();
  const [whenRaw, ...msgParts] = raw.split("|");
  const when = (whenRaw || "").trim();
  const msg = msgParts.join("|").trim().slice(0, 500);
  const dur = /^(\d{1,6})\s*(menit|jam)$/i.exec(when);
  if (dur) {
    const mins = Number(dur[1]) * (dur[2].toLowerCase() === "jam" ? 60 : 1);
    if (mins <= 0) return null;
    return { startAt: now, endAt: now + mins * 60000, msg };
  }
  const wibTs = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 7, mi);
  const full = /^(\d{4})-(\d{2})-(\d{2})[ ](\d{1,2}):(\d{2})\s*-\s*(\d{4})-(\d{2})-(\d{2})[ ](\d{1,2}):(\d{2})$/.exec(when);
  if (full) {
    const n = full.slice(1).map(Number);
    if (n[3] > 23 || n[4] > 59 || n[8] > 23 || n[9] > 59) return null;
    const startAt = wibTs(n[0], n[1], n[2], n[3], n[4]);
    const endAt = wibTs(n[5], n[6], n[7], n[8], n[9]);
    return endAt > startAt ? { startAt, endAt, msg } : null;
  }
  const hm = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(when);
  if (hm) {
    const [h1, m1, h2, m2] = hm.slice(1).map(Number);
    if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59) return null;
    const wibNow = new Date(now + 7 * 3600e3);
    let startAt = wibTs(wibNow.getUTCFullYear(), wibNow.getUTCMonth() + 1, wibNow.getUTCDate(), h1, m1);
    let endAt = wibTs(wibNow.getUTCFullYear(), wibNow.getUTCMonth() + 1, wibNow.getUTCDate(), h2, m2);
    if (endAt <= startAt) endAt += 86400000;
    if (endAt <= now) { startAt += 86400000; endAt += 86400000; }
    return { startAt, endAt, msg };
  }
  return null;
}
let lastMaintenanceActive = null;
const syncMaintenanceState = () => { lastMaintenanceActive = isMaintenanceActive(); };
function checkMaintenanceTransition(now = Date.now()) {
  const sch = maintenanceSchedule();
  if (sch && sch.endAt <= now && !db.settings.maintenance) {
    db.settings.maintenanceSchedule = null; save();
  }
  const active = isMaintenanceActive(now);
  if (lastMaintenanceActive === null) { lastMaintenanceActive = active; return active; }
  if (active !== lastMaintenanceActive) {
    lastMaintenanceActive = active;
    const label = active ? "Maintenance Dimulai" : "Maintenance Selesai";
    logAct({ id: 0, name: "Sistem", role: "admin" }, "admin:maintenance-auto", active ? "on" : "off");
    notifyAdminsBg(
      richDoc(richTitle(label), richKv([["Status", maintenanceStatusLabel(now)], ["Pesan", maintenanceMessage(now)]]), richFooter(nowWIB(now))),
      `<b>${label}</b>\nStatus: <b>${esc(maintenanceStatusLabel(now))}</b>\n${esc(maintenanceMessage(now))}`);
  }
  return active;
}

// ---------- transfer limit antar user (v1.22, owner mint v1.28.4) ----------
// Owner/Admin unlimited: transfer berapa pun (mint, saldo tidak
// berkurang). Partner/Reseller/User: dari sisa limit hari ini
// (pengirim usedToday naik, penerima bonus hari ini naik).
function bonusBucketsToday(u) {
  const t = todayWIB();
  return [
    ["redeemBonus", "redeemBonusDate"], ["dailyBonus", "dailyBonusDate"], ["refBonus", "refBonusDate"], ["gameBonus", "gameBonusDate"],
  ].map(([amt, date]) => ({ amt, date, value: (!u[date] || u[date] === t) ? (u[amt] || 0) : 0 }));
}
const isUnlimitedTransfer = (u) => !!u && (u.role === "owner" || u.role === "admin" || isAdmin(u.id));
function transferableBalance(u) {
  if (isUnlimitedTransfer(u)) return Infinity;
  return quotaOf(u).remaining;
}
const transferBalanceLabel = (u) => isUnlimitedTransfer(u) ? "Tanpa batas (Unlimited)" : String(transferableBalance(u));
function findTransferRecipient(key) {
  const raw = String(key || "").trim().replace(/^@/, "").replace(/^https?:\/\/t\.me\//i, "");
  if (!raw) return null;
  if (db.users[raw]) return db.users[raw];
  const lower = raw.toLowerCase();
  return Object.values(db.users).find((x) => (x.username || "").toLowerCase() === lower) || null;
}
function parseTransferInput(text) {
  const m = /^@?([A-Za-z0-9_]{5,32}|\d{5,})[\s,]+(\d{1,15})$/.exec(String(text || "").trim());
  if (!m) return null;
  const amount = Number(m[2]);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  return { key: m[1], amount };
}
const parseTransferAmount = (text) => {
  const raw = String(text || "").trim().replace(/[.,\s]/g, "");
  if (!/^\d{1,15}$/.test(raw)) return null;
  const amount = Number(raw);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
};
// Sinkron penuh (cek + debit + kredit tanpa await di tengah) supaya
// klik dobel/race tidak bisa menggandakan saldo.
function executeTransfer(sender, recipient, amount) {
  const amt = Number(amount);
  if (!sender || !recipient) return { ok: false, error: "Penerima tidak ditemukan. Penerima harus sudah pernah membuka bot ini." };
  if (!Number.isSafeInteger(amt) || amt <= 0) return { ok: false, error: "Jumlah harus angka bulat positif." };
  if (Number(sender.id) === Number(recipient.id)) return { ok: false, error: "Tidak bisa transfer ke diri sendiri." };
  if (recipient.banned) return { ok: false, error: "Penerima sedang diblokir admin." };
  const mint = isUnlimitedTransfer(sender);
  const balance = transferableBalance(sender);
  if (!mint && amt > balance) return { ok: false, error: `Saldo limit yang bisa ditransfer tidak cukup. Saldo kamu ${balance}, kamu mau transfer ${amt}.` };
  if (!mint) sender.usedToday = (sender.usedToday || 0) + amt;
  if (recipient.redeemBonusDate !== todayWIB()) { recipient.redeemBonus = 0; recipient.redeemBonusDate = todayWIB(); }
  recipient.redeemBonus = (recipient.redeemBonus || 0) + amt;
  const record = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    fromId: sender.id, fromName: sender.name, toId: recipient.id, toName: recipient.name,
    amount: amt, ts: Date.now() };
  db.transfers = [...(db.transfers || []), record].slice(-2000);
  save();
  logAct(sender, "transfer-out", `${amt} limit ke ${recipient.id}`);
  logAct(recipient, "transfer-in", `${amt} limit dari ${sender.id}`);
  return { ok: true, record, mint, senderBalance: transferableBalance(sender),
    senderBalanceLabel: transferBalanceLabel(sender) };
}
const pendingTransfers = new Map(); // token -> {fromId,toId,amount,expiresAt}

function logAct(u, action, detail, ok = true, extra = {}) {
  db.logs.push({ ts: Date.now(), userId: u.id, name: u.name, role: u.role, action, detail, ok, ...extra });
  if (db.logs.length > 5000) db.logs = db.logs.slice(-5000);
  save();
}

// ---------- log console panel (stdout, berwarna + rapi) ----------
// Log ini hanya untuk console panel/laptop pemilik bot. Isinya metadata
// proses saja: waktu WIB, nama + ID pengguna, provider, jumlah, status,
// durasi, dan sisa limit. Email hasil, kata sandi, link inbox/aktivasi,
// token bot, dan kunci layanan TIDAK pernah ditulis ke console.
const CONSOLE_COLORS = {
  reset: "\x1b[0m", bold: "\x1b[1m", dim: "\x1b[2m",
  cyan: "\x1b[36m", blue: "\x1b[34m", green: "\x1b[32m",
  red: "\x1b[31m", yellow: "\x1b[33m",
};
let consoleLogWriter = (text) => console.log(text);
const _setConsoleLogForTest = (fn) => { consoleLogWriter = fn || ((text) => console.log(text)); };
// Bersihkan teks bebas (nama/error) sebelum masuk console: buang kode
// ANSI/kontrol dari input, email, URL, dan pola token/kunci panjang.
function cleanConsoleText(v, max = 72) {
  let text = cleanDisplay(v)
    .replace(/\x1b\[[0-9;]*m/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email disembunyikan]")
    .replace(/https?:\/\/\S+/gi, "[link disembunyikan]")
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[rahasia disembunyikan]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[rahasia disembunyikan]")
    .replace(/\s+/g, " ").trim();
  if ([...text].length > max) text = [...text].slice(0, max - 3).join("") + "...";
  return text || "-";
}
const consolePad = (v, width) => {
  const text = cleanConsoleText(v, width);
  return text + " ".repeat(Math.max(0, width - [...text].length));
};
// Box console lebar tetap agar rapi di panel: header berwarna tebal,
// label redup, nilai terang. Warna: proses cyan, sukses hijau,
// gagal merah, peringatan kuning.
function formatConsoleLog({ title, color = "cyan", rows = [] } = {}) {
  const c = CONSOLE_COLORS[color] || CONSOLE_COLORS.cyan;
  const width = 62;
  const line = (content) => `${c}│${CONSOLE_COLORS.reset} ${content} ${c}│${CONSOLE_COLORS.reset}`;
  const out = [
    `${c}╭${"─".repeat(width + 2)}╮${CONSOLE_COLORS.reset}`,
    line(`${c}${CONSOLE_COLORS.bold}${consolePad(title, width)}${CONSOLE_COLORS.reset}`),
    `${c}├${"─".repeat(width + 2)}┤${CONSOLE_COLORS.reset}`,
  ];
  for (const [label, value] of rows) {
    if (value === undefined || value === null || value === "") continue;
    const labelText = consolePad(label, 14);
    const valueText = consolePad(value, width - 17);
    out.push(line(`${CONSOLE_COLORS.dim}${labelText}${CONSOLE_COLORS.reset} : ${valueText}`));
  }
  out.push(`${c}╰${"─".repeat(width + 2)}╯${CONSOLE_COLORS.reset}`);
  return out.join("\n");
}
function writeConsoleLog(opts) {
  try { consoleLogWriter(formatConsoleLog(opts)); } catch {}
}
const remainingText = (q) => !q ? "-" : (q.unlimited ? "Tanpa batas" : String(q.remaining));
function logGenerateConsole(status, u, { provider = "-", total = "-", successCount, durationMs, remaining, note } = {}) {
  const meta = {
    proses: ["GENERATE AKUN - PROSES", "cyan", "Memproses"],
    sukses: ["GENERATE AKUN - SUKSES", "green", "Sukses"],
    sebagian: ["GENERATE AKUN - SEBAGIAN", "yellow", "Sebagian berhasil"],
    gagal: ["GENERATE AKUN - GAGAL", "red", "Gagal"],
    peringatan: ["GENERATE AKUN - PERINGATAN", "yellow", "Ditolak / menunggu"],
  }[status] || ["GENERATE AKUN", "blue", status];
  writeConsoleLog({ title: meta[0], color: meta[1], rows: [
    ["Waktu", nowWIB(Date.now())],
    ["Pengguna", `${cleanConsoleText(u?.name || "Pengguna", 40)} (${u?.id ?? "-"})`],
    ["Role", ROLE_LABEL[u?.role] || u?.role || "-"],
    ["Provider", provider],
    ["Jumlah", total === "-" ? "-" : `${total} akun`],
    ["Status", meta[2]],
    ["Berhasil", successCount === undefined ? undefined : `${successCount} akun`],
    ["Durasi", durationMs === undefined ? undefined : `${Math.max(0, Math.round(durationMs))} ms`],
    ["Sisa limit", remaining],
    ["Catatan", note ? cleanConsoleText(note) : undefined],
  ] });
}
function logMagicConsole(status, u, { tahap = "-", durationMs, remaining, note } = {}) {
  const meta = {
    proses: ["MAGIC LINK - PROSES", "cyan", "Memproses"],
    sukses: ["MAGIC LINK - SUKSES", "green", "Sukses"],
    gagal: ["MAGIC LINK - GAGAL", "red", "Gagal"],
    peringatan: ["MAGIC LINK - PERINGATAN", "yellow", "Ditolak / menunggu"],
  }[status] || ["MAGIC LINK", "blue", status];
  writeConsoleLog({ title: meta[0], color: meta[1], rows: [
    ["Waktu", nowWIB(Date.now())],
    ["Pengguna", `${cleanConsoleText(u?.name || "Pengguna", 40)} (${u?.id ?? "-"})`],
    ["Role", ROLE_LABEL[u?.role] || u?.role || "-"],
    ["Tahap", tahap],
    ["Status", meta[2]],
    ["Durasi", durationMs === undefined ? undefined : `${Math.max(0, Math.round(durationMs))} ms`],
    ["Sisa limit", remaining],
    ["Catatan", note ? cleanConsoleText(note) : undefined],
  ] });
}

// Log console berwarna tahap update/restart/single-instance.
function logRestartConsole(status, title, rows = []) {
  const meta = {
    proses: ["AUTO-UPDATE / RESTART - PROSES", "cyan"],
    sukses: ["AUTO-UPDATE / RESTART - SUKSES", "green"],
    gagal: ["AUTO-UPDATE / RESTART - GAGAL", "red"],
    peringatan: ["AUTO-UPDATE / RESTART - PERINGATAN", "yellow"],
  }[status] || ["AUTO-UPDATE / RESTART", "blue"];
  writeConsoleLog({ title: meta[0], color: meta[1], rows: [
    ["Waktu", nowWIB(Date.now())],
    ["Tahap", title],
    ...rows,
  ] });
}


// ---------- auto backup (khusus admin) ----------
// Setiap 1 jam bot membuat zip semua file penting di folder bot
// (index.js, test.js, start.js, package.json, config.js, data.json,
// README.md, dan file lain di folder bot) kecuali node_modules,
// folder backups itu sendiri, file .bak, lock single-instance, dan
// file sementara. Zip disimpan di backups/ (retensi 24 terakhir)
// lalu dikirim HANYA ke admin ID config, tidak pernah ke log
// channel/user/broadcast, karena config.js/data.json berisi rahasia.
// Caption hanya metadata: waktu, ukuran, daftar nama file, versi.
const BACKUP_INTERVAL_MS = 3600e3;
const BACKUP_RETENTION = 24;
const BACKUP_PAGE_SIZE = 5;
let backupBaseDir = __dirname;
const _setBackupDirForTest = (dir) => { backupBaseDir = dir || __dirname; };
function normalizeBackupSettings(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: r.enabled !== false,
    lastAt: Number(r.lastAt) || 0,
    lastFile: /^[A-Za-z0-9._-]+\.zip$/.test(String(r.lastFile || "")) ? String(r.lastFile) : "",
    lastSize: Number(r.lastSize) || 0,
    lastError: String(r.lastError || "").slice(0, 200),
    nextAt: Number(r.nextAt) || 0,
  };
}
function backupSettings() {
  db.settings.backup = normalizeBackupSettings(db.settings.backup);
  return db.settings.backup;
}
const backupDir = (dir) => path.join(dir || backupBaseDir, "backups");
const formatBytes = (n) => {
  const x = Number(n) || 0;
  if (x < 1024) return `${x} B`;
  if (x < 1024 * 1024) return `${(x / 1024).toFixed(1)} KB`;
  return `${(x / 1024 / 1024).toFixed(2)} MB`;
};
function backupFileName(ts) {
  const d = new Date(ts + 7 * 3600e3);
  const pad = (n) => String(n).padStart(2, "0");
  return `fikmotion-backup-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-WIB.zip`;
}
const BACKUP_PRIORITY = ["index.js", "test.js", "start.js", "package.json", "config.js", "data.json", "README.md"];
function collectBackupFiles(dir) {
  const base = dir || backupBaseDir;
  const found = [];
  const skipDir = new Set(["node_modules", "backups", ".git"]);
  const skipFile = (name) => name.endsWith(".bak") || name.endsWith(".tmp") ||
    name.endsWith(".update-tmp") || name === ".bot-instance.lock" ||
    /^fikmotion-backup-.*\.zip$/.test(name);
  const walk = (cur, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!skipDir.has(e.name)) walk(path.join(cur, e.name), relPath); }
      else if (e.isFile() && !skipFile(e.name)) found.push(relPath);
    }
  };
  walk(base, "");
  const rank = (name) => { const i = BACKUP_PRIORITY.indexOf(name); return i < 0 ? 99 : i; };
  return found.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
// Zip tanpa dependency: deflate bawaan Node + CRC32.
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function createZipBuffer(entries) {
  const chunks = [], central = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data ?? ""), "utf8");
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const d = new Date(entry.mtime || Date.now());
    const dosTime = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
    const dosDate = (((Math.max(1980, d.getFullYear()) - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, compressed);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dosTime, 12); cen.writeUInt16LE(dosDate, 14);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(compressed.length, 20);
    cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }
  const centralSize = central.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, end]);
}
function listBackups(dir) {
  const folder = backupDir(dir);
  let names = [];
  try { names = fs.readdirSync(folder); } catch { return []; }
  return names.filter((n) => /^fikmotion-backup-.*\.zip$/.test(n))
    .map((name) => {
      try { const st = fs.statSync(path.join(folder, name)); return { name, size: st.size, mtime: st.mtimeMs }; }
      catch { return null; }
    }).filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime || b.name.localeCompare(a.name));
}
function pruneBackups(dir, retention = BACKUP_RETENTION) {
  const all = listBackups(dir);
  const removed = [];
  for (const old of all.slice(Math.max(1, retention))) {
    try { fs.unlinkSync(path.join(backupDir(dir), old.name)); removed.push(old.name); } catch {}
  }
  return removed;
}
function createBackup(opts = {}) {
  const dir = opts.dir || backupBaseDir;
  const now = opts.now || Date.now();
  if (!opts.dir || path.resolve(dir) === path.resolve(__dirname)) {
    try { flushSaveSync(); } catch {}
  }
  const files = collectBackupFiles(dir);
  if (!files.length) throw new Error("Tidak ada file bot untuk di-backup.");
  const entries = files.map((name) => {
    const full = path.join(dir, name);
    return { name, data: fs.readFileSync(full), mtime: fs.statSync(full).mtimeMs };
  });
  const zip = createZipBuffer(entries);
  const folder = backupDir(dir);
  fs.mkdirSync(folder, { recursive: true });
  const name = backupFileName(now);
  const filePath = path.join(folder, name);
  const tmp = filePath + ".tmp";
  fs.writeFileSync(tmp, zip);
  fs.renameSync(tmp, filePath);
  const removed = pruneBackups(dir, opts.retention || BACKUP_RETENTION);
  return { name, path: filePath, size: zip.length, files, createdAt: now, removed };
}
function backupCaption(info, kind = "Auto Backup") {
  return `<b>${esc(kind)} FIKMOTION</b>\n` +
    `Waktu: <b>${esc(nowWIB(info.createdAt || info.mtime || Date.now()))}</b>\n` +
    `Ukuran: <b>${esc(formatBytes(info.size))}</b>\n` +
    `Versi bot: <b>${esc(BOT_VERSION)}</b>\n` +
    `Isi: ${esc((info.files || [info.name]).join(", "))}\n` +
    `Simpan file ini baik-baik, isinya termasuk config dan data bot.`;
}
async function sendBackupFile(chatId, info, kind, sendDocumentFn) {
  const send = sendDocumentFn || sendDocument;
  const content = info.buffer || fs.readFileSync(info.path);
  return send(chatId, info.name, content, backupCaption(info, kind), "application/zip");
}
async function sendBackupToAdmins(info, opts = {}) {
  const adminIds = opts.adminIds || cfg.adminIds;
  let ok = 0, fail = 0;
  for (const id of adminIds) {
    try { await sendBackupFile(id, info, opts.kind || "Auto Backup", opts.sendDocumentFn); ok++; }
    catch { fail++; }
  }
  return { ok, fail, targets: adminIds.length };
}
function logBackupConsole(status, rows = []) {
  const meta = {
    proses: ["BACKUP - PROSES", "cyan"], sukses: ["BACKUP - SUKSES", "green"],
    gagal: ["BACKUP - GAGAL", "red"], peringatan: ["BACKUP - PERINGATAN", "yellow"],
  }[status] || ["BACKUP", "blue"];
  writeConsoleLog({ title: meta[0], color: meta[1], rows: [["Waktu", nowWIB(Date.now())], ...rows] });
}
let backupTimer = null;
let backupRunning = false;
async function runAutoBackup(opts = {}) {
  const st = backupSettings();
  if (!st.enabled && !opts.force) return { skipped: true, reason: "off" };
  if (backupRunning) return { skipped: true, reason: "running" };
  backupRunning = true;
  const mulai = Date.now();
  try {
    logBackupConsole("proses", [["Jenis", opts.kind || "Auto Backup"], ["Status", "Membuat zip semua file bot"]]);
    const info = createBackup(opts);
    st.lastAt = info.createdAt; st.lastFile = info.name; st.lastSize = info.size;
    st.lastError = ""; st.nextAt = info.createdAt + BACKUP_INTERVAL_MS;
    db.settings.backup = normalizeBackupSettings(st); save();
    const sent = await sendBackupToAdmins(info, { ...opts, kind: opts.kind || "Auto Backup" });
    if (sent.fail) {
      st.lastError = `Kirim ke admin gagal ${sent.fail}/${sent.targets}, zip tersimpan lokal.`;
      db.settings.backup = normalizeBackupSettings(st); save();
    }
    logBackupConsole(sent.fail ? "peringatan" : "sukses", [
      ["File", info.name], ["Ukuran", formatBytes(info.size)],
      ["Isi", `${info.files.length} file`],
      ["Terkirim admin", `${sent.ok}/${sent.targets}`],
      ["Durasi", `${Date.now() - mulai} ms`],
      ["Catatan", sent.fail ? "Kirim gagal, zip aman tersimpan lokal" : undefined],
    ]);
    return { info, sent };
  } catch (e) {
    st.lastError = cleanConsoleText(e?.message || e, 160);
    db.settings.backup = normalizeBackupSettings(st); save();
    logBackupConsole("gagal", [["Penyebab", st.lastError], ["Status", "Backup gagal, coba lagi jadwal berikutnya"]]);
    if (opts.throwOnError) throw e;
    return { error: e };
  } finally { backupRunning = false; }
}
function scheduleNextBackup(delayMs) {
  clearTimeout(backupTimer);
  backupTimer = null;
  const st = backupSettings();
  if (!st.enabled) { st.nextAt = 0; db.settings.backup = normalizeBackupSettings(st); return 0; }
  const now = Date.now();
  let next = delayMs !== undefined ? now + delayMs
    : (st.nextAt > now ? st.nextAt : (st.lastAt ? st.lastAt + BACKUP_INTERVAL_MS : now + BACKUP_INTERVAL_MS));
  if (next <= now) next = now + 30000; // sudah lewat jadwal: jalan sebentar lagi setelah start
  st.nextAt = next;
  db.settings.backup = normalizeBackupSettings(st); save();
  backupTimer = setTimeout(async () => {
    await runAutoBackup().catch(() => {});
    scheduleNextBackup(BACKUP_INTERVAL_MS);
  }, Math.max(1000, next - now));
  if (backupTimer.unref) backupTimer.unref();
  return next;
}
function startAutoBackupScheduler() {
  const next = scheduleNextBackup();
  if (next) logBackupConsole("proses", [
    ["Jenis", "Auto Backup tiap 1 jam"], ["Berikutnya", nowWIB(next)],
    ["Retensi", `${BACKUP_RETENTION} backup terakhir`],
  ]);
  return next;
}
function stopAutoBackupScheduler() { clearTimeout(backupTimer); backupTimer = null; }
async function showAdminBackup(chatId, msgId, page = 0, note) {
  const st = backupSettings();
  const all = listBackups();
  const pages = Math.max(1, Math.ceil(all.length / BACKUP_PAGE_SIZE));
  const cur = Math.min(Math.max(0, page), pages - 1);
  const slice = all.slice(cur * BACKUP_PAGE_SIZE, cur * BACKUP_PAGE_SIZE + BACKUP_PAGE_SIZE);
  const rows = [
    [btn("Backup Sekarang", "adm:backup:now", "success"), btn("Backup Terakhir", "adm:backup:last")],
    [btn(st.enabled ? "Matikan Auto Backup" : "Aktifkan Auto Backup", "adm:backup:toggle", st.enabled ? "danger" : "success")],
  ];
  for (const b of slice)
    rows.push([btn(`Kirim ${nowWIB(b.mtime).slice(5, 16)} (${formatBytes(b.size)})`, `adm:backup:send:${b.name}`)]);
  if (pages > 1) rows.push([
    btn("Back", `adm:backup:list:${Math.max(0, cur - 1)}`),
    btn(`Halaman ${cur + 1}/${pages}`, `adm:backup:list:${cur}`),
    btn("Next", `adm:backup:list:${Math.min(pages - 1, cur + 1)}`),
  ]);
  rows.push(backRow("adm"));
  const kv = [["Auto backup", st.enabled ? "Aktif, tiap 1 jam" : "Mati"],
    ["Terakhir", st.lastAt ? nowWIB(st.lastAt) : "Belum pernah"],
    ["File terakhir", st.lastFile || "-"],
    ["Ukuran terakhir", st.lastSize ? formatBytes(st.lastSize) : "-"],
    ["Berikutnya", st.enabled && st.nextAt ? nowWIB(st.nextAt) : "-"],
    ["Tersimpan lokal", `${all.length} backup (retensi ${BACKUP_RETENTION})`],
    ...(st.lastError ? [["Catatan terakhir", st.lastError]] : [])];
  const rich = richDoc(richTitle("Backup Bot"),
    richQuote("Zip semua file bot dikirim hanya ke admin. Isinya termasuk config dan data, simpan baik-baik dan jangan diteruskan ke user."),
    ...(note ? [richP(note)] : []),
    richKv(kv, "Status backup"),
    slice.length ? richTable(["File backup", "Ukuran", "Waktu"],
      slice.map((b) => [b.name, formatBytes(b.size), nowWIB(b.mtime)]), "Backup tersimpan") : richP("Belum ada backup tersimpan. Tap Backup Sekarang."),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Backup Bot</b>\n${note ? esc(note) + "\n" : ""}` +
    kv.map(([k, v]) => `${esc(k)}: <b>${esc(v)}</b>`).join("\n");
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}

// ---------- Telegram ----------
async function tgReal(method, body = {}, opts = {}) {
  const r = await fetch(`https://api.telegram.org/bot${cfg.token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: opts.signal,
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`${method}: ${j.description || r.status}`);
  return j.result;
}
let tgImpl = tgReal;
const tg = (method, body, opts) => tgImpl(method, body, opts);
const _setTgForTest = (fn) => { tgImpl = fn || tgReal; };
// Warna tombol resmi Telegram (InlineKeyboardButton.style):
// primary = biru (aksi utama/navigasi), success = hijau (konfirmasi/
// generate/setujui), danger = merah (batal/hapus/blokir/tolak).
function buttonStyleFor(text, data = "") {
  const t = String(text).toLowerCase(), d = String(data);
  if (/buka blokir/.test(t)) return "success";
  if (/^(batal|tolak|hapus|blokir)/.test(t) || /ya, hapus/.test(t) ||
      d.includes(":no") || d.startsWith("adm:del") || d.startsWith("adm:ban:") ||
      /matikan maintenance|tutup pendaftaran/.test(t) || /: off$/.test(t)) return "danger";
  if (/^(generate|setujui|minta|salin|coba lagi|minta link baru|cek email lain|periksa lagi|muat ulang|refresh)/.test(t) ||
      d.startsWith("gen:") || d.includes(":ok") || /: on$/.test(t) ||
      /aktifkan maintenance|buka pendaftaran/.test(t)) return "success";
  return "primary";
}
const btn = (text, data, style) => ({ text: cleanDisplay(text), callback_data: data, style: style || buttonStyleFor(text, data) });
const urlBtn = (text, url, style = "primary") => ({ text: cleanDisplay(text), url, style });
const copyBtn = (text, copy) => ({ text: cleanDisplay(text), copy_text: { text: String(copy).slice(0, 256) }, style: "success" });
const webAppBtn = (text, url, style = "danger") => ({ text: cleanDisplay(text), web_app: { url }, style });
const MINIAPP_DEFAULT_URL = "https://fikmotion-admin-miniapp-ebon.vercel.app";
function miniAppMode() {
  if (cfg.miniAppMode === "queue" || cfg.miniAppMode === "direct") return cfg.miniAppMode;
  if (cfg.miniAppQueueSecret) return "queue";
  if (cfg.miniAppPort) return "direct";
  return "";
}
const effectiveMiniAppUrl = () => cfg.miniAppUrl || MINIAPP_DEFAULT_URL;
const miniAppUrlFor = (page = "dashboard") => effectiveMiniAppUrl() + (page && page !== "dashboard" ? `?page=${encodeURIComponent(page)}` : "");
const miniAppConfigured = () => /^https:\/\/[^\s]+$/.test(effectiveMiniAppUrl()) &&
  (miniAppMode() === "queue" ? !!cfg.miniAppQueueSecret : miniAppMode() === "direct" ? !!cfg.miniAppUrl : false);
const kb = (rows) => ({ inline_keyboard: translateRows(rows) });
// Tombol DI DALAM Rich Message (Bot 10.3): pill tg-button di dalam
// tg-button-row, bukan inline keyboard persegi di bawah pesan. Callback
// tetap datang sebagai callback_query biasa; URL dan copy_text juga
// didukung. Inline keyboard hanya untuk fallback plain/foto/picker.
const escAttr = (v) => esc(v).replace(/"/g, "&quot;");
function richButtonRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return "";
  return translateRows(rows).map((row) => {
    const buttons = (Array.isArray(row) ? row : [row]).filter(Boolean).map((b) => {
      const style = ["primary", "success", "danger", "link"].includes(b.style) ? b.style : "primary";
      const label = esc(b.text || "");
      if (b.callback_data != null)
        return `<tg-button type="callback_data" style="${style}" data="${escAttr(b.callback_data)}">${label}</tg-button>`;
      if (b.web_app?.url)
        return `<tg-button type="web_app" style="${style}" url="${escAttr(b.web_app.url)}">${label}</tg-button>`;
      if (b.url)
        return `<tg-button type="url" style="${style}" url="${escAttr(b.url)}">${label}</tg-button>`;
      if (b.copy_text?.text != null)
        return `<tg-button type="copy_text" style="${style}" text="${escAttr(b.copy_text.text)}">${label}</tg-button>`;
      return `<tg-button type="disabled" style="${style}">${label}</tg-button>`;
    }).join("");
    return buttons ? `<tg-button-row>${buttons}</tg-button-row>` : "";
  }).join("");
}
// HTML rich diterjemahkan/dibersihkan dulu, tombol ditempel sesudahnya
// supaya data callback/URL/teks salin tidak ikut diterjemahkan.
const richWithButtons = (richHtml, rows) => cleanDisplay(tr(richHtml)) + richButtonRows(rows);
// Banner WAJIB di semua layar rich (menu, Fitur, submenu, tombol Kembali,
// picker cancel, dll), bukan hanya /start. Media binding banner ditempel
// di sendRichMessage maupun editMessageText rich_message; bila edit
// ditolak, pesan lama diganti kiriman rich baru yang tetap ada banner.
const richScreenHtml = (richHtml, rows) =>
  (String(richHtml).includes('tg://photo?id=banner') ? "" : richBannerImg()) +
  richWithButtons(richHtml, rows);
const richScreenMessage = (richHtml, rows) =>
  richMessage(richScreenHtml(richHtml, rows), bannerMediaBinding());
// Jalur plain HANYA fallback bila Rich Message ditolak Telegram.
async function sendPlain(chatId, text, rows) {
  return tg("sendMessage", { chat_id: chatId, text: cleanDisplay(tr(text)), parse_mode: "HTML", disable_web_page_preview: true, reply_markup: rows ? kb(rows) : undefined });
}
const isNotModified = (e) => /message is not modified/i.test(String(e?.message || e || ""));
// Pesan yang tidak bisa diedit teksnya: pesan foto lama (dashboard versi
// foto caption), pesan sudah hilang, atau terlalu lama. Error foto dari
// Telegram: "there is no text in the message to edit" — dulu tidak
// dikenali, edit gagal diam-diam dan tombol terasa tidak respon.
const isNotEditable = (e) => /message (to edit )?not found|message_id_invalid|message can't be edited|message can not be edited|no text in the message|there is no caption|message is not a text|message is too old/i
  .test(String(e?.message || e || ""));
// Navigasi satu pesan: edit pesan yang sama. Bila pesan lama tidak bisa
// diedit (mis. foto lama), hapus pesan lama lalu kirim pesan baru —
// jangan pernah diam. "message is not modified" diam saja.
async function editUsing(apiFn, sendFn, chatId, msgId, text, rows) {
  if (!msgId) return sendFn(chatId, text, rows);
  try {
    return await apiFn("editMessageText", { chat_id: chatId, message_id: msgId, text: cleanDisplay(tr(text)), parse_mode: "HTML", disable_web_page_preview: true, reply_markup: rows ? kb(rows) : undefined });
  } catch (e) {
    if (isNotModified(e)) return { message_id: msgId, not_modified: true };
    if (isNotEditable(e)) {
      try { await apiFn("deleteMessage", { chat_id: chatId, message_id: msgId }); } catch {}
      return sendFn(chatId, text, rows);
    }
    return null;
  }
}
const editPlain = (chatId, msgId, text, rows) => editUsing(tg, sendPlain, chatId, msgId, text, rows);
// Rich Messages dengan fallback otomatis ke edit HTML pada pesan yang sama.
// apiFn/fallbackFn bisa di-mock di test.
async function sendRichUsing(apiFn, fallbackFn, chatId, richHtml, fallbackText, rows, opts = {}) {
  const send = () => apiFn("sendRichMessage", {
    chat_id: chatId, rich_message: opts.noBanner
      ? richMessage(richWithButtons(richHtml, rows), opts.media)
      : richScreenMessage(richHtml, rows),
  });
  try {
    const out = await send();
    cacheBannerFileId(out);
    return out;
  } catch {
    // file_id banner cache basi: buang, coba sekali lagi dari URL banner
    // sebelum turun ke plain, supaya banner tidak hilang di layar mana pun.
    if (!opts.noBanner && bannerMediaSource() !== DASHBOARD_BANNER_URL) {
      clearBannerFileIdCache();
      try {
        const out = await send();
        cacheBannerFileId(out);
        return out;
      } catch {}
    }
    return fallbackFn(chatId, fallbackText, rows);
  }
}
async function editRichUsing(apiFn, fallbackFn, chatId, msgId, richHtml, fallbackText, rows, sendFn, opts = {}) {
  const sendPlain = sendFn || ((c, t, r) => apiFn("sendMessage", {
    chat_id: c, text: cleanDisplay(tr(t)), parse_mode: "HTML",
    disable_web_page_preview: true, reply_markup: r ? kb(r) : undefined,
  }));
  // Pesan lama tidak bisa diedit (foto lama/hilang): hapus, lalu kirim
  // rich baru. Tombol dari pesan lama pun tetap respon.
  const replaceWithRich = async () => {
    try { await apiFn("deleteMessage", { chat_id: chatId, message_id: msgId }); } catch {}
    return sendRichUsing(apiFn, sendPlain, chatId, richHtml, fallbackText, rows, opts);
  };
  if (!msgId) return sendRichUsing(apiFn, sendPlain, chatId, richHtml, fallbackText, rows, opts);
  try {
    const out = await apiFn("editMessageText", {
      chat_id: chatId, message_id: msgId, rich_message: opts.noBanner
        ? richMessage(richWithButtons(richHtml, rows), opts.media)
        : richScreenMessage(richHtml, rows),
    });
    cacheBannerFileId(out);
    return out;
  } catch (e) {
    if (isNotModified(e)) return { message_id: msgId, not_modified: true };
    // Edit tidak bisa menempelkan media banner / pesan lama tidak bisa
    // diedit / rich ditolak: JANGAN turun ke edit plain tanpa banner.
    // Hapus pesan lama lalu kirim rich baru (banner + pill button);
    // plain hanya bila kiriman rich baru itu pun ditolak Telegram.
    return replaceWithRich();
  }
}
const sendRich = (chatId, richHtml, fallbackText, rows, opts) =>
  sendRichUsing(tg, sendPlain, chatId, richHtml, fallbackText, rows, opts);
const editRich = (chatId, msgId, richHtml, fallbackText, rows, opts) =>
  editRichUsing(tg, editPlain, chatId, msgId, richHtml, fallbackText, rows, sendPlain, opts);

// ---------- blokir total maintenance (v1.28) ----------
// Maintenance aktif (manual/jadwal) + non-admin: SEMUA fitur ditahan.
// Hanya Coba Lagi dan pilih bahasa yang boleh, supaya user bisa membaca
// layar maintenance dalam bahasanya. User baru TIDAK dibuatkan akun dan
// referral/redeem deep-link ditahan di maintenancePending sampai
// maintenance mati lalu user menekan Coba Lagi / /start lagi.
const userLangOf = (from) => {
  const id = String(from?.id || "");
  const lang = db.users[id]?.lang || db.langPrefs?.[id];
  return LANGS.includes(lang) ? lang : "id";
};
const maintenanceGateActive = (from) => !!from?.id && !isAdmin(from.id) && isMaintenanceActive();
function maintenanceScreen(lang, now = Date.now()) {
  const sch = maintenanceSchedule();
  const scheduled = sch && now >= sch.startAt && now < sch.endAt;
  const custom = maintenanceMessage(now);
  const isDefault = custom === "Layanan sedang dirawat. Coba lagi nanti.";
  const msg = isDefault ? t(lang, "maintenanceDefault") : custom;
  const rows = [
    [btn(t(lang, "tryAgain"), "maint:retry", "success")],
    [btn(langButtonLabel({ lang }), "lang", "primary")],
  ];
  // Pesan hanya sekali di quote; tabel hanya untuk info selesai
  // terjadwal, tidak mengulang pesan yang sama.
  const kv = scheduled ? [[t(lang, "maintenanceEnds"), nowWIB(sch.endAt)]] : [];
  const rich = richDoc(richTitle(t(lang, "maintenanceTitle")), richQuote(msg),
    ...(kv.length ? [richKv(kv)] : []),
    richP(t(lang, "maintenanceBlocked")), richFooter(nowWIB(now)));
  const text = `<b>${esc(t(lang, "maintenanceTitle"))}</b>\n${esc(msg)}` +
    (scheduled ? `\n${esc(t(lang, "maintenanceEnds"))}: <b>${esc(nowWIB(sch.endAt))}</b>` : "") +
    `\n${esc(t(lang, "maintenanceBlocked"))}`;
  return { rich, text, rows };
}
async function showMaintenance(chatId, msgId, from) {
  const lang = userLangOf(from);
  const view = maintenanceScreen(lang);
  // Layar sudah dibangun dalam bahasa user; kirim tanpa terjemahan frasa
  // ulang supaya pesan custom admin tidak ikut diterjemahkan.
  return langAls.run({ lang: "id" }, () =>
    msgId ? editRich(chatId, msgId, view.rich, view.text, view.rows)
      : sendRich(chatId, view.rich, view.text, view.rows));
}
function rememberMaintenancePending(from, payload) {
  if (!payload) return;
  db.maintenancePending[String(from.id)] = { payload: String(payload).slice(0, 64), ts: Date.now() };
  save();
}
// Full Rich Message (v1.24.0): send/edit biasa pun rich-first, teks HTML
// lama dikonversi jadi judul + quote/tabel/list + footer. Plain hanya
// fallback otomatis bila rich ditolak.
const send = (chatId, text, rows) => sendRich(chatId, richFromPlainHtml(text), text, rows);
const edit = (chatId, msgId, text, rows) =>
  editRich(chatId, msgId, richFromPlainHtml(text), text, rows);
async function notifyAdmins(text, rows) {
  await langAls.run({ lang: "id" }, () => Promise.allSettled(cfg.adminIds.map((id) => send(id, text, rows))));
}
async function notifyAdminsRich(richHtml, fallbackText, rows) {
  await langAls.run({ lang: "id" }, () => Promise.allSettled(cfg.adminIds.map((id) => sendRich(id, richHtml, fallbackText, rows))));
}
// Notifikasi admin tidak boleh menahan handler pengguna: jalan di latar.
const notifyAdminsBg = (richHtml, fallbackText, rows) => {
  notifyAdminsRich(richHtml, fallbackText, rows).catch(() => {});
};

// ---------- layanan upstream (internal, tidak ditampilkan ke pengguna) ----------
// Generate/verifikasi tidak pernah di-retry otomatis: request pertama bisa
// tetap selesai dan memotong limit dua kali. Semua error diterjemahkan
// generik sebelum tampil di bot.
function upstreamErrorMessage(status, data) {
  const retry = Number(data?.retry_after);
  if (status === 401) return "Kunci layanan tidak diterima. Hubungi admin.";
  if (status === 402) return "Limit layanan habis. Coba lagi nanti.";
  if (status === 429) return "Server sibuk." +
    (retry > 0 ? ` Tunggu ${retry} detik sebelum mencoba lagi.` : " Coba lagi nanti.");
  if (status === 503) return "Server sedang maintenance. Coba lagi nanti.";
  if (status >= 500) return "Server gangguan. Coba lagi nanti.";
  return "Permintaan tidak bisa diproses. Coba lagi nanti.";
}
async function upstreamCallUsing(fetchFn, serviceKey, baseUrl, method, route, body, timeoutMs = 120000) {
  const r = await fetchFn(baseUrl + route, {
    method,
    headers: { "x-apikey": serviceKey, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await r.json().catch(() => ({}));
  const ok = r.status === 200 && data?.success !== false;
  return { status: r.status, data, ok,
    error: ok ? "" : upstreamErrorMessage(r.status, data),
    retryAfter: Number(data?.retry_after) || 0 };
}
const upstreamCall = (method, route, body, timeoutMs) =>
  upstreamCallUsing(fetch, resolveServiceConfig().serviceKey, cfg.serviceBaseUrl, method, route, body, timeoutMs);
// ---------- lapisan layanan: mode Langsung vs FIKMOTION API ----------
// Mode Langsung (bawaan): route upstream sekarang.
// Mode FIKMOTION API: endpoint REST v1 web FIKMOTION sendiri dengan
// header x-apikey yang sama. Respons generate dinormalisasi ke bentuk
// batch supaya handler bot tidak berubah. Inbox tetap parser provider
// langsung di bot pada kedua mode (web tidak punya endpoint inbox
// berbasis kunci; endpoint inbox web khusus sesi login).
const SERVICE_ROUTES = {
  direct: { generate: ["POST", "/api/bulk"], send: ["POST", "/api/send"],
    verify: ["POST", "/api/verif"], limit: ["GET", "/api/limit"], checkEmail: null },
  fikmotion: { generate: ["POST", "/api/v1/generate"], send: ["POST", "/api/v1/activate/send"],
    verify: ["POST", "/api/v1/activate/verify"], limit: ["GET", "/api/v1/limit"],
    checkEmail: ["POST", "/api/public/check-email"] },
};
async function serviceRequestUsing(fetchFn, conf, action, payload = {}, timeoutMs = 120000) {
  const c = conf && conf.mode ? conf : resolveServiceConfig(conf);
  const routeDef = (SERVICE_ROUTES[c.mode] || SERVICE_ROUTES.direct)[action];
  if (!routeDef) return { status: 0, data: {}, ok: false, error: "Permintaan tidak bisa diproses. Coba lagi nanti.", retryAfter: 0, mode: c.mode, route: "" };
  const [method, route] = routeDef;
  let body = null;
  if (action === "generate") body = { total: payload.total, provider: payload.provider };
  else if (action === "send") body = c.mode === "fikmotion" ? { email: payload.email } : { gmail: payload.email };
  else if (action === "verify") body = c.mode === "fikmotion"
    ? { email: payload.email, link: payload.link } : { gmail: payload.email, link: payload.link };
  else if (action === "checkEmail") body = { email: payload.email };
  const baseUrl = c.mode === "fikmotion" ? c.fikBaseUrl : cfg.serviceBaseUrl;
  const key = c.mode === "fikmotion" ? c.fikKey : c.serviceKey;
  const res = await upstreamCallUsing(fetchFn, key, baseUrl, method, route, body, timeoutMs);
  const data = res.data && typeof res.data === "object" ? { ...res.data } : {};
  // FIKMOTION API generate: accounts[] -> batch[] (bentuk handler lama).
  if (action === "generate" && c.mode === "fikmotion" && !Array.isArray(data.batch) && Array.isArray(data.accounts))
    data.batch = data.accounts;
  return { ...res, data, mode: c.mode, route };
}
// Status layanan terakhir yang diketahui untuk badge dashboard:
// normal secara bawaan, gangguan setelah request layanan gagal 5xx/
// jaringan, kembali normal setelah request berikutnya berhasil.
let serviceHealthState = "normal";
const setServiceHealth = (state) => { serviceHealthState = state === "gangguan" ? "gangguan" : "normal"; };
const _setServiceHealthForTest = setServiceHealth;
async function serviceRequest(action, payload, timeoutMs) {
  try {
    const res = await serviceRequestUsing(fetch, resolveServiceConfig(), action, payload, timeoutMs);
    if (res.ok) setServiceHealth("normal");
    else if (res.status >= 500) setServiceHealth("gangguan");
    return res;
  } catch (e) {
    setServiceHealth("gangguan");
    throw e;
  }
}
// Link inbox cadangan dari pola provider yang terkonfirmasi, bila batch
// Upstream tidak selalu mengirim inbox_link.
function inboxLinkFor(email, provider) {
  const [local, domainRaw] = String(email || "").split("@");
  if (!local || !domainRaw) return null;
  const domain = domainRaw.toLowerCase();
  const p = String(provider || "").toLowerCase().split("(")[0].trim()
    .replace(/\.(com|my\.id|email)$/, "");
  const ql = encodeURIComponent(local), qd = encodeURIComponent(domain), qe = encodeURIComponent(email);
  if (p === "akunlama" || domain === "akunlama.com") return `https://akunlama.com/inbox/${ql}`;
  if (p === "generator") return `https://generator.email/${qd}/${ql}`;
  if (p === "emailnator") return `https://emailnator.com/inbox#${qe}`;
  if (p === "inboxkitten" || domain === "inboxkitten.com") return `https://inboxkitten.com/inbox/${ql}/list`;
  if (p === "tmailcloud" || domain === "tmailcloud.my.id") return `https://tmailcloud.my.id/${qe}`;
  if (p === "emailqu") return `https://emailqu.com/${qe}`;
  return null;
}
// Sukses generate ditentukan successCount + item batch, bukan HTTP 200 saja.
function parseBulk(status, data, provider) {
  const batch = Array.isArray(data?.batch) ? data.batch : [];
  const accounts = batch.filter((b) => b && b.email).map((b) => ({
    email: String(b.email), provider: b.provider || provider,
    inbox_link: b.inbox_link || b.inboxLink || b.inbox_url || inboxLinkFor(b.email, b.provider || provider),
    premium: typeof b.premium === "boolean" ? b.premium : true,
    ...(b.password && !/^\*+$/.test(String(b.password)) ? { password: String(b.password) } : {}),
  }));
  const successCount = typeof data?.successCount === "number" ? data.successCount : accounts.length;
  const ok = status === 200 && data?.success !== false && successCount > 0 && accounts.length > 0;
  return { ok, accounts, successCount,
    error: ok ? "" : upstreamErrorMessage(status === 200 ? 502 : status, data) };
}
function limitText(data) {
  const quota = data?.quota;
  if (quota && typeof quota === "object") {
    if (quota.unlimited) return "Limit layanan: tanpa batas";
    if (quota.remainingToday != null)
      return `Limit layanan: sisa ${quota.remainingToday}/${quota.dailyQuota ?? "-"} hari ini`;
  }
  const limit = data?.limit ?? data?.data ?? {};
  if (limit.unlimited) return "Limit layanan: tanpa batas";
  const parts = [];
  if (limit.free_left != null) parts.push(`gratis sisa ${limit.free_left}/${limit.free_total ?? "-"}`);
  if (limit.paid_left != null) parts.push(`berbayar sisa ${limit.paid_left}/${limit.paid_total ?? "-"}`);
  if (limit.total != null && !parts.length) parts.push(`total ${limit.total}`);
  return `Limit layanan: ${parts.join(", ") || "tidak terbaca"}`;
}


// ---------- inbox langsung di bot ----------
// Logika parser sama dengan inbox web FIKMOTION: daftar + detail pesan
// diambil dari provider email hasil generate, ditampilkan di Telegram.
// Anti-SSRF: URL dibangun sendiri dari email tervalidasi + host allowlist
// tetap; redirect hanya diikuti bila tetap di host yang sama. Isi email
// disanitasi jadi teks polos, script tidak pernah dijalankan.
const INBOX_UA = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const SEG_RE = /^[A-Za-z0-9._%+-]+$/;
const escContent = (v) => String(v ?? "").replace(/dsmotion/gi, "layanan")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function inboxProviderOf(inboxLink, email) {
  let host = "";
  try { host = new URL(inboxLink || "").hostname.toLowerCase(); } catch {}
  const domain = (String(email || "").split("@")[1] || "").toLowerCase();
  if (host === "akunlama.com" || domain === "akunlama.com") return "akunlama";
  if (host === "inboxkitten.com" || domain === "inboxkitten.com") return "inboxkitten";
  if (host === "generator.email" || host.endsWith(".generator.email")) return "generator";
  if (host === "emailnator.com" || host === "www.emailnator.com") return "emailnator";
  if (host === "tmailcloud.my.id" || domain === "tmailcloud.my.id") return "tmailcloud";
  if (host === "emailqu.com" || host === "www.emailqu.com") return "emailqu";
  return null;
}
async function inboxFetchUsing(fetchFn, url, allowedHost, init = {}, jar, meta) {
  let current = url;
  for (let hop = 0; hop <= 3; hop++) {
    const u = new URL(current);
    if (u.protocol !== "https:" || u.hostname.toLowerCase() !== allowedHost) throw new Error("host tidak diizinkan");
    if (meta) meta.finalUrl = u.toString();
    const cookie = jar && jar.size ? [...jar].map(([k, v]) => `${k}=${v}`).join("; ") : "";
    const res = await fetchFn(u.toString(), {
      ...init, redirect: "manual",
      headers: { "User-Agent": INBOX_UA, Accept: "application/json,text/html;q=0.9,*/*;q=0.8",
        ...(cookie ? { Cookie: cookie } : {}), ...(init.headers || {}) },
      signal: AbortSignal.timeout(15000),
    });
    if (jar && res.headers) {
      const setCookies = typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : [typeof res.headers.get === "function" ? res.headers.get("set-cookie") || "" : ""].filter(Boolean);
      for (const c of setCookies) {
        const kv = String(c).split(";")[0]; const i = kv.indexOf("=");
        if (i > 0) jar.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
      }
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers && typeof res.headers.get === "function" ? res.headers.get("location") : null;
      if (!loc) return res;
      current = new URL(loc, u).toString(); continue;
    }
    return res;
  }
  throw new Error("redirect kebanyakan");
}
async function readCapped(res, max = 1500000) {
  if (typeof res.text === "function" && !res.arrayBuffer) return (await res.text()).slice(0, max);
  const buf = await res.arrayBuffer();
  return new TextDecoder().decode(buf.slice(0, max));
}
function decodeEntities(v) {
  return String(v)
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
function htmlToText(html) {
  const noScript = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const withBreaks = noScript
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, "\n")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
      (_, href, label) => `${label.replace(/<[^>]+>/g, "")} (${decodeEntities(href)})`);
  return decodeEntities(withBreaks.replace(/<[^>]+>/g, " "))
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n")
    .slice(0, 8000);
}
function extractLinks(html) {
  const out = [];
  const push = (raw) => {
    const link = decodeEntities(raw).replace(/[).,]+$/, "");
    if (!/^https?:\/\//i.test(link)) return;
    if (/\.(png|jpe?g|gif|css|js|ico|svg)(\?|$)/i.test(link)) return;
    if (!out.includes(link) && out.length < 10) out.push(link);
  };
  const re = /href=["'](https?:\/\/[^"']+)["']/gi; let m;
  while ((m = re.exec(String(html)))) push(m[1]);
  for (const raw of String(html).match(/https?:\/\/[^\s"'<>]+/gi) || []) push(raw);
  return out.sort((a, b) =>
    Number(/auth|magic|verify|confirm|login|sign/i.test(b)) - Number(/auth|magic|verify|confirm|login|sign/i.test(a)));
}
function extractCodes(text) {
  const out = [];
  const kw = /(?:kode|code|otp|verifikasi|verification|pin)[^\d]{0,40}?(\d{4,8})\b/gi; let m;
  while ((m = kw.exec(String(text))) && out.length < 5) if (!out.includes(m[1])) out.push(m[1]);
  if (!out.length) for (const c of String(text).match(/\b\d{6}\b/g) || [])
    if (!out.includes(c) && out.length < 5) out.push(c);
  return out;
}
const cleanText = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
function inboxTimeOf(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") {
    const d = new Date(v < 1e12 ? v * 1000 : v);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? cleanText(v, 60) : d.toISOString();
}
function parseKittenList(data) {
  if (!Array.isArray(data)) return [];
  return data.slice(0, 30).map((it) => {
    const h = it?.message?.headers || {};
    return { id: `${it?.storage?.region || "us"}:${it?.storage?.key || ""}`,
      from: cleanText(h.from || it?.from || "Tidak diketahui"),
      subject: cleanText(h.subject || it?.subject || "(tanpa subjek)"),
      time: inboxTimeOf(it?.timestamp ?? it?.date), preview: cleanText(it?.preview || "", 160) };
  }).filter((m) => m.id !== ":");
}
function senderOf(it) {
  const name = cleanText(it?.sender_name || it?.senderName || it?.fromName || "");
  const addr = cleanText(it?.from || it?.sender || it?.fromAddress || it?.headers?.from || "");
  if (name && addr && !addr.includes(name)) {
    const local = addr.split("@")[0] || "";
    if (/bounces\./i.test(addr) || local.length > 32) return name;
    return cleanText(`${name} <${addr}>`);
  }
  return name || addr;
}
function parseJsonList(data) {
  const arr = Array.isArray(data) ? data : data?.messages || data?.emails || data?.data || data?.inbox || [];
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, 30).map((it, i) => ({
    id: String(it?.id ?? it?.messageId ?? it?.messageID ?? it?._id ?? i),
    from: senderOf(it) || "Tidak diketahui",
    subject: cleanText(it?.subject || it?.title || it?.headers?.subject || "(tanpa subjek)"),
    time: inboxTimeOf(it?.date ?? it?.timestamp ?? it?.createdAt ?? it?.created_at ?? it?.time ?? it?.receivedAt ?? it?.received_at),
    preview: cleanText(it?.preview || it?.snippet || it?.body_text || it?.text || it?.body || "", 160) }));
}
function parseJsonDetail(data, id) {
  const it = data?.message || data?.email || data?.data || data || {};
  const html = String(it?.html || it?.body_html || it?.bodyHtml || it?.contentHtml || "");
  const rawText = String(it?.body_text || it?.text || it?.body || it?.content || it?.preview || "");
  const text = html ? htmlToText(html) : htmlToText(rawText.replace(/\n/g, "<br>"));
  return { id, from: senderOf(it), subject: cleanText(it?.subject || it?.headers?.subject || ""),
    time: inboxTimeOf(it?.date ?? it?.timestamp ?? it?.createdAt ?? it?.created_at ?? it?.receivedAt ?? it?.received_at),
    text, codes: extractCodes(text), links: extractLinks(html || rawText) };
}
const escRe = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function parseGeneratorList(html, domain, user) {
  const out = [];
  const rowRe = /list-group-item(?![\w-])[^"']*["'][^>]*>([\s\S]*?)(?=list-group-item(?![\w-])|id=["']markodile["']|$)/g;
  const idRe = new RegExp(`${escRe(domain)}/${escRe(user)}/([A-Za-z0-9._%+-]+)`, "g");
  let m;
  while ((m = rowRe.exec(html)) && out.length < 30) {
    const chunk = m[0];
    const grab = (cls) => {
      const mm = chunk.match(new RegExp(`${cls}[^>]*>([\\s\\S]*?)</div>`));
      return mm ? cleanText(decodeEntities(mm[1].replace(/<[^>]+>/g, " "))) : "";
    };
    const from = grab("from_div"), subject = grab("subj_div"), time = grab("time_div");
    if (!from && !subject) continue;
    if (/^from$/i.test(from) && /^subject$/i.test(subject)) continue;
    const beforeIds = [...html.slice(Math.max(0, m.index - 500), m.index).matchAll(idRe)];
    const chunkId = chunk.match(new RegExp(`${escRe(domain)}/${escRe(user)}/([A-Za-z0-9._%+-]+)`));
    out.push({ id: beforeIds.length ? beforeIds[beforeIds.length - 1][1] : chunkId ? chunkId[1] : `row-${out.length}`,
      from: from || "Tidak diketahui", subject: subject || "(tanpa subjek)", time: inboxTimeOf(time), preview: "" });
  }
  if (!out.length) {
    const headAt = html.indexOf("mail-summary-head");
    const mid = html.match(/data-mid="([A-Za-z0-9._%+-]+)"/);
    if (headAt >= 0 && mid) {
      const head = html.slice(headAt, headAt + 3000);
      const grab = (cls) => {
        const mm = head.match(new RegExp(`${cls}[^>]*>([\\s\\S]*?)</div>`));
        return mm ? cleanText(decodeEntities(mm[1].replace(/<[^>]+>/g, " "))) : "";
      };
      const from = grab("from_div"), subject = grab("subj_div"), time = grab("time_div");
      if (from || subject) out.push({ id: mid[1], from: from || "Tidak diketahui",
        subject: subject || "(tanpa subjek)", time: inboxTimeOf(time), preview: "" });
    }
  }
  return out;
}
function parseGeneratorDetail(html, id) {
  const headAt = html.indexOf("mail-summary-head");
  const head = headAt >= 0 ? html.slice(headAt, headAt + 3000) : "";
  const grab = (cls) => {
    const mm = head.match(new RegExp(`${cls}[^>]*>([\\s\\S]*?)</div>`));
    return mm ? cleanText(decodeEntities(mm[1].replace(/<[^>]+>/g, " "))) : "";
  };
  const bodyAt = html.indexOf("mess_bodiyy");
  if (bodyAt < 0) throw new Error("isi pesan tidak ditemukan");
  let bodyHtml = html.slice(bodyAt);
  const cut = bodyHtml.search(/<div[^>]+onclick="loadInboxClientSide\(|id=["']markodile["']/);
  if (cut > 0) bodyHtml = bodyHtml.slice(0, cut);
  const text = htmlToText(bodyHtml);
  return { id, from: grab("from_div"), subject: grab("subj_div"), time: inboxTimeOf(grab("time_div")),
    text, codes: extractCodes(text), links: extractLinks(bodyHtml) };
}
function generatorParts(inboxLink, email) {
  try {
    const u = new URL(inboxLink);
    if (u.hostname.toLowerCase() === "generator.email") {
      const seg = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      if (seg.length >= 2 && SEG_RE.test(seg[0]) && SEG_RE.test(seg[1]) && seg[0].includes("."))
        return { domain: seg[0].toLowerCase(), user: seg[1] };
    }
  } catch {}
  const [user, domain] = String(email).split("@");
  if (user && domain && SEG_RE.test(user) && SEG_RE.test(domain)) return { domain: domain.toLowerCase(), user };
  return null;
}
async function fetchInboxListUsing(fetchFn, email, inboxLink) {
  const provider = inboxProviderOf(inboxLink, email);
  if (!EMAIL_RE.test(email) || !provider)
    return { ok: false, provider: provider || "tidak dikenal", reason: "Inbox email ini belum bisa dibuka langsung dari bot." };
  try {
    if (provider === "akunlama" || provider === "inboxkitten") {
      const local = email.split("@")[0];
      const url = provider === "akunlama"
        ? `https://akunlama.com/api/list?recipient=${encodeURIComponent(email)}`
        : `https://inboxkitten.com/api/v1/mail/list?recipient=${encodeURIComponent(local)}`;
      const res = await inboxFetchUsing(fetchFn, url, provider === "akunlama" ? "akunlama.com" : "inboxkitten.com");
      if (!res.ok) return { ok: false, provider, reason: `Inbox membalas ${res.status}. Coba refresh lagi.` };
      return { ok: true, provider, messages: parseKittenList(JSON.parse(await readCapped(res))) };
    }
    if (provider === "generator") {
      const parts = generatorParts(inboxLink, email);
      if (!parts) return { ok: false, provider, reason: "Link inbox tidak dikenali." };
      const jar = new Map();
      const res = await inboxFetchUsing(fetchFn,
        `https://generator.email/${encodeURIComponent(parts.domain)}/${encodeURIComponent(parts.user)}`,
        "generator.email", {}, jar);
      if (!res.ok) return { ok: false, provider, reason: `Inbox membalas ${res.status}. Coba refresh lagi.` };
      const html = await readCapped(res);
      if (/captcha|security check|are you human/i.test(html) && !html.includes("email-table"))
        return { ok: false, provider, reason: "Inbox minta cek keamanan. Buka lewat browser sebagai cadangan." };
      return { ok: true, provider, messages: parseGeneratorList(html, parts.domain, parts.user) };
    }
    let res;
    if (provider === "tmailcloud") {
      res = await inboxFetchUsing(fetchFn, `https://tmailcloud.my.id/api/email/inbox/${encodeURIComponent(email)}`, "tmailcloud.my.id");
    } else if (provider === "emailqu") {
      res = await inboxFetchUsing(fetchFn, `https://emailqu.com/api/public/emails/${encodeURIComponent(email)}`, "emailqu.com");
    } else {
      res = await inboxFetchUsing(fetchFn, "https://emailnator.com/api/message-list", "emailnator.com", {
        method: "POST", headers: { "Content-Type": "application/json", Referer: "https://emailnator.com/inbox" },
        body: JSON.stringify({ email, limit: 20 }) });
    }
    const body = await readCapped(res);
    let data = null;
    try { data = JSON.parse(body); } catch {}
    if (!res.ok || !data || data.status === "error" || data.success === false)
      return { ok: false, provider, reason: "Inbox belum bisa dibaca dari bot. Coba refresh, atau buka lewat browser." };
    return { ok: true, provider, messages: parseJsonList(data) };
  } catch (e) {
    return { ok: false, provider, reason: e?.name === "TimeoutError"
      ? "Inbox timeout. Coba refresh lagi." : "Gagal menghubungi inbox. Coba refresh lagi." };
  }
}
async function fetchInboxDetailUsing(fetchFn, email, inboxLink, id) {
  const provider = inboxProviderOf(inboxLink, email);
  if (!EMAIL_RE.test(email) || !provider) throw new Error("Inbox belum didukung dibuka dari bot.");
  if (provider === "akunlama" || provider === "inboxkitten") {
    const [region, key] = String(id).split(":");
    if (!/^[A-Za-z0-9-]{1,40}$/.test(region || "") || !/^[A-Za-z0-9_-]{1,200}$/.test(key || ""))
      throw new Error("Pesan tidak valid.");
    const base = provider === "akunlama" ? "https://akunlama.com/api" : "https://inboxkitten.com/api/v1/mail";
    const res = await inboxFetchUsing(fetchFn,
      `${base}/getHtml?region=${encodeURIComponent(region)}&key=${encodeURIComponent(key)}`,
      provider === "akunlama" ? "akunlama.com" : "inboxkitten.com");
    if (!res.ok) throw new Error(`Inbox membalas ${res.status}.`);
    const html = await readCapped(res);
    const text = htmlToText(html);
    return { id, from: "", subject: "", time: null, text, codes: extractCodes(text), links: extractLinks(html) };
  }
  if (provider === "generator") {
    const parts = generatorParts(inboxLink, email);
    if (!parts || !SEG_RE.test(id)) throw new Error("Pesan tidak valid.");
    const jar = new Map(); const meta = {};
    const first = await inboxFetchUsing(fetchFn,
      `https://generator.email/${encodeURIComponent(parts.domain)}/${encodeURIComponent(parts.user)}`,
      "generator.email", {}, jar, meta);
    if (!first.ok) throw new Error(`Inbox membalas ${first.status}.`);
    await readCapped(first);
    let inboxPath = "/inbox8/";
    try { const pp = new URL(meta.finalUrl || "").pathname; if (/^\/inbox\d+\/$/.test(pp)) inboxPath = pp; } catch {}
    jar.set("inbox_ctx", encodeURIComponent(`${parts.domain}/${parts.user}/${id}`));
    const res = await inboxFetchUsing(fetchFn, `https://generator.email${inboxPath}`, "generator.email", {}, jar);
    if (!res.ok) throw new Error(`Inbox membalas ${res.status}.`);
    return parseGeneratorDetail(await readCapped(res), id);
  }
  if (provider === "emailnator") {
    if (!/^[A-Za-z0-9._%+-]+$/.test(id)) throw new Error("Pesan tidak valid.");
    const res = await inboxFetchUsing(fetchFn, `https://emailnator.com/api/message/${encodeURIComponent(id)}`,
      "emailnator.com", { headers: { Referer: "https://emailnator.com/inbox" } });
    if (!res.ok) throw new Error(`Inbox membalas ${res.status}.`);
    return parseJsonDetail(JSON.parse(await readCapped(res)), id);
  }
  const res = provider === "tmailcloud"
    ? await inboxFetchUsing(fetchFn, `https://tmailcloud.my.id/api/email/inbox/${encodeURIComponent(email)}`, "tmailcloud.my.id")
    : await inboxFetchUsing(fetchFn, `https://emailqu.com/api/public/emails/${encodeURIComponent(email)}`, "emailqu.com");
  if (!res.ok) throw new Error(`Inbox membalas ${res.status}.`);
  const data = JSON.parse(await readCapped(res));
  const arr = Array.isArray(data) ? data : data?.messages || data?.emails || data?.data || [];
  const it = (Array.isArray(arr) ? arr : []).find((x, i) => String(x?.id ?? x?.messageId ?? x?._id ?? i) === String(id));
  if (!it) throw new Error("Pesan tidak ditemukan lagi. Refresh inbox.");
  return parseJsonDetail(it, id);
}
const fetchInboxList = (email, inboxLink) => fetchInboxListUsing(fetch, email, inboxLink);
const fetchInboxDetail = (email, inboxLink, id) => fetchInboxDetailUsing(fetch, email, inboxLink, id);

// State inbox per pengguna (di memori): pesan yang sedang dibuka +
// hasil generate terakhir supaya tombol Kembali bisa memulihkannya.
const inboxState = new Map(); // userId -> {entry, source, messages}
const lastResult = new Map(); // userId -> {rich, text, rows}
function inboxActionRows(entry, source) {
  const rows = [[btn("Refresh Inbox", "inbr")]];
  if (entry.inbox) rows[0].push(urlBtn("Buka di Provider", entry.inbox));
  const copyRow = [copyBtn("Salin Email", entry.email)];
  if (entry.inbox) copyRow.push(copyBtn("Salin Link Inbox", entry.inbox));
  rows.push(copyRow);
  rows.push([source === "g" ? btn("Kembali ke Hasil", "genresult") : btn("Kembali ke Riwayat", "history"),
    btn("Menu Utama", "menu")]);
  return rows;
}
const inboxTimeLabel = (t) => {
  if (!t) return "-";
  const d = new Date(t);
  return isNaN(d.getTime()) ? cleanText(t, 40) : nowWIB(d.getTime()).slice(0, 16);
};
async function showInbox(chatId, msgId, u, entry, source) {
  inboxState.set(u.id, { entry, source, messages: [] });
  await editRich(chatId, msgId,
    richDoc(richTitle("Inbox Premium"), richQuote(entry.email), richP("Memuat pesan terbaru...")),
    `<b>Inbox Premium</b>\n${esc(entry.email)}\nMemuat pesan terbaru...`);
  const res = await fetchInboxList(entry.email, entry.inbox || "");
  const rows = inboxActionRows(entry, source);
  if (!res.ok) {
    return editRich(chatId, msgId,
      richDoc(richTitle("Inbox Premium"), richQuote(entry.email), richP(res.reason),
        richP("Kamu tetap bisa membuka inbox lewat browser dengan tombol di bawah."), richFooter(nowWIB(Date.now()))),
      `<b>Inbox Premium</b>\n${esc(entry.email)}\n\n${esc(res.reason)}\nKamu tetap bisa membuka inbox lewat browser dengan tombol di bawah.`, rows);
  }
  const messages = res.messages.slice(0, 10);
  inboxState.set(u.id, { entry, source, messages });
  if (!messages.length) {
    return editRich(chatId, msgId,
      richDoc(richTitle("Inbox Premium"), richQuote(entry.email),
        richP("Inbox masih kosong. Kode atau link biasanya masuk dalam 1 sampai 2 menit, tekan Refresh Inbox."),
        richFooter(nowWIB(Date.now()))),
      `<b>Inbox Premium</b>\n${esc(entry.email)}\n\nInbox masih kosong. Tekan Refresh Inbox sebentar lagi.`, rows);
  }
  const msgRows = [];
  for (let i = 0; i < messages.length; i += 2)
    msgRows.push(messages.slice(i, i + 2).map((m, j) => btn(`Baca Pesan ${i + j + 1}`, `inbd:${i + j}`)));
  const allRows = [...msgRows, ...rows];
  const text = `<b>Inbox Premium</b>\n${esc(entry.email)}\n` + messages.map((m, i) =>
    `\n<b>${i + 1}. ${escContent(m.subject)}</b>\nDari: ${escContent(m.from)} | ${esc(inboxTimeLabel(m.time))}`).join("\n");
  return editRich(chatId, msgId,
    richDoc(richTitle("Inbox Premium"), richQuote(entry.email),
      richTable(["No", "Pengirim", "Subjek", "Waktu"],
        messages.map((m, i) => [String(i + 1), m.from, m.subject, inboxTimeLabel(m.time)]), "Pesan terbaru"),
      richP("Tekan Baca Pesan untuk membuka isi, kode, dan link aktivasi."),
      richFooter(nowWIB(Date.now()))),
    text, allRows);
}
async function showInboxDetail(chatId, msgId, u, idx) {
  const st = inboxState.get(u.id);
  if (!st || !st.messages[idx])
    return edit(chatId, msgId, `<b>Inbox Premium</b>\nSesi inbox berakhir. Buka lagi dari riwayat.`,
      [[btn("Riwayat Saya", "history")], backRow()]);
  const meta = st.messages[idx];
  await editRich(chatId, msgId,
    richDoc(richTitle("Membuka Pesan"), richQuote(meta.subject), richP("Memuat isi pesan...")),
    `<b>Membuka Pesan</b>\n${escContent(meta.subject)}\nMemuat isi pesan...`);
  let d;
  try { d = await fetchInboxDetail(st.entry.email, st.entry.inbox || "", meta.id); }
  catch (e) {
    return editRich(chatId, msgId,
      richDoc(richTitle("Pesan Belum Terbuka"), richQuote(meta.subject),
        richP("Isi pesan belum bisa dibaca dari bot. Refresh inbox, atau buka lewat browser."), richFooter(nowWIB(Date.now()))),
      `<b>Pesan Belum Terbuka</b>\n${escContent(meta.subject)}\n\nIsi pesan belum bisa dibaca dari bot. Refresh inbox, atau buka lewat browser.`,
      inboxActionRows(st.entry, st.source));
  }
  const subject = d.subject || meta.subject;
  const from = d.from || meta.from;
  const body = (d.text || "").slice(0, 2500) || "(isi pesan kosong)";
  const rows = [];
  for (const code of d.codes.slice(0, 3)) rows.push([copyBtn(`Salin Kode ${code}`, code)]);
  if (d.links.length) {
    rows.push([urlBtn("Buka Link Aktivasi", d.links[0]), copyBtn("Salin Link Aktivasi", d.links[0])]);
    for (const link of d.links.slice(1, 3)) rows.push([copyBtn("Salin Link Lainnya", link)]);
  }
  rows.push([btn("Kembali ke Inbox", "inbr"), btn("Refresh Inbox", "inbr")]);
  if (st.entry.inbox) rows.push([urlBtn("Buka di Provider", st.entry.inbox), copyBtn("Salin Link Inbox", st.entry.inbox)]);
  rows.push([st.source === "g" ? btn("Kembali ke Hasil", "genresult") : btn("Kembali ke Riwayat", "history"),
    btn("Menu Utama", "menu")]);
  const rich = richDoc(richTitle(cleanText(subject, 80) || "Detail Pesan"),
    richKv([["Dari", from], ["Waktu", inboxTimeLabel(d.time || meta.time)], ["Email", st.entry.email]]),
    d.codes.length ? richTable(["Kode"], d.codes.slice(0, 3).map((c) => [c]), "Kode terdeteksi") : "",
    richSub("Isi Pesan"),
    `<p>${escContent(body).replace(/\n/g, "<br>")}</p>`,
    d.links.length ? richDetails("Link di pesan ini",
      richList(d.links.slice(0, 3).map((l) => { try { return new URL(l).hostname; } catch { return "link"; } }))) : "",
    richFooter(nowWIB(Date.now())));
  const text = `<b>${escContent(subject)}</b>\nDari: ${escContent(from)} | ${esc(inboxTimeLabel(d.time || meta.time))}` +
    (d.codes.length ? `\nKode: <code>${escContent(d.codes.join(", "))}</code>` : "") +
    `\n\n${escContent(body.slice(0, 1500))}`;
  return editRich(chatId, msgId, rich, text, rows);
}


// ---------- satpam join (force join) ----------
// User wajib join channel/group yang ditentukan sebelum pakai bot.
// Daftar gabungan: default config.js FORCE_JOIN (tidak bisa dihapus dari
// menu admin) + tambahan admin dari menu admin (data.json). Bot harus
// admin di channel/group itu supaya bisa cek member. Bila cek gagal
// (bot bukan admin/chat tidak ketemu), item itu dilewati dengan catatan
// supaya user tidak terkunci selamanya. Admin bypass satpam.
const forceJoinList = () => {
  const out = [];
  for (const item of normalizeForceJoin(cfg.forceJoin)) out.push({ ...item, source: "config" });
  for (const item of normalizeForceJoin(db.settings.forceJoin))
    if (!out.some((x) => String(x.id) === String(item.id))) out.push({ ...item, source: "admin" });
  return out;
};
// Hasil lolos TIDAK di-cache: user yang out channel/grup harus langsung
// tertahan lagi pada /start atau klik button berikutnya. Setiap
// gerbang cek getChatMember real-time. Anti-spam cek cukup dengan
// menggabungkan cek yang sedang berjalan untuk user yang sama
// (in-flight dedupe), hasil akhirnya tidak disimpan.
const fjInFlight = new Map(); // userId -> Promise cek yang sedang berjalan
async function checkForceJoin(u) {
  const list = forceJoinList();
  if (!list.length || isAdmin(u.id)) return { ok: true, list, missing: [], errors: [] };
  const running = fjInFlight.get(u.id);
  if (running) return running;
  const task = (async () => {
    const checks = await Promise.all(list.map(async (item) => {
      try {
        const m = await tg("getChatMember", { chat_id: item.id, user_id: u.id });
        const status = String(m?.status || "");
        const joined = ["creator", "administrator", "member"].includes(status) ||
          (status === "restricted" && m?.is_member);
        return { item, joined };
      } catch (e) {
        // Bot bukan admin / chat tidak bisa dicek: jangan kunci user.
        console.error(`[satpam-join] gagal cek ${item.title} (${item.id}):`, e.message);
        return { item, joined: true, error: String(e?.message || e) };
      }
    }));
    const missing = checks.filter((c) => !c.joined).map((c) => c.item);
    const errors = checks.filter((c) => c.error).map((c) => ({ item: c.item, error: c.error }));
    return { ok: missing.length === 0, list, missing, errors };
  })();
  fjInFlight.set(u.id, task);
  try { return await task; } finally { fjInFlight.delete(u.id); }
}
function forceJoinRows(result) {
  const rows = result.missing.map((item) => [urlBtn(`Join ${item.title}`, item.url, "success")]);
  rows.push([btn("Sudah Join / Cek Lagi", "fj:check", "success")]);
  return rows;
}
async function showForceJoin(chatId, msgId, u, result) {
  u.fjBlocked = true; save();
  const rowsTable = result.list.map((item) => [item.title,
    result.missing.some((x) => String(x.id) === String(item.id)) ? "Belum join" : "Sudah join"]);
  const note = result.errors.length
    ? "Sebagian channel/group tidak bisa dicek bot (bot mungkin belum jadi admin di sana). Bila kamu sudah join semua tapi tetap tertahan, hubungi admin."
    : "Join semua channel/group di bawah, lalu tekan Sudah Join / Cek Lagi.";
  const rich = richDoc(richTitle("Satpam Join"),
    richQuote("Sebelum memakai FIKMOTION, kamu wajib join channel/group berikut dulu."),
    richTable(["Channel / Group", "Status"], rowsTable, "Wajib join"),
    richP(note), richFooter(nowWIB(Date.now())));
  const text = `<b>Satpam Join</b>\nSebelum memakai FIKMOTION, kamu wajib join channel/group berikut dulu.\n` +
    result.list.map((item) => `- ${esc(item.title)}: <b>${result.missing.some((x) => String(x.id) === String(item.id)) ? "Belum join" : "Sudah join"}</b>`).join("\n") +
    `\n\n${esc(note)}`;
  return msgId ? editRich(chatId, msgId, rich, text, forceJoinRows(result))
    : sendRich(chatId, rich, text, forceJoinRows(result));
}
// Gerbang satpam: true = boleh lanjut, false = tertahan (layar satpam
// sudah ditampilkan). User yang tadinya tertahan lalu lolos hanya
// dinotifikasi ke admin sebagai pengguna bergabung, TIDAK masuk log
// channel.
async function gateForceJoin(chatId, msgId, u) {
  const result = await checkForceJoin(u);
  if (!result.ok) { await showForceJoin(chatId, msgId, u, result); return false; }
  if (u.fjBlocked) {
    u.fjBlocked = false; save();
    notifyAdminsBg(userEventLog("Pengguna Bergabung", u, [["Status", "Lolos satpam join"]]),
      `<b>Pengguna bergabung</b>\n${esc(u.name)} lolos satpam join.\nID: <code>${u.id}</code>`);
  }
  return true;
}

// ---------- referral ----------
// Link: https://t.me/<bot>?start=ref_<id>. User baru yang pertama kali
// start lewat referral memberi pengundang 1 poin (sekali per user baru,
// tidak bisa diri sendiri, user lama tidak dihitung). Poin ditukar bonus
// limit hari ini sesuai paket.
const REF_PACKAGES = [
  { limit: 1, points: 5 }, { limit: 3, points: 10 },
  { limit: 5, points: 12 }, { limit: 10, points: 15 },
];
const referralLink = (u) => botUsername ? `https://t.me/${botUsername}?start=ref_${u.id}` : "";
function processReferral(newUser, payload) {
  const m = /^ref_(\d+)$/.exec(String(payload || "").trim());
  if (!m) return false;
  const inviterId = Number(m[1]);
  if (!inviterId || inviterId === Number(newUser.id) || newUser.referredBy) return false;
  const inviter = db.users[String(inviterId)];
  if (!inviter) return false;
  newUser.referredBy = inviterId;
  inviter.refPoints = (inviter.refPoints || 0) + 1;
  inviter.refCount = (inviter.refCount || 0) + 1;
  save();
  logAct(inviter, "referral", `mengundang ${newUser.id}`, true);
  logChannelBg(userEventLog("Referral Baru", inviter,
    [["Diundang", newUser.name], ["Poin sekarang", String(inviter.refPoints)]]));
  sendRich(inviter.id,
    richDoc(richTitle("Referral Baru"), richQuote(`${newUser.name} bergabung lewat link referral kamu. Kamu dapat 1 poin.`),
      richKv([["Jumlah diundang", String(inviter.refCount)], ["Poin sekarang", String(inviter.refPoints)]])),
    `<b>Referral Baru</b>\n${esc(newUser.name)} bergabung lewat link referral kamu. Kamu dapat <b>1 poin</b>.\nPoin sekarang: <b>${inviter.refPoints}</b>`,
    [[btn("Menu Referral", "referral", "success")], backRow()]).catch(() => {});
  return true;
}
async function showReferral(chatId, msgId, u) {
  if (!botUsername) await ensureBotUsername();
  const link = referralLink(u);
  const rows = [];
  if (link) rows.push([copyBtn("Salin Link Referral", link),
    urlBtn("Bagikan Link", `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Generate Alight Motion Premium gratis di FIKMOTION")}`)]);
  for (let i = 0; i < REF_PACKAGES.length; i += 2)
    rows.push(REF_PACKAGES.slice(i, i + 2).map((pkg, j) =>
      btn(`Tukar ${pkg.limit} Limit (${pkg.points} Poin)`, `ref:buy:${i + j}`, "success")));
  rows.push(backRow("features"));
  const rich = richDoc(richTitle("Referral FIKMOTION"),
    richQuote("Undang teman bergabung lewat link kamu. Setiap pengguna baru yang bergabung memberi kamu 1 poin."),
    richKv([["Jumlah diundang", String(u.refCount || 0)], ["Poin kamu", String(u.refPoints || 0)],
      ["Bonus limit hari ini", String((!u.refBonusDate || u.refBonusDate === todayWIB()) ? (u.refBonus || 0) : 0)]]),
    link ? `<p>Link referral kamu: <code>${esc(link)}</code></p>` : richP("Link referral belum tersedia, coba lagi sebentar."),
    richTable(["Paket", "Harga poin"], REF_PACKAGES.map((pkg) => [`${pkg.limit} limit`, `${pkg.points} poin`]), "Tukar poin jadi limit"),
    richP("Bonus limit dari tukar poin berlaku hari ini dan reset 00.00 WIB."),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Referral FIKMOTION</b>\nUndang teman bergabung lewat link kamu. Setiap pengguna baru memberi kamu 1 poin.\n` +
    `Jumlah diundang: <b>${u.refCount || 0}</b>\nPoin kamu: <b>${u.refPoints || 0}</b>\n` +
    (link ? `Link referral: <code>${esc(link)}</code>\n` : "") +
    `\nPaket tukar:\n` + REF_PACKAGES.map((pkg) => `- ${pkg.limit} limit = ${pkg.points} poin`).join("\n");
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function buyReferralPackage(chatId, msgId, u, idx) {
  const pkg = REF_PACKAGES[idx];
  if (!pkg) return showReferral(chatId, msgId, u);
  if ((u.refPoints || 0) < pkg.points) {
    const kurang = pkg.points - (u.refPoints || 0);
    return editRich(chatId, msgId,
      richDoc(richTitle("Poin Kurang"), richQuote(`Paket ${pkg.limit} limit butuh ${pkg.points} poin. Poin kamu ${u.refPoints || 0}, kurang ${kurang} poin lagi.`),
        richKv([["Poin kamu", String(u.refPoints || 0)], ["Harga paket", `${pkg.points} poin`], ["Kurang", `${kurang} poin`]])),
      `<b>Poin Kurang</b>\nPaket ${pkg.limit} limit butuh ${pkg.points} poin. Poin kamu <b>${u.refPoints || 0}</b>, kurang <b>${kurang}</b> poin lagi. Undang teman lagi lewat menu Referral.`,
      [[btn("Menu Referral", "referral", "success")], backRow("features")]);
  }
  u.refPoints -= pkg.points;
  const bonusToday = (!u.refBonusDate || u.refBonusDate === todayWIB()) ? (u.refBonus || 0) : 0;
  u.refBonus = bonusToday + pkg.limit;
  u.refBonusDate = todayWIB();
  save();
  logAct(u, "referral:tukar", `${pkg.points} poin menjadi ${pkg.limit} limit`, true);
  logChannelBg(userEventLog("Tukar Poin Referral", u,
    [["Paket", `${pkg.limit} limit`], ["Poin dipakai", String(pkg.points)], ["Poin tersisa", String(u.refPoints)]]));
  const q = quotaOf(u);
  return editRich(chatId, msgId,
    richDoc(richTitle("Tukar Poin Berhasil"),
      richQuote(`Bonus ${pkg.limit} limit hari ini sudah ditambahkan.`),
      richKv([["Paket", `${pkg.limit} limit`], ["Poin dipakai", String(pkg.points)],
        ["Poin tersisa", String(u.refPoints)], ["Bonus limit hari ini", String(u.refBonus)],
        ["Sisa limit hari ini", q.unlimited ? "Tanpa batas" : String(q.remaining)]]),
      richFooter(nowWIB(Date.now()))),
    `<b>Tukar Poin Berhasil</b>\nBonus <b>${pkg.limit} limit</b> hari ini ditambahkan.\nPoin tersisa: <b>${u.refPoints}</b>\nSisa limit hari ini: <b>${q.unlimited ? "Tanpa batas" : q.remaining}</b>`,
    [[btn("Generate Sekarang", "gen", "success")], [btn("Menu Referral", "referral")], backRow()]);
}


// ---------- kode redeem, klaim harian, leaderboard ----------
const normalizeRedeemCode = (v) => String(v || "").trim().toUpperCase().replace(/\s+/g, "");
const redeemRewardLabel = (c) => c.rewardType === "points" ? `${c.amount} poin` : `${c.amount} bonus limit hari ini`;
function parseRedeemCreate(text) {
  const parts = String(text || "").split("|").map((x) => x.trim());
  if (parts.length < 4) return null;
  const code = normalizeRedeemCode(parts[0]);
  const typeRaw = parts[1].toLowerCase();
  const rewardType = /poin|point/.test(typeRaw) ? "points" : /limit/.test(typeRaw) ? "limit" : "";
  const amount = parseInt(parts[2]) || 0;
  const quota = parseInt(parts[3]) || 0;
  const days = parts[4] === undefined || parts[4] === "" ? 0 : parseInt(parts[4]) || 0;
  if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !rewardType || amount < 1 || amount > 100000 || quota < 1 || quota > 1000000 || days < 0 || days > 3650) return null;
  return { code, rewardType, amount, quota, used: 0, usedBy: [],
    expiresAt: days > 0 ? Date.now() + days * 86400e3 : 0, createdAt: Date.now() };
}
// Form Mini App v1.41: pilihan chip/kalender dikirim terstruktur,
// divalidasi sama ketatnya dengan format teks lama.
function parseRedeemStructured(p = {}) {
  const code = normalizeRedeemCode(p.code);
  const rewardType = p.rewardType === "points" || p.rewardType === "poin" ? "points"
    : p.rewardType === "limit" ? "limit" : "";
  const amount = Math.floor(Number(p.amount) || 0);
  const quota = Math.floor(Number(p.quota) || 0);
  let expiresAt = 0;
  if (p.noExpiry !== true && p.expiresAt) {
    expiresAt = Math.floor(Number(p.expiresAt) || 0);
    if (!expiresAt || expiresAt <= Date.now() || expiresAt > Date.now() + 3650 * 86400e3) return null;
  }
  if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !rewardType || amount < 1 || amount > 100000 ||
      quota < 1 || quota > 1000000) return null;
  return { code, rewardType, amount, quota, used: 0, usedBy: [],
    expiresAt, createdAt: Date.now() };
}
function redeemStatus(c) {
  if (c.expiresAt && Date.now() > c.expiresAt) return "Kedaluwarsa";
  if ((c.used || 0) >= c.quota) return "Kuota habis";
  return "Aktif";
}
async function showAdminRedeem(chatId, msgId) {
  const list = db.redeemCodes || [];
  const rows = [[btn("Buat Kode Redeem", "adm:redeem:add", "success")]];
  for (const c of list) rows.push([btn(`Hapus: ${c.code}`, `adm:redeem:del:${encodeURIComponent(c.code)}`)]);
  rows.push(backRow("adm"));
  const table = list.length ? richTable(["Kode", "Hadiah", "Terpakai", "Kedaluwarsa", "Status"],
    list.map((c) => [c.code, redeemRewardLabel(c), `${c.used || 0}/${c.quota}`,
      c.expiresAt ? nowWIB(c.expiresAt) : "Tanpa batas", redeemStatus(c)]), "Daftar kode redeem")
    : richP("Belum ada kode redeem. Buat dari tombol di bawah.");
  const rich = richDoc(richTitle("Kode Redeem"),
    richQuote("Kode baru otomatis di-broadcast rich message ke semua user terdaftar yang tidak diblokir, lengkap dengan button Copy Kode + Redeem manual. Sekali per user per kode."),
    table, richP("Format buat kode: KODE | poin atau limit | jumlah | kuota pakai | hari berlaku (opsional, 0 = tanpa batas)."),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Kode Redeem</b>\n` + (list.length
    ? list.map((c) => `- <code>${esc(c.code)}</code> | ${esc(redeemRewardLabel(c))} | ${c.used || 0}/${c.quota} | ${redeemStatus(c)}`).join("\n")
    : "Belum ada kode redeem.");
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function redeemCodeForUser(chatId, msgId, u, rawCode) {
  const code = normalizeRedeemCode(rawCode);
  const c = (db.redeemCodes || []).find((x) => x.code === code);
  const fail = (title, msg) => editRich(chatId, msgId,
    richDoc(richTitle(title), richQuote(msg), richKv([["Kode", code || "-"]]), richFooter(nowWIB(Date.now()))),
    `<b>${esc(title)}</b>\n${esc(msg)}`, [[btn("Tukar Kode Lain", "redeem", "success")], backRow("features")]);
  if (!c) return fail("Kode Tidak Ditemukan", "Kode redeem tidak ditemukan. Periksa lagi tulisannya.");
  c.usedBy = Array.isArray(c.usedBy) ? c.usedBy : [];
  if (c.usedBy.includes(u.id)) return fail("Kode Sudah Dipakai", "Kamu sudah menukar kode ini. Sekali per user per kode.");
  if (c.expiresAt && Date.now() > c.expiresAt) return fail("Kode Kedaluwarsa", "Kode redeem ini sudah kedaluwarsa.");
  if ((c.used || 0) >= c.quota) return fail("Kuota Kode Habis", "Kuota pemakaian kode ini sudah habis.");
  c.used = (c.used || 0) + 1; c.usedBy.push(u.id);
  if (c.rewardType === "points") u.refPoints = (u.refPoints || 0) + c.amount;
  else {
    const todayBonus = (!u.redeemBonusDate || u.redeemBonusDate === todayWIB()) ? (u.redeemBonus || 0) : 0;
    u.redeemBonus = todayBonus + c.amount; u.redeemBonusDate = todayWIB();
  }
  save();
  logAct(u, "redeem", `${c.code} ${redeemRewardLabel(c)}`, true);
  logChannelBg(userEventLog("Kode Redeem Ditukar", u, [["Kode", c.code], ["Hadiah", redeemRewardLabel(c)], ["Terpakai", `${c.used}/${c.quota}`]]));
  if (!isAdmin(u.id)) notifyAdminsBg(
    userEventLog("Kode Redeem Ditukar", u, [["Kode", c.code], ["Hadiah", redeemRewardLabel(c)], ["Terpakai", `${c.used}/${c.quota}`]]),
    `<b>Kode Redeem Ditukar</b>\n${esc(u.name)} menukar <code>${esc(c.code)}</code>: ${esc(redeemRewardLabel(c))}.`);
  const q = quotaOf(u);
  return editRich(chatId, msgId,
    richDoc(richTitle("Redeem Berhasil"), richQuote(`Hadiah ${redeemRewardLabel(c)} sudah ditambahkan.`),
      richKv([["Kode", c.code], ["Hadiah", redeemRewardLabel(c)], ["Poin kamu", String(u.refPoints || 0)],
        ["Sisa limit hari ini", q.unlimited ? "Tanpa batas" : String(q.remaining)]]), richFooter(nowWIB(Date.now()))),
    `<b>Redeem Berhasil</b>\nHadiah <b>${esc(redeemRewardLabel(c))}</b> ditambahkan.\nPoin kamu: <b>${u.refPoints || 0}</b>\nSisa limit hari ini: <b>${q.unlimited ? "Tanpa batas" : q.remaining}</b>`,
    [[btn("Generate Sekarang", "gen", "success")], [btn("Menu Referral", "referral")], backRow("features")]);
}
// ---------- broadcast kode redeem baru ----------
// Saat admin berhasil membuat kode, semua user terdaftar yang tidak
// diblokir menerima rich message berisi kode (tap-copy), hadiah, kuota,
// dan kedaluwarsa, plus button Copy Kode + Redeem manual yang membuka input redeem
// menukar kode itu untuk user tersebut dalam satu tap (pesan broadcast
// yang sama diedit jadi hasil redeem). Broadcast jalan di latar dengan
// batch terbatas supaya tidak memblokir admin maupun user lain; ringkasan
// terkirim/gagal dikirim ke admin pembuat setelah selesai.
const redeemExpiryLabel = (c) => c.expiresAt ? nowWIB(c.expiresAt) : "Tanpa batas";
function redeemBroadcastMessage(c) {
  const rich = richDoc(richTitle("Kode Redeem Baru"),
    richQuote(`Admin membagikan kode redeem baru. Salin kodenya, lalu tempel/ketik sendiri di menu Redeem untuk menukar hadiah ${redeemRewardLabel(c)}.`),
    `<p>Kode redeem: <code>${esc(c.code)}</code></p>`,
    richKv([["Kode", c.code], ["Hadiah", redeemRewardLabel(c)],
      ["Kuota pakai", `${c.quota} user`], ["Kedaluwarsa", redeemExpiryLabel(c)]]),
    richP("Tekan Copy Kode, lalu tekan Redeem dan tempel kodenya. Sekali per user per kode. Kuota terbatas, siapa cepat dia dapat."),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Kode Redeem Baru</b>\nAdmin membagikan kode redeem baru.\n` +
    `Kode: <code>${esc(c.code)}</code>\nHadiah: <b>${esc(redeemRewardLabel(c))}</b>\n` +
    `Kuota pakai: <b>${c.quota} user</b>\nKedaluwarsa: <b>${esc(redeemExpiryLabel(c))}</b>\n` +
    `Tekan Copy Kode, lalu Redeem dan tempel kodenya. Sekali per user per kode.`;
  const rows = [
    [copyBtn("Copy Kode", c.code), btn("Redeem", "redeem", "success")],
    [btn("Menu Utama", "menu")],
  ];
  return { rich, text, rows };
}
// ---------- progress broadcast live (v1.41) ----------
// Satu broadcast aktif dilacak di memori; snapshot Mini App (antrean
// 2 detik / direct) membawa angka ini jadi bar jalan di halaman
// Broadcast: terkirim berapa dari total, berhasil, gagal, menunggu.
let broadcastProgress = null;
function startBroadcastProgress(kind, label, total, adminId) {
  broadcastProgress = { id: Date.now().toString(36), kind, label: String(label || "Broadcast"),
    total: Math.max(0, total | 0), ok: 0, fail: 0, done: 0,
    status: total > 0 ? "running" : "done", adminId: adminId || 0,
    startedAt: Date.now(), updatedAt: Date.now(), finishedAt: total > 0 ? 0 : Date.now() };
  return broadcastProgress;
}
function updateBroadcastProgress(ok, fail, done) {
  if (!broadcastProgress) return;
  broadcastProgress.ok = ok; broadcastProgress.fail = fail;
  broadcastProgress.done = done === undefined ? ok + fail : done;
  broadcastProgress.updatedAt = Date.now();
}
function finishBroadcastProgress(ok, fail) {
  if (!broadcastProgress) return;
  updateBroadcastProgress(ok, fail, broadcastProgress.total);
  broadcastProgress.status = "done";
  broadcastProgress.finishedAt = Date.now();
  broadcastProgress.updatedAt = Date.now();
}
function broadcastProgressPublic() {
  if (!broadcastProgress) return null;
  const b = broadcastProgress;
  const done = Math.min(b.total, b.done || 0);
  return { id: b.id, kind: b.kind, label: b.label, total: b.total,
    ok: b.ok, fail: b.fail, done, pending: Math.max(0, b.total - done),
    percent: b.total ? Math.round(done / b.total * 100) : 100,
    status: b.status, startedAt: b.startedAt, updatedAt: b.updatedAt, finishedAt: b.finishedAt };
}
async function broadcastRedeemCode(c, adminUser, opts = {}) {
  const sendFn = opts.sendRichFn || sendRich;
  const targets = (opts.targets || Object.values(db.users)).filter((x) => x && !x.banned);
  const msg = redeemBroadcastMessage(c);
  let ok = 0, fail = 0;
  startBroadcastProgress("redeem", `Broadcast kode redeem ${c.code}`, targets.length, adminUser?.id);
  // Batch 20 paralel: cukup cepat, tidak membanjiri Telegram, dan
  // handler admin/user lain tetap jalan (concurrency per update utuh).
  for (let i = 0; i < targets.length; i += 20) {
    const batch = await Promise.allSettled(targets.slice(i, i + 20)
      .map((t) => sendFn(t.id, msg.rich, msg.text, msg.rows, { noBanner: true })));
    for (const r of batch) r.status === "fulfilled" ? ok++ : fail++;
    updateBroadcastProgress(ok, fail);
  }
  finishBroadcastProgress(ok, fail);
  if (adminUser) {
    logAct(adminUser, "admin:redeem-broadcast", `${c.code} ${ok} terkirim, ${fail} gagal dari ${targets.length} user`);
    try {
      await sendFn(adminUser.id,
        richDoc(richTitle("Broadcast Kode Redeem Selesai"),
          richQuote(`Broadcast kode ${c.code} selesai dikirim ke user terdaftar yang tidak diblokir.`),
          richKv([["Kode", c.code], ["Hadiah", redeemRewardLabel(c)],
            ["Target", `${targets.length} user`], ["Terkirim", String(ok)], ["Gagal", String(fail)]]),
          richFooter(nowWIB(Date.now()))),
        `<b>Broadcast Kode Redeem Selesai</b>\nKode: <code>${esc(c.code)}</code>\nTarget: <b>${targets.length} user</b>\nTerkirim: <b>${ok}</b>\nGagal: <b>${fail}</b>`,
        [[btn("Daftar Kode Redeem", "adm:redeem", "success")], backRow("adm")], { noBanner: true });
    } catch { /* ringkasan gagal kirim tidak boleh menggagalkan broadcast */ }
  }
  return { ok, fail, total: targets.length };
}
const broadcastRedeemBg = (c, adminUser) => {
  const promise = broadcastRedeemCode(c, adminUser);
  promise.catch(() => {});
  return promise;
};
const yesterdayWIB = () => new Date(Date.now() + 7 * 3600e3 - 86400e3).toISOString().slice(0, 10);
const dailyClaimAmount = (streak) => streak > 0 && streak % 7 === 0 ? 5 : 2;
async function showDailyClaim(chatId, msgId, u, justClaimed = 0) {
  const claimed = u.dailyClaimDate === todayWIB();
  const nextStreak = u.dailyClaimDate === yesterdayWIB() ? (u.dailyStreak || 0) + 1 : 1;
  const rows = [];
  if (!claimed) rows.push([btn("Klaim Bonus Hari Ini", "daily:claim", "success")]);
  rows.push([btn("Leaderboard", "lb:ref:0")], backRow("features"));
  const rich = richDoc(richTitle(justClaimed ? "Bonus Harian Diklaim" : "Klaim Bonus Harian"),
    richQuote(claimed ? "Bonus hari ini sudah kamu klaim. Balik lagi besok setelah 00.00 WIB biar streak lanjut."
      : "Klaim sekali sehari dapat bonus limit hari ini. Klaim tiap hari biar streak naik, hari ke-7 bonusnya lebih besar."),
    richKv([["Status hari ini", claimed ? "Sudah klaim" : "Belum klaim"],
      ["Streak kamu", `${u.dailyStreak || 0} hari`],
      ["Bonus klaim berikutnya", `${dailyClaimAmount(claimed ? (u.dailyStreak || 0) + 1 : nextStreak)} limit`],
      ...(justClaimed ? [["Bonus diterima", `${justClaimed} limit`]] : []),
      ["Bisa klaim lagi", claimed ? "Besok setelah 00.00 WIB" : "Sekarang"]]),
    richFooter(nowWIB(Date.now())));
  const text = `<b>${justClaimed ? "Bonus Harian Diklaim" : "Klaim Bonus Harian"}</b>\n` +
    (claimed ? `Bonus hari ini sudah diklaim. Balik lagi besok setelah 00.00 WIB.\n` : `Klaim sekali sehari dapat bonus limit hari ini.\n`) +
    `Streak: <b>${u.dailyStreak || 0} hari</b>`;
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function claimDaily(chatId, msgId, u) {
  if (u.dailyClaimDate === todayWIB()) return showDailyClaim(chatId, msgId, u);
  u.dailyStreak = u.dailyClaimDate === yesterdayWIB() ? (u.dailyStreak || 0) + 1 : 1;
  const amount = dailyClaimAmount(u.dailyStreak);
  const todayBonus = (!u.dailyBonusDate || u.dailyBonusDate === todayWIB()) ? (u.dailyBonus || 0) : 0;
  u.dailyBonus = todayBonus + amount; u.dailyBonusDate = todayWIB();
  u.dailyClaimDate = todayWIB(); save();
  logAct(u, "daily-claim", `streak ${u.dailyStreak} bonus ${amount}`, true);
  logChannelBg(userEventLog("Klaim Bonus Harian", u, [["Streak", `${u.dailyStreak} hari`], ["Bonus", `${amount} limit`]]));
  return showDailyClaim(chatId, msgId, u, amount);
}

// ---------- mini game gratis (v1.29.0) ----------
// Tanpa taruhan dan tanpa potongan limit dalam keadaan apa pun.
// Menang berhadiah +2 bonus limit hari ini, maksimal 3 kemenangan
// berhadiah per hari WIB, jeda 30 menit antar hadiah. User tetap boleh
// main saat jeda/cap habis, tetapi kemenangan saat itu tanpa bonus.
// Satu sesi aktif per user dengan token sekali pakai: callback dobel,
// tombol lama, atau sesi kedaluwarsa tidak bisa memberi hadiah dua kali.
const MINI_GAME_REWARD = 2;
const MINI_GAME_DAILY_WIN_CAP = 3;
const MINI_GAME_COOLDOWN_MS = 30 * 60 * 1000;
const MINI_GAME_SESSION_TTL_MS = 10 * 60 * 1000;
const MINI_GAME_LABELS = {
  dice: "Dadu Kecil/Besar",
  mahjong: "Mahjong Tile",
  number: "Tebak Angka",
  rps: "Batu Gunting Kertas",
  quiz: "Kuis Kilat",
};
const MAHJONG_TILES = ["Bambu 3", "Lingkaran 5", "Karakter 7", "Angin Timur", "Naga Merah", "Bunga"];
const MINI_QUIZ = [
  { q: "Berapa hasil 7 + 8?", choices: ["13", "15", "17"], answer: "15" },
  { q: "Planet apa yang paling dekat dengan Matahari?", choices: ["Venus", "Mars", "Merkurius"], answer: "Merkurius" },
  { q: "Ibu kota Indonesia apa?", choices: ["Bandung", "Jakarta", "Surabaya"], answer: "Jakarta" },
  { q: "Berapa sisi segitiga?", choices: ["3", "4", "5"], answer: "3" },
  { q: "Air membeku pada suhu berapa derajat Celsius?", choices: ["0", "10", "100"], answer: "0" },
  { q: "Bahasa pemrograman apa yang berjalan langsung di browser?", choices: ["JavaScript", "Python", "PHP"], answer: "JavaScript" },
];
function normalizeMiniGame(u, now = Date.now()) {
  const today = todayWIB(now);
  if (!u.miniGame || typeof u.miniGame !== "object") u.miniGame = {};
  const g = u.miniGame;
  g.totalPlays = Number(g.totalPlays) || 0;
  g.totalWins = Number(g.totalWins) || 0;
  g.lastRewardAt = Number(g.lastRewardAt) || 0;
  if (g.date !== today) { g.date = today; g.winsToday = 0; g.playsToday = 0; }
  g.winsToday = Math.max(0, Number(g.winsToday) || 0);
  g.playsToday = Math.max(0, Number(g.playsToday) || 0);
  u.gameBonus = Number(u.gameBonus) || 0;
  if (u.gameBonusDate && u.gameBonusDate !== today) { u.gameBonus = 0; u.gameBonusDate = ""; }
  return g;
}
function miniGameStatus(u, now = Date.now()) {
  const g = normalizeMiniGame(u, now);
  const cooldownUntil = g.lastRewardAt ? g.lastRewardAt + MINI_GAME_COOLDOWN_MS : 0;
  const cooldownMs = Math.max(0, cooldownUntil - now);
  const remainingWins = Math.max(0, MINI_GAME_DAILY_WIN_CAP - g.winsToday);
  return { game: g, winsToday: g.winsToday, remainingWins, cooldownUntil, cooldownMs,
    canReward: remainingWins > 0 && cooldownMs <= 0 };
}
function miniGameCooldownLabel(ms) {
  if (ms <= 0) return "Sekarang";
  const minutes = Math.ceil(ms / 60000);
  return minutes <= 1 ? "1 menit lagi" : `${minutes} menit lagi`;
}
function miniGameNextRewardLabel(u, now = Date.now()) {
  const st = miniGameStatus(u, now);
  if (st.remainingWins <= 0) return "Besok setelah 00.00 WIB";
  return miniGameCooldownLabel(st.cooldownMs);
}
const miniRandInt = (rng, min, max) => min + Math.floor(Math.max(0, Math.min(0.999999999, Number(rng()) || 0)) * (max - min + 1));
function startMiniGameSession(u, game, now = Date.now(), rng = Math.random) {
  if (!MINI_GAME_LABELS[game]) return null;
  normalizeMiniGame(u, now);
  const token = crypto.randomBytes(6).toString("hex");
  const session = { token, game, createdAt: now, expiresAt: now + MINI_GAME_SESSION_TTL_MS };
  if (game === "dice") session.roll = miniRandInt(rng, 1, 6);
  else if (game === "number") session.target = miniRandInt(rng, 1, 10);
  else if (game === "rps") session.botChoice = ["batu", "gunting", "kertas"][miniRandInt(rng, 0, 2)];
  else if (game === "mahjong") session.targetIndex = miniRandInt(rng, 0, MAHJONG_TILES.length - 1);
  else if (game === "quiz") session.quizIndex = miniRandInt(rng, 0, MINI_QUIZ.length - 1);
  u.miniGameSession = session;
  save();
  return session;
}
function resolveMiniGame(u, token, choice, now = Date.now()) {
  const session = u.miniGameSession;
  if (!session || session.token !== token || !MINI_GAME_LABELS[session.game] || session.expiresAt < now) {
    if (session && session.expiresAt < now) { u.miniGameSession = null; save(); }
    return { ok: false, expired: true };
  }
  // Token dibakar sebelum hasil dihitung: klik dobel tidak bisa replay.
  u.miniGameSession = null;
  const game = session.game;
  const pick = String(choice || "");
  let outcome = "lose", choiceLabel = pick, resultLabel = "-";
  if (game === "dice") {
    const pickedSmall = pick === "small";
    choiceLabel = pickedSmall ? "Kecil 1-3" : "Besar 4-6";
    resultLabel = `Dadu ${session.roll} (${session.roll <= 3 ? "Kecil 1-3" : "Besar 4-6"})`;
    outcome = (session.roll <= 3) === pickedSmall && (pick === "small" || pick === "big") ? "win" : "lose";
  } else if (game === "number") {
    choiceLabel = pick;
    resultLabel = `Angka ${session.target}`;
    outcome = Number(pick) === session.target ? "win" : "lose";
  } else if (game === "rps") {
    const labels = { batu: "Batu", gunting: "Gunting", kertas: "Kertas" };
    choiceLabel = labels[pick] || pick;
    resultLabel = labels[session.botChoice] || session.botChoice;
    if (pick === session.botChoice) outcome = "draw";
    else if ((pick === "batu" && session.botChoice === "gunting") ||
      (pick === "gunting" && session.botChoice === "kertas") ||
      (pick === "kertas" && session.botChoice === "batu")) outcome = "win";
  } else if (game === "mahjong") {
    const idx = Number(pick);
    choiceLabel = MAHJONG_TILES[idx] || pick;
    resultLabel = MAHJONG_TILES[session.targetIndex] || "-";
    outcome = idx === session.targetIndex ? "win" : "lose";
  } else if (game === "quiz") {
    const item = MINI_QUIZ[session.quizIndex] || MINI_QUIZ[0];
    choiceLabel = item.choices[Number(pick)] || pick;
    resultLabel = item.answer;
    outcome = choiceLabel === item.answer ? "win" : "lose";
  }
  const before = miniGameStatus(u, now);
  const g = before.game;
  g.totalPlays++; g.playsToday++;
  let reward = 0, rewardReason = "";
  if (outcome === "win") {
    g.totalWins++;
    if (before.remainingWins <= 0) rewardReason = "cap";
    else if (before.cooldownMs > 0) rewardReason = "cooldown";
    else {
      reward = MINI_GAME_REWARD;
      const today = todayWIB(now);
      if (u.gameBonusDate !== today) { u.gameBonus = 0; u.gameBonusDate = today; }
      u.gameBonus = (Number(u.gameBonus) || 0) + reward;
      g.winsToday++;
      g.lastRewardAt = now;
    }
  }
  save();
  logAct(u, "mini-game", `${game} ${outcome} hadiah ${reward}`, outcome !== "lose");
  return { ok: true, game, outcome, choiceLabel, resultLabel, reward, rewardReason,
    status: miniGameStatus(u, now) };
}
function miniGameStatusRows(u, now = Date.now()) {
  const st = miniGameStatus(u, now);
  return [
    ["Hadiah menang", `+${MINI_GAME_REWARD} bonus limit`],
    ["Menang berhadiah hari ini", `${st.winsToday}/${MINI_GAME_DAILY_WIN_CAP}`],
    ["Sisa hadiah hari ini", `${st.remainingWins} kali`],
    ["Hadiah berikutnya", miniGameNextRewardLabel(u, now)],
    ["Total main", String(st.game.totalPlays)],
    ["Total menang", String(st.game.totalWins)],
  ];
}
async function showMiniGames(chatId, msgId, u) {
  const rich = richDoc(richTitle("Mini Game Gratis"),
    richP("Main gratis tanpa taruhan. Menang dapat +2 bonus limit hari ini, kalah tidak mengurangi limit kamu."),
    richKv(miniGameStatusRows(u)),
    richTable(["Game", "Keterangan"], [
      ["Dadu Kecil/Besar", "Tebak hasil dadu 1-3 atau 4-6"],
      ["Mahjong Tile", "Tebak satu tile yang disembunyikan"],
      ["Tebak Angka", "Tebak angka 1 sampai 10"],
      ["Batu Gunting Kertas", "Lawan pilihan bot"],
      ["Kuis Kilat", "Pilih jawaban yang benar"],
    ], "Daftar mini game"),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Mini Game Gratis</b>\nMain gratis tanpa taruhan. Menang dapat <b>+2 bonus limit hari ini</b>, kalah tidak mengurangi limit kamu.`;
  const rows = [
    [btn("Dadu Kecil/Besar", "game:start:dice", "success"), btn("Mahjong Tile", "game:start:mahjong", "success")],
    [btn("Tebak Angka", "game:start:number"), btn("Batu Gunting Kertas", "game:start:rps")],
    [btn("Kuis Kilat", "game:start:quiz", "success")],
    backRow("features"),
  ];
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function showMiniGamePlay(chatId, msgId, u, game) {
  const session = startMiniGameSession(u, game);
  if (!session) return showMiniGames(chatId, msgId, u);
  const token = session.token;
  let prompt = "", rows = [], extra = "";
  if (game === "dice") {
    prompt = "Pilih Kecil untuk hasil dadu 1-3 atau Besar untuk hasil 4-6.";
    rows = [[btn("Kecil 1-3", `game:pick:${token}:small`, "success"), btn("Besar 4-6", `game:pick:${token}:big`, "primary")]];
  } else if (game === "mahjong") {
    prompt = "Satu tile mahjong disembunyikan bot. Pilih tile yang menurut kamu disembunyikan.";
    for (let i = 0; i < MAHJONG_TILES.length; i += 2)
      rows.push(MAHJONG_TILES.slice(i, i + 2).map((tile, j) => btn(tile, `game:pick:${token}:${i + j}`, "success")));
  } else if (game === "number") {
    prompt = "Bot sudah memilih satu angka dari 1 sampai 10. Tebak angkanya.";
    for (let i = 1; i <= 10; i += 5)
      rows.push([0,1,2,3,4].map((j) => btn(String(i + j), `game:pick:${token}:${i + j}`, "primary")));
  } else if (game === "rps") {
    prompt = "Pilih Batu, Gunting, atau Kertas. Batu mengalahkan Gunting, Gunting mengalahkan Kertas, Kertas mengalahkan Batu.";
    rows = [[btn("Batu", `game:pick:${token}:batu`, "success"), btn("Gunting", `game:pick:${token}:gunting`), btn("Kertas", `game:pick:${token}:kertas`, "primary")]];
  } else if (game === "quiz") {
    const item = MINI_QUIZ[session.quizIndex] || MINI_QUIZ[0];
    prompt = "Pilih jawaban yang benar.";
    extra = item.q;
    rows = item.choices.map((choice, i) => [btn(choice, `game:pick:${token}:${i}`, "success")]);
  }
  rows.push([btn("Menu Mini Game", "games"), btn("Fitur", "features")]);
  const rich = richDoc(richTitle(MINI_GAME_LABELS[game]), richP(prompt),
    ...(extra ? [richKv([["Pertanyaan", extra]])] : []),
    richKv(miniGameStatusRows(u)), richFooter(nowWIB(Date.now())));
  const text = `<b>${esc(MINI_GAME_LABELS[game])}</b>\n${esc(prompt)}` + (extra ? `\n<b>${esc(extra)}</b>` : "");
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function showMiniGameResult(chatId, msgId, u, result) {
  if (!result.ok) {
    const rich = richDoc(richTitle("Mini Game Gratis"),
      richP("Sesi game sudah selesai atau kedaluwarsa. Mulai lagi dari menu Mini Game."),
      richKv(miniGameStatusRows(u)), richFooter(nowWIB(Date.now())));
    return editRich(chatId, msgId, rich,
      `<b>Mini Game Gratis</b>\nSesi game sudah selesai atau kedaluwarsa. Mulai lagi dari menu Mini Game.`,
      [[btn("Menu Mini Game", "games", "success")], backRow("features")]);
  }
  const title = result.outcome === "win" ? "Kamu menang" : result.outcome === "draw" ? "Hasil seri" : "Kamu kalah";
  const note = result.reward > 0
    ? `Hadiah diterima: +${result.reward} bonus limit hari ini.`
    : result.rewardReason === "cap"
      ? "Hadiah hari ini sudah habis, jadi kemenangan ini tanpa bonus limit. Limit kamu tetap tidak berkurang."
      : result.rewardReason === "cooldown"
        ? "Hadiah berikutnya masih jeda, jadi kemenangan ini tanpa bonus limit. Limit kamu tetap tidak berkurang."
        : "Limit kamu tidak berkurang.";
  if (result.reward > 0) logChannelBg(userEventLog("Mini Game Menang", u,
    [["Game", MINI_GAME_LABELS[result.game]], ["Hadiah", `+${result.reward} bonus limit`],
     ["Sisa hadiah hari ini", `${result.status.remainingWins} kali`]]));
  const rich = richDoc(richTitle(title), richP(note),
    richKv([["Mini Game", MINI_GAME_LABELS[result.game]], ["Pilihan kamu", result.choiceLabel],
      ["Hasil", result.resultLabel], ["Hadiah diterima", result.reward ? `+${result.reward} bonus limit` : "0"],
      ...miniGameStatusRows(u).slice(1, 4)]),
    richFooter(nowWIB(Date.now())));
  const text = `<b>${esc(title)}</b>\n${esc(note)}\nPilihan kamu: <b>${esc(result.choiceLabel)}</b>\nHasil: <b>${esc(result.resultLabel)}</b>`;
  const rows = [
    [btn("Main Lagi", `game:start:${result.game}`, "success"), btn("Menu Mini Game", "games")],
    backRow("features"),
  ];
  return editRich(chatId, msgId, rich, text, rows);
}
const LB_CATEGORIES = {
  ref: { label: "Referral", value: (x) => x.refCount || 0, unit: "diundang" },
  gen: { label: "Generate", value: (x) => x.generateCount || 0, unit: "akun" },
  magic: { label: "Aktivasi Email Sendiri", value: (x) => x.magicCount || 0, unit: "aktivasi" },
  points: { label: "Poin", value: (x) => x.refPoints || 0, unit: "poin" },
  game: { label: "Mini Game", value: (x) => x.miniGame?.totalWins || 0, unit: "menang" },
};
const LB_PAGE_SIZE = 10;
function leaderboardData(cat, viewer) {
  const cfgCat = LB_CATEGORIES[cat] || LB_CATEGORIES.ref;
  const all = Object.values(db.users).filter((x) => !x.banned)
    .map((x) => ({ user: x, value: cfgCat.value(x) }))
    .sort((a, b) => b.value - a.value || (a.user.createdAt || 0) - (b.user.createdAt || 0));
  const myIndex = all.findIndex((x) => Number(x.user.id) === Number(viewer.id));
  return { cfgCat, all, myIndex, myValue: myIndex >= 0 ? all[myIndex].value : cfgCat.value(viewer) };
}
async function showLeaderboard(chatId, msgId, u, cat = "ref", page = 0) {
  if (!LB_CATEGORIES[cat]) cat = "ref";
  const { cfgCat, all, myIndex, myValue } = leaderboardData(cat, u);
  const pages = Math.max(1, Math.ceil(all.length / LB_PAGE_SIZE));
  page = Math.min(Math.max(0, page || 0), pages - 1);
  const slice = all.slice(page * LB_PAGE_SIZE, page * LB_PAGE_SIZE + LB_PAGE_SIZE);
  const rowsHtml = slice.map((x, i) => {
    const rank = page * LB_PAGE_SIZE + i + 1;
    const mine = Number(x.user.id) === Number(u.id);
    return `<tr><td>${rank}</td><td>${mentionLink(x.user.id, x.user.name)}${mine ? " <b>(Kamu)</b>" : ""}</td><td>${x.value} ${esc(cfgCat.unit)}</td></tr>`;
  }).join("");
  const table = slice.length
    ? `<table bordered striped compact><caption>Leaderboard ${esc(cfgCat.label)} - halaman ${page + 1}/${pages}</caption><tr><th>Peringkat</th><th>Nama</th><th>${esc(cfgCat.label)}</th></tr>${rowsHtml}</table>`
    : richP("Belum ada data leaderboard.");
  const catBtn = (key) => btn(`${cat === key ? "[ " : ""}${LB_CATEGORIES[key].label}${cat === key ? " ]" : ""}`,
    `lb:${key}:0`, cat === key ? "success" : "primary");
  const rows = [
    [catBtn("ref"), catBtn("gen")],
    [catBtn("magic"), catBtn("points")],
    [catBtn("game")],
    [btn("Back", `lb:${cat}:${Math.max(0, page - 1)}`),
     btn(`Halaman ${page + 1}/${pages}`, "lb:noop"),
     btn("Next", `lb:${cat}:${Math.min(pages - 1, page + 1)}`)],
    backRow("features"),
  ];
  const rich = richDoc(richTitle("Leaderboard FIKMOTION"),
    richQuote(`Kategori aktif: ${cfgCat.label}. Pilih kategori lain pakai tombol di bawah, pindah halaman pakai Back dan Next.`),
    table,
    richKv([["Peringkat kamu", myIndex >= 0 ? `#${myIndex + 1}` : "-"],
      [`${cfgCat.label} kamu`, `${myValue} ${cfgCat.unit}`], ["Halaman", `${page + 1}/${pages}`]]),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Leaderboard ${esc(cfgCat.label)}</b> (halaman ${page + 1}/${pages})\n` +
    slice.map((x, i) => `${page * LB_PAGE_SIZE + i + 1}. ${mentionLink(x.user.id, x.user.name)}${Number(x.user.id) === Number(u.id) ? " <b>(Kamu)</b>" : ""} - <b>${x.value}</b>`).join("\n") +
    `\n\nPeringkat kamu: <b>${myIndex >= 0 ? "#" + (myIndex + 1) : "-"}</b> (${myValue} ${esc(cfgCat.unit)})`;
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}


// ---------- tampilan ----------
const backRow = (to = "menu") => [btn("Kembali", to)];
function header(u) {
  const q = quotaOf(u);
  return `<b>FIKMOTION</b>\nGenerate dan aktivasi Alight Motion Premium. Gratis, langsung dari Telegram.\n` +
    `Nama: <b>${esc(u.name)}</b>\nRole: <b>${ROLE_LABEL[u.role]}</b>\n` +
    `Limit hari ini: <b>${q.unlimited ? "Tanpa batas" : `${q.remaining} dari ${q.daily}`}</b> (reset 00.00 WIB)` +
    (db.settings.announcement ? `\n\n<b>Pengumuman</b>\n${esc(db.settings.announcement)}` : "") +
    (isMaintenanceActive() && !isAdmin(u.id) ? `\n\n<b>Maintenance</b>\n${esc(maintenanceMessage())}` : "");
}
function userMenuRows(u) {
  // UI gaya referensi Obscura (v1.31): tombol kategori biru besar
  // (style primary) dua kolom langsung di bawah rich message, baris
  // bawah Channel Log hijau / Menu Admin merah untuk admin.
  const rows = [
    [btn("Generate", "gen", "primary"), btn("Aktivasi Email Sendiri", "act", "primary")],
    [btn("Fitur", "features", "primary"), btn("Mini Game Gratis", "games", "primary")],
    [btn(langButtonLabel(u), "lang", "primary"), btn("Panduan", "guide", "primary")],
  ];
  const logRow = channelLogRow();
  if (logRow) rows.push([{ ...logRow[0], style: "success" }]);
  else rows.push([btn("Cek Status Premium", "check", "success")]);
  if (isAdmin(u.id)) {
    // Mini App hanya untuk admin: user biasa tidak pernah melihat
    // tombol ini, dan server tetap menolak non-admin (initData).
    rows.push([miniAppConfigured()
      ? webAppBtn("Menu Admin", miniAppUrlFor("dashboard"), "danger")
      : btn("Menu Admin", "adm", "danger")]);
    // Baris sendiri full-width supaya tidak kepotong panah scroll.
    rows.push([miniAppConfigured()
      ? webAppBtn("Monitoring Lengkap", miniAppUrlFor("monitoring"), "primary")
      : btn("Monitoring Lengkap", "adm:monitor", "primary")]);
  }
  return rows;
}
function featureMenuRows(u) {
  // Kategori biru dua kolom gaya referensi; callback lama tidak berubah.
  return [
    [btn("Cek Status Premium", "check", "primary"), btn("Profil & Limit", "profile", "primary")],
    [btn("Riwayat", "history", "primary"), btn("Inbox", "inboxmenu", "primary")],
    [btn("Status Server", "status", "primary"), btn("Cek ID", "idmenu", "primary")],
    [btn("Transfer Limit", "transfer", "primary"), btn("Referral", "referral", "primary")],
    [btn("Mini Game Gratis", "games", "primary"), btn("Leaderboard", "lb:ref:0", "primary")],
    [btn("Klaim Bonus Harian", "daily", "primary"), btn("Kode Redeem", "redeem", "primary")],
    [btn("Download TikTok", "tt", "primary"), btn("Panduan", "guide", "primary")],
    [btn("FAQ", "faq", "primary")],
    [btn("Naik Role", "upgrade", "success")],
    [urlBtn("Web FIKMOTION", cfg.webUrl)],
    [btn("Menu Utama", "menu", "success")],
  ];
}
async function showFeatures(chatId, msgId, u) {
  const rich = richDoc(
    `<h3>FIKMOTION PREMIUM</h3><h2>Fitur FIKMOTION</h2>`,
    richP("Pilih kategori di bawah untuk mulai."),
    richTable(["Kategori Fitur", "Keterangan"], [
      ["Cek Status Premium", "Periksa email di riwayat bot"],
      ["Profil & Limit", "Role, sisa limit, total generate"],
      ["Riwayat", "Akun tersimpan + export"],
      ["Inbox", "Baca inbox akun terakhir langsung di bot"],
      ["Status Server", "Server normal + up time"],
      ["Cek ID", "Kartu ID saya atau user lain via username: foto, DC, warna profil, estimasi buat"],
      ["Transfer Limit", "Kirim limit ke user lain, bebas tanpa batas"],
      ["Referral", "Undang teman, kumpulkan poin, tukar limit"],
      ["Mini Game Gratis", "Main gratis, menang dapat bonus limit"],
      ["Leaderboard", "Peringkat referral, generate, aktivasi email sendiri, poin"],
      ["Klaim Bonus Harian", "Bonus limit tiap hari + streak"],
      ["Kode Redeem", "Tukar kode dari admin jadi poin/limit"],
      ["Download TikTok", "Video, audio, foto, atau foto+audio dari link TikTok"],
      ["Panduan", "Cara pakai lengkap"],
      ["FAQ", "Pertanyaan yang sering ditanya"],
      ["Naik Role", "Minta limit lebih besar"],
      ["Web FIKMOTION", "Buka versi web"],
    ], "Daftar fitur"),
    richDetails("Panduan singkat", richList([
      "Generate: bot membuat akun baru yang Premium-nya langsung aktif. Tekan Generate, pilih provider, pilih jumlah, lalu simpan email hasil generate dan buka inbox-nya di bot untuk masuk Alight Motion.",
      "Aktivasi Email Sendiri: Premium diaktifkan ke email kamu sendiri. Tekan Aktivasi Email Sendiri, kirim email kamu, buka inbox atau spam, salin link aktivasi dari Alight Motion, lalu kirim link itu balik ke bot. Yang dikirim link, bukan kode.",
      "Bedanya: Generate adalah akun baru dari bot. Aktivasi Email Sendiri adalah email kamu sendiri yang menjadi Premium.",
      "Download TikTok: kirim /tt diikuti link TikTok, lalu pilih Video, Audio, Foto, atau Foto+Audio sebelum download.",
    ])),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Fitur FIKMOTION</b>
Pilih kategori di bawah untuk mulai.`;
  return msgId ? editRich(chatId, msgId, rich, text, featureMenuRows(u))
    : sendRich(chatId, rich, text, featureMenuRows(u));
}
// Cek ID kartu (v1.22.2): banner digenerate sebagai gambar berisi foto
// profil, nama, ID, username, DC, warna profil, Premium, status akun,
// dan estimasi tanggal buat. DC didecode dari file_id foto profil
// (blob TL Telegram: base64url + RLE, int32 tipe lalu int32 DC).
// Estimasi tanggal adalah interpolasi anchor ID->tanggal, bukan tanggal
// daftar resmi Telegram. Status scam/fake hanya ditampilkan bila field
// itu benar-benar ada di respons Telegram; selain itu User Normal.
// Dataset 59 titik referensi ID->tanggal daftar publik: tdage
// (43 titik Nov 2013-Okt 2021) + CreationDate (16 median kuartalan
// Des 2021-Nov 2025), keduanya MIT, via tabel CSV agedsocials.com.
// Tanggal non-monoton disesuaikan maju (carry-forward). Telegram
// tidak mempublikasikan tanggal daftar; ini estimasi, bukan resmi.
// Metode dipilih dari leave-one-out: interpolasi log-ID MAE 0,80
// bulan (linear 1,07; polinomial 3,4+), median error 0,40 bulan.
const ACCOUNT_DATE_ANCHORS = [
  [2768409,"2013-11-01"],[7679610,"2013-12-31"],[11538514,"2014-01-31"],
  [15835244,"2014-02-20"],[23646077,"2014-02-26"],[38015510,"2014-03-01"],
  [44634663,"2014-05-05"],[46145305,"2014-05-15"],[54845238,"2014-09-20"],
  [63263518,"2014-10-27"],[101260938,"2015-03-06"],[101323197,"2015-03-12"],
  [103151531,"2015-06-04"],[103258382,"2015-06-04"],[109393468,"2015-08-08"],
  [111220210,"2015-08-08"],[112594714,"2015-08-15"],[116812045,"2015-08-15"],
  [122600695,"2015-08-15"],[124872445,"2015-08-18"],[125828524,"2015-10-04"],
  [130029930,"2015-10-04"],[133909606,"2015-10-07"],[143445125,"2015-12-01"],
  [148670295,"2016-01-07"],[152079341,"2016-01-21"],[157242073,"2016-01-21"],
  [171295414,"2016-03-08"],[181783990,"2016-04-09"],[222021233,"2016-06-08"],
  [225034354,"2016-06-18"],[278941742,"2016-09-09"],[285253072,"2016-10-18"],
  [294851037,"2016-11-20"],[297621225,"2016-12-15"],[328594461,"2016-12-28"],
  [337808429,"2017-02-21"],[341546272,"2017-02-22"],[352940995,"2017-02-23"],
  [369669043,"2017-03-30"],[400169472,"2017-07-30"],[805158066,"2019-07-15"],
  [1974255900,"2021-10-12"],[5027000000,"2021-12-15"],[5170000000,"2022-02-15"],
  [5351000000,"2022-05-15"],[5469000000,"2022-08-15"],[5720000000,"2022-11-15"],
  [5870000000,"2023-02-15"],[6001000000,"2023-05-15"],[6523000000,"2023-08-15"],
  [6647000000,"2023-11-15"],[6718000000,"2024-02-15"],[7095000000,"2024-05-15"],
  [7358000000,"2024-08-15"],[7665000000,"2024-11-15"],[7908000000,"2025-03-31"],
  [8190000000,"2025-08-15"],[8355000000,"2025-11-15"],
].map(([id, d]) => [id, Date.parse(d + "T00:00:00Z")]);
const ID_MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli",
  "Agustus", "September", "Oktober", "November", "Desember"];
function monthYearLabel(t) {
  const d = new Date(t);
  return `${ID_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function estimateAccount(id) {
  const n = Math.max(1, Number(id) || 1);
  const a = ACCOUNT_DATE_ANCHORS;
  let t, lo, hi, extrapolated = false;
  if (n <= a[0][0]) { t = a[0][1]; lo = a[0][1]; hi = a[1][1]; extrapolated = n < a[0][0]; }
  else if (n >= a[a.length - 1][0]) {
    const [x1, y1] = a[a.length - 2], [x2, y2] = a[a.length - 1];
    t = y2 + (Math.log(n) - Math.log(x2)) / (Math.log(x2) - Math.log(x1)) * (y2 - y1);
    lo = y2; hi = Math.max(Date.now(), t); extrapolated = n > x2;
  } else {
    const i = a.findIndex(([x]) => n <= x);
    const [x1, y1] = a[i - 1], [x2, y2] = a[i];
    t = y1 + (Math.log(n) - Math.log(x1)) / (Math.log(x2) - Math.log(x1)) * (y2 - y1);
    lo = y1; hi = y2;
  }
  t = Math.min(t, Date.now());
  const windowMonths = Math.max(0, (hi - lo) / 2629800000);
  const confidence = extrapolated ? "Rendah (di luar data)"
    : windowMonths <= 4 ? "Tinggi" : windowMonths <= 8 ? "Sedang" : "Rendah";
  const label = monthYearLabel(t);
  const windowLabel = monthYearLabel(lo) === monthYearLabel(hi)
    ? monthYearLabel(lo) : `${monthYearLabel(lo)} - ${monthYearLabel(hi)}`;
  return { date: new Date(t), label, windowLabel, confidence, extrapolated,
    fullLabel: `${label} (${windowLabel})` };
}
function estimateAccountDate(id) { return estimateAccount(id).date; }
function estimateAccountDateLabel(id) { return estimateAccount(id).fullLabel; }
function estimateAccountYear(id) { return estimateAccountDate(id).getUTCFullYear(); }
// Parser file_id Telegram: base64url, RLE (0x00 + jumlah nol), lalu
// int32 tipe file (byte tinggi bisa berisi flag/sumber foto) dan int32
// DC id. Cukup untuk mengambil DC foto profil tanpa dependency.
function parseTelegramFileId(fileId) {
  try {
    const raw = String(fileId || "").trim();
    if (!/^[A-Za-z0-9_-]+$/.test(raw) || raw.length < 12) return null;
    const packed = Buffer.from(raw, "base64url");
    const out = [];
    for (let i = 0; i < packed.length; i++) {
      if (packed[i] === 0) {
        if (i + 1 >= packed.length) return null;
        const count = packed[++i];
        for (let j = 0; j < count; j++) out.push(0);
      } else out.push(packed[i]);
      if (out.length > 4096) return null;
    }
    const buf = Buffer.from(out);
    if (buf.length < 24) return null;
    const typeRaw = buf.readInt32LE(0);
    const type = typeRaw & 0xffffff;
    const dcId = buf.readInt32LE(4);
    if (type < 0 || type > 40 || dcId < 1 || dcId > 5) return null;
    return { type, typeRaw, dcId };
  } catch { return null; }
}
const dcFromFileId = (fileId) => parseTelegramFileId(fileId)?.dcId || null;
const PROFILE_COLORS = [
  { id: 0, name: "Merah", rgb: [255, 82, 82] },
  { id: 1, name: "Oranye", rgb: [255, 145, 60] },
  { id: 2, name: "Ungu", rgb: [176, 96, 255] },
  { id: 3, name: "Hijau", rgb: [70, 210, 110] },
  { id: 4, name: "Cyan", rgb: [50, 205, 225] },
  { id: 5, name: "Biru", rgb: [70, 140, 255] },
  { id: 6, name: "Pink", rgb: [255, 82, 165] },
];
function profileColorFor(accentColorId, userId) {
  const raw = accentColorId == null || accentColorId === "" ? NaN : Number(accentColorId);
  if (Number.isInteger(raw) && raw >= 0 && raw <= 6) return PROFILE_COLORS[raw];
  if (Number.isInteger(raw) && raw > 6) {
    // Warna aksen lanjutan Telegram: pakai warna dasar terdekat sebagai
    // aksen kartu, nama tetap menyebut id warnanya.
    const base = PROFILE_COLORS[raw % 7];
    return { id: raw, name: `Warna ${raw}`, rgb: base.rgb };
  }
  // Default Telegram untuk nama/warna profil mengikuti ID mod 7.
  return PROFILE_COLORS[Math.abs(Number(userId) || 0) % 7];
}
function accountStatusLabel(...sources) {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    if (src.is_scam || src.scam) return "Scam";
    if (src.is_fake || src.fake) return "Fake";
    if (src.is_restricted || src.restricted) return "Restricted";
    if (typeof src.status === "string" && /^(Scam|Fake|Restricted|Bot)$/.test(src.status)) return src.status;
  }
  for (const src of sources)
    if (src && typeof src === "object" && (src.is_bot || src.isBot)) return "Bot";
  return "User Normal";
}
// Deteksi Premium user lain (v1.24.2): SharedUser picker dan getChat
// user pribadi sering TIDAK membawa is_premium. Rantai sinyalnya:
// 1) field eksplisit is_premium/isPremium/premium dari update user,
//    data terdaftar, MTProto opsional, atau getChatMember;
// 2) indikator fitur Premium yang dikembalikan getChat: emoji status
//    custom, background custom emoji, warna profil khusus
//    (profile_accent_color_id terisi), dan username aktif lebih dari
//    satu. Indikator ini hanya dipakai untuk menyatakan "Ya";
//    ketiadaannya TIDAK membuktikan bukan Premium, jadi tanpa sinyal
//    eksplisit hasilnya tetap "Tidak diketahui", bukan "Tidak".
function premiumSignalFrom(...sources) {
  // "Ya" eksplisit dan indikator fitur Premium menang atas "Tidak"
  // lama/default, karena status Premium bisa baru dibeli dan picker
  // SharedUser tidak membawa is_premium sama sekali.
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const key of ["is_premium", "isPremium", "premium", "premiumSignal"])
      if (src[key] === true) return true;
  }
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    if (src.emoji_status_custom_emoji_id || src.emojiStatusCustomEmojiId ||
        src.emoji_status || src.emojiStatus || src.background_custom_emoji_id ||
        src.backgroundCustomEmojiId || src.profile_background_custom_emoji_id ||
        src.profileBackgroundCustomEmojiId) return true;
    const profileAccent = src.profile_accent_color_id ?? src.profileAccentColorId;
    if (profileAccent != null && Number(profileAccent) >= 0) return true;
    const active = src.active_usernames || src.activeUsernames;
    if (Array.isArray(active) && active.length > 1) return true;
    if (Array.isArray(src.usernames) && src.usernames.filter((x) => x?.active !== false).length > 1) return true;
    // verified BUKAN indikator Premium (centang biru beda fitur).
  }
  // "Tidak" hanya dari field eksplisit Telegram/MTProto (is_premium /
  // premium), atau isPremium internal yang ditandai premiumKnown
  // (update user sendiri / record db / MTProto). isPremium:false
  // hasil default picker/cache TIDAK dihitung, supaya tidak jadi
  // false negative "Tidak" untuk akun Premium.
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    if (src.is_premium === false || src.premium === false) return false;
    if (src.premiumKnown === true && (src.isPremium === false || src.premiumSignal === false)) return false;
  }
  return null;
}
async function fetchPremiumSignal(u, chat, opts = {}) {
  const registered = db.users?.[String(u.id)];
  const direct = premiumSignalFrom(opts.user,
    { ...u, premiumKnown: opts.premiumKnown === true || u.premiumKnown === true }, chat,
    registered ? { isPremium: !!registered.isPremium, premiumKnown: true } : null);
  if (direct === true) return true;
  let explicitFalse = direct === false;
  // Cache hasil MTProto sebelumnya (picker by ID tanpa username):
  const cachedKnown = Object.values(db.knownUsers || {}).find((x) =>
    Number(x?.id) === Number(u.id) && x?.premiumSignal != null);
  if (cachedKnown && Date.now() - (cachedKnown.premiumCheckedAt || 0) < 86400000)
    return !!cachedKnown.premiumSignal;
  // getChatMember di chat yang bot kenal (satpam join + channel log):
  // objek user di dalamnya membawa is_premium bila target member sana.
  // Sinyal "Ya" di sini menang atas false lama/default; false hanya
  // disimpan dan tetap dicek ke MTProto dulu.
  const knownChats = [...forceJoinList().map((x) => x.id),
    ...(cfg.logChannelId ? [cfg.logChannelId] : [])]
    .filter((v, i, a) => v && a.indexOf(v) === i).slice(0, 5);
  if (knownChats.length) {
    const members = await Promise.all(knownChats.map((chatId) =>
      tg("getChatMember", { chat_id: chatId, user_id: u.id }).catch(() => null)));
    for (const m of members) {
      const sig = premiumSignalFrom(m?.user);
      if (sig === true) return true;
      if (sig === false) explicitFalse = true;
    }
  }
  // MTProto opsional (bila dikonfigurasi): flag premium user asli.
  const username = chat?.username || u.username || "";
  if (username && (mtprotoResolverForTest || mtprotoStatus().ready)) {
    const via = await resolveUsernameViaMtproto(username).catch(() => null);
    if (via && via.premiumKnown) return !!via.isPremium;
  }
  return explicitFalse ? false : null;
}
// Nama untuk banner bitmap (v1.24.1): font banner hanya ASCII, jadi
// nama fancy dibersihkan dulu: NFKD mengubah huruf matematis/fullwidth
// jadi ASCII, small-caps dipetakan manual, emoji/simbol/custom-emoji
// dibuang (bukan jadi "?"), CJK dibuang karena font tidak punya
// glyph-nya. Bila tidak ada huruf/angka Latin tersisa, fallback
// @username. Nama asli tetap utuh di caption/rich text.
const SMALL_CAPS_MAP = { "ᴀ":"A","ʙ":"B","ᴄ":"C","ᴅ":"D","ᴇ":"E","ꜰ":"F","ɢ":"G","ʜ":"H","ɪ":"I","ᴊ":"J","ᴋ":"K","ʟ":"L","ᴍ":"M","ɴ":"N","ᴏ":"O","ᴘ":"P","ꞯ":"Q","ʀ":"R","ꜱ":"S","ᴛ":"T","ᴜ":"U","ᴠ":"V","ᴡ":"W","x":"X","ʏ":"Y","ᴢ":"Z" };
function bannerDisplayName(name, username) {
  let t = String(name ?? "").normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split("").map((ch) => SMALL_CAPS_MAP[ch] || ch).join("");
  t = t.replace(/[^A-Za-z0-9 @.,:\-\/()+_!?#%&'=\[\]{}*~^$;<>|\\]/g, " ")
    .replace(/\s+/g, " ").trim()
    .replace(/^[@.,:\-\/()+_!?#%&'=\[\]{}*~^$;<>\\ ]+(?=[A-Za-z0-9|])/, "")
    .replace(/[@.,:\-\/()+_!?#%&'=\[\]{}*~^$;<>\\ ]+$/, "").trim();
  if (/[A-Za-z0-9]/.test(t)) return t;
  const un = String(username || "").trim().replace(/^@/, "");
  return un ? "@" + un : "-";
}
function idCardInfo(u, extra = {}) {
  const chat = extra.chat || {};
  const name = [chat.first_name, chat.last_name].filter(Boolean).join(" ") || chat.title || u.name || "-";
  const username = chat.username || u.username || "";
  const dcId = extra.dcId || u.dcId || dcFromFileId(extra.fileId) || null;
  const accentRaw = chat.profile_accent_color_id != null && chat.profile_accent_color_id >= 0
    ? chat.profile_accent_color_id : chat.accent_color_id;
  const color = profileColorFor(accentRaw, u.id);
  const status = extra.status || accountStatusLabel(chat, extra.user, u);
  const registered = db.users?.[String(u.id)];
  const signal = extra.premiumSignal !== undefined && extra.premiumSignal !== null
    ? extra.premiumSignal
    : premiumSignalFrom(extra.user,
      { ...u, premiumKnown: extra.premiumKnown === true || u.premiumKnown === true }, chat,
      registered ? { isPremium: !!registered.isPremium, premiumKnown: true } : null);
  const premiumTrue = signal === true;
  const premiumKnown = signal != null;
  return {
    name, bannerName: bannerDisplayName(name, username),
    username: username ? "@" + username : "-", id: String(u.id),
    dcId, dc: dcId ? `DC - ${dcId}` : "DC tidak terdeteksi",
    color, colorName: color.name, accentColorId: color.id,
    premium: premiumTrue ? "Ya" : premiumKnown ? "Tidak" : "Tidak diketahui", isPremium: premiumTrue, premiumKnown,
    status, scam: status,
    estimate: estimateAccount(u.id).label,
    estimateWindow: estimateAccount(u.id).windowLabel,
    estimateConfidence: estimateAccount(u.id).confidence,
    year: estimateAccount(u.id).label,
  };
}
async function fetchIdCardData(u, opts = {}) {
  const [chatById, photos] = await Promise.all([
    tg("getChat", { chat_id: u.id }).catch(() => null),
    tg("getUserProfilePhotos", { user_id: u.id, limit: 1 }).catch(() => null),
  ]);
  // getChat(targetId) selalu diambil dan digabung di atas data
  // picker/shared, supaya field Premium (emoji status, profile
  // accent, active usernames) tidak hilang tertimpa SharedUser.
  const chat = chatById ? { ...(opts.chat || {}), ...chatById } : (opts.chat || null);
  const premiumSignal = await fetchPremiumSignal(u, chat, opts).catch(() => null);
  if (chat?.username) rememberKnownUser({ ...chat,
    is_premium: premiumSignal != null ? premiumSignal : chat.is_premium,
    premiumKnown: premiumSignal != null }, "getChat");
  const sizes = Array.isArray(photos?.photos?.[0]) ? photos.photos[0] : [];
  const profileFileIds = sizes.map((x) => x.file_id).filter(Boolean);
  const chatFileIds = [chat?.photo?.big_file_id, chat?.photo?.small_file_id].filter(Boolean);
  const allFileIds = [...profileFileIds, ...chatFileIds, opts.fileId].filter(Boolean);
  const dcId = allFileIds.map(dcFromFileId).find(Boolean) || opts.dcId || u.dcId || null;
  const picked = sizes.find((x) => (x.width || 0) >= 320) || sizes[sizes.length - 1];
  const fileId = picked?.file_id || chatFileIds[0] || opts.fileId || null;
  return { chat, photos, fileId, fileIds: allFileIds, dcId,
    info: idCardInfo(u, { chat, dcId, fileId, premiumKnown: opts.premiumKnown,
      premiumSignal, status: opts.status }) };
}
async function fetchProfilePhotoFileId(u) {
  try {
    const res = await tg("getUserProfilePhotos", { user_id: u.id, limit: 1 });
    const sizes = res?.photos?.[0];
    if (Array.isArray(sizes) && sizes.length) {
      const picked = sizes.find((x) => (x.width || 0) >= 320) || sizes[sizes.length - 1];
      return picked.file_id || null;
    }
  } catch {}
  return null;
}
// ---------- banner kartu ID generate gambar (v1.22.2) ----------
// Banner PNG digenerate sendiri di bot (pure JS, tanpa dependency):
// foto profil diunduh lalu di-composite ke banner, semua data di-render
// sebagai teks DI DALAM gambar. Decoder JPEG baseline + PNG ditulis
// lokal; foto progresif/format lain gagal decode = fallback foto profil
// + caption lama, bot tidak pernah error ke user.
const ID_BANNER_W = 1280, ID_BANNER_H = 720;
const JPEG_ZIGZAG = [0,1,8,16,9,2,3,10,17,24,32,25,18,11,4,5,12,19,26,33,40,48,41,34,27,20,13,6,7,14,21,28,35,42,49,56,57,50,43,36,29,22,15,23,30,37,44,51,58,59,52,45,38,31,39,46,53,60,61,54,47,55,62,63];
function decodeJpegImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8)
    throw new Error("bukan JPEG");
  const quant = {}, huff = { 0: {}, 1: {} };
  let width = 0, height = 0, comps = [], restartInterval = 0, scan = null, pos = 2;
  const u16 = (o) => (buf[o] << 8) | buf[o + 1];
  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xff) { pos++; continue; }
    const marker = buf[pos + 1];
    if (marker === 0xd9) break;
    if (marker === 0xda) { // SOS
      const len = u16(pos + 2);
      const n = buf[pos + 4];
      scan = [];
      for (let i = 0; i < n; i++) {
        const id = buf[pos + 5 + i * 2], tt = buf[pos + 6 + i * 2];
        scan.push({ id, dc: tt >> 4, ac: tt & 15 });
      }
      pos += 2 + len;
      break;
    }
    const len = u16(pos + 2), seg = pos + 4, segEnd = pos + 2 + len;
    if (marker === 0xdb) { // DQT
      let o = seg;
      while (o < segEnd) {
        const pq = buf[o] >> 4, tq = buf[o] & 15; o++;
        const table = new Array(64);
        for (let i = 0; i < 64; i++) { table[JPEG_ZIGZAG[i]] = pq ? u16(o + i * 2) : buf[o + i]; }
        quant[tq] = table; o += pq ? 128 : 64;
      }
    } else if (marker === 0xc4) { // DHT
      let o = seg;
      while (o < segEnd) {
        const tc = buf[o] >> 4, th = buf[o] & 15; o++;
        const counts = [...buf.slice(o, o + 16)]; o += 16;
        const total = counts.reduce((a, b) => a + b, 0);
        const symbols = [...buf.slice(o, o + total)]; o += total;
        const map = new Map(); let code = 0, idx = 0;
        for (let l = 1; l <= 16; l++) {
          for (let i = 0; i < counts[l - 1]; i++) map.set((l << 16) | code++, symbols[idx++]);
          code <<= 1;
        }
        huff[tc][th] = map;
      }
    } else if (marker === 0xc0 || marker === 0xc1) { // SOF baseline
      height = u16(seg + 1); width = u16(seg + 3);
      const n = buf[seg + 5]; comps = [];
      for (let i = 0; i < n; i++) {
        const o = seg + 6 + i * 3;
        comps.push({ id: buf[o], h: buf[o + 1] >> 4, v: buf[o + 1] & 15, tq: buf[o + 2], dcPred: 0 });
      }
    } else if (marker === 0xc2) throw new Error("JPEG progresif tidak didukung");
    else if (marker === 0xdd) restartInterval = u16(seg);
    pos = segEnd;
  }
  if (!width || !height || !comps.length || !scan) throw new Error("JPEG tidak lengkap");
  for (const s of scan) {
    const c = comps.find((x) => x.id === s.id);
    if (!c) throw new Error("komponen JPEG tidak dikenal");
    c.dcTable = huff[0][s.dc]; c.acTable = huff[1][s.ac];
    if (!c.dcTable || !c.acTable || !quant[c.tq]) throw new Error("tabel JPEG hilang");
  }
  const maxH = Math.max(...comps.map((c) => c.h)), maxV = Math.max(...comps.map((c) => c.v));
  for (const c of comps) {
    c.w = Math.ceil(width * c.h / maxH); c.hgt = Math.ceil(height * c.v / maxV);
    c.plane = new Float32Array(Math.ceil(c.w / 8) * 8 * Math.ceil(c.hgt / 8) * 8);
    c.stride = Math.ceil(c.w / 8) * 8;
  }
  // Bit reader entropy: FF00 = byte FF asli, FFD0-D7 = restart.
  let bytePos = pos, bitBuf = 0, bitCnt = 0;
  const nextByte = () => {
    if (bytePos >= buf.length) return 0xff;
    const b = buf[bytePos++];
    if (b === 0xff) {
      const m = buf[bytePos];
      if (m === 0x00) bytePos++;
      else if (m >= 0xd0 && m <= 0xd7) { bytePos++; return nextByte(); }
      else return 0xff;
    }
    return b;
  };
  const getBit = () => {
    if (!bitCnt) { bitBuf = nextByte(); bitCnt = 8; }
    const bit = (bitBuf >> 7) & 1; bitBuf = (bitBuf << 1) & 0xff; bitCnt--;
    return bit;
  };
  const getBits = (n) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | getBit(); return v; };
  const decodeHuff = (map) => {
    let code = 0;
    for (let l = 1; l <= 16; l++) {
      code = (code << 1) | getBit();
      const sym = map.get((l << 16) | code);
      if (sym !== undefined) return sym;
    }
    throw new Error("kode Huffman rusak");
  };
  const receiveExtend = (n) => {
    if (!n) return 0;
    const v = getBits(n);
    return v < (1 << (n - 1)) ? v - ((1 << n) - 1) : v;
  };
  const COS = [];
  for (let u = 0; u < 8; u++) { COS[u] = []; for (let x = 0; x < 8; x++) COS[u][x] = Math.cos((2 * x + 1) * u * Math.PI / 16); }
  const decodeBlock = (c, bx, by) => {
    const coef = new Float32Array(64);
    const t = decodeHuff(c.dcTable);
    c.dcPred += receiveExtend(t);
    coef[0] = c.dcPred * quant[c.tq][0];
    let k = 1;
    while (k < 64) {
      const rs = decodeHuff(c.acTable), run = rs >> 4, size = rs & 15;
      if (!size) { if (run !== 15) break; k += 16; continue; }
      k += run;
      if (k >= 64) break;
      coef[JPEG_ZIGZAG[k]] = receiveExtend(size) * quant[c.tq][JPEG_ZIGZAG[k]];
      k++;
    }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      let sum = 0;
      for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) {
        const cu = u === 0 ? Math.SQRT1_2 : 1, cv = v === 0 ? Math.SQRT1_2 : 1;
        sum += cu * cv * coef[v * 8 + u] * COS[u][x] * COS[v][y];
      }
      c.plane[(by * 8 + y) * c.stride + bx * 8 + x] = sum / 4 + 128;
    }
  };
  const mcusX = Math.ceil(width / (maxH * 8)), mcusY = Math.ceil(height / (maxV * 8));
  let mcuCount = 0;
  for (let my = 0; my < mcusY; my++) for (let mx = 0; mx < mcusX; mx++) {
    if (restartInterval && mcuCount && mcuCount % restartInterval === 0) {
      bitCnt = 0;
      for (const c of comps) c.dcPred = 0;
    }
    for (const c of comps)
      for (let vy = 0; vy < c.v; vy++) for (let hx = 0; hx < c.h; hx++)
        decodeBlock(c, mx * c.h + hx, my * c.v + vy);
    mcuCount++;
  }
  const data = new Uint8ClampedArray(width * height * 4);
  const sample = (c, x, y) => c.plane[Math.min(c.hgt - 1, Math.floor(y * c.hgt / height)) * c.stride +
    Math.min(c.w - 1, Math.floor(x * c.w / width))];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4;
    if (comps.length === 1) {
      const g = sample(comps[0], x, y);
      data[o] = data[o + 1] = data[o + 2] = g;
    } else {
      const yy = sample(comps[0], x, y), cb = sample(comps[1], x, y) - 128, cr = sample(comps[2], x, y) - 128;
      data[o] = yy + 1.402 * cr;
      data[o + 1] = yy - 0.34414 * cb - 0.71414 * cr;
      data[o + 2] = yy + 1.772 * cb;
    }
    data[o + 3] = 255;
  }
  return { width, height, data };
}
function decodePngImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8 || buf[0] !== 0x89 || buf[1] !== 0x50)
    throw new Error("bukan PNG");
  let pos = 8, width = 0, height = 0, bitDepth = 8, colorType = 6, interlace = 0;
  const idat = []; let palette = null;
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8);
    const body = buf.slice(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      bitDepth = body[8]; colorType = body[9]; interlace = body[12];
    } else if (type === "PLTE") palette = body;
    else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  if (!width || interlace) throw new Error("PNG tidak didukung");
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels || ![8, 16].includes(bitDepth)) throw new Error("PNG tidak didukung");
  const bytesPerPixel = channels * (bitDepth / 8);
  const stride = width * bytesPerPixel;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const prev = y ? out.slice((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bytesPerPixel ? out[y * stride + x - bytesPerPixel] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= bytesPerPixel ? prev[x - bytesPerPixel] : 0;
      let v = row[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 0xff;
    }
  }
  const data = new Uint8ClampedArray(width * height * 4);
  const step = bitDepth / 8;
  for (let i = 0; i < width * height; i++) {
    const s = i * bytesPerPixel, o = i * 4;
    if (colorType === 0) { data[o] = data[o + 1] = data[o + 2] = out[s]; data[o + 3] = 255; }
    else if (colorType === 2) { data[o] = out[s]; data[o + 1] = out[s + step]; data[o + 2] = out[s + 2 * step]; data[o + 3] = 255; }
    else if (colorType === 3) {
      const pi = out[s] * 3;
      data[o] = palette?.[pi] || 0; data[o + 1] = palette?.[pi + 1] || 0; data[o + 2] = palette?.[pi + 2] || 0; data[o + 3] = 255;
    } else if (colorType === 4) { data[o] = data[o + 1] = data[o + 2] = out[s]; data[o + 3] = out[s + step]; }
    else { data[o] = out[s]; data[o + 1] = out[s + step]; data[o + 2] = out[s + 2 * step]; data[o + 3] = out[s + 3 * step]; }
  }
  return { width, height, data };
}
const decodeProfileImage = (buf) =>
  buf[0] === 0x89 ? decodePngImage(buf) : decodeJpegImage(buf);
function encodePngImage(width, height, rgba) {
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0); head.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), body])), 0);
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++)
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4)
      .copy(raw, y * (1 + width * 4) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}
// Font bitmap 5x7 (huruf besar) untuk teks di dalam banner.
const BANNER_FONT = {
  A:["01110","10001","10001","11111","10001","10001","10001"],B:["11110","10001","10001","11110","10001","10001","11110"],
  C:["01110","10001","10000","10000","10000","10001","01110"],D:["11100","10010","10001","10001","10001","10010","11100"],
  E:["11111","10000","10000","11110","10000","10000","11111"],F:["11111","10000","10000","11110","10000","10000","10000"],
  G:["01110","10001","10000","10111","10001","10001","01111"],H:["10001","10001","10001","11111","10001","10001","10001"],
  I:["01110","00100","00100","00100","00100","00100","01110"],J:["00111","00010","00010","00010","00010","10010","01100"],
  K:["10001","10010","10100","11000","10100","10010","10001"],L:["10000","10000","10000","10000","10000","10000","11111"],
  M:["10001","11011","10101","10101","10001","10001","10001"],N:["10001","11001","10101","10011","10001","10001","10001"],
  O:["01110","10001","10001","10001","10001","10001","01110"],P:["11110","10001","10001","11110","10000","10000","10000"],
  Q:["01110","10001","10001","10001","10101","10010","01101"],R:["11110","10001","10001","11110","10100","10010","10001"],
  S:["01111","10000","10000","01110","00001","00001","11110"],T:["11111","00100","00100","00100","00100","00100","00100"],
  U:["10001","10001","10001","10001","10001","10001","01110"],V:["10001","10001","10001","10001","10001","01010","00100"],
  W:["10001","10001","10001","10101","10101","11011","10001"],X:["10001","01010","00100","00100","00100","01010","10001"],
  Y:["10001","01010","00100","00100","00100","00100","00100"],Z:["11111","00001","00010","00100","01000","10000","11111"],
  "0":["01110","10001","10011","10101","11001","10001","01110"],"1":["00100","01100","00100","00100","00100","00100","01110"],
  "2":["01110","10001","00001","00010","00100","01000","11111"],"3":["11111","00010","00100","00010","00001","10001","01110"],
  "4":["00010","00110","01010","10010","11111","00010","00010"],"5":["11111","10000","11110","00001","00001","10001","01110"],
  "6":["00110","01000","10000","11110","10001","10001","01110"],"7":["11111","00001","00010","00100","01000","01000","01000"],
  "8":["01110","10001","10001","01110","10001","10001","01110"],"9":["01110","10001","10001","01111","00001","00010","01100"],
  " ":["00000","00000","00000","00000","00000","00000","00000"],"@":["01110","10001","10111","10101","10110","10000","01110"],
  ".":["00000","00000","00000","00000","00000","01100","01100"],",":["00000","00000","00000","00000","01100","00100","01000"],
  ":":["00000","01100","01100","00000","01100","01100","00000"],"-":["00000","00000","00000","01110","00000","00000","00000"],
  "/":["00001","00010","00010","00100","01000","01000","10000"],"(":["00010","00100","01000","01000","01000","00100","00010"],
  ")":["01000","00100","00010","00010","00010","00100","01000"],"+":["00000","00100","00100","01110","00100","00100","00000"],
  _:["00000","00000","00000","00000","00000","00000","11111"],"!":["00100","00100","00100","00100","00100","00000","00100"],
  "?":["01110","10001","00001","00110","00100","00000","00100"],"'":["00100","00100","01000","00000","00000","00000","00000"],
  "#":["01010","01010","11111","01010","11111","01010","01010"],"%":["11001","11010","00010","00100","01000","01011","10011"],
  "&":["01100","10010","10100","01000","10101","10010","01101"],"=":["00000","00000","11111","00000","11111","00000","00000"],
  "|":["00100","00100","00100","00100","00100","00100","00100"],"[":["00111","00010","00010","00010","00010","00010","00111"],
  "]":["11100","01000","01000","01000","01000","01000","11100"],"{":["00011","00010","00010","01100","00010","00010","00011"],
  "}":["11000","01000","01000","00110","01000","01000","11000"],"*":["00000","10101","01110","11111","01110","10101","00000"],
  "~":["00000","00000","01001","10110","00000","00000","00000"],"^":["00100","01010","10001","00000","00000","00000","00000"],
  "$":["00100","01111","10100","01110","00101","11110","00100"],";":["00000","01100","01100","00000","01100","00100","01000"],
  "<":["00010","00100","01000","10000","01000","00100","00010"],">":["01000","00100","00010","00001","00010","00100","01000"],
  "\\":["10000","01000","01000","00100","00010","00010","00001"],
};
const bannerTextClean = (v) => String(v ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .split("").map((ch) => SMALL_CAPS_MAP[ch] || ch).join("")
  .replace(/[^A-Za-z0-9 @.,:\-\/()+_!?#%&'=\[\]{}*~^$;<>|\\]/g, " ")
  .replace(/\s+/g, " ").trim();
function drawIdBanner(info, photo) {
  const W = ID_BANNER_W, H = ID_BANNER_H;
  const px = new Uint8ClampedArray(W * H * 4);
  const accent = info.color?.rgb || [255, 82, 165];
  const setPx = (x, y, r, g, b, a = 255) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const o = (y * W + x) * 4, alpha = a / 255;
    px[o] = r * alpha + px[o] * (1 - alpha);
    px[o + 1] = g * alpha + px[o + 1] * (1 - alpha);
    px[o + 2] = b * alpha + px[o + 2] * (1 - alpha);
    px[o + 3] = 255;
  };
  // Latar gelap dengan glow warna profil, mirip kartu referensi.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = x / W * 0.55 + y / H * 0.45, o = (y * W + x) * 4;
    px[o] = 10 + 18 * t; px[o + 1] = 11 + 10 * (1 - t); px[o + 2] = 24 + 28 * t; px[o + 3] = 255;
  }
  const glow = (cx, cy, radius, rgb, strength) => {
    for (let y = Math.max(0, cy - radius); y < Math.min(H, cy + radius); y++)
      for (let x = Math.max(0, cx - radius); x < Math.min(W, cx + radius); x++) {
        const d = Math.hypot(x - cx, y - cy) / radius;
        if (d < 1) setPx(x, y, rgb[0], rgb[1], rgb[2], Math.round(strength * (1 - d) * (1 - d)));
      }
  };
  glow(1160, 40, 430, accent, 82);
  glow(80, 700, 360, [70, 90, 255], 46);
  const rect = (x0, y0, w, h, r, g, b, a = 255) => {
    for (let y = Math.round(y0); y < y0 + h; y++) for (let x = Math.round(x0); x < x0 + w; x++) setPx(x, y, r, g, b, a);
  };
  const roundedRect = (x0, y0, w, h, radius, r, g, b, a = 255) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const cx = Math.max(x0 + radius, Math.min(x, x0 + w - radius - 1));
      const cy = Math.max(y0 + radius, Math.min(y, y0 + h - radius - 1));
      if (Math.hypot(x - cx, y - cy) <= radius) setPx(x, y, r, g, b, a);
    }
  };
  const circle = (cx, cy, radius, r, g, b, a = 255) => {
    for (let y = cy - radius; y <= cy + radius; y++)
      for (let x = cx - radius; x <= cx + radius; x++)
        if (Math.hypot(x - cx, y - cy) <= radius) setPx(x, y, r, g, b, a);
  };
  const ring = (cx, cy, radius, width, rgb) => {
    for (let y = cy - radius - width; y <= cy + radius + width; y++)
      for (let x = cx - radius - width; x <= cx + radius + width; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= radius + width && d > radius) setPx(x, y, rgb[0], rgb[1], rgb[2]);
      }
  };
  const clean = bannerTextClean;
  const charScale = (ch, scale) => /[a-z]/.test(ch) ? Math.max(1, Math.round(scale * 0.78)) : scale;
  const textWidth = (text, scale) => [...clean(text)].reduce((sum, ch) => sum + 6 * charScale(ch, scale), 0);
  const drawText = (text, x, y, scale, rgb) => {
    let cx = x;
    for (const ch of clean(text)) {
      const cs = charScale(ch, scale);
      const glyph = BANNER_FONT[ch.toUpperCase()] || BANNER_FONT["?"];
      const yOff = y + (7 * scale - 7 * cs);
      for (let row = 0; row < 7; row++) for (let col = 0; col < 5; col++)
        if (glyph[row][col] === "1") rect(cx + col * cs, yOff + row * cs, cs, cs, rgb[0], rgb[1], rgb[2]);
      cx += 6 * cs;
    }
    return cx - x;
  };
  const fitText = (text, scale, maxW) => {
    let t = clean(text);
    while (t.length > 3 && textWidth(t, scale) > maxW) t = t.slice(0, -1);
    return t;
  };
  // Kartu utama.
  roundedRect(48, 34, W - 96, H - 86, 34, 24, 27, 43, 238);
  roundedRect(48, 34, W - 96, 4, 2, accent[0], accent[1], accent[2], 110);
  // Foto profil lingkaran kiri + ring warna profil.
  const pcx = 252, pcy = 356, prad = 150;
  ring(pcx, pcy, prad, 7, accent);
  for (let y = pcy - prad; y <= pcy + prad; y++)
    for (let x = pcx - prad; x <= pcx + prad; x++) {
      if (Math.hypot(x - pcx, y - pcy) > prad) continue;
      if (photo?.width && photo?.height) {
        const side = Math.min(photo.width, photo.height);
        const sx = Math.floor((photo.width - side) / 2 + (x - (pcx - prad)) / (prad * 2) * side);
        const sy = Math.floor((photo.height - side) / 2 + (y - (pcy - prad)) / (prad * 2) * side);
        const so = (Math.min(photo.height - 1, Math.max(0, sy)) * photo.width +
          Math.min(photo.width - 1, Math.max(0, sx))) * 4;
        setPx(x, y, photo.data[so], photo.data[so + 1], photo.data[so + 2]);
      } else {
        const t = (x - (pcx - prad)) / (prad * 2);
        setPx(x, y, 50 + accent[0] * 0.35 * t, 190 - 70 * t, 215 - 40 * t);
      }
    }
  if (!photo?.width) {
    const initials = clean(info.bannerName || bannerDisplayName(info.name, info.username))
      .replace(/^@/, "").split(/\s+/).filter(Boolean).slice(0, 2)
      .map((w) => w.replace(/^[^A-Za-z0-9]+/, "")[0] || "").join("").toUpperCase() || "-";
    drawText(initials, pcx - textWidth(initials, 13) / 2, pcy - 46, 13, [255, 255, 255]);
  }
  // Judul + garis aksen.
  drawText(info.title || "TELEGRAM CARD ID", 452, 62, 5, [245, 247, 255]);
  rect(452, 112, 150, 4, accent[0], accent[1], accent[2]);
  rect(602, 112, 560, 2, 90, 96, 125, 170);
  const status = info.status || "User Normal";
  const bannerName = info.bannerName || bannerDisplayName(info.name, info.username);
  const displayName = status === "User Normal" ? bannerName : `${bannerName} [${status.toUpperCase()}]`;
  const rows = info.rows || [
    ["NAMA LENGKAP", displayName, [245, 247, 255]],
    ["USER ID", info.id, accent],
    ["USERNAME", info.username, [245, 247, 255]],
    ["DATA CENTER", info.dc, accent],
    ["WARNA PROFIL", info.colorName || "Pink", [245, 247, 255]],
    ["PREMIUM ACCOUNT", info.premium, [245, 247, 255]],
    ["STATUS AKUN", status, status === "User Normal" ? [245, 247, 255] : [255, 82, 82]],
    ["ESTIMASI BUAT", info.estimate || info.year, [245, 247, 255]],
  ];
  let ry = 132;
  for (const [label, value, rgb] of rows) {
    roundedRect(452, ry, 712, 52, 10, 38, 42, 62, 235);
    drawText(label, 478, ry + 17, 2, [165, 172, 198]);
    const valueX = 748;
    drawText(fitText(value, 3, label === "WARNA PROFIL" ? 150 : 392), valueX, ry + 14, 3, rgb);
    if (label === "WARNA PROFIL") {
      let dx = 948;
      for (const c of PROFILE_COLORS) {
        circle(dx, ry + 26, 10, c.rgb[0], c.rgb[1], c.rgb[2]);
        if (c.id === (info.accentColorId ?? info.color?.id)) ring(dx, ry + 26, 13, 3, [255, 255, 255]);
        dx += 30;
      }
    }
    ry += 60;
  }
  const footer = "ID CARD BY FIKMOTION";
  drawText(footer, (W - textWidth(footer, 2)) / 2, H - 42, 2, [150, 156, 180]);
  return { width: W, height: H, data: px };
}
async function fetchProfilePhotoPixels(u, fileIdOverride) {
  const fileId = fileIdOverride || await fetchProfilePhotoFileId(u);
  if (!fileId || !cfg.token) return null;
  const file = await tg("getFile", { file_id: fileId });
  if (!file?.file_path || (file.file_size && file.file_size > 8 * 1024 * 1024)) return null;
  const r = await fetch(`https://api.telegram.org/file/bot${cfg.token}/${file.file_path}`,
    { signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
  return decodeProfileImage(buf);
}
async function sendIdBannerPhoto(chatId, png, caption, rows) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", cleanDisplay(caption));
  form.append("parse_mode", "HTML");
  form.append("reply_markup", JSON.stringify(kb(rows)));
  form.append("photo", new Blob([png], { type: "image/png" }), "kartu-id-fikmotion.png");
  const r = await fetch(`https://api.telegram.org/bot${cfg.token}/sendPhoto`, { method: "POST", body: form });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error("sendPhoto: " + (j.description || r.status));
  return j.result;
}
// Kartu ID sebagai Rich Message beneran (v1.24.1): banner PNG nempel
// sebagai blok foto di dalam rich message lewat media binding
// tg://photo?id=card + InputMediaPhoto attach://card (multipart),
// diikuti judul, quote, tabel data, dan footer WIB. Caption foto
// plain hanya fallback bila rich media ditolak Telegram.
function idCardRichHtml(info, pairs) {
  return `<img src="tg://photo?id=card" alt="${esc(info.title || "TELEGRAM CARD ID")}">` +
    richDoc(richTitle(info.title || "TELEGRAM CARD ID"),
      richQuote("Kartu ID Telegram. Ketuk ID untuk menyalin, atau pakai tombol Salin di bawah."),
      richKv(pairs),
      richFooter(nowWIB(Date.now())));
}
async function sendIdCardRich(chatId, png, richHtml, rows) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("rich_message", JSON.stringify(richMessage(richWithButtons(richHtml, rows),
    [{ id: "card", media: { type: "photo", media: "attach://card" } }])));
  form.append("card", new Blob([png], { type: "image/png" }), "kartu-id-fikmotion.png");
  const r = await fetch(`https://api.telegram.org/bot${cfg.token}/sendRichMessage`,
    { method: "POST", body: form });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error("sendRichMessage: " + (j.description || r.status));
  return j.result;
}
async function deliverIdCard(chatId, png, richHtml, caption, rows) {
  try { return await sendIdCardRich(chatId, png, richHtml, rows); }
  catch (e) {
    console.error("[cek-id] rich media gagal, fallback sendPhoto:", String(e?.message || e).slice(0, 160));
    return sendIdBannerPhoto(chatId, png, caption, rows);
  }
}
// Menu Cek ID (v1.22.4): kartu ID sendiri atau user lain.
// Transfer Limit hanya ada di menu Fitur, tidak lagi di kartu ID.
// Catatan resolve username: jalur bot biasa hanya bisa getChat
// @username untuk channel/supergroup/bot publik dan user yang sudah
// dikenal bot. Username user pribadi yang belum pernah interaksi
// tidak bisa di-resolve dari username saja; solusinya cache user
// dikenal, forward pesan target, share kontak target, ID numerik,
// atau jalur MTProto opsional bila admin mengaktifkannya sendiri.
async function showIdMenu(chatId, msgId, u) {
  const rows = [
    [btn("Cek ID Saya", "myid", "success"), btn("Cek ID User Lain", "idother")],
    [btn("Pilih User / Bot / Group / Channel", "idpicker", "success")],
    backRow("features"),
  ];
  const rich = richDoc(richTitle("Cek ID Telegram"),
    richQuote("Lihat kartu ID kamu, atau cek kartu ID pengguna Telegram lain."),
    richKv([["Cek ID Saya", "Kartu ID akun kamu"],
      ["Cek ID User Lain", "Kirim @username, ID Telegram, forward pesan target, atau share kontak target"],
      ["Pilih Chat", "Pilih user, bot, group, atau channel dari daftar kontak Telegram kamu"]]),
    richP("Kartu berisi foto profil, nama, ID, username, data center, warna profil, Premium, status akun, dan estimasi tanggal buat."),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Cek ID Telegram</b>\nLihat kartu ID kamu, atau cek pengguna lain.\nPilih di bawah.`;
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}

// Picker kontak/chat bawaan Telegram (v1.23.0): reply keyboard dengan
// KeyboardButtonRequestUsers / KeyboardButtonRequestChat. User memilih
// dari daftar kontak/chat Telegram-nya sendiri, hasilnya datang sebagai
// users_shared / chat_shared. Ini jalur paling gampang untuk user
// pribadi, bot, group, dan channel tanpa ketik username.
const ID_PICKER_REQUESTS = { user: 9101, bot: 9102, group: 9103, channel: 9104 };
function idPickerKeyboard() {
  return {
    keyboard: [
      [{ text: "Pilih User", request_users: { request_id: ID_PICKER_REQUESTS.user,
        user_is_bot: false, max_quantity: 1, request_name: true,
        request_username: true, request_photo: true } },
       { text: "Pilih Bot", request_users: { request_id: ID_PICKER_REQUESTS.bot,
        user_is_bot: true, max_quantity: 1, request_name: true,
        request_username: true, request_photo: true } }],
      [{ text: "Pilih Group", request_chat: { request_id: ID_PICKER_REQUESTS.group,
        chat_is_channel: false, bot_is_member: false, request_title: true,
        request_username: true, request_photo: true } },
       { text: "Pilih Channel", request_chat: { request_id: ID_PICKER_REQUESTS.channel,
        chat_is_channel: true, bot_is_member: false, request_title: true,
        request_username: true, request_photo: true } }],
      [{ text: "Batal" }],
    ],
    resize_keyboard: true, one_time_keyboard: true,
    input_field_placeholder: "Pilih user, bot, group, atau channel",
  };
}
const removeReplyKeyboard = { remove_keyboard: true };
async function showIdPicker(chatId, msgId, u) {
  const text = `<b>Pilih Chat</b>\nTekan tombol di bawah, lalu pilih dari daftar Telegram kamu:\n` +
    `<b>Pilih User</b> untuk kontak, <b>Pilih Bot</b> untuk bot, ` +
    `<b>Pilih Group</b> untuk group, <b>Pilih Channel</b> untuk channel.\n` +
    `Tekan <b>Batal</b> untuk kembali.`;
  let m;
  try {
    m = await tg("sendRichMessage", { chat_id: chatId,
      rich_message: richScreenMessage(richDoc(richTitle("Pilih Chat"),
        richP("Tekan tombol di bawah, lalu pilih dari daftar Telegram kamu."),
        richList(["Pilih User untuk kontak", "Pilih Bot untuk bot",
          "Pilih Group untuk group", "Pilih Channel untuk channel",
          "Tekan Batal untuk kembali"]),
        richFooter(nowWIB(Date.now()))), null),
      reply_markup: idPickerKeyboard() });
    cacheBannerFileId(m);
  } catch {
    m = await tg("sendMessage", { chat_id: chatId, text: cleanDisplay(text),
      parse_mode: "HTML", disable_web_page_preview: true, reply_markup: idPickerKeyboard() });
  }
  pending.set(u.id, { type: "id_picker", msgId: m?.message_id || null });
  if (msgId && msgId !== m?.message_id) { try { await tg("deleteMessage", { chat_id: chatId, message_id: msgId }); } catch {} }
  return m;
}
async function cancelIdPicker(chatId, u) {
  pending.delete(u.id);
  await tg("sendMessage", { chat_id: chatId, text: "Picker ditutup.",
    reply_markup: removeReplyKeyboard }).catch(() => {});
  return showIdMenu(chatId, null, u);
}
const sharedPhotoFileId = (photo) => {
  const sizes = Array.isArray(photo) ? photo : [];
  const picked = sizes.find((x) => (x.width || 0) >= 320) || sizes[sizes.length - 1];
  return picked?.file_id || null;
};
function rawChatId(chatId) {
  const s = String(chatId);
  if (s.startsWith("-100")) return Number(s.slice(4)) || 0;
  return Math.abs(Number(chatId) || 0);
}
function chatTypeLabel(type, fallbackKind) {
  if (type === "channel") return "Channel";
  if (type === "supergroup") return "Supergroup";
  if (type === "group") return "Group";
  return fallbackKind === "channel" ? "Channel" : "Group";
}
function chatIdCardInfo(shared, chat, members, dcId, fallbackKind) {
  const id = chat?.id ?? shared.chat_id;
  const title = chat?.title || shared.title || "-";
  const username = chat?.username || shared.username || "";
  const type = chatTypeLabel(chat?.type, fallbackKind);
  const accentRaw = chat?.profile_accent_color_id != null && chat.profile_accent_color_id >= 0
    ? chat.profile_accent_color_id : chat?.accent_color_id;
  const color = profileColorFor(accentRaw, rawChatId(id));
  const est = estimateAccount(rawChatId(id)); const estimate = est.label;
  const dc = dcId ? `DC - ${dcId}` : "DC tidak terdeteksi";
  const memberLabel = members == null ? "Tidak diketahui" : String(members);
  const nameLabel = type === "Channel" ? "NAMA CHANNEL" : "NAMA GROUP";
  return {
    title: type === "Channel" ? "TELEGRAM CHANNEL ID" : "TELEGRAM GROUP ID",
    name: title, bannerName: bannerDisplayName(title, username),
    username: username ? "@" + username : "-", id: String(id),
    dcId, dc, color, colorName: color.name, accentColorId: color.id,
    type, members: memberLabel, estimate, estimateWindow: est.windowLabel,
    estimateConfidence: est.confidence, year: estimate, status: type,
    rows: [
      [nameLabel, bannerDisplayName(title, username), [245, 247, 255]],
      ["CHAT ID", String(id), color.rgb],
      ["USERNAME", username ? "@" + username : "-", [245, 247, 255]],
      ["DATA CENTER", dc, color.rgb],
      ["WARNA PROFIL", color.name, [245, 247, 255]],
      ["TIPE", type, [245, 247, 255]],
      ["JUMLAH MEMBER", memberLabel, [245, 247, 255]],
      ["ESTIMASI BUAT", estimate, [245, 247, 255]],
    ],
  };
}
async function showChatIdCard(chatId, requester, shared, fallbackKind) {
  const sharedFileId = sharedPhotoFileId(shared.photo);
  const [chat, members] = await Promise.all([
    tg("getChat", { chat_id: shared.chat_id }).catch(() => null),
    tg("getChatMembersCount", { chat_id: shared.chat_id }).catch(() => null),
  ]);
  const chatFileIds = [chat?.photo?.big_file_id, chat?.photo?.small_file_id, sharedFileId].filter(Boolean);
  const dcId = chatFileIds.map(dcFromFileId).find(Boolean) || null;
  const info = chatIdCardInfo(shared, chat, members, dcId, fallbackKind);
  const rows = [[copyBtn("Salin ID", info.id)]];
  if (info.username !== "-") rows[0].push(copyBtn("Salin Username", info.username));
  rows.push([btn("Pilih Chat", "idpicker", "success"), btn("Cek ID Saya", "myid")],
    [btn("Kembali", "idmenu"), btn("Fitur", "features")]);
  const caption = `<b>${info.title}</b>\nChat ID: <code>${info.id}</code>\n` +
    `Data Center: <b>${esc(info.dc)}</b> | Tipe: <b>${esc(info.type)}</b> | ` +
    `Member: <b>${esc(info.members)}</b>\nEstimasi Buat: <b>${esc(info.estimate)}</b>\n` +
    `Ketuk ID untuk menyalin, atau pakai tombol Salin di bawah.`;
  const target = { id: shared.chat_id, name: info.name };
  try {
    if (!cfg.token) throw new Error("token belum diisi");
    const pixels = await fetchProfilePhotoPixels(target, chatFileIds[0]).catch(() => null);
    const banner = drawIdBanner(info, pixels);
    const png = encodePngImage(banner.width, banner.height, banner.data);
    const rich = idCardRichHtml(info, [
      [info.type === "Channel" ? "Nama Channel" : "Nama Group", info.name],
      ["Chat ID", info.id], ["Username", info.username], ["Data Center", info.dc],
      ["Warna Profil", info.colorName], ["Tipe", info.type],
      ["Jumlah Member", info.members], ["Estimasi Buat", info.estimate],
      ["Rentang Kemungkinan", info.estimateWindow], ["Keyakinan Estimasi", info.estimateConfidence]]);
    return await deliverIdCard(chatId, png, rich, caption, rows);
  } catch {
    try {
      const photo = chatFileIds[0] || DASHBOARD_BANNER_URL;
      return await tg("sendPhoto", { chat_id: chatId, photo,
        caption: cleanDisplay(caption), parse_mode: "HTML", reply_markup: kb(rows) });
    } catch {
      const rich = richDoc(richTitle(info.title),
        richKv(info.rows.map(([label, value]) => [label, String(value)])),
        richP("Ketuk ID untuk menyalin, atau pakai tombol Salin di bawah."),
        richFooter(nowWIB(Date.now())));
      return sendRichWithBanner(chatId, rich, caption, rows);
    }
  }
}
async function handleSharedIdPick(msg, u) {
  const chatId = msg.chat.id;
  pending.delete(u.id);
  // Tutup reply keyboard picker dulu; kartu dikirim sebagai foto inline.
  await tg("sendMessage", { chat_id: chatId, text: "Memproses pilihan kamu...",
    reply_markup: removeReplyKeyboard }).catch(() => {});
  if (msg.users_shared) {
    const shared = msg.users_shared;
    const picked = Array.isArray(shared.users) ? shared.users[0] : null;
    if (!picked?.user_id) return showIdLookupError(chatId, null,
      "Pilihan user tidak terbaca. Coba Pilih Chat lagi.");
    const isBotPick = shared.request_id === ID_PICKER_REQUESTS.bot;
    const raw = { id: picked.user_id, first_name: picked.first_name,
      last_name: picked.last_name, username: picked.username, is_bot: isBotPick };
    rememberKnownUser(raw, "picker");
    const registered = db.users[String(picked.user_id)];
    const target = { id: picked.user_id,
      name: [picked.first_name, picked.last_name].filter(Boolean).join(" ") || registered?.name || "-",
      username: picked.username || registered?.username || "",
      isPremium: registered ? !!registered.isPremium : undefined,
      premiumKnown: !!registered, isBot: isBotPick,
      status: isBotPick ? "Bot" : "" };
    return showIdCard(chatId, null, u, target, {
      premiumKnown: !!registered || Number(picked.user_id) === Number(u.id),
      status: isBotPick ? "Bot" : undefined,
      fileId: sharedPhotoFileId(picked.photo),
    });
  }
  if (msg.chat_shared) {
    const shared = msg.chat_shared;
    if (!shared.chat_id) return showIdLookupError(chatId, null,
      "Pilihan chat tidak terbaca. Coba Pilih Chat lagi.");
    const kind = shared.request_id === ID_PICKER_REQUESTS.channel ? "channel" : "group";
    return showChatIdCard(chatId, u, shared, kind);
  }
  return null;
}
async function showIdOtherPrompt(chatId, msgId, u) {
  const rows = [[btn("Batal", "idmenu")], backRow("features")];
  const rich = richDoc(richTitle("Cek ID User Lain"),
    richP("Kirim salah satu cara ini ke chat ini:"),
    richList(["@username pengguna Telegram", "ID Telegram numerik",
      "Forward pesan dari target ke bot ini", "Share kontak target ke bot ini"], true),
    richKv([["Contoh username", "@archivefikk"], ["Contoh link", "t.me/archivefikk"],
      ["Contoh ID", "8647070655"]]),
    richQuote("Username user pribadi yang belum pernah interaksi dengan bot ini kadang tidak bisa di-resolve Telegram dari username saja. Kalau itu terjadi, forward pesan target atau share kontaknya, bot langsung bisa membuat kartunya."),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Cek ID User Lain</b>\nKirim <code>@username</code>, ID Telegram, forward pesan dari target, atau share kontak target ke chat ini.\nContoh: <code>@archivefikk</code>, <code>t.me/archivefikk</code>, atau ID <code>8647070655</code>.`;
  const m = msgId ? await editRich(chatId, msgId, rich, text, rows) : await sendRich(chatId, rich, text, rows);
  pending.set(u.id, { type: "id_other_input", msgId: m?.message_id || msgId || null });
  return m;
}
function parseIdLookupInput(text) {
  let raw = String(text || "").trim();
  if (!raw || /\s/.test(raw)) return null;
  raw = raw.replace(/^https?:\/\//i, "").replace(/^(?:www\.)?t\.me\//i, "").replace(/^@/, "");
  raw = raw.split(/[/?#]/)[0];
  if (/^\d{1,16}$/.test(raw)) {
    const id = Number(raw);
    return id > 0 ? { kind: "id", id } : null;
  }
  if (/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(raw)) return { kind: "username", username: raw };
  return null;
}
function idTargetFromKnown(known, chat = null) {
  const registered = db.users[String(known.id)] || null;
  return {
    ok: true,
    target: { id: known.id, name: known.name || registered?.name || "-",
      username: known.username || registered?.username || "",
      isPremium: known.premiumSignal === true || registered?.isPremium === true ? true
        : (known.premiumKnown || registered) ? false : undefined,
      premiumKnown: !!(known.premiumKnown || registered),
      isBot: !!known.isBot, dcId: known.dcId || null, status: known.status || "" },
    chat, premiumKnown: !!(known.premiumKnown || registered),
    dcId: known.dcId || null, status: known.status || "",
  };
}
async function resolveKnownIdTarget(known) {
  let chat = null;
  try { chat = await tg("getChat", { chat_id: known.id }); } catch {}
  if (chat && chat.type && chat.type !== "private")
    return { ok: false, error: "Itu channel atau grup, bukan akun pengguna. Kartu ID hanya bisa untuk pengguna atau bot Telegram." };
  const fresh = chat ? normalizeKnownUser(chat, "getChat") : null;
  const premiumSignal = fresh?.premiumSignal === true || known.premiumSignal === true ? true
    : fresh?.premiumSignal != null ? fresh.premiumSignal : known.premiumSignal;
  return idTargetFromKnown(fresh ? { ...known, ...fresh, name: fresh.name || known.name,
    username: fresh.username || known.username, dcId: known.dcId || fresh.dcId,
    isPremium: premiumSignal === true, premiumSignal, premiumKnown: premiumSignal != null } : known, chat);
}
// Jalur MTProto opsional: hanya jalan bila admin mengisi sendiri
// TELEGRAM_API_ID + TELEGRAM_API_HASH di config panel DAN paket
// telegram terpasang. Paket telegram (GramJS) adalah dependency
// OPSIONAL: hanya di-require lazy di dalam resolver ini, dibungkus
// try/catch. Startup, polling, menu, dan Cek ID jalur bot biasa wajib
// tetap jalan walau paket itu tidak ada di panel (kasus panel lama
// tanpa node_modules). Paket hilang = Premium "Tidak diketahui" +
// petunjuk khusus admin, tidak pernah crash.
let mtprotoClientPromise = null;
let mtprotoResolverForTest = null;
let telegramRequireForTest = null;
function _setMtprotoResolverForTest(fn) { mtprotoResolverForTest = fn || null; }
function _setTelegramRequireForTest(fn) { telegramRequireForTest = fn || null; }
function telegramPackagePresent() {
  if (telegramRequireForTest) {
    try { telegramRequireForTest("telegram"); telegramRequireForTest("telegram/sessions"); return true; }
    catch { return false; }
  }
  try {
    require.resolve("telegram", { paths: [__dirname] });
    require.resolve("telegram/sessions", { paths: [__dirname] });
    return true;
  } catch { return false; }
}
function loadTelegramGramjs() {
  try {
    const req = telegramRequireForTest || require;
    const gram = req("telegram");
    const sessions = req("telegram/sessions");
    if (!gram?.TelegramClient || !gram?.Api || !sessions?.StringSession)
      return { ok: false, error: "paket telegram tidak lengkap" };
    return { ok: true, TelegramClient: gram.TelegramClient, TgApi: gram.Api, StringSession: sessions.StringSession };
  } catch (e) {
    return { ok: false, error: String(e?.code || e?.message || e).slice(0, 120) };
  }
}
function mtprotoStatus() {
  const packagePresent = telegramPackagePresent();
  const configPresent = !!(cfg.telegramApiId && cfg.telegramApiHash);
  return { packagePresent, configPresent, ready: packagePresent && configPresent };
}
function mtprotoAdminHint() {
  const st = mtprotoStatus();
  if (st.ready) return "";
  if (!st.packagePresent)
    return "Catatan admin: paket telegram belum terpasang, jadi Premium user lain tampil Tidak diketahui. Bot tetap jalan normal dan memasang npm install telegram@^2.26.22 otomatis saat start/update; bila belum terpasang juga, tekan Menu Admin > Pasang Paket Premium (tanpa console panel).";
  return "Catatan admin: konfigurasi MTProto belum lengkap di config.js panel, jadi Premium user lain tampil Tidak diketahui. Bot tetap jalan normal.";
}
// Self-check startup: hanya status ada/tidak, tidak pernah nilai secret.
function startupSelfCheckLines() {
  const st = mtprotoStatus();
  return [
    `[startup] Versi bot: ${BOT_VERSION}`,
    `[startup] Paket telegram (GramJS): ${st.packagePresent ? "terpasang" : "tidak ada (opsional, bot tetap jalan)"}`,
    `[startup] Konfigurasi MTProto: ${st.configPresent ? "terisi" : "belum diisi (opsional)"}`,
    `[startup] Deteksi Premium MTProto: ${st.ready ? "siap" : "nonaktif, Premium user lain bisa tampil Tidak diketahui"}`,
  ];
}
function logStartupSelfCheck(logFn) {
  const log = logFn || ((m) => console.log(m));
  for (const line of startupSelfCheckLines()) log(line);
  return mtprotoStatus();
}
function normalizeMtprotoUser(raw, username) {
  if (!raw || typeof raw !== "object") return null;
  const id = Number(String(raw.id?.toString?.() ?? raw.id ?? ""));
  if (!id) return null;
  const usernames = Array.isArray(raw.usernames) ? raw.usernames.map((x) => x?.username).filter(Boolean) : [];
  const foundUsername = raw.username || usernames[0] || username || "";
  const status = raw.scam ? "Scam" : raw.fake ? "Fake" : raw.restricted ? "Restricted" : raw.bot ? "Bot" : "";
  // Objek User MTProto: flag premium hanya terisi bila Premium, jadi
  // ketiadaannya adalah false eksplisit, bukan tidak diketahui.
  return normalizeKnownUser({ id, first_name: raw.firstName || raw.first_name,
    last_name: raw.lastName || raw.last_name, username: foundUsername,
    is_bot: !!raw.bot, is_premium: !!raw.premium, premiumKnown: true,
    premiumCheckedAt: Date.now(),
    emojiStatus: !!raw.emojiStatus, verified: !!raw.verified,
    accentColorId: raw.color?.color ?? raw.accentColorId ?? null,
    profileAccentColorId: raw.profileColor?.color ?? raw.profileAccentColorId ?? null,
    dcId: raw.photo?.dcId || raw.photo?.dc_id || null,
    status }, "mtproto");
}
const MTPROTO_TIMEOUT_MS = 15000;
function withTimeout(promise, ms, label) {
  return Promise.race([promise, new Promise((_, reject) =>
    setTimeout(() => reject(new Error(label + " timeout")), ms).unref?.())]);
}
async function getMtprotoClient() {
  if (!mtprotoClientPromise) {
    mtprotoClientPromise = (async () => {
      const loaded = loadTelegramGramjs();
      if (!loaded.ok) throw new Error("paket telegram belum terpasang (" + loaded.error + ")");
      const { TelegramClient, TgApi, StringSession } = loaded;
      // Session BOT (botAuthToken), bukan userbot/akun pribadi.
      const client = new TelegramClient(new StringSession(cfg.telegramSession || ""),
        Number(cfg.telegramApiId), cfg.telegramApiHash,
        { connectionRetries: 2, timeout: 10, autoReconnect: true });
      client.setLogLevel?.("none");
      await withTimeout(client.start({ botAuthToken: cfg.token }), MTPROTO_TIMEOUT_MS, "MTProto login");
      return { client, TgApi };
    })().catch((e) => { mtprotoClientPromise = null; throw e; });
  }
  return mtprotoClientPromise;
}
async function disconnectMtproto() {
  if (!mtprotoClientPromise) return;
  const pendingClient = mtprotoClientPromise;
  mtprotoClientPromise = null;
  try { const { client } = await pendingClient; await client.disconnect(); } catch {}
}
async function resolveUsernameViaMtproto(username) {
  username = String(username || "").trim().replace(/^@/, "");
  if (!username) return null;
  try {
    if (mtprotoResolverForTest) {
      const raw = await mtprotoResolverForTest(username);
      if (!raw) return null;
      const known = raw.id && raw.username !== undefined && raw.name !== undefined
        ? normalizeKnownUser({ ...raw, premiumCheckedAt: Date.now() }, "mtproto")
        : normalizeMtprotoUser(raw, username);
      if (known) rememberKnownUser(known, "mtproto");
      return known;
    }
    if (!cfg.telegramApiId || !cfg.telegramApiHash || !cfg.token) return null;
    if (!telegramPackagePresent()) {
      console.error("[cek-id] paket telegram belum terpasang, Premium tampil Tidak diketahui. Bot tetap jalan.");
      return null;
    }
    const { client, TgApi } = await withTimeout(getMtprotoClient(), MTPROTO_TIMEOUT_MS, "MTProto connect");
    const result = await withTimeout(
      client.invoke(new TgApi.contacts.ResolveUsername({ username })),
      MTPROTO_TIMEOUT_MS, "MTProto resolve");
    const users = Array.isArray(result?.users) ? result.users : [];
    const raw = users.find((x) => String(x?.username || "").toLowerCase() === username.toLowerCase()) || users[0];
    const known = normalizeMtprotoUser(raw, username);
    if (known) rememberKnownUser(known, "mtproto");
    return known;
  } catch (e) {
    // Jangan pernah log api_hash/session/token; pesan error saja.
    console.error("[cek-id] jalur MTProto gagal:", String(e?.message || e).slice(0, 160));
    return null;
  }
}
const unresolvedUsernameError = (username) =>
  `Username @${username} belum bisa di-resolve bot ini. Telegram tidak mengizinkan bot mencari user pribadi dari username saja bila user itu belum pernah interaksi dengan bot ini, jadi username-nya mungkin tetap ada. Solusinya: forward pesan target ke bot ini, share kontak target, kirim ID Telegram numeriknya, atau target pernah start bot ini dulu.`;
async function resolveIdTarget(input, requester) {
  const parsed = typeof input === "string" ? parseIdLookupInput(input) : input;
  if (!parsed) return { ok: false, error: "Format tidak valid. Kirim @username, t.me/username, ID Telegram, forward pesan target, atau share kontak target." };
  if (parsed.kind === "user" && parsed.user) {
    const known = rememberKnownUser(parsed.user, parsed.source || "forward") || normalizeKnownUser(parsed.user);
    if (!known) return { ok: false, error: "Pengguna dari pesan/kontak itu tidak bisa dibaca. Coba forward pesan lain dari target atau kirim ID Telegram-nya." };
    if (Number(known.id) === Number(requester.id))
      return { ok: true, target: requester, chat: null, premiumKnown: true, isSelf: true };
    return resolveKnownIdTarget(known);
  }
  if (parsed.kind === "id" && Number(parsed.id) === Number(requester.id))
    return { ok: true, target: requester, chat: null, premiumKnown: true, isSelf: true };
  if (parsed.kind === "username" && requester.username &&
      parsed.username.toLowerCase() === String(requester.username).toLowerCase())
    return { ok: true, target: requester, chat: null, premiumKnown: true, isSelf: true };
  if (parsed.kind === "username") {
    // Username bot sendiri: getChat(@bot) sering gagal untuk bot
    // sendiri, jadi pakai identitas getMe yang di-cache.
    const wanted = parsed.username.toLowerCase();
    if (botUsername && wanted === botUsername.toLowerCase()) {
      const me = await ensureBotIdentity();
      if (me) return { ok: true,
        target: { id: me.id, name: [me.first_name, me.last_name].filter(Boolean).join(" ") || "Bot",
          username: me.username, isPremium: me.is_premium != null ? !!me.is_premium : undefined,
          premiumKnown: me.is_premium != null, isBot: true, status: "Bot" },
        chat: { ...me, type: "private" }, premiumKnown: me.is_premium != null, status: "Bot", isBot: true };
    }
    // User terdaftar / pernah terlihat bot: cache username -> ID.
    const known = findKnownUserByUsername(parsed.username);
    if (known) return resolveKnownIdTarget(known);
  }
  if (parsed.kind === "id") {
    const registered = db.users[String(parsed.id)];
    if (registered) return resolveKnownIdTarget(normalizeKnownUser({ ...registered, premiumKnown: true }, "terdaftar"));
    const cached = Object.values(db.knownUsers || {}).find((x) => Number(x?.id) === Number(parsed.id));
    if (cached) return resolveKnownIdTarget(normalizeKnownUser(cached, cached.source || "cache"));
  }
  let chat = null;
  try {
    chat = await tg("getChat", { chat_id: parsed.kind === "username" ? "@" + parsed.username : parsed.id });
  } catch {
    if (parsed.kind === "username") {
      const viaMtproto = await resolveUsernameViaMtproto(parsed.username);
      if (viaMtproto) return resolveKnownIdTarget(viaMtproto);
      return { ok: false, error: unresolvedUsernameError(parsed.username) };
    }
    return { ok: false, error: `ID ${parsed.id} belum bisa diakses bot ini. ID itu mungkin tetap ada, tetapi bot belum pernah bertemu akunnya. Solusinya: forward pesan target ke bot ini, share kontak target, atau target pernah start bot ini dulu.` };
  }
  if (!chat || !chat.id) return { ok: false, error: "Pengguna tidak bisa diakses bot ini. Coba forward pesan target atau share kontaknya." };
  if (chat.type && chat.type !== "private")
    return { ok: false, error: "Itu channel atau grup, bukan akun pengguna. Kartu ID hanya bisa untuk pengguna atau bot Telegram." };
  const known = rememberKnownUser({ ...chat, premiumKnown: chat.is_premium != null }, "getChat") ||
    normalizeKnownUser(chat);
  const resolved = idTargetFromKnown(known, chat);
  resolved.isSelf = Number(chat.id) === Number(requester.id);
  resolved.isBot = !!chat.is_bot;
  if (chat.is_bot) resolved.status = "Bot";
  return resolved;
}
function extractIdTargetFromMessage(msg) {
  if (!msg || typeof msg !== "object") return null;
  const origin = msg.forward_origin;
  if (origin?.type === "user" && origin.sender_user)
    return { ok: true, input: { kind: "user", user: origin.sender_user, source: "forward" } };
  if (origin?.type === "hidden_user" || msg.forward_sender_name)
    return { ok: false, error: "Pesan itu diteruskan dengan privasi forward tersembunyi, jadi pengirim aslinya tidak diberikan Telegram ke bot. Solusinya: share kontak target, kirim ID Telegram numeriknya, atau target pernah start bot ini dulu." };
  if (origin?.type === "chat" || origin?.type === "channel" || msg.forward_from_chat)
    return { ok: false, error: "Pesan itu berasal dari channel atau grup, bukan akun pengguna. Forward pesan yang dikirim langsung oleh target, atau share kontak target." };
  if (msg.forward_from)
    return { ok: true, input: { kind: "user", user: msg.forward_from, source: "forward" } };
  if (msg.contact) {
    if (msg.contact.user_id)
      return { ok: true, input: { kind: "user", source: "kontak",
        user: { id: msg.contact.user_id, first_name: msg.contact.first_name,
          last_name: msg.contact.last_name } } };
    return { ok: false, error: "Kontak itu tidak punya ID Telegram yang bisa dibaca bot, kemungkinan hanya kontak nomor telepon. Solusinya: forward pesan target ke bot ini atau kirim ID Telegram numeriknya." };
  }
  return null;
}
async function showIdLookupError(chatId, msgId, message) {
  const rows = [[btn("Coba Lagi", "idother", "success"), btn("Cek ID Saya", "myid")],
    [btn("Pilih User / Bot / Group / Channel", "idpicker", "success")], backRow("features")];
  const rich = richDoc(richTitle("Cek ID User Lain"), richQuote(message), richFooter(nowWIB(Date.now())));
  const text = `<b>Cek ID User Lain</b>\n${esc(message)}`;
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function showIdOther(chatId, msgId, u, input) {
  const resolved = await resolveIdTarget(input, u);
  if (!resolved.ok) return showIdLookupError(chatId, msgId, resolved.error);
  return showIdCard(chatId, msgId, u, resolved.target,
    { chat: resolved.chat, premiumKnown: resolved.premiumKnown, dcId: resolved.dcId, status: resolved.status });
}
async function showId(chatId, msgId, u) {
  return showIdCard(chatId, msgId, u, u, { premiumKnown: true });
}
async function showIdCard(chatId, msgId, requester, target, opts = {}) {
  const u = target;
  const data = await fetchIdCardData(u, opts).catch(() =>
    ({ info: idCardInfo(u, { chat: opts.chat, premiumKnown: opts.premiumKnown, dcId: opts.dcId, status: opts.status }), fileId: null }));
  const info = data.info;
  const rows = [[copyBtn("Salin ID", String(u.id))]];
  const username = info.username !== "-" ? info.username.slice(1) : u.username;
  if (username) rows[0].push(copyBtn("Salin Username", "@" + username));
  rows.push([btn("Cek ID Saya", "myid", "success"), btn("Cek ID User Lain", "idother")],
    [btn("Pilih User / Bot / Group / Channel", "idpicker", "success")],
    [btn("Kembali", "idmenu"), btn("Fitur", "features")]);
  const adminHint = requester && isAdmin(requester.id) && info.premium === "Tidak diketahui"
    ? mtprotoAdminHint() : "";
  const caption = `<b>TELEGRAM CARD ID</b>\n` +
    `Nama Lengkap: <b>${esc(info.name)}</b>\n` +
    `User ID: <code>${info.id}</code>\n` +
    `Username: <b>${esc(info.username)}</b>\n` +
    `Data Center: <b>${esc(info.dc)}</b>\n` +
    `Warna Profil: <b>${esc(info.colorName)}</b>\n` +
    `Premium Account: <b>${esc(info.premium)}</b>\n` +
    `Status Akun: <b>${esc(info.status)}</b>\n` +
    `Estimasi Buat: <b>${esc(info.estimate)}</b>` +
    (adminHint ? `\n\n${esc(adminHint)}` : "") +
    `\n\nKetuk ID untuk menyalin, atau pakai tombol Salin di bawah.`;
  try {
    if (!cfg.token) throw new Error("token belum diisi");
    const pixels = await fetchProfilePhotoPixels(u, data.fileId).catch(() => null);
    const banner = drawIdBanner(info, pixels);
    const png = encodePngImage(banner.width, banner.height, banner.data);
    if (msgId) { try { await tg("deleteMessage", { chat_id: chatId, message_id: msgId }); } catch {} }
    const rich = idCardRichHtml(info, [
      ["Nama Lengkap", info.name], ["User ID", info.id], ["Username", info.username],
      ["Data Center", info.dc], ["Warna Profil", info.colorName],
      ["Premium Account", info.premium], ["Status Akun", info.status],
      ["Estimasi Buat", info.estimate], ["Rentang Kemungkinan", info.estimateWindow],
      ["Keyakinan Estimasi", info.estimateConfidence],
      ...(adminHint ? [["Catatan Admin", adminHint]] : [])]);
    return await deliverIdCard(chatId, png, rich, caption, rows);
  } catch {
    try {
      const photo = data.fileId || (await fetchProfilePhotoFileId(u)) || DASHBOARD_BANNER_URL;
      if (msgId) { try { await tg("deleteMessage", { chat_id: chatId, message_id: msgId }); } catch {} }
      return await tg("sendPhoto", { chat_id: chatId, photo, caption: cleanDisplay(caption),
        parse_mode: "HTML", reply_markup: kb(rows) });
    } catch {
      const rich = richDoc(richTitle("TELEGRAM CARD ID"),
        `<p>Pengguna: ${mentionLink(u.id, info.name, username)}</p>`,
        richKv([["Nama Lengkap", info.name], ["User ID", info.id], ["Username", info.username],
          ["Data Center", info.dc], ["Warna Profil", info.colorName],
          ["Premium Account", info.premium], ["Status Akun", info.status],
          ["Estimasi Buat", info.estimate]]),
        richP("Ketuk ID untuk menyalin, atau pakai tombol Salin di bawah."),
        richFooter(nowWIB(Date.now())));
      return sendRichWithBanner(chatId, rich, caption, rows);
    }
  }
}

// ---------- layar transfer limit ----------
// Alur bertahap: username/ID penerima -> jumlah -> preview -> Submit.
// Shortcut satu baris "id jumlah" tetap diterima di langkah pertama.
async function showTransfer(chatId, msgId, u) {
  const mint = isUnlimitedTransfer(u);
  const q = quotaOf(u);
  const note = mint
    ? "Owner/Admin tanpa batas: kamu bisa transfer berapa pun, saldo tidak berkurang. Limit yang diterima penerima berlaku hari ini dan reset 00.00 WIB."
    : "Saldo transfer adalah sisa limit hari ini kamu. Limit yang diterima penerima berlaku hari ini dan reset 00.00 WIB.";
  const rich = richDoc(richTitle("Transfer Limit"),
    richP("Kirim limit ke pengguna lain bebas tanpa batas jumlah, frekuensi, biaya, dan jeda."),
    richKv([["Saldo bisa ditransfer", transferBalanceLabel(u)],
      ["Sisa limit hari ini", q.unlimited ? "Tanpa batas" : String(q.remaining)]]),
    richP(note),
    richSub("Cara Transfer"),
    richList(["Langkah 1: kirim username atau ID Telegram penerima saja.",
      "Contoh: 123456789", "Contoh: @username",
      "Penerima harus sudah pernah membuka bot ini.",
      "Langkah 2: kirim jumlah limit saja.",
      "Periksa penerima dan jumlahnya, lalu tekan Submit."], true),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Transfer Limit</b>\nKirim limit ke pengguna lain bebas tanpa batas jumlah, frekuensi, biaya, dan jeda.\n` +
    `Saldo bisa ditransfer: <b>${esc(transferBalanceLabel(u))}</b>\n${esc(note)}\n\n` +
    `Langkah 1: kirim username atau ID Telegram penerima saja.\nContoh: <code>123456789</code> atau <code>@username</code>`;
  const m = msgId ? await editRich(chatId, msgId, rich, text, [[btn("Batal", "features")]])
    : await sendRich(chatId, rich, text, [[btn("Batal", "features")]]);
  pending.set(u.id, { type: "transfer_recipient", msgId: m?.message_id || msgId || null });
  return m;
}
async function showTransferAmount(chatId, msgId, u, recipient, errorText = "") {
  const rich = richDoc(richTitle("Transfer Limit"),
    ...(errorText ? [richP(errorText)] : []),
    richP("Penerima ditemukan. Sekarang kirim jumlah limit yang mau ditransfer."),
    richKv([["Ke", `${recipient.name}${recipient.username ? " (@" + recipient.username + ")" : ""} (${recipient.id})`],
      ["Saldo bisa ditransfer", transferBalanceLabel(u)]]),
    richSub("Cara Transfer"),
    richList(["Langkah 2: kirim jumlah limit saja.", "Contoh jumlah: 100"], true),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Transfer Limit</b>\n${errorText ? esc(errorText) + "\n" : ""}` +
    `Penerima ditemukan. Sekarang kirim jumlah limit yang mau ditransfer.\n` +
    `Ke: <b>${esc(recipient.name)}</b> (<code>${recipient.id}</code>)\n` +
    `Saldo bisa ditransfer: <b>${esc(transferBalanceLabel(u))}</b>\nContoh jumlah: <code>100</code>`;
  const m = msgId ? await editRich(chatId, msgId, rich, text, [[btn("Batal", "features")]])
    : await sendRich(chatId, rich, text, [[btn("Batal", "features")]]);
  pending.set(u.id, { type: "transfer_amount", recipientId: recipient.id,
    msgId: m?.message_id || msgId || null });
  return m;
}
async function prepareTransfer(chatId, msgId, u, key, amount) {
  const recipient = findTransferRecipient(key);
  const fail = (text) => {
    const rows = [[btn("Coba Lagi", "transfer", "success")], backRow("features")];
    const rich = richDoc(richTitle("Transfer Limit"), richP(text), richFooter(nowWIB(Date.now())));
    return msgId ? editRich(chatId, msgId, rich, `<b>Transfer Limit</b>\n${esc(text)}`, rows)
      : sendRich(chatId, rich, `<b>Transfer Limit</b>\n${esc(text)}`, rows);
  };
  if (!recipient) return fail("Penerima tidak ditemukan. Penerima harus sudah pernah membuka bot ini, lalu kirim ID Telegram atau username-nya yang benar.");
  if (Number(recipient.id) === Number(u.id)) return fail("Tidak bisa transfer ke diri sendiri.");
  if (recipient.banned) return fail("Penerima sedang diblokir admin.");
  const amt = parseTransferAmount(amount);
  if (!amt) return showTransferAmount(chatId, msgId, u, recipient,
    "Jumlah tidak valid. Kirim angka bulat positif saja, contoh 100.");
  const mint = isUnlimitedTransfer(u);
  const balance = transferableBalance(u);
  if (!mint && amt > balance) return fail(`Saldo limit yang bisa ditransfer tidak cukup. Saldo kamu ${balance}, kamu mau transfer ${amt}.`);
  const token = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  pendingTransfers.set(token, { fromId: u.id, toId: recipient.id, amount: amt, expiresAt: Date.now() + 5 * 60000 });
  const rows = [[btn("Submit", `tf:ok:${token}`, "success")], [btn("Batal", `tf:no:${token}`)]];
  const rich = richDoc(richTitle("Konfirmasi Transfer Limit"),
    richKv([["Dari", `${u.name} (${u.id})`],
      ["Ke", `${recipient.name}${recipient.username ? " (@" + recipient.username + ")" : ""} (${recipient.id})`],
      ["Jumlah", `${amt} limit`],
      ["Saldo bisa ditransfer", transferBalanceLabel(u)],
      ["Saldo kamu setelah transfer", mint ? "Tanpa batas (Unlimited)" : String(balance - amt)],
      ["Berlaku penerima", "Hari ini, reset 00.00 WIB"]]),
    richP("Periksa penerima dan jumlahnya, lalu tekan Submit. Transfer yang sudah terkirim tidak bisa dibatalkan."),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Konfirmasi Transfer Limit</b>\nKe: <b>${esc(recipient.name)}</b>${recipient.username ? ` (@${esc(recipient.username)})` : ""} (<code>${recipient.id}</code>)\n` +
    `Jumlah: <b>${amt} limit</b>\nSaldo bisa ditransfer: <b>${esc(transferBalanceLabel(u))}</b>\n\n` +
    `Periksa penerima dan jumlahnya, lalu tekan Submit. Transfer yang sudah terkirim tidak bisa dibatalkan.`;
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
function dashboardTimestampLabel(ts = Date.now(), lang = curLang()) {
  const d = new Date(ts + 7 * 3600e3);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const day = d.getUTCDate(), year = d.getUTCFullYear(), m = d.getUTCMonth();
  const months = {
    id: ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"],
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
  };
  if (lang === "zh") return `🕒 ${hh}.${mm} WIB • ${year}年${m + 1}月${day}日`;
  const mon = (months[lang] || months.id)[m];
  return `🕒 ${hh}.${mm} WIB • ${day} ${mon} ${year}`;
}
const dateLabelWIB = (ts = Date.now()) => dashboardTimestampLabel(ts);
// Badge status dinamis dashboard (v1.35): maintenance menang, lalu
// gangguan dari request layanan terakhir yang gagal, selain itu normal.
function dashboardStatusBadge() {
  if (isMaintenanceActive()) return "🟡 Maintenance";
  if (serviceHealthState === "gangguan") return "🔴 Gangguan";
  return "🟢 Normal";
}
function limitProgressBar(used, daily) {
  if (!daily || daily <= 0) return "";
  const pct = Math.max(0, Math.min(100, Math.round((used / daily) * 100)));
  const filled = Math.round(pct / 10);
  return `[${"█".repeat(filled)}${"░".repeat(10 - filled)}] ${pct}%`;
}
function dashboardFrame(stage, u) {
  const q = quotaOf(u);
  const admin = isAdmin(u.id);
  const status = dashboardStatusBadge();
  const account = u.username ? `${u.name} (@${u.username})` : String(u.name || "-");
  const usage = q.unlimited ? `${q.used} / ∞` : `${q.used} / ${q.daily}`;
  const richParts = [
    `<h2>⚡ FIKMOTION PREMIUM</h2><h3>Dashboard Akun</h3>`,
    richP(status),
    richSub(`Halo, ${u.name}`),
    richP("Generate dan aktivasi Alight Motion Premium. Gratis, langsung dari Telegram."),
    richP("Pilih kategori di bawah untuk mulai."),
  ];
  const textParts = [
    `<b>⚡ FIKMOTION PREMIUM</b>\n<b>Dashboard Akun</b>\n${esc(status)}\nHalo, <b>${esc(u.name)}</b>\nGenerate dan aktivasi Alight Motion Premium. Gratis, langsung dari Telegram.`,
  ];
  if (stage >= 2) {
    richParts.push(richDetails("Info / Data", richTable(["Item", "Nilai"], [
      ["Akun", account],
      ["Role", ROLE_LABEL[u.role]],
      ["Paket / Limit", q.unlimited ? usage : `${q.remaining} tersisa dari ${q.daily} hari ini`],
      ["Total Fitur", "19 fitur"],
      ["Status Server", status],
      ["Tanggal", dashboardTimestampLabel()],
    ])));
    textParts.push(`Akun: <b>${esc(account)}</b>\nRole: <b>${ROLE_LABEL[u.role]}</b> | Status Server: <b>${esc(status)}</b>\n${esc(dashboardTimestampLabel())}`);
  }
  if (stage >= 3) {
    richParts.push(richP("━━━━━━━━━━━━"));
    richParts.push(richDetails("Info akun", richTable(["Akun", "Nilai"], [
      ["Penggunaan", q.unlimited ? usage : `${usage} ${limitProgressBar(q.used, q.daily)}`],
      ["Sisa", q.unlimited ? "Tanpa batas" : String(q.remaining)],
      ["Riwayat", `${(u.history || []).length} akun`],
      ["Reset limit", "00.00 WIB"],
    ])));
    textParts.push(`Penggunaan: <b>${esc(usage)}</b>${q.unlimited ? "" : ` ${limitProgressBar(q.used, q.daily)}`}\nRiwayat: <b>${(u.history || []).length} akun</b>`);
  }
  if (stage >= 4) {
    richParts.push(richP("━━━━━━━━━━━━"));
    richParts.push(richDetails("Panduan singkat", richList([
      "Generate: bot membuat akun baru yang Premium-nya langsung aktif. Tekan Generate, pilih provider, pilih jumlah, lalu simpan email hasil generate dan buka inbox-nya di bot untuk masuk Alight Motion.",
      "Aktivasi Email Sendiri: Premium diaktifkan ke email kamu sendiri. Tekan Aktivasi Email Sendiri, kirim email kamu, buka inbox atau spam, salin link aktivasi dari Alight Motion, lalu kirim link itu balik ke bot. Yang dikirim link, bukan kode.",
      "Bedanya: Generate adalah akun baru dari bot. Aktivasi Email Sendiri adalah email kamu sendiri yang menjadi Premium.",
      "Download TikTok: kirim /tt diikuti link TikTok, lalu pilih Video, Audio, Foto, atau Foto+Audio sebelum download.",
    ])));
    textParts.push(`<b>Panduan singkat</b>\nGenerate: akun baru Premium aktif dari bot. Aktivasi Email Sendiri: email kamu sendiri jadi Premium, kirim link aktivasi balik ke bot (link, bukan kode). Download TikTok: /tt <link>.`);
    if (db.settings.announcement) {
      richParts.push(richDetails("Pengumuman", richP(db.settings.announcement), true));
      textParts.push(`<b>Pengumuman</b>\n${esc(db.settings.announcement)}`);
    }
    if (isMaintenanceActive() && !admin) {
      richParts.push(richDetails("Maintenance", richP(maintenanceMessage()), true));
      textParts.push(`<b>Maintenance</b>\n${esc(maintenanceMessage())}`);
    }
    richParts.push(richFooter(dashboardTimestampLabel()));
  }
  return { rich: richDoc(...richParts), text: textParts.join("\n\n") };
}
async function showMenu(chatId, msgId, u) {
  // Menu utama SELALU ada banner, jalur mana pun yang membuka: /start,
  // callback Menu
  // Utama/Kembali, ganti bahasa, satpam lolos, maintenance selesai.
  if (!msgId) return sendDashboard(chatId, u);
  const view = dashboardRich(u, true);
  try {
    const out = await tg("editMessageText", {
      chat_id: chatId, message_id: msgId,
      rich_message: richScreenMessage(view.rich, view.rows),
    });
    cacheBannerFileId(out);
    return out;
  } catch (e) {
    if (isNotModified(e)) return { message_id: msgId, not_modified: true };
    // Edit rich+banner ditolak (mis. media binding tidak diterima di
    // edit): JANGAN turun ke menu tanpa banner. Hapus pesan lama lalu
    // kirim dashboard baru yang banner-nya nempel via media binding,
    // supaya menu utama selalu ada banner di jalur mana pun.
    if (bannerMediaSource() !== DASHBOARD_BANNER_URL) clearBannerFileIdCache();
    try { await tg("deleteMessage", { chat_id: chatId, message_id: msgId }); } catch {}
    return sendDashboard(chatId, u);
  }
}

// Dashboard final /start: RICH MESSAGE besar (efek membuka
// ruang setelah bubble Menu Ready hilang), bukan foto caption — pesan
// foto tidak bisa diedit teksnya sehingga tombol dashboard dulu tidak
// respon dan rich message hilang. Banner gambar disematkan di rich
// message; bila Telegram menolak gambar di rich, kirim ulang rich yang
// sama tanpa gambar (heading banner rich besar tetap ada). Plain HTML
// hanya fallback terakhir bila rich benar-benar ditolak.
const DASHBOARD_BANNER_URL = /^https:\/\//.test(cfg.bannerUrl) ? cfg.bannerUrl : "https://fikmotion.my.id/banner-bot.jpg";
// Banner WAJIB media binding tg://photo?id=banner + InputMediaPhoto,
// sama seperti kartu Cek ID. <img src="https://..."> eksternal TIDAK
// dirender Telegram (Web) walau URL-nya hidup, jadi menu tampil tanpa
// banner. Sumber media: file_id cache data.json bila ada (upload sekali
// oleh Telegram), selain itu URL banner; file_id hasil kirim pertama
// disimpan supaya kiriman berikutnya tidak fetch URL lagi.
const richBannerImg = () => `<img src="tg://photo?id=banner" alt="FIKMOTION PREMIUM">`;
function bannerMediaSource() {
  const fid = String(db.settings.bannerFileId || "").trim();
  return fid && db.settings.bannerFileUrl === DASHBOARD_BANNER_URL ? fid : DASHBOARD_BANNER_URL;
}
const bannerMediaBinding = () => [{ id: "banner",
  media: { type: "photo", media: bannerMediaSource() } }];
function extractBannerFileId(result) {
  let best = null;
  const walk = (v, depth) => {
    if (!v || typeof v !== "object" || depth > 8) return;
    if (typeof v.file_id === "string" && v.file_id)
      if (!best || (v.width || 0) >= (best.width || 0)) best = v;
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(result, 0);
  return best?.file_id || null;
}
function cacheBannerFileId(result) {
  const fid = extractBannerFileId(result);
  if (fid && (db.settings.bannerFileId !== fid || db.settings.bannerFileUrl !== DASHBOARD_BANNER_URL)) {
    db.settings.bannerFileId = fid;
    db.settings.bannerFileUrl = DASHBOARD_BANNER_URL;
    save();
  }
  return fid;
}
function clearBannerFileIdCache() {
  if (db.settings.bannerFileId || db.settings.bannerFileUrl) {
    delete db.settings.bannerFileId;
    delete db.settings.bannerFileUrl;
    save();
  }
}
function dashboardRich(u, withBanner = true) {
  const view = dashboardFrame(4, u);
  return {
    rich: (withBanner ? richBannerImg() : "") + view.rich + richP("Pilih menu di bawah."),
    text: view.text + `\n\nPilih menu di bawah.`,
    rows: userMenuRows(u), // admin juga menu user; button Menu Admin hanya tampil untuk admin
    media: withBanner ? bannerMediaBinding() : undefined,
  };
}
async function sendDashboard(chatId, u, opts = {}) {
  const apiFn = opts.apiFn || tg;
  const sendPlain = (c, t, r) => apiFn("sendMessage", {
    chat_id: c, text: cleanDisplay(tr(t)), parse_mode: "HTML",
    disable_web_page_preview: true, reply_markup: r ? kb(r) : undefined,
  });
  const withBanner = dashboardRich(u, true);
  const noBanner = dashboardRich(u, false);
  if (opts.sendRichFn) {
    try { return await opts.sendRichFn(chatId, withBanner.rich, withBanner.text, withBanner.rows); }
    catch { return opts.sendRichFn(chatId, noBanner.rich, noBanner.text, noBanner.rows); }
  }
  const sendBanner = (media) => apiFn("sendRichMessage", {
    chat_id: chatId,
    rich_message: richMessage(richScreenHtml(withBanner.rich, withBanner.rows), media),
  });
  try {
    const out = await sendBanner(withBanner.media);
    cacheBannerFileId(out);
    return out;
  } catch {
    // file_id cache basi/ditolak: buang cache, coba sekali lagi pakai
    // URL banner sebagai sumber media binding.
    if (!opts.noBanner && bannerMediaSource() !== DASHBOARD_BANNER_URL) {
      clearBannerFileIdCache();
      try {
        const out = await sendBanner(bannerMediaBinding());
        cacheBannerFileId(out);
        return out;
      } catch {}
    }
    // Media binding benar-benar ditolak: rich yang sama tanpa gambar,
    // heading banner rich besar tetap tampil. Plain HTML hanya bila
    // rich gagal total.
    return sendRichUsing(apiFn, sendPlain, chatId, noBanner.rich, noBanner.text, noBanner.rows);
  }
}

// Rich + banner untuk layar yang mendarat di menu utama /
// panduan: banner selalu ada, gambar ditolak -> rich sama tanpa gambar.
async function sendRichWithBanner(chatId, richHtml, fallbackText, rows) {
  try {
    const out = await tg("sendRichMessage", {
      chat_id: chatId,
      rich_message: richScreenMessage(richHtml, rows),
    });
    cacheBannerFileId(out);
    return out;
  } catch {
    return sendRich(chatId, richHtml, fallbackText, rows);
  }
}

// Animasi /start memakai STREAMING DRAFT (sendRichMessageDraft). Draft
// inilah yang membuat aplikasi Telegram menaikkan /start dan membuka
// ruang kosong di bawahnya, lalu teksnya muncul bertahap. Kirim lalu edit
// biasa tidak membuka ruang.
// 1) draft "Menu Almost Ready...", 2) draft_id sama diganti "Menu Ready"
// (perubahannya dianimasikan), 3) sendRichMessage dashboard menggantikan
// draft. Draft hanya ada di chat private; bila gagal, dashboard langsung
// dikirim.
const START_LOADING_TEXT = "Menu Almost Ready...";
const START_MENU_READY_TEXT = "✦ Menu Ready \u2713";
const START_LOADING_DELAY_MS = 1800;
const START_MENU_READY_DELAY_MS = 500;
function startLoadingRich(emojiId = cfg.loadingEmojiId) {
  const icon = /^\d+$/.test(String(emojiId || "")) ? `<tg-emoji emoji-id="${emojiId}">\u23F3</tg-emoji>` : "■";
  return `<p>${icon} ${START_LOADING_TEXT}</p>`;
}
let draftSeq = 0;
const nextDraftId = () => (draftSeq = (draftSeq % 2000000000) + 1);
async function showStartAnimation(chatId, u, opts = {}) {
  const apiFn = opts.apiFn || tg;
  const sleepFn = opts.sleepFn || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const draftId = nextDraftId();
  const draft = (richHtml) => apiFn("sendRichMessageDraft", {
    chat_id: chatId, draft_id: draftId, rich_message: richMessage(cleanDisplay(richHtml)),
  });
  try {
    await draft(startLoadingRich());
    await sleepFn(START_LOADING_DELAY_MS);
    await draft(`<p>${START_MENU_READY_TEXT}</p>`);
    await sleepFn(START_MENU_READY_DELAY_MS);
  } catch (e) {
    console.error("[start] animasi draft gagal:", e.message);
  }
  return sendDashboard(chatId, u, { apiFn });
}


// ---------- Download TikTok (/tt) ----------
// Alur: user kirim /tt <link> atau tombol Fitur > Download TikTok lalu
// link. Bot mengambil metadata dulu, menampilkan tombol pill di dalam
// Rich Message (Video / Audio / Foto / Foto+Audio), dan file BARU
// didownload setelah user memilih. Video lanjut ke pilihan resolusi
// yang benar-benar disediakan sumbernya (label jujur, tidak mengarang
// 1080p). Resolver gratis berurutan: TikWM, halaman TikTok langsung,
// downloader.bot (sama seperti FIKDOWNLOADER). Foto+Audio memakai
// video slideshow dari sumber bila ada; bila tidak ada dan ffmpeg
// sistem tersedia, foto+musik digabung ringan 720x1280; bila tidak
// bisa, bot jujur dan menawarkan Foto / Audio terpisah.
const TT_MAX_BYTES = 49 * 1024 * 1024;
const TT_COOLDOWN_MS = 15000;
const TT_SESSION_MS = 10 * 60000;
const TT_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ttSessions = new Map(); // token -> {userId, media, expiresAt}
const ttLastDownloadAt = new Map(); // userId -> ts
let ttResolverForTest = null;
const _setTtResolverForTest = (fn) => { ttResolverForTest = fn || null; };
function isTikTokUrl(u) {
  try {
    const url = new URL(String(u || "").trim());
    return /^https?:$/.test(url.protocol) && /(^|\.)tiktok\.com$/i.test(url.hostname)
      && !url.username && !url.password;
  } catch { return false; }
}
function extractTikTokUrl(text) {
  const m = String(text || "").match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return "";
  const clean = m[0].replace(/[)\].,;!?]+$/, "");
  return isTikTokUrl(clean) ? clean : "";
}
// Anti-SSRF untuk URL file dari resolver: hanya https publik, tanpa
// kredensial, bukan localhost / IP privat / link-local.
function isPublicHttpsUrl(u) {
  try {
    const url = new URL(String(u || ""));
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      const [a, b] = host.split(".").map(Number);
      if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224) return false;
    }
    if (host.includes(":")) return false; // literal IPv6 ditolak
    return true;
  } catch { return false; }
}
async function ttFetch(url, opts = {}, ms = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal,
      headers: { "User-Agent": TT_UA, ...(opts.headers || {}) } });
  } finally { clearTimeout(t); }
}
// Unduh file dengan batas ukuran keras + validasi redirect satu-satu.
async function ttDownloadBuffer(url, maxBytes = TT_MAX_BYTES, ms = 90000) {
  let current = String(url || "");
  for (let hop = 0; hop <= 3; hop++) {
    if (!isPublicHttpsUrl(current)) throw new Error("Link file tidak aman.");
    const res = await ttFetch(current, { redirect: "manual",
      headers: { Referer: "https://www.tiktok.com/" } }, ms);
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      try { await res.body?.cancel(); } catch {}
      if (!loc) throw new Error("Redirect file kosong.");
      current = new URL(loc, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`File ditolak server (${res.status}).`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > maxBytes) { try { await res.body?.cancel(); } catch {}
      const e = new Error("File terlalu besar."); e.code = "TT_TOO_BIG"; e.size = len; throw e; }
    const chunks = [];
    let total = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { try { await reader.cancel(); } catch {}
        const e = new Error("File terlalu besar."); e.code = "TT_TOO_BIG"; e.size = total; throw e; }
      chunks.push(Buffer.from(value));
    }
    return { buffer: Buffer.concat(chunks), size: total,
      contentType: res.headers.get("content-type") || "" };
  }
  throw new Error("Terlalu banyak redirect file.");
}
const ttSizeLabel = (n) => n > 0 ? ` (${(n / 1048576).toFixed(1)} MB)` : "";
function ttNormalize(raw) {
  const seen = new Set();
  const videos = (raw.videos || []).filter((v) => v && isPublicHttpsUrl(v.url) && !seen.has(v.url)
    && seen.add(v.url)).slice(0, 6);
  const images = [...new Set((raw.images || []).filter(isPublicHttpsUrl))].slice(0, 35);
  const music = raw.music && isPublicHttpsUrl(raw.music.url)
    ? { title: String(raw.music.title || ""), url: raw.music.url } : null;
  const slideshow = raw.slideshow && isPublicHttpsUrl(raw.slideshow.url) ? raw.slideshow : null;
  return { id: String(raw.id || ""), title: String(raw.title || "").slice(0, 300),
    author: String(raw.author || "").slice(0, 80), duration: Number(raw.duration) || 0,
    cover: isPublicHttpsUrl(raw.cover) ? raw.cover : "", videos, images, music, slideshow };
}
async function ttFromTikWM(url) {
  const endpoint = "https://www.tikwm.com/" + "ap" + "i/?url=" + encodeURIComponent(url) + "&hd=1";
  const res = await ttFetch(endpoint, {}, 20000);
  if (!res.ok) throw new Error(`TikWM ${res.status}`);
  const json = await res.json().catch(() => null);
  if (!json || json.code !== 0 || !json.data) throw new Error("TikWM gagal");
  const d = json.data;
  const images = Array.isArray(d.images) ? d.images : [];
  const isPhotoPost = images.length > 0;
  const variants = [];
  if (d.hdplay) variants.push({ label: "Original HD", url: d.hdplay, size: Number(d.hd_size) || 0 });
  if (d.play && d.play !== d.hdplay)
    variants.push({ label: isPhotoPost ? "Slideshow" : "Standar", url: d.play, size: Number(d.size) || 0 });
  if (d.wmplay && d.wmplay !== d.play)
    variants.push({ label: "Watermark", url: d.wmplay, size: Number(d.wm_size) || 0 });
  if (!variants.length && !images.length) throw new Error("TikWM kosong");
  return ttNormalize({ id: d.id, title: d.title, duration: d.duration,
    author: d.author?.unique_id ? "@" + d.author.unique_id : d.author?.nickname,
    cover: d.origin_cover || d.cover, images,
    videos: isPhotoPost ? [] : variants,
    slideshow: isPhotoPost ? (variants[0] || null) : null,
    music: { title: d.music_info?.title || "", url: d.music || "" } });
}
async function ttFromScrape(url) {
  const res = await ttFetch(url, { redirect: "follow",
    headers: { "Accept-Language": "en-US,en;q=0.9" } }, 25000);
  if (!res.ok) throw new Error(`TikTok ${res.status}`);
  const html = await res.text();
  let item = null;
  const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/);
  if (m) {
    const data = JSON.parse(m[1]);
    item = data?.["__DEFAULT_SCOPE__"]?.["webapp.video-detail"]?.itemInfo?.itemStruct || null;
  }
  if (!item) {
    const m2 = html.match(/<script id="SIGI_STATE" type="application\/json">([\s\S]*?)<\/script>/);
    if (m2) {
      const mod = JSON.parse(m2[1])?.ItemModule || {};
      const raw = Object.values(mod)[0];
      if (raw) item = { id: raw.id, desc: raw.desc,
        author: { uniqueId: raw.author, nickname: raw.nickname },
        video: { cover: raw.video?.cover, playAddr: raw.video?.playAddr,
          downloadAddr: raw.video?.downloadAddr, bitrateInfo: [], duration: raw.video?.duration },
        music: { title: raw.music?.title, playUrl: raw.music?.playUrl }, imagePost: null };
    }
  }
  if (!item) throw new Error("Data TikTok tidak ditemukan");
  const v = item.video || {};
  const byHeight = new Map();
  for (const b of v.bitrateInfo || []) {
    const u = b?.PlayAddr?.UrlList?.[0];
    if (!u) continue;
    const height = Number(b?.PlayAddr?.Height) || Number(String(b.GearName || "").match(/(\d{3,4})/)?.[1]) || 0;
    const key = height || u;
    const prev = byHeight.get(key);
    if (!prev || (b.Bitrate || 0) > prev.bitrate)
      byHeight.set(key, { label: height ? `${height}p` : "Original", height,
        bitrate: b.Bitrate || 0, url: u, size: Number(b?.PlayAddr?.DataSize) || 0 });
  }
  let variants = [...byHeight.values()].sort((a, b) => (b.height || 0) - (a.height || 0) || b.bitrate - a.bitrate);
  if (!variants.length && v.playAddr) variants = [{ label: "Original", url: v.playAddr, size: 0 }];
  const images = [];
  for (const im of item.imagePost?.images || []) {
    const u = im?.imageURL?.urlList?.[0];
    if (u) images.push(u);
  }
  if (!variants.length && !images.length) throw new Error("Media TikTok kosong");
  const isPhotoPost = images.length > 0;
  return ttNormalize({ id: item.id, title: item.desc, duration: v.duration,
    author: item.author?.uniqueId ? "@" + item.author.uniqueId : item.author?.nickname,
    cover: v.cover || v.originCover, images,
    videos: isPhotoPost ? [] : variants,
    slideshow: isPhotoPost ? (variants[0] || null) : null,
    music: { title: item.music?.title || "", url: item.music?.playUrl || "" } });
}
function ttDigUrls(obj, out = { video: [], audio: [], images: [] }, depth = 0) {
  if (!obj || depth > 6) return out;
  if (typeof obj === "string") {
    if (/\.mp4(\?|$)/i.test(obj)) out.video.push(obj);
    else if (/\.mp3(\?|$)/i.test(obj)) out.audio.push(obj);
    else if (/\.(jpe?g|webp|png)(\?|$)/i.test(obj)) out.images.push(obj);
    return out;
  }
  if (Array.isArray(obj)) { obj.forEach((x) => ttDigUrls(x, out, depth + 1)); return out; }
  if (typeof obj === "object") Object.values(obj).forEach((x) => ttDigUrls(x, out, depth + 1));
  return out;
}
async function ttFromDownloaderBot(url) {
  const endpoint = "https://downloader.bot/" + "ap" + "i/tiktok/info";
  const res = await ttFetch(endpoint, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) }, 15000);
  if (!res.ok) throw new Error(`Downloader ${res.status}`);
  const json = await res.json().catch(() => null);
  if (!json) throw new Error("Downloader tidak valid");
  const found = ttDigUrls(json);
  const d = json.data || json.result || json;
  const images = Array.isArray(d.images) && d.images.length ? d.images : [];
  if (!found.video.length && !images.length) throw new Error("Downloader kosong");
  const isPhotoPost = images.length > 0;
  return ttNormalize({ id: d.id, title: d.title || d.desc, duration: d.duration,
    author: d.author?.unique_id ? "@" + d.author.unique_id : d.author?.nickname,
    cover: d.cover || d.thumbnail || found.images[0], images,
    videos: isPhotoPost ? [] : found.video.slice(0, 3).map((u, i) => ({ label: i ? `Video ${i + 1}` : "Original", url: u, size: 0 })),
    slideshow: isPhotoPost && found.video[0] ? { label: "Slideshow", url: found.video[0], size: 0 } : null,
    music: { title: d.music?.title || "", url: found.audio[0] || d.music?.playUrl || "" } });
}
async function resolveTikTok(url) {
  if (!isTikTokUrl(url)) throw new Error("Link TikTok tidak valid. Kirim link video atau foto TikTok yang benar.");
  if (ttResolverForTest) return ttNormalize(await ttResolverForTest(url));
  const errors = [];
  for (const fn of [ttFromTikWM, ttFromScrape, ttFromDownloaderBot]) {
    try {
      const media = await fn(url);
      if (media.videos.length || media.images.length || media.slideshow) return media;
      errors.push("kosong");
    } catch (e) { errors.push(String(e?.message || e)); }
  }
  throw new Error("Semua server TikTok lagi gagal. Videonya mungkin privat, login-wall, atau lagi dibatasi TikTok. Coba lagi bentar lagi ya.");
}
// Preview /tt: media TikTok ASLI (video/foto), BUKAN banner FIKMOTION.
function ttPreview(media) {
  const v = media.videos?.[0] || media.slideshow;
  if (v?.url && isPublicHttpsUrl(v.url)) return {
    html: `<video src="tg://video?id=ttpreview"></video>`,
    opts: { noBanner: true, media: [{ id: "ttpreview", media: {
      type: "video", media: v.url, supports_streaming: true,
      ...(media.duration ? { duration: media.duration } : {}),
      ...(v.width ? { width: v.width } : {}), ...(v.height ? { height: v.height } : {}),
    } }] },
  };
  const img = media.images?.[0] || media.cover;
  if (img && isPublicHttpsUrl(img)) return {
    html: `<img src="tg://photo?id=ttpreview" alt="Preview TikTok">`,
    opts: { noBanner: true, media: [{ id: "ttpreview",
      media: { type: "photo", media: img } }] },
  };
  return { html: "", opts: { noBanner: true } };
}
const ttRich = (media, ...blocks) => ttPreview(media).html + richDoc(...blocks);
function ttChoiceRows(token, media) {
  const rows = [];
  const row1 = [];
  if (media.videos.length) row1.push(btn("Video", `tt:v:${token}`, "primary"));
  else if (media.slideshow) row1.push(btn("Video Slideshow", `tt:v:${token}`, "primary"));
  if (media.music) row1.push(btn("Audio", `tt:a:${token}`, "primary"));
  if (row1.length) rows.push(row1);
  const row2 = [];
  if (media.images.length) row2.push(btn(`Foto (${media.images.length})`, `tt:p:${token}`, "primary"));
  if (media.images.length && (media.music || media.slideshow))
    row2.push(btn("Foto+Audio", `tt:pa:${token}`, "success"));
  if (row2.length) rows.push(row2);
  rows.push([btn("Download TikTok Lain", "tt", "success")], backRow("features"));
  return rows;
}
function ttChoiceView(token, media) {
  const jenis = media.images.length ? `Foto / Slideshow (${media.images.length} foto)` : "Video";
  const kv = [["Jenis", jenis]];
  if (media.author) kv.push(["Pembuat", media.author]);
  if (media.duration) kv.push(["Durasi", `${media.duration} detik`]);
  if (media.videos.length)
    kv.push(["Resolusi video", media.videos.map((v) => v.label).join(", ")]);
  if (media.music) kv.push(["Audio", media.music.title || "MP3 tersedia"]);
  const rich = ttRich(media, richTitle("Download TikTok"),
    media.title ? richP(media.title) : "",
    richKv(kv),
    richP("Preview di atas adalah konten TikTok aslinya. Pilih yang mau didownload. File belum didownload sebelum kamu memilih."),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Download TikTok</b>\n${media.title ? esc(media.title) + "\n" : ""}` +
    `Jenis: <b>${esc(jenis)}</b>\nPilih yang mau didownload. File belum didownload sebelum kamu memilih.`;
  return { rich, text, rows: ttChoiceRows(token, media), opts: ttPreview(media).opts };
}
function ttResolutionRows(token, media) {
  const variants = media.videos.length ? media.videos : (media.slideshow ? [media.slideshow] : []);
  const rows = [];
  for (let i = 0; i < variants.length; i += 2)
    rows.push(variants.slice(i, i + 2).map((v, j) =>
      btn(`${v.label}${ttSizeLabel(v.size)}`, `tt:vr:${token}:${i + j}`, "primary")));
  rows.push([btn("Kembali ke Pilihan", `tt:back:${token}`, "success")], backRow("features"));
  return rows;
}
async function showTtPrompt(chatId, msgId, u) {
  const rich = richDoc(richTitle("Download TikTok"),
    richP("Kirim link TikTok ke chat ini, atau pakai perintah /tt diikuti link."),
    richList(["Video: lanjut pilih resolusi yang tersedia.",
      "Audio: musiknya saja format MP3.",
      "Foto: semua foto slideshow dikirim sebagai album.",
      "Foto+Audio: video slideshow foto dengan musiknya."]),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Download TikTok</b>\nKirim link TikTok ke chat ini, atau pakai perintah /tt diikuti link.`;
  const rows = [[btn("Batal", "features")]];
  const m = msgId ? await editRich(chatId, msgId, rich, text, rows)
    : await sendRich(chatId, rich, text, rows);
  pending.set(u.id, { type: "tt_link", msgId: m?.message_id || msgId || null });
  return m;
}
async function startTtDownload(chatId, msgId, u, rawText) {
  const url = extractTikTokUrl(rawText);
  if (!url) {
    const rich = richDoc(richTitle("Download TikTok"),
      richP("Link TikTok tidak valid. Kirim link video atau foto TikTok yang benar."),
      richFooter(nowWIB(Date.now())));
    const rows = [[btn("Coba Lagi", "tt", "success")], backRow("features")];
    return msgId ? editRich(chatId, msgId, rich, "<b>Link TikTok tidak valid.</b>", rows)
      : sendRich(chatId, rich, "<b>Link TikTok tidak valid.</b>", rows);
  }
  const waitMs = TT_COOLDOWN_MS - (Date.now() - (ttLastDownloadAt.get(u.id) || 0));
  if (!isAdmin(u.id) && waitMs > 0) {
    const rich = richDoc(richTitle("Download TikTok"),
      richP(`Tunggu ${Math.ceil(waitMs / 1000)} detik sebelum download TikTok lagi.`),
      richFooter(nowWIB(Date.now())));
    return msgId ? editRich(chatId, msgId, rich, "<b>Tunggu sebentar ya.</b>", [backRow("features")])
      : sendRich(chatId, rich, "<b>Tunggu sebentar ya.</b>", [backRow("features")]);
  }
  let progressMsgId = msgId || null;
  const progressRich = richDoc(richTitle("Download TikTok"),
    richP("Mengambil info dari TikTok..."), richFooter(nowWIB(Date.now())));
  if (progressMsgId) await editRich(chatId, progressMsgId, progressRich, "<b>Mengambil info dari TikTok...</b>");
  else {
    const m = await sendRich(chatId, progressRich, "<b>Mengambil info dari TikTok...</b>");
    progressMsgId = m?.message_id || null;
  }
  try {
    const media = await resolveTikTok(url);
    const token = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    ttSessions.set(token, { userId: u.id, media, expiresAt: Date.now() + TT_SESSION_MS });
    for (const [k, v] of ttSessions) if (v.expiresAt < Date.now()) ttSessions.delete(k);
    const view = ttChoiceView(token, media);
    return progressMsgId ? editRich(chatId, progressMsgId, view.rich, view.text, view.rows, view.opts)
      : sendRich(chatId, view.rich, view.text, view.rows, view.opts);
  } catch (e) {
    const msg = String(e?.message || "Download TikTok gagal.");
    const rich = richDoc(richTitle("Download TikTok Gagal"), richP(msg), richFooter(nowWIB(Date.now())));
    const rows = [[btn("Coba Lagi", "tt", "success")], backRow("features")];
    return progressMsgId ? editRich(chatId, progressMsgId, rich, `<b>Download TikTok Gagal</b>\n${esc(msg)}`, rows)
      : sendRich(chatId, rich, `<b>Download TikTok Gagal</b>\n${esc(msg)}`, rows);
  }
}
// Kirim video tidak punya parameter HD/SD (qualities hanya info baca).
// HD dicapai dengan varian resolusi tertinggi pilihan user, file asli
// tanpa kompres ulang, supports_streaming + width/height/duration/cover.
async function ttUpload(chatId, method, field, filename, buffer, mime, caption, extra = {}) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append(field, new Blob([buffer], { type: mime }), filename);
  if (caption) form.append("caption", caption.slice(0, 1000));
  if (method === "sendVideo") {
    form.append("supports_streaming", "true");
    if (extra.duration) form.append("duration", String(extra.duration));
    if (extra.width) form.append("width", String(extra.width));
    if (extra.height) form.append("height", String(extra.height));
    if (extra.cover && isPublicHttpsUrl(extra.cover)) form.append("cover", extra.cover);
  }
  const r = await fetch(`https://api.telegram.org/bot${cfg.token}/${method}`,
    { method: "POST", body: form });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`${method}: ${j.description || r.status}`);
  return j.result;
}
let ttFfmpegChecked = null;
function ttSystemFfmpeg() {
  if (ttFfmpegChecked !== null) return ttFfmpegChecked;
  try {
    const r = spawnSync("ffmpeg", ["-version"], { timeout: 5000 });
    ttFfmpegChecked = r.status === 0 ? "ffmpeg" : "";
  } catch { ttFfmpegChecked = ""; }
  return ttFfmpegChecked;
}
async function ttMergePhotoAudio(media) {
  const ffmpeg = ttSystemFfmpeg();
  if (!ffmpeg) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fiktt-"));
  try {
    const imgs = media.images.slice(0, 10);
    const files = [];
    for (let i = 0; i < imgs.length; i++) {
      const { buffer } = await ttDownloadBuffer(imgs[i], 15 * 1024 * 1024, 60000);
      const f = path.join(dir, `img${i}.jpg`);
      fs.writeFileSync(f, buffer);
      files.push(f);
    }
    const audio = await ttDownloadBuffer(media.music.url, 20 * 1024 * 1024, 60000);
    const audioFile = path.join(dir, "audio.mp3");
    fs.writeFileSync(audioFile, audio.buffer);
    const per = Math.max(2, Math.min(6, Math.floor((media.duration || imgs.length * 3) / imgs.length) || 3));
    const listFile = path.join(dir, "list.txt");
    fs.writeFileSync(listFile, files.map((f) => `file '${f}'\nduration ${per}`).join("\n")
      + `\nfile '${files[files.length - 1]}'\n`);
    const outFile = path.join(dir, "out.mp4");
    const args = ["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-i", audioFile,
      "-vf", "scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
      "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-shortest",
      "-movflags", "+faststart", outFile];
    await new Promise((resolve, reject) => {
      const child = spawn(ffmpeg, args, { stdio: "ignore" });
      const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch {}
        reject(new Error("Gabung foto+audio timeout.")); }, 120000);
      child.on("error", (e) => { clearTimeout(timer); reject(e); });
      child.on("close", (code) => { clearTimeout(timer);
        code === 0 ? resolve() : reject(new Error("Gabung foto+audio gagal.")); });
    });
    const buffer = fs.readFileSync(outFile);
    if (buffer.length > TT_MAX_BYTES) { const e = new Error("File terlalu besar.");
      e.code = "TT_TOO_BIG"; e.size = buffer.length; throw e; }
    return buffer;
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}
async function ttDeliver(chatId, msgId, u, token, kind, variantIndex = 0) {
  const session = ttSessions.get(token);
  if (!session || Number(session.userId) !== Number(u.id) || session.expiresAt < Date.now()) {
    const rich = richDoc(richTitle("Download TikTok"),
      richP("Sesi download kedaluwarsa. Kirim link TikTok lagi ya."), richFooter(nowWIB(Date.now())));
    const rows = [[btn("Download TikTok", "tt", "success")], backRow("features")];
    return editRich(chatId, msgId, rich, "<b>Sesi download kedaluwarsa.</b>", rows);
  }
  const media = session.media;
  const waitMs = TT_COOLDOWN_MS - (Date.now() - (ttLastDownloadAt.get(u.id) || 0));
  if (!isAdmin(u.id) && waitMs > 0) {
    const view = ttChoiceView(token, media);
    return editRich(chatId, msgId,
      ttRich(media, richTitle("Download TikTok"),
        richP(`Tunggu ${Math.ceil(waitMs / 1000)} detik sebelum download lagi.`), richFooter(nowWIB(Date.now()))),
      "<b>Tunggu sebentar ya.</b>", view.rows, view.opts);
  }
  ttLastDownloadAt.set(u.id, Date.now());
  const label = { video: "Video", audio: "Audio", photo: "Foto", photoaudio: "Foto+Audio" }[kind] || kind;
  await editRich(chatId, msgId,
    ttRich(media, richTitle("Download TikTok"), richKv([["Jenis", label], ["Status", "Mengunduh dari TikTok..."]]),
      richFooter(nowWIB(Date.now()))),
    `<b>Mengunduh dari TikTok...</b>\nJenis: <b>${esc(label)}</b>`, undefined, ttPreview(media).opts);
  const doneRows = [[btn("Download Lagi", `tt:back:${token}`, "success"),
    btn("Download TikTok Lain", "tt", "primary")], backRow("features")];
  const finish = (note) => editRich(chatId, msgId,
    ttRich(media, richTitle("Download selesai"), richKv([["Jenis", label], ["Status", note]]),
      richFooter(nowWIB(Date.now()))),
    `<b>Download selesai</b>\nJenis: <b>${esc(label)}</b>`, doneRows, ttPreview(media).opts);
  const tooBig = (url, size) => editRich(chatId, msgId,
    ttRich(media, richTitle("Download TikTok"),
      richP(`File-nya ${size ? (size / 1048576).toFixed(1) + " MB, " : ""}melewati batas kirim Telegram 49 MB. Buka link file-nya langsung ya.`),
      richFooter(nowWIB(Date.now()))),
    "<b>File terlalu besar untuk Telegram.</b> Buka link file-nya langsung ya.",
    [...(url && isPublicHttpsUrl(url) ? [[urlBtn("Buka File", url, "success")]] : []), ...doneRows],
    ttPreview(media).opts);
  try {
    if (kind === "video") {
      const variants = media.videos.length ? media.videos : (media.slideshow ? [media.slideshow] : []);
      const v = variants[variantIndex] || variants[0];
      if (!v) throw new Error("Video tidak tersedia untuk postingan ini.");
      if (v.size > TT_MAX_BYTES) return tooBig(v.url, v.size);
      const { buffer } = await ttDownloadBuffer(v.url);
      await ttUpload(chatId, "sendVideo", "video", "tiktok-fikmotion.mp4", buffer, "video/mp4",
        media.title || "Video TikTok",
        { duration: media.duration, width: v.width, height: v.height, cover: media.cover });
    } else if (kind === "audio") {
      if (!media.music) throw new Error("Audio tidak tersedia untuk postingan ini.");
      const { buffer } = await ttDownloadBuffer(media.music.url);
      await ttUpload(chatId, "sendAudio", "audio", "tiktok-fikmotion.mp3", buffer, "audio/mpeg",
        media.music.title || "Audio TikTok");
    } else if (kind === "photo") {
      if (!media.images.length) throw new Error("Foto tidak tersedia untuk postingan ini.");
      const imgs = media.images.slice(0, 10);
      const buffers = [];
      for (const img of imgs) buffers.push((await ttDownloadBuffer(img, 15 * 1024 * 1024, 60000)).buffer);
      if (buffers.length === 1) {
        await ttUpload(chatId, "sendPhoto", "photo", "tiktok-fikmotion.jpg", buffers[0], "image/jpeg",
          media.title || "Foto TikTok");
      } else {
        const form = new FormData();
        form.append("chat_id", String(chatId));
        const group = buffers.map((b, i) => {
          form.append(`photo${i}`, new Blob([b], { type: "image/jpeg" }), `tiktok-${i + 1}.jpg`);
          return { type: "photo", media: `attach://photo${i}`,
            ...(i === 0 ? { caption: (media.title || "Foto TikTok").slice(0, 1000) } : {}) };
        });
        form.append("media", JSON.stringify(group));
        const r = await fetch(`https://api.telegram.org/bot${cfg.token}/sendMediaGroup`,
          { method: "POST", body: form });
        const j = await r.json().catch(() => ({}));
        if (!j.ok) throw new Error(`sendMediaGroup: ${j.description || r.status}`);
      }
      if (media.images.length > 10)
        await send(chatId, `Foto yang dikirim 10 pertama dari ${media.images.length} foto.`);
    } else if (kind === "photoaudio") {
      if (media.slideshow) {
        if (media.slideshow.size > TT_MAX_BYTES) return tooBig(media.slideshow.url, media.slideshow.size);
        const { buffer } = await ttDownloadBuffer(media.slideshow.url);
        await ttUpload(chatId, "sendVideo", "video", "tiktok-slideshow-fikmotion.mp4", buffer,
          "video/mp4", media.title || "Foto+Audio TikTok",
          { duration: media.duration, cover: media.images[0] || media.cover });
      } else {
        const buffer = await ttMergePhotoAudio(media);
        if (!buffer) {
          const view = ttChoiceView(token, media);
          return editRich(chatId, msgId,
            ttRich(media, richTitle("Download TikTok"),
              richP("Foto+Audio belum bisa digabung di server ini dan sumbernya tidak memberi video slideshow. Download Foto dan Audio terpisah ya."),
              richFooter(nowWIB(Date.now()))),
            "<b>Foto+Audio belum bisa digabung di server ini.</b> Download Foto dan Audio terpisah ya.",
            view.rows, view.opts);
        }
        await ttUpload(chatId, "sendVideo", "video", "tiktok-foto-audio-fikmotion.mp4", buffer,
          "video/mp4", media.title || "Foto+Audio TikTok",
          { duration: media.duration, cover: media.images[0] || media.cover });
      }
    } else throw new Error("Pilihan download tidak dikenal.");
    logAct(u, "tiktok:download", label);
    logChannelBg(userEventLog("Download TikTok", u, [["Jenis", label]]));
    return finish("File terkirim di atas.");
  } catch (e) {
    if (e?.code === "TT_TOO_BIG") {
      const variants = media.videos.length ? media.videos : (media.slideshow ? [media.slideshow] : []);
      const url = kind === "audio" ? media.music?.url
        : kind === "photo" ? media.images[0]
        : (variants[variantIndex] || variants[0])?.url;
      return tooBig(url, e.size);
    }
    const msg = String(e?.message || "Download gagal.");
    const view = ttChoiceView(token, media);
    return editRich(chatId, msgId,
      ttRich(media, richTitle("Download TikTok Gagal"), richP(msg), richFooter(nowWIB(Date.now()))),
      `<b>Download TikTok Gagal</b>\n${esc(msg)}`, view.rows, view.opts);
  }
}

const GUIDE = `<b>Cara Penggunaan</b>

<b>1. Generate Akun Premium</b>
Tekan Generate, pilih provider, pilih jumlah (1 sampai ${MAX_BULK}). Akun dibuat dan Premium langsung aktif. Hasil berisi email dan tombol Buka Inbox di Bot, Buka di Provider, Salin Email, dan Salin Link Inbox. Inbox bisa dibaca langsung di Telegram, lengkap dengan kode dan link aktivasi. Simpan emailnya, itu akun kamu.

<b>2. Aktivasi Email Sendiri</b>
Tekan Aktivasi Email Sendiri, kirim alamat email kamu. Link aktivasi dikirim ke email itu. Buka inbox atau spam, salin link aktivasi dari Alight Motion, lalu kirim link itu balik ke bot ini. Yang dikirim link, bukan kode. Premium langsung aktif di email kamu sendiri. Bedanya dengan Generate: Generate membuat akun baru dari bot, Aktivasi Email Sendiri membuat email kamu sendiri jadi Premium.

<b>3. Cek Status Premium</b>
Kirim alamat email, bot memeriksa riwayat akun kamu di bot ini.

<b>4. Bonus Harian, Redeem, Leaderboard</b>
Di menu Fitur ada Klaim Bonus Harian untuk bonus limit tiap hari plus streak, Kode Redeem untuk menukar kode dari admin jadi poin atau bonus limit (kode baru diumumkan otomatis ke semua user dengan button Copy Kode + Redeem manual), dan Leaderboard peringkat Referral, Generate, Aktivasi Email Sendiri, dan Poin dengan tombol kategori serta Back dan Next.

<b>5. Mini Game Gratis</b>
Di menu Fitur ada Mini Game Gratis: Dadu Kecil/Besar, Mahjong Tile, Tebak Angka, Batu Gunting Kertas, dan Kuis Kilat. Mainnya gratis tanpa taruhan, kalah tidak mengurangi limit. Menang dapat +2 bonus limit hari ini, maksimal 3 kemenangan berhadiah per hari dengan jeda 30 menit antar hadiah.

<b>6. Transfer Limit dan Cek ID</b>
Di menu Fitur ada Transfer Limit untuk mengirim limit ke pengguna lain bebas tanpa batas jumlah, frekuensi, biaya, dan jeda. Kirim username atau ID Telegram penerima, lalu kirim jumlahnya, periksa preview, lalu tekan Submit. Cek ID menampilkan kartu ID kamu atau pengguna lain via username, berisi foto profil, nama, ID, username, data center, warna profil, status Premium, status akun, dan estimasi tanggal buat. Saat maintenance aktif, semua fitur ditahan total untuk user biasa sampai selesai, hanya tombol Coba Lagi dan pilihan bahasa yang bisa dipakai. Admin tetap bisa memakai bot.

<b>7. Download TikTok</b>
Kirim /tt diikuti link TikTok, atau tekan Fitur lalu Download TikTok dan kirim link-nya. Bot menampilkan pilihan dulu sebelum download: Video (lanjut pilih resolusi yang tersedia), Audio MP3, Foto untuk postingan foto/slideshow, dan Foto+Audio untuk video slideshow berisi foto dengan musiknya. File di atas 49 MB tidak bisa dikirim Telegram, bot memberi link file-nya sebagai gantinya.

<b>Limit</b>
User 10 per hari, Reseller 500 per hari, Partner 1.500 per hari, Admin tanpa batas. Sekali generate maksimal ${MAX_BULK} akun, jeda antar generate ${db.settings.cooldownSec} detik. Limit reset 00.00 WIB.

<b>Catatan</b>
Proses generate biasanya sekitar 30-60 detik per akun. Akun hasil generate tidak memakai kata sandi, masuk Alight Motion memakai email tersebut dan kode atau link dari inbox-nya. Jangan bagikan inbox kamu ke orang lain.`;
const FAQ = `<b>Tanya Jawab</b>

<b>Apakah gratis?</b>
Ya. FIKMOTION gratis untuk user.

<b>Provider apa yang dipilih?</b>
Semua provider sama-sama menghasilkan akun Premium. Kalau satu provider gagal, coba provider lain atau Random.

<b>Generate gagal, limit kepotong?</b>
Tidak. Limit hanya berkurang untuk akun yang berhasil dibuat.

<b>Magic link tidak masuk?</b>
Periksa folder spam atau promosi, tunggu 1 sampai 2 menit, lalu kirim ulang dari menu Aktivasi.

<b>Mini game mengurangi limit?</b>
Tidak. Mini game gratis tanpa taruhan. Kalah atau seri tidak mengurangi limit, menang berhadiah dapat +2 bonus limit hari ini sesuai batas harian dan jeda hadiah.

<b>Download TikTok bagaimana?</b>
Kirim /tt diikuti link TikTok. Pilih Video, Audio, Foto, atau Foto+Audio. Untuk Video, pilih resolusi dulu sebelum file didownload.

<b>Yang dikirim ke bot link atau kode aktivasi?</b>
Link aktivasi, bukan kode. Salin link dari email Alight Motion lalu kirim ke bot.

<b>Mau limit lebih besar?</b>
Tekan Minta Naik Role. Admin memeriksa dan memutuskan.

<b>Akun bisa dipakai di berapa perangkat?</b>
Ikuti ketentuan Alight Motion. Simpan email dan inbox kamu baik-baik.`;

// ---------- state input ----------
const pending = new Map(); // userId -> {type, ...}

// ---------- aksi user ----------
// Concurrency: lock hanya per-user (user sama tidak dobel proses upstream),
// user berbeda jalan paralel. Batas global wajar anti-spam supaya upstream
// tidak dibanjiri; handler menu/callback user lain tidak pernah menunggu.
const MAX_CONCURRENT_OPS = 8;
const activeOps = new Map(); // userId -> {type, startedAt}
function tryAcquireOp(userId, type) {
  if (activeOps.has(userId)) return "self";
  if (activeOps.size >= MAX_CONCURRENT_OPS) return "full";
  activeOps.set(userId, { type, startedAt: Date.now() });
  return "ok";
}
const releaseOp = (userId) => { activeOps.delete(userId); };
// Progress + Stop Generate (v1.35): akun diproses satu per satu supaya
// progress naik tiap akun selesai dan Stop bisa membatalkan akun
// BERIKUTNYA. Request yang sedang jalan tidak pernah diklaim batal:
// hasilnya tetap ditunggu, disimpan, dan dihitung limitnya.
const activeGenerations = new Map(); // userId -> state generate berjalan
function generateProgressBar(done, total) {
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0;
  const filled = Math.round(pct / 10);
  return `[${"█".repeat(filled)}${"░".repeat(10 - filled)}] ${pct}%`;
}
function generateProgressView(state) {
  const bar = generateProgressBar(state.done, state.total);
  const status = state.cancelled ? "Stop diterima, menunggu akun yang sedang diproses..." : "Memproses...";
  return {
    rich: richDoc(richTitle("Memproses Generate"),
      richP(bar),
      richKv([["Provider", state.provider], ["Progress", `${state.done} dari ${state.total}`],
        ["Berhasil", String(state.success)], ["Gagal", String(state.failed)],
        ["Status", status], ["Estimasi", "30-60 detik per akun"]]),
      richP("Stop menghentikan akun berikutnya. Akun yang sedang diproses tidak bisa dibatalkan dan tetap ditunggu hasilnya."),
      richFooter(dashboardTimestampLabel())),
    text: `<b>Memproses Generate</b>\n${bar}\nProgress: <b>${state.done} dari ${state.total}</b> | Berhasil: <b>${state.success}</b> | Gagal: <b>${state.failed}</b>\nProvider: ${esc(state.provider)}\nStop menghentikan akun berikutnya. Akun yang sedang diproses tidak bisa dibatalkan dan tetap ditunggu hasilnya.`,
    rows: [[btn("Stop / Batal", `genstop:${state.token}`, "danger")]],
  };
}
function requestGenerateStop(userId, token) {
  const state = activeGenerations.get(Number(userId));
  if (!state || state.token !== token) return null;
  state.cancelled = true;
  return state;
}
async function doGenerate(chatId, msgId, u, provider, total) {
  const acq = tryAcquireOp(u.id, "generate");
  if (acq === "self")
    return edit(chatId, msgId, `<b>Masih Diproses</b>\nGenerate kamu sebelumnya masih berjalan. Tunggu sampai selesai ya.`, [backRow()]);
  if (acq === "full")
    return edit(chatId, msgId, `<b>Server Sibuk</b>\nBanyak pengguna sedang generate. Coba lagi sebentar lagi.`, [[btn("Coba Lagi", `gen:${provider}:${total}`)], backRow()]);
  try { return await doGenerateInner(chatId, msgId, u, provider, total); }
  finally { releaseOp(u.id); }
}
async function doGenerateInner(chatId, msgId, u, provider, total) {
  const genStartedAt = Date.now();
  const q = quotaOf(u);
  const genWarn = (note) => logGenerateConsole("peringatan", u, { provider, total,
    durationMs: Date.now() - genStartedAt, remaining: remainingText(q), note });
  if (isMaintenanceActive() && !isAdmin(u.id)) { genWarn("Maintenance aktif");
    return edit(chatId, msgId, `<b>Maintenance</b>\n${esc(maintenanceMessage())}`, [backRow()]); }
  if (db.settings.providers[provider] === false) { genWarn("Provider dinonaktifkan admin");
    return edit(chatId, msgId, `Provider <b>${esc(provider)}</b> sedang dinonaktifkan admin. Pilih provider lain.`, [[btn("Pilih Provider Lain", "gen")], backRow()]); }
  const wait = db.settings.cooldownSec - Math.floor((Date.now() - u.lastGenerateAt) / 1000);
  if (!isAdmin(u.id) && u.lastGenerateAt && wait > 0) { genWarn(`Cooldown, tunggu ${wait} detik`);
    return edit(chatId, msgId, `Tunggu <b>${wait} detik</b> sebelum generate lagi.`, [[btn("Coba Lagi", `gen:${provider}:${total}`)], backRow()]); }
  if (!q.unlimited && total > q.remaining) { genWarn("Limit hari ini tidak cukup");
    return edit(chatId, msgId, `Limit tidak cukup. Sisa hari ini <b>${q.remaining}</b>, kamu meminta <b>${total}</b>.`, [backRow()]); }
  if (!serviceConfigured()) { genWarn("Layanan belum dikonfigurasi admin");
    return edit(chatId, msgId, `Layanan belum dikonfigurasi admin. Coba lagi nanti.`, [backRow()]); }
  // "random" diwujudkan lokal dari provider konkret yang aktif, supaya
  // provider yang dimatikan admin tidak pernah kepilih upstream.
  let actualProvider = provider;
  if (provider === "random") {
    const pool = PROVIDERS.filter((x) => x !== "random" && db.settings.providers[x] !== false);
    if (!pool.length) { genWarn("Semua provider dinonaktifkan admin");
      return edit(chatId, msgId, `Semua provider sedang dinonaktifkan admin.`, [backRow()]); }
    actualProvider = pool[Math.floor(Math.random() * pool.length)];
  }
  const state = { token: crypto.randomBytes(6).toString("hex"), userId: u.id,
    provider: actualProvider, total, done: 0, success: 0, failed: 0, cancelled: false };
  activeGenerations.set(u.id, state);
  try {
    const showProgress = async () => {
      const view = generateProgressView(state);
      await editRich(chatId, msgId, view.rich, view.text, view.rows).catch(() => {});
    };
    await showProgress();
    u.lastGenerateAt = Date.now(); save();
    logGenerateConsole("proses", u, { provider: actualProvider, total, remaining: remainingText(q) });
    // Log channel generate hanya saat BERHASIL; proses/gagal tidak masuk log.
    const accounts = [];
    const failures = [];
    let unknown = 0;
    while (state.done < total) {
      if (state.cancelled) break;
      let res;
      try { res = await serviceRequest("generate", { total: 1, provider: actualProvider }, 180000); }
      catch {
        unknown++; state.failed++; state.done++;
        failures.push("Koneksi timeout. Bot tidak mencoba ulang otomatis karena akun mungkin tetap terproses.");
        logAct(u, "generate", `${actualProvider} timeout pada akun ${state.done}/${total}`, false, { provider: actualProvider });
        await showProgress();
        break; // jangan tumpuk akun tak-pasti berikutnya
      }
      const parsed = parseBulk(res.status, res.data, actualProvider);
      if (parsed.ok && parsed.accounts.length) {
        const got = parsed.accounts.slice(0, total - accounts.length);
        for (const a of got) {
          accounts.push(a);
          // Simpan + hitung limit SEGERA per akun: Stop/crash sesudah ini
          // tidak menghilangkan akun yang sudah berhasil.
          u.usedToday++; u.totalUsed++; u.generateCount = (u.generateCount || 0) + 1;
          u.history = [{ ts: Date.now(), email: a.email, inbox: a.inbox_link || null,
            provider: a.provider || actualProvider, premium: a.premium !== false }, ...u.history].slice(0, 200);
        }
        save();
        state.success += got.length;
        state.done += got.length;
      } else {
        state.failed++; state.done++;
        failures.push(parsed.error || "Permintaan tidak bisa diproses. Coba lagi nanti.");
      }
      await showProgress();
      // Error fatal: akun berikutnya hampir pasti gagal juga, berhenti.
      if (!parsed.ok && [401, 402, 429, 503].includes(res.status)) break;
      if (!parsed.ok && res.status >= 500) break;
    }
    const cancelled = state.cancelled && state.done < total;
    const cancelledCount = cancelled ? total - state.done : 0;
    const q2 = quotaOf(u);
    if (!accounts.length) {
      const error = failures[0] || "Permintaan tidak bisa diproses. Coba lagi nanti.";
      logAct(u, "generate", `${actualProvider} x${total} ${cancelled ? "dibatalkan" : "gagal"}: ${error}`, false, { provider: actualProvider });
      logGenerateConsole(cancelled ? "peringatan" : "gagal", u, { provider: actualProvider, total, successCount: 0,
        durationMs: Date.now() - genStartedAt, remaining: remainingText(q2),
        note: cancelled ? `Dibatalkan user, ${cancelledCount} akun tidak diproses` : error });
      if (!cancelled && !isAdmin(u.id)) notifyAdminsBg(
        richDoc(richTitle("Generate Gagal"), richKv([["Pengguna", `${u.name} (${u.id})`], ["Provider", actualProvider], ["Jumlah", String(total)], ["Error", error]])),
        `<b>Generate gagal</b>\n${esc(u.name)} (${u.id})\n${esc(actualProvider)} x${total}: ${esc(error)}`);
      const title = cancelled ? "Generate Dibatalkan" : "Generate Gagal";
      return editRich(chatId, msgId,
        richDoc(richTitle(title), richP(generateProgressBar(state.done, total)),
          richQuote(error), richP("Limit bot tidak dipotong. Bot tidak retry otomatis."),
          richKv([["Provider", actualProvider], ["Progress", `${state.done} dari ${total}`],
            ["Berhasil", "0"], ["Gagal", String(state.failed)],
            ...(cancelled ? [["Dibatalkan", `${cancelledCount} akun`]] : [])])),
        `<b>${title}</b>\n${generateProgressBar(state.done, total)}\n${esc(error)}\nLimit bot tidak dipotong.`,
        [[btn("Coba Lagi", `gen:${provider}:${total}`), btn("Provider Lain", "gen")], backRow()]);
    }
    logAct(u, "generate", `${actualProvider} ${accounts.length}/${total} berhasil${cancelled ? `, dibatalkan ${cancelledCount}` : ""}`, true, { provider: actualProvider, count: accounts.length });
    logChannelBg(userEventLog("Generate Berhasil", u, [["Provider", actualProvider], ["Berhasil", `${accounts.length} dari ${total}`]]));
    logGenerateConsole(accounts.length < total ? "sebagian" : "sukses", u, { provider: actualProvider, total,
      successCount: accounts.length, durationMs: Date.now() - genStartedAt, remaining: remainingText(q2),
      note: cancelled ? `Dibatalkan user setelah ${state.done} dari ${total}, ${cancelledCount} akun tidak diproses`
        : accounts.length < total ? `Hanya ${accounts.length} dari ${total} akun berhasil` : undefined });
    let text = `<b>${cancelled ? "Generate Dibatalkan" : "Selesai"}: ${accounts.length} Akun Premium Aktif</b>\n` +
      `${generateProgressBar(state.done, total)}\nProvider ${esc(actualProvider)}. Simpan email di bawah, jangan dibagikan.\n`;
    const rows = [];
    accounts.forEach((a, i) => {
      text += `\n<b>${i + 1}. ${esc(a.email)}</b>${a.password ? `\nKata sandi: <code>${esc(a.password)}</code>` : ""}`;
      rows.push([copyBtn(`Salin Email ${i + 1}`, a.email), btn(`Buka Inbox di Bot ${i + 1}`, `inb:${i}:g`)]);
      if (a.inbox_link) rows.push([urlBtn(`Buka di Provider ${i + 1}`, a.inbox_link), copyBtn(`Salin Link Inbox ${i + 1}`, a.inbox_link)]);
    });
    if (cancelled) text += `\n\nDibatalkan: <b>${cancelledCount} akun</b> tidak diproses dan limitnya tidak dipotong.`;
    if (state.failed) text += `\nGagal: <b>${state.failed}</b>${unknown ? " (termasuk timeout, akun mungkin tetap terproses)" : ""}`;
    text += `\nSisa limit hari ini: <b>${q2.unlimited ? "Tanpa batas" : q2.remaining}</b>`;
    const logRow = channelLogRow();
    if (logRow) rows.push(logRow);
    rows.push([btn("Generate Lagi", "gen"), btn("Riwayat Saya", "history")], backRow());
    const rich = richDoc(
      richTitle(`${cancelled ? "Generate Dibatalkan" : "Selesai"}: ${accounts.length} Akun Premium Aktif`),
      richP(generateProgressBar(state.done, total)),
      richQuote("Simpan email di bawah, jangan dibagikan."),
      richTable(["No", "Email", "Provider"], accounts.map((a, i) => [String(i + 1), a.email, a.provider || actualProvider]), "Hasil generate"),
      accounts.some((a) => a.password) ? richDetails("Kata sandi akun", richCode(accounts.map((a) => `${a.email} | ${a.password || "-"}`).join("\n"))) : "",
      richKv([["Provider", actualProvider], ["Progress", `${state.done} dari ${total}`],
        ["Berhasil", `${accounts.length} dari ${total}`], ["Gagal", String(state.failed)],
        ...(cancelled ? [["Dibatalkan", `${cancelledCount} akun`]] : []),
        ["Sisa limit hari ini", q2.unlimited ? "Tanpa batas" : String(q2.remaining)]]),
      richFooter(dashboardTimestampLabel()));
    lastResult.set(u.id, { rich, text, rows });
    return editRich(chatId, msgId, rich, text, rows);
  } finally {
    activeGenerations.delete(u.id);
  }
}

// ---------- broadcast admin upgrade (v1.27) ----------
// Pilihan Rich Message / Biasa (pesan asli) / Forward. Konten apa pun:
// teks + entities (premium/custom emoji, bold, link, spoiler, code,
// format teks), foto, video, dokumen/file, audio, voice,
// animasi/GIF, stiker, video note, album/media group + caption.
// Biasa memakai copyMessage (entities/media/caption utuh), Forward
// memakai forwardMessage, Rich memakai sendRichMessage untuk teks dan
// copyMessage untuk media. Preview + konfirmasi + progress + 429 retry.
const broadcastDrafts = new Map(); // adminId -> {mode, messages, greet}
const BROADCAST_MEDIA = [
  ["photo", "sendPhoto", "photo"], ["video", "sendVideo", "video"],
  ["document", "sendDocument", "document"], ["audio", "sendAudio", "audio"],
  ["voice", "sendVoice", "voice"], ["animation", "sendAnimation", "animation"],
  ["sticker", "sendSticker", "sticker"], ["video_note", "sendVideoNote", "video_note"],
];
function broadcastMediaKind(msg) {
  if (!msg) return "text";
  if (msg.media_group_id) return "album";
  for (const [kind] of BROADCAST_MEDIA) if (msg[kind]) return kind;
  return "text";
}
function broadcastFileId(msg, kind) {
  const v = msg?.[kind];
  if (Array.isArray(v)) return v[v.length - 1]?.file_id || "";
  return v?.file_id || "";
}
const BROADCAST_GREET = { id: "Halo", en: "Hello", zh: "你好", ar: "مرحبًا" };
async function broadcastSendOne(apiFn, draft, target) {
  const rows = [[btn("Menu Utama", "menu")]];
  if (draft.greet) {
    const lang = LANGS.includes(target.lang) ? target.lang : "id";
    await langAls.run({ lang }, () => apiFn("sendMessage", {
      chat_id: target.id, text: `${BROADCAST_GREET[lang]}, ${target.name || ""}`.trim(),
    }));
  }
  for (const msg of draft.messages) {
    const kind = broadcastMediaKind(msg);
    if (draft.mode === "forward") {
      await apiFn("forwardMessage", { chat_id: target.id,
        from_chat_id: msg.chat.id, message_id: msg.message_id });
    } else if (draft.mode === "rich" && kind === "text" && !msg.media_group_id) {
      const body = msg.text || msg.caption || "";
      await langAls.run({ lang: "id" }, () => apiFn("sendRichMessage", {
        chat_id: target.id,
        rich_message: richMessage(richWithButtons(richDoc(richTitle("Pengumuman FIKMOTION"),
          richQuote(body), richFooter(nowWIB(Date.now()))), rows)),
      }));
    } else {
      // Biasa / Rich-media: copyMessage menjaga entities premium/custom
      // emoji, caption, dan semua tipe media apa adanya.
      await apiFn("copyMessage", { chat_id: target.id,
        from_chat_id: msg.chat.id, message_id: msg.message_id,
        reply_markup: kb(rows) });
    }
  }
}
async function runBroadcast(adminUser, draft, opts = {}) {
  const apiFn = opts.apiFn || tg;
  const targets = (opts.targets || Object.values(db.users)).filter((x) => x && !x.banned);
  let ok = 0, fail = 0;
  startBroadcastProgress("broadcast", "Broadcast pengumuman", targets.length, adminUser?.id);
  const sleep = opts.sleepFn || ((ms) => new Promise((r) => setTimeout(r, ms)));
  for (let i = 0; i < targets.length; i += 20) {
    const batch = targets.slice(i, i + 20);
    const results = await Promise.allSettled(batch.map(async (target) => {
      try { return await broadcastSendOne(apiFn, draft, target); }
      catch (e) {
        const retry = Number(e?.retry_after || e?.parameters?.retry_after || 0);
        if (retry > 0 || /429|too many requests/i.test(String(e?.message || e))) {
          await sleep(Math.min(retry || 1, 60) * 1000);
          return broadcastSendOne(apiFn, draft, target);
        }
        throw e;
      }
    }));
    for (const r of results) r.status === "fulfilled" ? ok++ : fail++;
    updateBroadcastProgress(ok, fail);
    if (opts.onProgress) await opts.onProgress({ done: Math.min(i + 20, targets.length),
      total: targets.length, ok, fail }).catch(() => {});
  }
  finishBroadcastProgress(ok, fail);
  if (adminUser) logAct(adminUser, "admin:broadcast",
    `${draft.mode} ${ok} terkirim, ${fail} gagal dari ${targets.length} user`);
  return { ok, fail, total: targets.length };
}
async function showBroadcastPreview(chatId, adminUser, draft) {
  const kinds = draft.messages.map(broadcastMediaKind).join(", ");
  const targets = Object.values(db.users).filter((x) => !x.banned).length;
  // Preview asli ke admin (copy, entities/media utuh) sebelum konfirmasi.
  for (const msg of draft.messages)
    await tg("copyMessage", { chat_id: chatId, from_chat_id: msg.chat.id,
      message_id: msg.message_id }).catch(() => {});
  return sendRich(chatId,
    richDoc(richTitle("Preview Broadcast"),
      richKv([["Tipe", draft.mode === "rich" ? "Rich Message" : draft.mode === "forward" ? "Forward" : "Biasa (pesan asli)"],
        ["Konten", kinds], ["Jumlah pesan", String(draft.messages.length)],
        ["Sapaan bahasa user", draft.greet ? "Aktif" : "Mati"],
        ["Target", `${targets} user tidak diblokir`]]),
      richP("Preview di atas adalah salinan persis konten. Tekan Kirim Broadcast untuk mengirim ke semua user.")),
    `<b>Preview Broadcast</b>\nTipe: <b>${esc(draft.mode)}</b> | Konten: <b>${esc(kinds)}</b> | Target: <b>${targets} user</b>`,
    [[btn("Kirim Broadcast", "adm:bc:send", "success")],
     [btn(draft.greet ? "Sapaan: Aktif" : "Sapaan: Mati", "adm:bc:greet")],
     [btn("Batal", "adm:bc:cancel", "danger")]]);
}
async function captureBroadcastContent(msg, u, mode) {
  const existing = broadcastDrafts.get(u.id);
  if (msg.media_group_id && existing?.albumId === msg.media_group_id) {
    existing.messages.push(msg);
    clearTimeout(existing.timer);
    existing.timer = setTimeout(() => {
      showBroadcastPreview(msg.chat.id, u, existing).catch(() => {});
    }, 1200);
    return true;
  }
  const draft = { mode, messages: [msg], greet: false,
    albumId: msg.media_group_id || null, timer: null };
  broadcastDrafts.set(u.id, draft);
  if (msg.media_group_id) {
    draft.timer = setTimeout(() => {
      showBroadcastPreview(msg.chat.id, u, draft).catch(() => {});
    }, 1200);
    return true;
  }
  await showBroadcastPreview(msg.chat.id, u, draft);
  return true;
}

async function handleText(msg) {
  rememberSeenUsers(msg, "pesan");
  // Blokir total maintenance: sebelum akun dibuat / referral diproses.
  if (maintenanceGateActive(msg.from)) {
    const text0 = (msg.text || "").trim();
    const payload = /^\/start(?:@\S+)?\s+(\S+)/.exec(text0)?.[1] || "";
    if (payload) rememberMaintenancePending(msg.from, payload);
    pending.delete(msg.from.id);
    const st = langAls.getStore(); if (st) st.lang = userLangOf(msg.from);
    return showMaintenance(msg.chat.id, null, msg.from);
  }
  // Teks random tanpa pending input (mis. cuma "p") diabaikan total:
  // tidak membalas menu, tidak membuat akun, hemat CPU. Hanya command dikenal (tanpa /menu),
  // callback, pending input, dan picker share yang direspon.
  const textEarly = (msg.text || "").trim();
  if (!textEarly.startsWith("/") && !pending.get(msg.from.id)) return;
  // Command tidak dikenal juga diam total sejak awal: akun tidak
  // dibuat, admin tidak dinotifikasi, menu tidak dirender.
  if (textEarly.startsWith("/")) {
    const cmdEarly = textEarly.split(/\s+/)[0].split("@")[0].toLowerCase();
    if (!["/start", "/admin", "/id", "/transfer", "/referral", "/leaderboard", "/klaim", "/bantuan", "/help", "/tt"].includes(cmdEarly)) return; // /menu dihapus: diam total
  }
  const isNewUser = !db.users[String(msg.from.id)];
  const u = getUser(msg.from);
  const chatId = msg.chat.id;
  const text = (msg.text || "").trim();
  if (u.banned && !isAdmin(u.id)) return send(chatId, `Akun kamu diblokir admin.`);
  // Forward pesan/kontak saat prompt Cek ID User Lain: ini jalur utama
  // untuk user pribadi yang username-nya tidak bisa di-resolve bot.
  const pendingNow = pending.get(u.id);
  const forwardedTarget = extractIdTargetFromMessage(msg);
  if (pendingNow?.type === "id_other_input" && forwardedTarget) {
    pending.delete(u.id);
    if (!isAdmin(u.id) && !(await gateForceJoin(chatId, null, u))) return;
    if (!forwardedTarget.ok) return showIdLookupError(chatId, pendingNow.msgId || null, forwardedTarget.error);
    return showIdOther(chatId, pendingNow.msgId || null, u, forwardedTarget.input);
  }
  if (pendingNow?.type === "id_picker" && /^(batal|kembali)$/i.test(text)) {
    if (!isAdmin(u.id) && !(await gateForceJoin(chatId, null, u))) return;
    return cancelIdPicker(chatId, u);
  }
  if (text.startsWith("/")) {
    const cmd = text.split(/\s+/)[0].split("@")[0].toLowerCase();
    pending.delete(u.id);
    if (cmd === "/start") {
      if (!db.settings.registrationOpen && !isAdmin(u.id) && u.totalUsed === 0 && u.history.length === 0)
        return send(chatId, `Pendaftaran pengguna baru sedang ditutup admin.`);
      let payload = text.split(/\s+/)[1] || "";
      if (cmd === "/start" && !payload && db.maintenancePending[String(u.id)]?.payload) {
        payload = db.maintenancePending[String(u.id)].payload;
        delete db.maintenancePending[String(u.id)]; save();
      } else if (cmd === "/start" && payload && db.maintenancePending[String(u.id)]) {
        delete db.maintenancePending[String(u.id)]; save();
      }
      // Referral hanya untuk user baru pada /start pertamanya.
      if (cmd === "/start" && isNewUser) processReferral(u, payload);
      // Redeem manual (v1.41): payload redeem_<KODE> TIDAK menukar
      // otomatis. User menyalin kode dan menempel sendiri di menu
      // Redeem (Fitur > Kode Redeem).
      if (!(await gateForceJoin(chatId, null, u))) return;
      return showStartAnimation(chatId, u);
    }
    if (cmd === "/admin") {
      if (isAdmin(u.id)) return showAdmin(chatId, null, u);
      if (!(await gateForceJoin(chatId, null, u))) return;
      return showMenu(chatId, null, u);
    }
    if (!["/id", "/transfer", "/referral", "/leaderboard", "/klaim", "/bantuan", "/help", "/tt"].includes(cmd)) return;
    if (!(await gateForceJoin(chatId, null, u))) return;
    if (cmd === "/id") {
      const arg = text.split(/\s+/).slice(1).join(" ");
      if (arg) return showIdOther(chatId, null, u, arg);
      if (forwardedTarget) return forwardedTarget.ok
        ? showIdOther(chatId, null, u, forwardedTarget.input)
        : showIdLookupError(chatId, null, forwardedTarget.error);
      return showIdMenu(chatId, null, u);
    }
    if (cmd === "/transfer") {
      const parsed = parseTransferInput(text.split(/\s+/).slice(1).join(" "));
      return parsed ? prepareTransfer(chatId, null, u, parsed.key, parsed.amount) : showTransfer(chatId, null, u);
    }
    if (cmd === "/referral") return showReferral(chatId, null, u);
    if (cmd === "/leaderboard") return showLeaderboard(chatId, null, u, "ref", 0);
    if (cmd === "/klaim") return showDailyClaim(chatId, null, u);
    if (cmd === "/tt") {
      const arg = text.split(/\s+/).slice(1).join(" ");
      return arg ? startTtDownload(chatId, null, u, arg) : showTtPrompt(chatId, null, u);
    }
    if (cmd === "/bantuan" || cmd === "/help") return sendRichWithBanner(chatId, richFromPlainHtml(GUIDE), GUIDE, [backRow()]);
    return;
  }
  if (!isAdmin(u.id) && !(await gateForceJoin(chatId, null, u))) return;
  const p = pending.get(u.id);
  if (!p) return; // teks random tanpa pending: diam, jangan tampilkan menu
  pending.delete(u.id);
  // Hasil input teks mengedit pesan prompt yang sama, bukan pesan baru.
  const promptMsgId = p.msgId || null;
  const replyEdit = (text, rows) => promptMsgId ? edit(chatId, promptMsgId, text, rows) : send(chatId, text, rows);
  const replyRich = (rich, text, rows) => promptMsgId ? editRich(chatId, promptMsgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
  const progressId = async (text) => {
    if (promptMsgId) { await edit(chatId, promptMsgId, text); return promptMsgId; }
    const m = await send(chatId, text); return m.message_id;
  };
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

  if (p.type === "tt_link") return startTtDownload(chatId, promptMsgId, u, text);
  if (p.type === "act_email") {
    const magicStartedAt = Date.now();
    if (!emailOk) { logMagicConsole("peringatan", u, { tahap: "Kirim aktivasi email sendiri",
        durationMs: Date.now() - magicStartedAt, remaining: remainingText(quotaOf(u)), note: "Alamat email tidak valid" });
      return replyEdit(`Alamat email tidak valid.`, [[btn("Coba Lagi", "act")], backRow()]); }
    if (isMaintenanceActive() && !isAdmin(u.id)) { logMagicConsole("peringatan", u, { tahap: "Kirim aktivasi email sendiri",
        durationMs: Date.now() - magicStartedAt, remaining: remainingText(quotaOf(u)), note: "Maintenance aktif" });
      return replyEdit(`Sedang maintenance. Coba lagi nanti.`, [backRow()]); }
    const m = { message_id: await progressId(`<b>Mengirim Aktivasi Email Sendiri</b>\n${esc(text)}`) };
    if (!serviceConfigured()) { logMagicConsole("peringatan", u, { tahap: "Kirim aktivasi email sendiri",
        durationMs: Date.now() - magicStartedAt, remaining: remainingText(quotaOf(u)), note: "Layanan belum dikonfigurasi admin" });
      return edit(chatId, m.message_id, `Layanan belum dikonfigurasi admin. Coba lagi nanti.`, [backRow()]); }
    logMagicConsole("proses", u, { tahap: "Kirim aktivasi email sendiri", remaining: remainingText(quotaOf(u)) });
    try {
      const res = await serviceRequest("send", { email: text });
      if (!res.ok) { logAct(u, "activate/send", text, false);
        logMagicConsole("gagal", u, { tahap: "Kirim aktivasi email sendiri", durationMs: Date.now() - magicStartedAt,
          remaining: remainingText(quotaOf(u)), note: res.error });
        logChannelBg(userEventLog("Aktivasi Email Sendiri Gagal", u, [["Email", maskEmail(text)], ["Error", res.error]])); return editRich(chatId, m.message_id, richDoc(richTitle("Aktivasi Gagal"), richQuote(res.error), richKv([["Email", text]])), `<b>Gagal</b>\n${esc(res.error)}`, [[btn("Coba Lagi", "act")], backRow()]); }
      logAct(u, "activate/send", text, true);
      logMagicConsole("sukses", u, { tahap: "Kirim aktivasi email sendiri", durationMs: Date.now() - magicStartedAt,
        remaining: remainingText(quotaOf(u)), note: "Magic link terkirim" });
      logChannelBg(userEventLog("Aktivasi Email Sendiri Terkirim", u, [["Email", maskEmail(text)]]));
      pending.set(u.id, { type: "act_link", email: text, msgId: m.message_id });
      return editRich(chatId, m.message_id,
        richDoc(richTitle("Aktivasi Email Sendiri Terkirim"), richKv([["Email", text], ["Status", "Menunggu link aktivasi"]]),
          richSub("Langkah Berikutnya"), richList(["Buka inbox atau spam email tersebut.", "Salin link aktivasi dari Alight Motion.", "Kirim link-nya ke chat ini."], true)),
        `<b>Aktivasi Email Sendiri Terkirim</b>\nKe <b>${esc(text)}</b>.\n\nBuka inbox atau spam email itu, salin link aktivasi dari Alight Motion, lalu <b>kirim link-nya ke chat ini</b>.`,
        [[btn("Batal", "menu")]]);
    } catch { logMagicConsole("gagal", u, { tahap: "Kirim aktivasi email sendiri", durationMs: Date.now() - magicStartedAt,
        remaining: remainingText(quotaOf(u)), note: "Koneksi timeout" });
      logChannelBg(userEventLog("Aktivasi Email Sendiri Gagal", u, [["Email", maskEmail(text)], ["Error", "Koneksi timeout"]]));
      return edit(chatId, m.message_id, `<b>Gagal</b>\nKoneksi timeout. Bot tidak mencoba ulang otomatis.`, [[btn("Coba Lagi", "act")], backRow()]); }
  }
  if (p.type === "act_link") {
    const magicStartedAt = Date.now();
    if (!/^https?:\/\//.test(text)) { pending.set(u.id, p);
      logMagicConsole("peringatan", u, { tahap: "Verifikasi aktivasi", durationMs: Date.now() - magicStartedAt,
        remaining: remainingText(quotaOf(u)), note: "Input bukan link aktivasi" });
      return replyEdit(`Itu bukan link. Salin link aktivasi dari email kamu lalu kirim ke sini.`, [[btn("Batal", "menu")]]); }
    const q = quotaOf(u);
    if (!q.unlimited && q.remaining < 1) { logMagicConsole("peringatan", u, { tahap: "Verifikasi aktivasi",
        durationMs: Date.now() - magicStartedAt, remaining: remainingText(q), note: "Limit hari ini habis" });
      return replyEdit(`Limit hari ini habis. Reset 00.00 WIB.`, [backRow()]); }
    const m = { message_id: await progressId(`<b>Memverifikasi Aktivasi</b>\n${esc(p.email)}`) };
    if (!serviceConfigured()) { logMagicConsole("peringatan", u, { tahap: "Verifikasi aktivasi",
        durationMs: Date.now() - magicStartedAt, remaining: remainingText(q), note: "Layanan belum dikonfigurasi admin" });
      return edit(chatId, m.message_id, `Layanan belum dikonfigurasi admin. Coba lagi nanti.`, [backRow()]); }
    logMagicConsole("proses", u, { tahap: "Verifikasi aktivasi", remaining: remainingText(q) });
    try {
      const res = await serviceRequest("verify", { email: p.email, link: text });
      const d = res.data || {};
      if (!res.ok) { logAct(u, "activate/verify", p.email, false);
        logMagicConsole("gagal", u, { tahap: "Verifikasi aktivasi", durationMs: Date.now() - magicStartedAt,
          remaining: remainingText(quotaOf(u)), note: res.error });
        logChannelBg(userEventLog("Aktivasi Email Sendiri Gagal", u, [["Email", maskEmail(p.email)], ["Error", res.error]])); return editRich(chatId, m.message_id, richDoc(richTitle("Aktivasi Gagal"), richQuote(res.error), richKv([["Email", p.email]])), `<b>Gagal</b>\n${esc(res.error)}`, [[btn("Minta Link Baru", "act")], backRow()]); }
      const validUntil = d.userData?.validUntil || d.validUntil || null;
      u.usedToday += 1; u.totalUsed += 1; u.magicCount = (u.magicCount || 0) + 1;
      u.history.unshift({ ts: Date.now(), email: p.email, inbox: null, provider: "aktivasi", premium: true });
      save(); logAct(u, "activate/verify", p.email, true, { count: 1 });
      logMagicConsole("sukses", u, { tahap: "Verifikasi aktivasi", durationMs: Date.now() - magicStartedAt,
        remaining: remainingText(quotaOf(u)), note: "Premium aktif" });
      logChannelBg(userEventLog("Aktivasi Email Sendiri Berhasil", u, [["Email", maskEmail(p.email)], ["Status", "Premium aktif"]]));
      return editRich(chatId, m.message_id,
        richDoc(richTitle("Premium Aktif"), richKv([["Email", p.email], ["Status", "Premium aktif"], ...(validUntil ? [["Berlaku sampai", String(validUntil)]] : [])]),
          richP("Masuk Alight Motion memakai email ini."), richFooter(nowWIB(Date.now()))),
        `<b>Premium Aktif</b>\nEmail: <b>${esc(p.email)}</b>${validUntil ? `\nBerlaku sampai: <b>${esc(validUntil)}</b>` : ""}\n\nMasuk Alight Motion memakai email ini.`,
        [[copyBtn("Salin Email", p.email)], backRow()]);
    } catch { logMagicConsole("gagal", u, { tahap: "Verifikasi aktivasi", durationMs: Date.now() - magicStartedAt,
        remaining: remainingText(quotaOf(u)), note: "Koneksi timeout" });
      logChannelBg(userEventLog("Aktivasi Email Sendiri Gagal", u, [["Email", maskEmail(p.email)], ["Error", "Koneksi timeout"]]));
      return edit(chatId, m.message_id, `<b>Gagal</b>\nKoneksi timeout. Bot tidak mencoba ulang otomatis karena aktivasi mungkin tetap terproses.`, [[btn("Coba Lagi", "act")], backRow()]); }
  }
  if (p.type === "id_other_input") return showIdOther(chatId, promptMsgId, u, text);
  if (p.type === "transfer_recipient" || p.type === "transfer_input") {
    const shortcut = parseTransferInput(text);
    if (shortcut) return prepareTransfer(chatId, promptMsgId, u, shortcut.key, shortcut.amount);
    const recipient = findTransferRecipient(text);
    if (!recipient || Number(recipient.id) === Number(u.id) || recipient.banned)
      return prepareTransfer(chatId, promptMsgId, u, text, 1);
    return showTransferAmount(chatId, promptMsgId, u, recipient);
  }
  if (p.type === "transfer_amount") {
    const recipient = db.users[String(p.recipientId)];
    if (!recipient) return prepareTransfer(chatId, promptMsgId, u, p.recipientId, 1);
    const amount = parseTransferAmount(text);
    if (!amount) return showTransferAmount(chatId, promptMsgId, u, recipient,
      "Jumlah tidak valid. Kirim angka bulat positif saja, contoh 100.");
    return prepareTransfer(chatId, promptMsgId, u, recipient.id, amount);
  }
  if (p.type === "redeem_code") return redeemCodeForUser(chatId, promptMsgId, u, text);
  if (p.type === "check_email") {
    if (!emailOk) return replyEdit(`Alamat email tidak valid.`, [[btn("Coba Lagi", "check")], backRow()]);
    // Mode FIKMOTION API: status dari data web FIKMOTION sendiri.
    // Gagal koneksi = jatuh ke riwayat bot lokal di bawah.
    if (resolveServiceConfig().mode === "fikmotion") {
      try {
        const res = await serviceRequest("checkEmail", { email: text }, 30000);
        if (res.ok && res.data && typeof res.data.found === "boolean") {
          const d = res.data;
          const note = d.message || (d.premium ? "Premium tercatat aktif." : "Premium tidak tercatat aktif.");
          return replyRich(
            richDoc(richTitle("Status Premium"), richKv([["Email", text],
              ["Tercatat", d.found ? "Ya" : "Tidak"],
              ["Premium", d.premium ? "Aktif" : "Tidak aktif"],
              ...(d.validUntil ? [["Berlaku sampai", String(d.validUntil)]] : [])]),
              richQuote(note), richFooter(nowWIB(Date.now()))),
            `<b>Status Premium</b>\nEmail: <b>${esc(text)}</b>\nTercatat: <b>${d.found ? "Ya" : "Tidak"}</b>\nPremium: <b>${d.premium ? "Aktif" : "Tidak aktif"}</b>\n\n${esc(note)}`,
            [[btn("Cek Email Lain", "check")], backRow("features")]);
        }
      } catch { /* lanjut riwayat lokal */ }
    }
    // Yang diperiksa hanya riwayat akun milik pengguna ini di bot.
    const found = u.history.find((h) => h.email.toLowerCase() === text.toLowerCase());
    const note = found
      ? "Email ini tercatat di riwayat bot kamu sebagai akun Premium."
      : "Email ini tidak tercatat di riwayat bot kamu, jadi bot tidak bisa memastikan status email di luar riwayat ini.";
    return replyRich(
      richDoc(richTitle("Status Premium"), richKv([["Email", text], ["Tercatat di riwayat bot", found ? "Ya" : "Tidak"],
        ["Premium menurut riwayat bot", found?.premium ? "Aktif" : "Tidak tercatat"],
        ...(found ? [["Provider", found.provider], ["Dicatat", nowWIB(found.ts)]] : [])]),
        richQuote(note)),
      `<b>Status Premium</b>\nEmail: <b>${esc(text)}</b>\nTercatat di riwayat bot: <b>${found ? "Ya" : "Tidak"}</b>\nPremium menurut riwayat bot: <b>${found?.premium ? "Aktif" : "Tidak tercatat"}</b>\n\n${esc(note)}`,
      [[btn("Cek Email Lain", "check")], backRow()]);
  }
  // ---- input admin ----
  if (!isAdmin(u.id)) return showMenu(chatId, null, u);
  if (p.type === "adm_api_input") {
    // Pesan berisi rahasia langsung dihapus bot bila bisa, sebelum
    // validasi/simpan, supaya tidak tertinggal di riwayat chat.
    try { await tg("deleteMessage", { chat_id: chatId, message_id: msg.message_id }); } catch {}
    const field = p.field;
    const label = API_FIELD_LABEL[field] || "Nilai";
    let value = text.trim();
    let valid = value.length >= 8 && value.length <= 500 && !/\s/.test(value);
    if (field === "fikBaseUrl") {
      value = value.replace(/\/$/, "");
      valid = /^https:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[^\s]*)?$/.test(value);
    }
    if (!valid) return replyRich(
      richDoc(richTitle("Pengaturan API & Token"), richQuote(`${label} tidak valid. Pesan kamu sudah dihapus bot. Coba lagi, kirim satu baris tanpa spasi${field === "fikBaseUrl" ? ", alamat harus diawali https://" : ""}.`)),
      `<b>${esc(label)} tidak valid.</b> Pesan kamu sudah dihapus bot. Coba lagi.`,
      [[btn("Coba Lagi", `adm:api:set:${field}`, "success")], [btn("Pengaturan API & Token", "adm:api")], backRow("adm")]);
    const st = apiSettings();
    st[field] = value;
    db.settings.apiSettings = normalizeApiSettings(st);
    save(); logAct(u, "admin:api-settings", `${field} diganti dari bot`);
    return showAdminApiSettings(chatId, promptMsgId,
      `${label} tersimpan dari bot (${field === "fikBaseUrl" ? value : secretHint(value)}). Pesan berisi nilai penuh sudah dihapus bot.`);
  }
  if (p.type === "adm_broadcast") {
    const targets = Object.values(db.users).filter((x) => !x.banned);
    let ok = 0, fail = 0;
    for (let i = 0; i < targets.length; i += 20) {
      const batch = await Promise.allSettled(targets.slice(i, i + 20)
        .map((t) => send(t.id, `<b>Pengumuman FIKMOTION</b>\n\n${esc(text)}`, [backRow()])));
      for (const r of batch) r.status === "fulfilled" ? ok++ : fail++;
    }
    logAct(u, "admin:broadcast", `${ok} terkirim, ${fail} gagal`);
    return replyRich(richDoc(richTitle("Broadcast Selesai"), richKv([["Terkirim", String(ok)], ["Gagal", String(fail)]])), `<b>Broadcast Selesai</b>\nTerkirim: <b>${ok}</b>\nGagal: <b>${fail}</b>`, [backRow("adm")]);
  }
  if (p.type === "adm_announce") { db.settings.announcement = text === "-" ? "" : text; save(); logAct(u, "admin:announcement", text.slice(0, 80)); return replyEdit(`Pengumuman ${text === "-" ? "dihapus" : "dipasang"}.`, [backRow("adm")]); }
  if (p.type === "adm_maintmsg") { db.settings.maintenanceMsg = text; save(); return replyEdit(`Pesan maintenance disimpan.`, [backRow("adm")]); }
  if (p.type === "adm_maintsched") {
    const sch = parseMaintenanceScheduleInput(text);
    if (!sch) return replyRich(
      richDoc(richTitle("Jadwal Maintenance"), richQuote("Format tidak valid. Contoh: 2 jam | Perbaikan server. Atau 01:00-03:00 | Perbaikan server. Atau 2026-12-26 01:00 - 2026-12-26 03:00 | Perbaikan server. Semua waktu WIB.")),
      `<b>Jadwal Maintenance</b>\nFormat tidak valid. Contoh: <code>2 jam | Perbaikan server</code> atau <code>01:00-03:00 | Perbaikan server</code> (WIB).`,
      [[btn("Coba Lagi", "adm:set:maintsched", "success")], backRow("adm:settings")]);
    db.settings.maintenanceSchedule = sch; save();
    logAct(u, "admin:maintenance-schedule", `${nowWIB(sch.startAt)} sampai ${nowWIB(sch.endAt)}`);
    syncMaintenanceState();
    notifyAdminsBg(richDoc(richTitle("Jadwal Maintenance Dibuat"),
      richKv([["Mulai", nowWIB(sch.startAt)], ["Selesai", nowWIB(sch.endAt)], ["Pesan", sch.msg || maintenanceMessage()]])),
      `<b>Jadwal Maintenance Dibuat</b>\n${nowWIB(sch.startAt)} sampai ${nowWIB(sch.endAt)}\n${esc(sch.msg || maintenanceMessage())}`);
    return showAdminSettings(chatId, promptMsgId);
  }
  if (p.type === "adm_cooldown") {
    const n = Math.max(0, Math.min(600, parseInt(text) || 0));
    db.settings.cooldownSec = n; save(); logAct(u, "admin:cooldown", String(n));
    return replyEdit(`Jeda generate diatur <b>${n} detik</b>.`, [backRow("adm")]);
  }
  if (p.type === "adm_search") {
    const key = text.toLowerCase();
    const found = Object.values(db.users).filter((x) => String(x.id) === text || (x.username || "").toLowerCase().includes(key) || x.name.toLowerCase().includes(key)).slice(0, 10);
    if (!found.length) return replyEdit(`<b>Hasil Pencarian</b>\nTidak ditemukan.`, [backRow("adm:users")]);
    return replyRich(richDoc(richTitle("Hasil Pencarian"),
        richTable(["Nama", "Username", "Role"], found.map((x) => [x.name, x.username ? "@" + x.username : "-", ROLE_LABEL[x.role]]))),
      `<b>Hasil Pencarian</b>`, [...found.map((x) => [btn(`${x.name} (${ROLE_LABEL[x.role]})`, `adm:user:${x.id}`)]), backRow("adm:users")]);
  }
  if (p.type === "adm_fj_add") {
    const parts = text.split("|").map((x) => x.trim());
    const [idRaw, urlRaw] = [parts[0] || "", parts[1] || ""];
    const titleRaw = parts.slice(2).join(" | ");
    const parsed = normalizeForceJoin([{ id: idRaw, url: urlRaw, title: titleRaw }]);
    if (!parsed.length)
      return replyEdit(`Format tidak valid. Kirim seperti ini:\n<code>-1001234567890 | https://t.me/namachannel | Nama Channel</code>\nID boleh juga @username. Bot harus jadi admin di channel/group itu.`,
        [[btn("Coba Lagi", "adm:fj:add")], backRow("adm:fj")]);
    const item = parsed[0];
    if (forceJoinList().some((x) => String(x.id) === String(item.id)))
      return replyEdit(`Satpam join <b>${esc(item.title)}</b> sudah ada di daftar.`, [backRow("adm:fj")]);
    db.settings.forceJoin = [...normalizeForceJoin(db.settings.forceJoin), item];
    save(); logAct(u, "admin:force-join-add", `${item.title} (${item.id})`);
    return showAdminForceJoin(chatId, promptMsgId);
  }
  if (p.type === "adm_redeem_add") {
    const parsed = parseRedeemCreate(text);
    if (!parsed) return replyEdit(`Format tidak valid. Kirim seperti ini:\n<code>FIK10 | poin | 5 | 100 | 7</code>\natau <code>BONUS5 | limit | 5 | 50</code>\nKode 3-32 huruf/angka, hadiah poin atau limit.`,
      [[btn("Coba Lagi", "adm:redeem:add")], backRow("adm:redeem")]);
    if ((db.redeemCodes || []).some((c) => c.code === parsed.code))
      return replyEdit(`Kode <code>${esc(parsed.code)}</code> sudah ada. Hapus dulu atau pakai kode lain.`, [backRow("adm:redeem")]);
    parsed.createdBy = u.id;
    db.redeemCodes = [...(db.redeemCodes || []), parsed]; save();
    logAct(u, "admin:redeem-add", `${parsed.code} ${redeemRewardLabel(parsed)} kuota ${parsed.quota}`);
    // Log channel Kode Redeem Baru: button Copy Kode + Redeem manual deep link
    // langsung redeem kode ini, bukan Generate Sekarang ke bot polos.
    logChannelBg(userEventLog("Kode Redeem Baru", u, [["Kode", parsed.code], ["Hadiah", redeemRewardLabel(parsed)],
      ["Kuota", String(parsed.quota)], ["Kedaluwarsa", redeemExpiryLabel(parsed)]]),
      () => redeemNowRows(parsed.code));
    // Broadcast rich message ke semua user terdaftar (tidak diblokir)
    // jalan di latar: admin langsung dapat konfirmasi, ringkasan
    // terkirim/gagal menyusul sebagai pesan rich setelah broadcast selesai.
    const broadcastTargets = Object.values(db.users).filter((x) => !x.banned).length;
    broadcastRedeemBg(parsed, u);
    return replyRich(
      richDoc(richTitle("Kode Redeem Dibuat"),
        richQuote(`Kode ${parsed.code} berhasil dibuat dan sedang di-broadcast ke ${broadcastTargets} user terdaftar yang tidak diblokir, lengkap dengan button Copy Kode + Redeem manual. Ringkasan terkirim/gagal menyusul.`),
        richKv([["Kode", parsed.code], ["Hadiah", redeemRewardLabel(parsed)],
          ["Kuota pakai", `${parsed.quota} user`], ["Kedaluwarsa", redeemExpiryLabel(parsed)],
          ["Target broadcast", `${broadcastTargets} user`]]),
        richFooter(nowWIB(Date.now()))),
      `<b>Kode Redeem Dibuat</b>\nKode: <code>${esc(parsed.code)}</code>\nHadiah: <b>${esc(redeemRewardLabel(parsed))}</b>\nKuota: <b>${parsed.quota} user</b>\nBroadcast ke <b>${broadcastTargets} user</b> sedang dikirim, ringkasan terkirim/gagal menyusul.`,
      [[btn("Buat Kode Lagi", "adm:redeem:add", "success")], [btn("Daftar Kode Redeem", "adm:redeem")], backRow("adm")]);
  }
  if (p.type === "adm_bonus") {
    const t = db.users[String(p.target)]; if (!t) return replyEdit(`Pengguna tidak ditemukan.`, [backRow("adm")]);
    t.bonus = Math.max(0, parseInt(text) || 0); save(); logAct(u, "admin:bonus", `${t.id} = ${t.bonus}`);
    return showAdminUser(chatId, promptMsgId, t);
  }
  return showMenu(chatId, null, u);
}

// ---------- admin ----------
function monitoringActionLabel(action) {
  return { generate: "Generate", "activate/send": "Aktivasi Email Sendiri (kirim link)",
    "activate/verify": "Aktivasi Email Sendiri" }[action] || action;
}
function monitoringDetail(l) {
  const d = String(l.detail || "");
  return l.action && l.action.startsWith("activate/") ? maskEmail(d) : d;
}
function stats() {
  const users = Object.values(db.users);
  const isToday = (l) => todayWIB() === new Date(l.ts + 7 * 3600e3).toISOString().slice(0, 10);
  const today = db.logs.filter(isToday);
  const sum = (logs) => logs.reduce((n, l) => n + (l.count || 0), 0);
  const rateOf = (ok, total) => total ? Math.round((ok / total) * 100) : 100;
  const genLogs = db.logs.filter((l) => l.action === "generate");
  const genOkLogs = genLogs.filter((l) => l.ok);
  const genToday = genLogs.filter(isToday);
  const generate = { requests: genLogs.length, okRequests: genOkLogs.length,
    failRequests: genLogs.length - genOkLogs.length, accounts: sum(genOkLogs),
    todayAccounts: sum(genToday.filter((l) => l.ok)),
    todayOk: genToday.filter((l) => l.ok).length, todayFail: genToday.filter((l) => !l.ok).length,
    rate: rateOf(genOkLogs.length, genLogs.length) };
  const actSend = db.logs.filter((l) => l.action === "activate/send");
  const actVerify = db.logs.filter((l) => l.action === "activate/verify");
  const actOkLogs = actVerify.filter((l) => l.ok);
  const actToday = actVerify.filter(isToday);
  const actSendToday = actSend.filter(isToday);
  const aktivasi = { sent: actSend.length, sentOk: actSend.filter((l) => l.ok).length,
    sentFail: actSend.filter((l) => !l.ok).length,
    todaySent: actSendToday.length, todaySentOk: actSendToday.filter((l) => l.ok).length,
    requests: actVerify.length, okRequests: actOkLogs.length,
    failRequests: actVerify.length - actOkLogs.length, accounts: sum(actOkLogs),
    todayAccounts: sum(actToday.filter((l) => l.ok)),
    todayOk: actToday.filter((l) => l.ok).length, todayFail: actToday.filter((l) => !l.ok).length,
    rate: rateOf(actOkLogs.length, actVerify.length) };
  const byProvider = {};
  for (const l of genOkLogs) if (l.provider) byProvider[l.provider] = (byProvider[l.provider] || 0) + (l.count || 0);
  const topBy = (key) => [...users].sort((a, b) => (b[key] || 0) - (a[key] || 0)).slice(0, 5);
  const monitored = db.logs.filter((l) => l.action === "generate" || l.action === "activate/send" || l.action === "activate/verify");
  const recentActivity = monitored.slice(-10).reverse().map((l) => ({ ts: l.ts, name: l.name,
    action: l.action, label: monitoringActionLabel(l.action), ok: !!l.ok, detail: monitoringDetail(l) }));
  const recentFail = monitored.filter((l) => !l.ok).slice(-5).reverse().map((l) => ({ ts: l.ts, name: l.name,
    action: l.action, label: monitoringActionLabel(l.action), detail: monitoringDetail(l) || monitoringActionLabel(l.action) }));
  const gen = [...genLogs, ...actVerify];
  const genOk = [...genOkLogs, ...actOkLogs];
  return { users, today, gen, genOk, generate, aktivasi, recentActivity, recentFail,
    accounts: generate.accounts + aktivasi.accounts,
    accountsToday: generate.todayAccounts + aktivasi.todayAccounts,
    byProvider, top: topBy("totalUsed"), topGenerate: topBy("generateCount"), topAktivasi: topBy("magicCount"),
    rate: rateOf(genOk.length, gen.length),
    banned: users.filter((x) => x.banned).length,
    pendingReq: db.requests.filter((r) => r.status === "pending").length };
}
async function showAdmin(chatId, msgId, u, page = "dashboard") {
  const configured = miniAppConfigured();
  const title = page === "monitoring" ? "Monitoring Lengkap" : "Menu Admin";
  const rows = configured
    ? [[webAppBtn(page === "monitoring" ? "Buka Monitoring Mini App" : "Buka Admin Mini App", miniAppUrlFor(page), "danger")], [btn("Menu Utama", "menu", "success")]]
    : [[btn("Menu Utama", "menu", "success")]];
  const setup = configured
    ? "Semua pengelolaan admin sekarang hanya di Mini App. Menu admin lama sudah dihapus."
    : `Mini App belum terhubung ke bot. Isi MINIAPP_MODE, MINIAPP_QUEUE_SECRET, MINIAPP_QUEUE_URL dan MINIAPP_URL (${MINIAPP_DEFAULT_URL}) di config.js panel, lalu restart bot. Mode direct di VPS: isi MINIAPP_MODE direct, MINIAPP_URL domain HTTPS VPS, dan MINIAPP_PORT.`;
  const rich = richDoc(richTitle(title), richP(setup),
    richKv([["Mini App", effectiveMiniAppUrl()], ["Mode", miniAppMode() || "belum diatur"], ["Status", configured ? "Siap dibuka" : "Perlu setup config"], ["Versi bot", BOT_VERSION]]));
  const text = `<b>${title}</b>
${esc(setup)}
Mini App: ${esc(effectiveMiniAppUrl())}`;
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function showAdminUser(chatId, msgId, t) {
  const q = quotaOf(t);
  const text = `<b>${esc(t.name)}</b>${t.username ? ` (@${esc(t.username)})` : ""}\nID: <code>${t.id}</code>\nRole: <b>${ROLE_LABEL[t.role]}</b>${t.banned ? " (DIBLOKIR)" : ""}\n` +
    `Limit: <b>${q.unlimited ? "Tanpa batas" : `${q.used}/${q.daily} terpakai`}</b> (bonus ${t.bonus || 0})\nGenerate: <b>${t.generateCount || 0}</b> | Aktivasi Email Sendiri: <b>${t.magicCount || 0}</b> | Total: <b>${t.totalUsed}</b>\n` +
    `Bergabung: ${nowWIB(t.createdAt)}\nTerakhir aktif: ${nowWIB(t.lastSeen)}\nRiwayat tersimpan: ${t.history.length} akun`;
  const rows = [
    [btn("Jadikan User", `adm:role:${t.id}:user`), btn("Jadikan Reseller", `adm:role:${t.id}:reseller`)],
    [btn("Jadikan Partner", `adm:role:${t.id}:partner`), btn("Bonus Limit", `adm:bonus:${t.id}`)],
    [btn("Reset Limit Hari Ini", `adm:reset:${t.id}`), btn(t.banned ? "Buka Blokir" : "Blokir", `adm:ban:${t.id}`)],
    [btn("Lihat Riwayat", `adm:hist:${t.id}`), btn("Hapus Pengguna", `adm:del:${t.id}`)],
    backRow("adm:users"),
  ];
  const rich = richDoc(richTitle(t.name), richKv([["Username", t.username ? "@" + t.username : "-"], ["ID Telegram", String(t.id)],
    ["Role", ROLE_LABEL[t.role] + (t.banned ? " (DIBLOKIR)" : "")], ["Limit", q.unlimited ? "Tanpa batas" : `${q.used}/${q.daily} terpakai (bonus ${t.bonus || 0})`],
    ["Generate", String(t.generateCount || 0)], ["Aktivasi Email Sendiri", String(t.magicCount || 0)], ["Total Premium", String(t.totalUsed)], ["Bergabung", nowWIB(t.createdAt)], ["Terakhir aktif", nowWIB(t.lastSeen)], ["Riwayat tersimpan", `${t.history.length} akun`]]));
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}

async function showAdminForceJoin(chatId, msgId) {
  const list = forceJoinList();
  const rows = [[btn("Tambah Satpam Join", "adm:fj:add", "success")]];
  for (const item of list)
    if (item.source === "admin")
      rows.push([btn(`Hapus: ${item.title}`, `adm:fj:del:${encodeURIComponent(String(item.id))}`)]);
  rows.push(backRow("adm"));
  const table = list.length
    ? richTable(["Channel / Group", "ID", "Sumber"],
        list.map((x) => [x.title, String(x.id), x.source === "config" ? "Config (tidak bisa dihapus di sini)" : "Menu admin"]),
        "Daftar satpam join")
    : richP("Belum ada satpam join. Tambahkan dari tombol di bawah atau lewat FORCE_JOIN di config.js.");
  const rich = richDoc(richTitle("Satpam Join"),
    richQuote("User wajib join channel/group ini sebelum bisa memakai bot. Bot harus jadi admin di channel/group tersebut supaya bisa mengecek member."),
    table, richFooter(nowWIB(Date.now())));
  const text = `<b>Satpam Join</b>
User wajib join channel/group ini sebelum bisa memakai bot. Bot harus jadi admin di sana.
` +
    (list.length ? list.map((x) => `- ${esc(x.title)} (${esc(String(x.id))}) [${x.source === "config" ? "config" : "menu admin"}]`).join("\n")
      : "Belum ada satpam join.");
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function showAdminProviders(chatId, msgId) {
  const rows = PROVIDERS.map((x) => [btn(`${x}: ${db.settings.providers[x] === false ? "OFF" : "ON"}`, `adm:prov:${x}`)]);
  return editRich(chatId, msgId,
    richDoc(richTitle("Provider On/Off"), richP("Tekan untuk mengubah. Provider OFF tidak bisa dipilih user."),
      richTable(["Provider", "Status"], PROVIDERS.map((x) => [x, db.settings.providers[x] === false ? "OFF" : "ON"]))),
    `<b>Provider On/Off</b>\nTekan untuk mengubah. Provider OFF tidak bisa dipilih user.`, [...rows, backRow("adm")]);
}
const API_FIELD_LABEL = { githubToken: "Token GitHub", serviceKey: "Kunci Layanan",
  fikKey: "Kunci FIKMOTION API", fikBaseUrl: "Alamat FIKMOTION API" };
const apiModeLabel = (mode) => mode === "fikmotion" ? "FIKMOTION API" : "Langsung";
async function showAdminApiSettings(chatId, msgId, note) {
  const c = resolveServiceConfig();
  const rows = [
    [btn(`Mode Langsung${c.mode === "direct" ? " (aktif)" : ""}`, "adm:api:mode:direct", c.mode === "direct" ? "success" : "primary"),
     btn(`Mode FIKMOTION API${c.mode === "fikmotion" ? " (aktif)" : ""}`, "adm:api:mode:fikmotion", c.mode === "fikmotion" ? "success" : "primary")],
    [btn("Tes Koneksi", "adm:api:test", "success")],
    [btn("Ganti Token GitHub", "adm:api:set:githubToken"), btn("Hapus Token GitHub", "adm:api:del:githubToken")],
    [btn("Ganti Kunci Layanan", "adm:api:set:serviceKey"), btn("Hapus Kunci Layanan", "adm:api:del:serviceKey")],
    [btn("Ganti Kunci FIKMOTION API", "adm:api:set:fikKey"), btn("Hapus Kunci FIKMOTION API", "adm:api:del:fikKey")],
    [btn("Ganti Alamat FIKMOTION API", "adm:api:set:fikBaseUrl"), btn("Reset Alamat FIKMOTION API", "adm:api:del:fikBaseUrl")],
    backRow("adm"),
  ];
  const kv = [["Mode aktif", apiModeLabel(c.mode)],
    ["Token GitHub", `${secretHint(c.githubToken)} (sumber: ${c.githubTokenSource})`],
    ["Kunci Layanan", `${secretHint(c.serviceKey)} (sumber: ${c.serviceKeySource})`],
    ["Kunci FIKMOTION API", `${secretHint(c.fikKey)} (sumber: ${c.fikKeySource})`],
    ["Alamat FIKMOTION API", `${c.fikBaseUrl} (sumber: ${c.fikBaseUrlSource})`]];
  const rich = richDoc(richTitle("Pengaturan API & Token"),
    richQuote("Hanya admin. Nilai penuh tidak pernah ditampilkan, hanya 4 karakter terakhir. Nilai dari bot mengalahkan config.js; hapus untuk kembali ke config."),
    ...(note ? [richP(note)] : []),
    richKv(kv, "Status sekarang"),
    richDetails("Cara kerja mode",
      richList(["Langsung: generate, aktivasi email sendiri, dan status memakai layanan sekarang.",
        "FIKMOTION API: generate, aktivasi email sendiri, status, dan cek premium memakai web FIKMOTION sendiri.",
        "Inbox tetap dibaca langsung dari provider email di bot pada kedua mode.",
        "Token GitHub dipakai Cek Update dan auto-update saat restart.",
        "Pesan admin berisi token/kunci dihapus bot setelah diterima."])),
    richFooter(nowWIB(Date.now())));
  const text = `<b>Pengaturan API & Token</b>\n${note ? esc(note) + "\n" : ""}` +
    kv.map(([k, v]) => `${esc(k)}: <b>${esc(v)}</b>`).join("\n");
  return msgId ? editRich(chatId, msgId, rich, text, rows) : sendRich(chatId, rich, text, rows);
}
async function showAdminSettings(chatId, msgId) {
  const st = db.settings;
  const sch = maintenanceSchedule();
  const schLabel = sch ? `${nowWIB(sch.startAt)} sampai ${nowWIB(sch.endAt)}` : "-";
  const rows = [
    [btn(st.maintenance ? "Matikan Maintenance" : "Aktifkan Maintenance", "adm:set:maint")],
    [btn("Jadwalkan Maintenance", "adm:set:maintsched", "success")],
  ];
  if (sch) rows.push([btn("Batalkan Jadwal Maintenance", "adm:set:maintcancel")]);
  rows.push(
    [btn("Atur Pesan Maintenance", "adm:set:maintmsg"), btn(st.registrationOpen ? "Tutup Pendaftaran" : "Buka Pendaftaran", "adm:set:reg")],
    [btn("Atur Jeda Generate", "adm:set:cooldown"), btn("Atur Pengumuman", "adm:set:announce")],
    [btn("Reset Limit Semua User", "adm:set:resetall")],
    backRow("adm"));
  return editRich(chatId, msgId,
    richDoc(richTitle("Pengaturan Bot"), richKv([["Maintenance", maintenanceStatusLabel()],
      ["Jadwal maintenance", schLabel],
      ["Pesan maintenance", st.maintenanceMsg || "-"], ["Pendaftaran baru", st.registrationOpen ? "Terbuka" : "Ditutup"],
      ["Jeda generate", `${st.cooldownSec} detik`], ["Pengumuman menu", st.announcement || "-"]]),
      richDetails("Cara jadwal maintenance", richList([
        "Durasi dari sekarang: 2 jam | Perbaikan server",
        "Jam WIB hari ini/besok: 01:00-03:00 | Perbaikan server",
        "Tanggal lengkap WIB: 2026-12-26 01:00 - 2026-12-26 03:00 | Perbaikan server",
        "Saat aktif, user biasa terblokir total: semua fitur ditahan, hanya Coba Lagi dan pilihan bahasa. Akun user baru tidak dibuat dan referral ditahan sampai maintenance mati. Admin tetap bypass.",
        "Maintenance nyala dan mati otomatis mengikuti jadwal."]))),
    `<b>Pengaturan Bot</b>\nMaintenance: <b>${esc(maintenanceStatusLabel())}</b>\nJadwal: <b>${esc(schLabel)}</b>\nPesan maintenance: ${esc(st.maintenanceMsg || "-")}\nPendaftaran baru: <b>${st.registrationOpen ? "Terbuka" : "Ditutup"}</b>\nJeda generate: <b>${st.cooldownSec} detik</b>\nPengumuman menu: ${esc(st.announcement || "-")}`,
    rows);
}

// ---------- callback ----------
async function handleMessage(msg) {
  rememberSeenUsers(msg, "pesan");
  if (!msg?.from?.id || !msg?.chat?.id) return;
  // Blokir total maintenance untuk share kontak/picker/media/non-teks.
  // Teks ditangani gate handleText (termasuk payload /start tertahan).
  if (!msg.text && maintenanceGateActive(msg.from)) {
    pending.delete(msg.from.id);
    const st = langAls.getStore(); if (st) st.lang = userLangOf(msg.from);
    return showMaintenance(msg.chat.id, null, msg.from);
  }
  if (msg.users_shared || msg.chat_shared) {
    const u = getUser(msg.from);
    if (u.banned && !isAdmin(u.id)) return send(msg.chat.id, `Akun kamu diblokir admin.`);
    if (!isAdmin(u.id) && !(await gateForceJoin(msg.chat.id, null, u))) return;
    return handleSharedIdPick(msg, u);
  }
  const pendingBc = pending.get(msg.from.id);
  if (pendingBc?.type === "adm_broadcast_content" && isAdmin(msg.from.id)) {
    const u = getUser(msg.from);
    if (!msg.media_group_id) pending.delete(msg.from.id);
    return captureBroadcastContent(msg, u, pendingBc.mode || "plain");
  }
  const extracted = extractIdTargetFromMessage(msg);
  const pendingNow = pending.get(msg.from.id);
  if (extracted && pendingNow?.type === "id_other_input") return handleText({ ...msg, text: msg.text || "" });
  if (msg.text) return handleText(msg);
  // Pesan non-teks lain (foto/stiker/dll) di luar prompt Cek ID tidak
  // perlu dibalas menu; user yang terlihat tetap masuk cache username.
  return;
}
async function handleCallbackInner(cb, answer) {
  rememberSeenUsers(cb, "callback");
  const cbData0 = cb.data || "";
  // Blokir total maintenance: hanya Coba Lagi + bahasa yang lolos,
  // sebelum akun user baru dibuat. Admin bypass penuh.
  if (maintenanceGateActive(cb.from) && cbData0 !== "lang" && !cbData0.startsWith("lang:") && cbData0 !== "maint:retry") {
    const st = langAls.getStore(); if (st) st.lang = userLangOf(cb.from);
    await answer(t(userLangOf(cb.from), "maintenanceTitle"));
    return showMaintenance(cb.message.chat.id, cb.message.message_id, cb.from);
  }
  if (cbData0 === "maint:retry" && !isAdmin(cb.from.id)) {
    const st = langAls.getStore(); if (st) st.lang = userLangOf(cb.from);
    if (isMaintenanceActive()) {
      await answer(t(userLangOf(cb.from), "maintenanceTitle"));
      return showMaintenance(cb.message.chat.id, cb.message.message_id, cb.from);
    }
    // Maintenance selesai: akun baru dibuat sekarang, payload tertahan
    // (referral/redeem) diproses, lalu dashboard.
    const isNewUser = !db.users[String(cb.from.id)];
    const u2 = getUser(cb.from);
    if (u2.banned) return answer("Akun kamu diblokir admin.");
    const held = db.maintenancePending[String(u2.id)]?.payload || "";
    if (held) { delete db.maintenancePending[String(u2.id)]; save(); }
    await answer();
    if (!(await gateForceJoin(cb.message.chat.id, cb.message.message_id, u2))) return;
    if (isNewUser && held) processReferral(u2, held);
    // Redeem manual: payload redeem_<KODE> tidak auto-menukar.
    return showMenu(cb.message.chat.id, cb.message.message_id, u2);
  }
  if ((cbData0 === "lang" || cbData0.startsWith("lang:")) && maintenanceGateActive(cb.from)) {
    const chatId0 = cb.message.chat.id, msgId0 = cb.message.message_id;
    if (cbData0 === "lang") {
      await answer();
      const pseudo = { id: cb.from.id, lang: userLangOf(cb.from) };
      return showLanguage(chatId0, msgId0, pseudo, "maint:retry");
    }
    const picked = cbData0.slice(5);
    if (LANGS.includes(picked)) {
      db.langPrefs[String(cb.from.id)] = picked;
      if (db.users[String(cb.from.id)]) db.users[String(cb.from.id)].lang = picked;
      save();
      const st = langAls.getStore(); if (st) st.lang = picked;
    }
    await answer(t(userLangOf(cb.from), "languageSaved"));
    return showMaintenance(chatId0, msgId0, cb.from);
  }
  const u = getUser(cb.from);
  const chatId = cb.message.chat.id, msgId = cb.message.message_id;
  let data = cb.data || "";
  if (u.banned && !isAdmin(u.id)) return answer("Akun kamu diblokir admin.");
  if (data.startsWith("adm") && !isAdmin(u.id)) return answer(); // diam: user tidak tahu menu admin
  if (data === "fj:check") {
    const result = await checkForceJoin(u);
    if (!result.ok) { await answer("Belum join semua. Join dulu ya."); return showForceJoin(chatId, msgId, u, result); }
    await answer("Sudah join. Selamat memakai FIKMOTION.");
    if (u.fjBlocked) {
      u.fjBlocked = false; save();
      // Pengguna bergabung hanya ke admin, tidak masuk log channel.
      notifyAdminsBg(userEventLog("Pengguna Bergabung", u, [["Status", "Lolos satpam join"]]),
        `<b>Pengguna bergabung</b>\n${esc(u.name)} lolos satpam join.\nID: <code>${u.id}</code>`);
    }
    // Sisa pendingRedeemCode versi lama dibersihkan tanpa auto-redeem.
    if (u.pendingRedeemCode) { u.pendingRedeemCode = ""; save(); }
    return showMenu(chatId, msgId, u);
  }
  if (!isAdmin(u.id) && !(await gateForceJoin(chatId, msgId, u))) { await answer("Join dulu ya."); return; }

  if (data.startsWith("adm")) { const st = langAls.getStore(); if (st) st.lang = "id"; }
  if (data === "lang") { await answer(); return showLanguage(chatId, msgId, u); }
  if (data.startsWith("lang:")) {
    const picked = data.slice(5);
    if (LANGS.includes(picked)) { u.lang = picked; save(); const st = langAls.getStore(); if (st) st.lang = picked; }
    await answer(t(u.lang, "languageSaved"));
    return showMenu(chatId, msgId, u);
  }
  if (data === "menu") { await answer(); return showMenu(chatId, msgId, u); }
  if (data === "features") { await answer(); return showFeatures(chatId, msgId, u); }
  if (data === "tt") { await answer(); return showTtPrompt(chatId, msgId, u); }
  if (data.startsWith("tt:")) {
    const parts = data.split(":");
    const action = parts[1], token = parts[2] || "";
    const session = ttSessions.get(token);
    if (!session || Number(session.userId) !== Number(u.id) || session.expiresAt < Date.now()) {
      await answer("Sesi download kedaluwarsa.");
      return showTtPrompt(chatId, msgId, u);
    }
    if (action === "back") { await answer(); const view = ttChoiceView(token, session.media);
      return editRich(chatId, msgId, view.rich, view.text, view.rows, view.opts); }
    if (action === "v") { await answer();
      const variants = session.media.videos.length ? session.media.videos
        : (session.media.slideshow ? [session.media.slideshow] : []);
      const rich = ttRich(session.media, richTitle("Download TikTok"), richSub("Pilih resolusi video"),
        richKv([["Resolusi tersedia", variants.map((v) => v.label).join(", ") || "-"]]),
        richP("Pilih resolusi dulu, file baru didownload setelah kamu memilih."),
        richFooter(nowWIB(Date.now())));
      return editRich(chatId, msgId, rich, "<b>Pilih resolusi video</b>",
        ttResolutionRows(token, session.media), ttPreview(session.media).opts); }
    if (action === "vr") { await answer("Mengunduh...");
      return ttDeliver(chatId, msgId, u, token, "video", parseInt(parts[3]) || 0); }
    if (action === "a") { await answer("Mengunduh..."); return ttDeliver(chatId, msgId, u, token, "audio"); }
    if (action === "p") { await answer("Mengunduh..."); return ttDeliver(chatId, msgId, u, token, "photo"); }
    if (action === "pa") { await answer("Mengunduh..."); return ttDeliver(chatId, msgId, u, token, "photoaudio"); }
    await answer(); return;
  }
  if (data === "idmenu") { await answer(); return showIdMenu(chatId, msgId, u); }
  if (data === "idother") { await answer(); return showIdOtherPrompt(chatId, msgId, u); }
  if (data === "idpicker") { await answer(); return showIdPicker(chatId, msgId, u); }
  if (data === "myid") { await answer(); return showId(chatId, msgId, u); }
  if (data === "transfer") { await answer(); return showTransfer(chatId, msgId, u); }
  if (data.startsWith("tf:no:")) { pendingTransfers.delete(data.slice(6)); await answer("Transfer dibatalkan."); return showFeatures(chatId, msgId, u); }
  if (data.startsWith("tf:ok:")) {
    const token = data.slice(6);
    const t = pendingTransfers.get(token);
    pendingTransfers.delete(token);
    if (!t || Number(t.fromId) !== Number(u.id) || t.expiresAt < Date.now()) {
      await answer("Konfirmasi kedaluwarsa. Ulangi transfer ya.");
      return showTransfer(chatId, msgId, u);
    }
    const recipient = db.users[String(t.toId)];
    const result = executeTransfer(u, recipient, t.amount);
    if (!result.ok) {
      await answer("Transfer gagal.");
      return editRich(chatId, msgId,
        richDoc(richTitle("Transfer Limit Gagal"), richQuote(result.error), richFooter(nowWIB(Date.now()))),
        `<b>Transfer Limit Gagal</b>\n${esc(result.error)}`,
        [[btn("Coba Lagi", "transfer", "success")], backRow("features")]);
    }
    await answer("Transfer terkirim.");
    logChannelBg(userEventLog("Transfer Limit Terkirim", u,
      [["Ke", `${recipient.name} (${recipient.id})`], ["Jumlah", `${t.amount} limit`]]));
    sendRich(recipient.id,
      richDoc(richTitle("Limit Diterima"),
        richKv([["Dari", `${u.name} (${u.id})`], ["Jumlah", `${t.amount} limit`],
          ["Sisa limit kamu hari ini", quotaOf(recipient).unlimited ? "Tanpa batas" : String(quotaOf(recipient).remaining)],
          ["Berlaku", "Hari ini, reset 00.00 WIB"]]),
        richFooter(nowWIB(Date.now()))),
      `<b>Limit Diterima</b>\nKamu menerima <b>${t.amount} limit</b> dari <b>${esc(u.name)}</b>. Berlaku hari ini, reset 00.00 WIB.`,
      [backRow("features")]).catch(() => {});
    return editRich(chatId, msgId,
      richDoc(richTitle("Transfer Limit Terkirim"),
        richKv([["Ke", `${recipient.name} (${recipient.id})`], ["Jumlah", `${t.amount} limit`],
          ["Saldo bisa ditransfer sekarang", result.senderBalanceLabel || String(result.senderBalance)]]),
        richFooter(nowWIB(Date.now()))),
      `<b>Transfer Limit Terkirim</b>\n<b>${t.amount} limit</b> terkirim ke <b>${esc(recipient.name)}</b>.\nSaldo bisa ditransfer sekarang: <b>${esc(result.senderBalanceLabel || String(result.senderBalance))}</b>`,
      [[btn("Transfer Lagi", "transfer", "success")], backRow("features")]);
  }
  if (data === "referral") { await answer(); return showReferral(chatId, msgId, u); }
  if (data.startsWith("ref:buy:")) { await answer(); return buyReferralPackage(chatId, msgId, u, parseInt(data.slice(8)) || 0); }
  if (data === "games") { await answer(); return showMiniGames(chatId, msgId, u); }
  if (data.startsWith("game:start:")) { await answer(); return showMiniGamePlay(chatId, msgId, u, data.slice(11)); }
  if (data.startsWith("game:pick:")) {
    const parts = data.split(":");
    const result = resolveMiniGame(u, parts[2] || "", parts.slice(3).join(":"));
    await answer(result.ok ? (result.outcome === "win" ? "Kamu menang" : result.outcome === "draw" ? "Hasil seri" : "Kamu kalah") : "Sesi game sudah selesai");
    return showMiniGameResult(chatId, msgId, u, result);
  }
  if (data === "daily") { await answer(); return showDailyClaim(chatId, msgId, u); }
  if (data === "daily:claim") { await answer("Mengklaim bonus..."); return claimDaily(chatId, msgId, u); }
  if (data.startsWith("redeem:use:")) data = "redeem"; // tombol lama: buka input manual, tidak auto-redeem
  if (data === "redeem") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Kode Redeem"), richP("Kirim kode redeem kamu ke chat ini. Hadiah poin atau bonus limit langsung ditambahkan bila kode valid."), richFooter(nowWIB(Date.now()))),
    `<b>Kode Redeem</b>\nKirim kode redeem kamu ke chat ini.`, [[btn("Batal", "features")]]);
    pending.set(u.id, { type: "redeem_code", msgId: m?.message_id || msgId }); return m; }
  if (data === "lb:noop") { await answer(); return; }
  if (data.startsWith("lb:")) { const [, cat, pageRaw] = data.split(":"); await answer(); return showLeaderboard(chatId, msgId, u, cat, parseInt(pageRaw) || 0); }
  if (data === "inboxmenu") {
    await answer("Membuka inbox...");
    if (!u.history.length) return editRich(chatId, msgId,
      richDoc(richTitle("Inbox Premium"), richP("Belum ada akun di riwayat. Generate dulu, lalu inbox bisa dibuka dari sini, hasil generate, atau Riwayat.")),
      `<b>Inbox Premium</b>\nBelum ada akun di riwayat. Generate dulu ya.`,
      [[btn("Generate", "gen")], backRow("features")]);
    return showInbox(chatId, msgId, u, u.history[0], "h");
  }
  if (data === "gen") {
    await answer();
    const rows = [];
    for (let i = 0; i < PROVIDERS.length; i += 2)
      rows.push(PROVIDERS.slice(i, i + 2).map((p) => btn(p + (db.settings.providers[p] === false ? " (off)" : ""), `genp:${p}`)));
    return editRich(chatId, msgId,
      richDoc(richTitle("Generate Akun Premium"), richQuote("Pilih provider. Semua menghasilkan akun Premium aktif, inbox bisa dibuka langsung di bot."),
        richTable(["Provider", "Status"], PROVIDERS.map((x) => [x, db.settings.providers[x] === false ? "Off" : "Aktif"])), richFooter(nowWIB(Date.now()))),
      `<b>Generate Akun Premium</b>\nPilih provider. Semua menghasilkan akun Premium aktif.`, [...rows, backRow()]);
  }
  if (data.startsWith("genp:")) {
    await answer();
    const p = data.slice(5);
    return editRich(chatId, msgId,
      richDoc(richTitle("Generate Akun Premium"), richKv([["Provider", p], ["Maksimal sekali generate", `${MAX_BULK} akun`], ["Estimasi", "30-60 detik per akun"]]),
        richP("Pilih jumlah akun di bawah."), richFooter(nowWIB(Date.now()))),
      `<b>Provider: ${esc(p)}</b>\nPilih jumlah akun (maksimal ${MAX_BULK} sekali generate).`,
      [[1, 2, 3, 4, 5].map((n) => btn(String(n), `gen:${p}:${n}`)), [btn("Pilih Provider Lain", "gen")], backRow()]);
  }
  if (data.startsWith("genstop:")) {
    const stopped = requestGenerateStop(u.id, data.slice(8));
    await answer(stopped
      ? "Stop diterima. Akun yang sedang diproses tetap ditunggu, sisanya dibatalkan."
      : "Generate sudah selesai.");
    return;
  }
  if (data.startsWith("gen:")) {
    const [, p, n] = data.split(":");
    await answer("Memproses...");
    return doGenerate(chatId, msgId, u, p, Math.min(MAX_BULK, Math.max(1, parseInt(n) || 1)));
  }
  if (data === "act") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Aktivasi Email Sendiri"), richP("Kirim alamat email kamu ke chat ini. Link aktivasi akan dikirim ke email tersebut."), richFooter(nowWIB(Date.now()))),
    `<b>Aktivasi Email Sendiri</b>\nKirim alamat email kamu ke chat ini. Link aktivasi akan dikirim ke email tersebut.`, [[btn("Batal", "menu")]]);
    pending.set(u.id, { type: "act_email", msgId: m?.message_id || msgId }); return m; }
  if (data === "check") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Cek Status Premium"), richP("Kirim alamat email yang mau diperiksa."), richFooter(nowWIB(Date.now()))),
    `<b>Cek Status Premium</b>\nKirim alamat email yang mau diperiksa.`, [[btn("Batal", "features")]]);
    pending.set(u.id, { type: "check_email", msgId: m?.message_id || msgId }); return m; }
  if (data === "profile") {
    await answer(); const q = quotaOf(u);
    return editRich(chatId, msgId,
      richDoc(richTitle("Limit dan Profil"), `<p>Pengguna: ${mentionLink(u.id, u.name, u.username)}</p><p>ID Telegram: <code>${u.id}</code></p>`,
        richKv([["Nama", u.name], ["Username", u.username ? "@" + u.username : "-"], ["ID Telegram", String(u.id)], ["Role", ROLE_LABEL[u.role]],
        ["Limit harian", q.unlimited ? "Tanpa batas" : String(q.daily)], ["Terpakai hari ini", String(q.used)],
        ["Sisa", q.unlimited ? "Tanpa batas" : String(q.remaining)], ["Total generate", String(u.totalUsed)],
        ["Poin referral", String(u.refPoints || 0)], ["Jumlah diundang", String(u.refCount || 0)], ["Bergabung", nowWIB(u.createdAt)]])),
      `<b>Limit dan Profil</b>\nNama: <b>${esc(u.name)}</b>\nID: <code>${u.id}</code>\nRole: <b>${ROLE_LABEL[u.role]}</b>\nLimit harian: <b>${q.unlimited ? "Tanpa batas" : q.daily}</b>\nTerpakai hari ini: <b>${q.used}</b>\nSisa: <b>${q.unlimited ? "Tanpa batas" : q.remaining}</b>\nTotal generate: <b>${u.totalUsed}</b>\nBergabung: ${nowWIB(u.createdAt)}`,
      [[copyBtn("Salin ID", String(u.id)), ...(u.username ? [copyBtn("Salin Username", "@" + u.username)] : [])],
       [btn("Minta Naik Role", "upgrade")], backRow("features")]);
  }
  if (data === "history") {
    await answer();
    if (!u.history.length) return edit(chatId, msgId, `<b>Riwayat Saya</b>\nBelum ada akun. Generate dulu dari menu utama.`, [[btn("Generate", "gen")], backRow("features")]);
    const items = u.history.slice(0, 10);
    let text = `<b>Riwayat Saya</b> (10 terbaru dari ${u.history.length})\n`;
    const rows = [];
    items.forEach((h, i) => {
      text += `\n<b>${i + 1}. ${esc(h.email)}</b>\n${esc(h.provider)} | ${nowWIB(h.ts)}`;
      rows.push([copyBtn(`Salin Email ${i + 1}`, h.email), btn(`Buka Inbox di Bot ${i + 1}`, `inb:${i}:h`)]);
      if (h.inbox) rows.push([urlBtn(`Buka di Provider ${i + 1}`, h.inbox), copyBtn(`Salin Link Inbox ${i + 1}`, h.inbox)]);
    });
    rows.push([btn("Export Riwayat (.txt)", "history:export")], backRow("features"));
    const rich = richDoc(richTitle("Riwayat Saya"), richP(`10 terbaru dari ${u.history.length} akun.`),
      richTable(["No", "Email", "Provider", "Waktu"], items.map((h, i) => [String(i + 1), h.email, h.provider, nowWIB(h.ts)]), "Riwayat akun"));
    return editRich(chatId, msgId, rich, text, rows);
  }
  if (data === "history:export") {
    await answer("Menyiapkan file...");
    const content = u.history.map((h) => `${h.email} | ${h.provider} | ${nowWIB(h.ts)}${h.inbox ? " | " + h.inbox : ""}`).join("\n");
    return sendDocument(chatId, `riwayat-fikmotion-${u.id}.txt`, content || "Kosong", "Riwayat akun FIKMOTION kamu.");
  }
  if (data === "status") {
    await answer("Memeriksa...");
    if (isMaintenanceActive() && !isAdmin(u.id)) {
      const sch = maintenanceSchedule();
      return editRich(chatId, msgId,
        richDoc(richTitle("Status Server"), richKv([["Server", "maintenance"],
          ...(sch ? [["Selesai", nowWIB(sch.endAt)]] : [])]), richP(maintenanceMessage())),
        `<b>Maintenance</b>\n${esc(maintenanceMessage())}${sch ? `\nSelesai: <b>${esc(nowWIB(sch.endAt))}</b>` : ""}`,
        [[btn("Periksa Lagi", "status")], backRow("features")]);
    }
    const rows = [[btn("Periksa Lagi", "status")], backRow("features")];
    const gagal = () => { setServiceHealth("gangguan"); return editRich(chatId, msgId,
      richDoc(richTitle("Status Server"), richKv([["Server", "gangguan"]]), richP("Coba lagi nanti.")),
      `<b>Server gangguan</b>\nCoba lagi nanti.`, rows); };
    if (!serviceConfigured()) return gagal();
    const mulai = Date.now();
    try {
      const res = await serviceRequest("limit", {}, 30000);
      const ms = Math.max(1, Math.round(Date.now() - mulai));
      if (!res.ok) return gagal();
      return editRich(chatId, msgId,
        richDoc(richTitle("Status Server"), richQuote("Layanan Premium berjalan normal."), richKv([["Server", "normal"], ["Up time", `${ms}ms`]]), richFooter(nowWIB(Date.now()))),
        `<b>Server normal</b>\nUp time ${ms}ms`, rows);
    } catch { return gagal(); }
  }
  if (data === "guide") {
    await answer();
    return editRich(chatId, msgId,
      richDoc(richTitle("Cara Penggunaan"),
        richSub("1. Generate Akun Premium"),
        richP(`Tekan Generate, pilih provider, pilih jumlah (1 sampai ${MAX_BULK}). Akun dibuat dan Premium langsung aktif. Hasil berisi email dengan tombol Buka Inbox di Bot, Buka di Provider, Salin Email, dan Salin Link Inbox.`),
        richSub("2. Inbox di Bot"),
        richP("Tekan Buka Inbox di Bot untuk membaca pesan langsung di Telegram. Ada Refresh Inbox, Baca Pesan, Salin Kode, Salin Link Aktivasi, dan tombol kembali. Riwayat lama juga bisa membuka inbox yang sama."),
        richSub("3. Aktivasi Email Sendiri"),
        richP("Tekan Aktivasi, kirim alamat email kamu. Magic link dikirim ke email itu. Buka inbox atau spam, salin link-nya, kirim balik ke bot ini."),
        richSub("4. Bonus Harian, Redeem, Leaderboard"), richP("Di menu Fitur ada Klaim Bonus Harian, Kode Redeem (kode baru diumumkan otomatis dengan button Copy Kode + Redeem manual), dan Leaderboard peringkat Referral, Generate, Aktivasi Email Sendiri, dan Poin dengan tombol kategori serta Back dan Next."), richSub("5. Transfer Limit dan Cek ID"), richP("Di menu Fitur ada Transfer Limit untuk mengirim limit ke pengguna lain bebas tanpa batas jumlah, frekuensi, biaya, dan jeda, serta Cek ID untuk kartu ID kamu atau pengguna lain via username berisi foto profil, ID, data center, warna profil, estimasi tanggal buat, status Premium, dan status akun. Saat maintenance aktif, semua fitur ditahan total untuk user biasa sampai selesai, hanya Coba Lagi dan pilihan bahasa yang bisa dipakai."), richSub("6. Download TikTok"), richP("Kirim /tt diikuti link TikTok, atau tekan Fitur lalu Download TikTok. Pilih Video, Audio, Foto, atau Foto+Audio sebelum download. Untuk Video, pilih resolusi yang tersedia dulu."), richSub("Limit"),
        richTable(["Role", "Limit per hari"], [["User", "10"], ["Reseller", "500"], ["Partner", "1.500"], ["Admin", "Tanpa batas"]]),
        richP(`Sekali generate maksimal ${MAX_BULK} akun. Limit reset 00.00 WIB. Proses generate biasanya 30-60 detik per akun. Jangan bagikan inbox kamu ke orang lain.`),
        richFooter(nowWIB(Date.now()))),
      GUIDE, [backRow("features")]);
  }
  if (data === "faq") {
    await answer();
    return editRich(chatId, msgId,
      richDoc(richTitle("Tanya Jawab"),
        richDetails("Apakah gratis?", richP("Ya. FIKMOTION gratis untuk user."), true),
        richDetails("Inbox bisa dibuka di bot?", richP("Bisa. Tekan Buka Inbox di Bot pada hasil generate atau riwayat, lalu Baca Pesan untuk melihat isi, kode, dan link aktivasi. Bila inbox belum terbaca, ada Refresh Inbox dan Buka di Provider sebagai cadangan."), true),
        richDetails("Provider apa yang dipilih?", richP("Semua provider sama-sama menghasilkan akun Premium. Kalau satu provider gagal, coba provider lain atau Random.")),
        richDetails("Generate gagal, limit kepotong?", richP("Tidak. Limit hanya berkurang untuk akun yang berhasil dibuat.")),
        richDetails("Magic link tidak masuk?", richP("Periksa folder spam atau promosi, tunggu 1 sampai 2 menit, lalu kirim ulang dari menu Aktivasi.")),
        richDetails("Download TikTok bagaimana?", richP("Kirim /tt diikuti link TikTok, lalu pilih Video, Audio, Foto, atau Foto+Audio. Untuk Video, pilih resolusi dulu sebelum file didownload.")),
        richDetails("Yang dikirim link atau kode aktivasi?", richP("Link aktivasi, bukan kode. Salin link dari email Alight Motion lalu kirim ke bot.")),
        richDetails("Mau limit lebih besar?", richP("Tekan Minta Naik Role. Admin memeriksa dan memutuskan.")),
        richFooter(nowWIB(Date.now()))),
      FAQ, [backRow("features")]);
  }
  if (data === "upgrade") {
    await answer();
    if (u.role !== "user") return edit(chatId, msgId, `Role kamu sudah <b>${ROLE_LABEL[u.role]}</b>.`, [backRow("features")]);
    if (db.requests.some((r) => r.userId === u.id && r.status === "pending"))
      return edit(chatId, msgId, `Permintaan kamu sedang menunggu keputusan admin.`, [backRow("features")]);
    return edit(chatId, msgId,
      `<b>Minta Naik Role</b>\nUser: 10 per hari\nReseller: 500 per hari\nPartner: 1.500 per hari\n\nKirim permintaan ke admin?`,
      [[btn("Minta Reseller", "upgrade:reseller"), btn("Minta Partner", "upgrade:partner")], backRow("features")]);
  }
  if (data.startsWith("upgrade:")) {
    const to = data.slice(8);
    const req = { id: Date.now().toString(36), userId: u.id, name: u.name, username: u.username, from: u.role, to, status: "pending", ts: Date.now() };
    db.requests.push(req); save(); await answer("Permintaan terkirim.");
    logChannelBg(userEventLog("Permintaan Naik Role", u, [["Role", `${ROLE_LABEL[req.from]} menjadi ${ROLE_LABEL[to]}`]]));
    await notifyAdminsRich(
      richDoc(richTitle("Permintaan Naik Role"), richKv([["Pengguna", u.name], ["Username", u.username ? "@" + u.username : "-"],
        ["ID Telegram", String(u.id)], ["Role", `${ROLE_LABEL[req.from]} menjadi ${ROLE_LABEL[to]}`], ["Total generate", String(u.totalUsed)]])),
      `<b>Permintaan Naik Role</b>\n${esc(u.name)}${u.username ? " (@" + esc(u.username) + ")" : ""}\nID: <code>${u.id}</code>\n${ROLE_LABEL[req.from]} menjadi <b>${ROLE_LABEL[to]}</b>\nTotal generate: ${u.totalUsed}`,
      [[btn("Setujui", `adm:req:${req.id}:ok`), btn("Tolak", `adm:req:${req.id}:no`)]]);
    return edit(chatId, msgId, `Permintaan terkirim. Admin akan memeriksa. Kamu diberi tahu hasilnya di sini.`, [backRow("features")]);
  }

  if (data.startsWith("inb:")) {
    await answer("Membuka inbox...");
    const [, idxRaw, src] = data.split(":");
    const entry = u.history[parseInt(idxRaw) || 0];
    if (!entry) return edit(chatId, msgId, `<b>Inbox Premium</b>\nAkun tidak ditemukan di riwayat.`, [[btn("Riwayat Saya", "history")], backRow()]);
    return showInbox(chatId, msgId, u, entry, src === "g" ? "g" : "h");
  }
  if (data === "inbr") {
    await answer("Refresh inbox...");
    const st = inboxState.get(u.id);
    if (!st) return edit(chatId, msgId, `<b>Inbox Premium</b>\nSesi inbox berakhir. Buka lagi dari riwayat.`, [[btn("Riwayat Saya", "history")], backRow()]);
    return showInbox(chatId, msgId, u, st.entry, st.source);
  }
  if (data.startsWith("inbd:")) {
    await answer("Membuka pesan...");
    return showInboxDetail(chatId, msgId, u, parseInt(data.slice(5)) || 0);
  }
  if (data === "genresult") {
    await answer();
    const last = lastResult.get(u.id);
    if (!last) return showMenu(chatId, msgId, u);
    return editRich(chatId, msgId, last.rich, last.text, last.rows);
  }

  // ---------- admin callbacks (sudah dipastikan admin di atas) ----------
  // v1.39: semua layar menu admin lama dihapus. Callback menu lama dari
  // pesan lama diarahkan ke Mini App; callback aksi backend tetap ada
  // untuk notifikasi lama dan kompatibilitas, tanpa pintu menu teks.
  const admPage = { adm: "dashboard", "adm:monitor": "monitoring" }[data];
  if (admPage) { await answer(); return showAdmin(chatId, msgId, u, admPage); }
  if (data === "adm:restart") {
    await answer();
    const rows = [[btn("Ya, Restart", "adm:restart:yes", "danger")], [btn("Batal", "adm:restart:no")]];
    return editRich(chatId, msgId,
      richDoc(richTitle("Restart Bot"), richQuote("Bot akan berhenti bersih lalu jalan lagi satu instance. Proses yang sedang berjalan ditunggu selesai dulu."),
        richKv([["Versi bot", BOT_VERSION], ["Mode restart", restartModeLabel(restartModeFor())],
          ["Status", "Menunggu konfirmasi"]]), richFooter(nowWIB(Date.now()))),
      `<b>Restart Bot</b>\nBot akan berhenti bersih lalu jalan lagi satu instance. Yakin restart sekarang?`, rows);
  }
  if (data === "adm:restart:no") { await answer("Restart dibatalkan."); return showAdmin(chatId, msgId, u); }
  if (data === "adm:restart:yes") {
    await answer("Restart bot...");
    logAct(u, "admin:restart", BOT_VERSION);
    const out = await editRich(chatId, msgId,
      richDoc(richTitle("Bot Restart"), richQuote("Bot restart sekarang. Tunggu beberapa detik, lalu tekan /start."),
        richKv([["Versi bot", BOT_VERSION], ["Mode restart", restartModeLabel(restartModeFor())],
          ["Status", "Restart"]]), richFooter(nowWIB(Date.now()))),
      `<b>Bot restart...</b>\nTunggu beberapa detik, lalu tekan /start.`, [backRow("adm")]);
    setTimeout(() => {
      Promise.resolve((restartImplForTest || (() => restartSelf({ reason: "Restart manual admin" })))())
        .catch((e) => console.error("[restart] restart manual gagal:", e.message));
    }, restartImplForTest ? 0 : 1200);
    return out;
  }
  if (data === "adm:premiumpkg") {
    await answer();
    if (telegramPackagePresent())
      return editRich(chatId, msgId,
        richDoc(richTitle("Paket Premium"), richQuote("Paket telegram sudah terpasang. Deteksi Premium MTProto siap dipakai."),
          richKv([["Paket", TELEGRAM_PACKAGE_SPEC], ["Status", "Terpasang"]]), richFooter(nowWIB(Date.now()))),
        `<b>Paket Premium</b>\nPaket telegram sudah terpasang.`, [backRow("adm")]);
    const rows = [[btn("Ya, Pasang Sekarang", "adm:premiumpkg:yes", "success")], [btn("Batal", "adm:premiumpkg:no")]];
    return editRich(chatId, msgId,
      richDoc(richTitle("Pasang Paket Premium"),
        richQuote("Bot akan memasang paket telegram sendiri (npm install telegram@^2.26.22) tanpa console panel, lalu restart sekali. Selama install bot bisa tidak merespons sampai sekitar 3 menit."),
        richKv([["Paket", TELEGRAM_PACKAGE_SPEC],
          ["Konfigurasi MTProto", mtprotoStatus().configPresent ? "Terisi" : "Belum diisi di config.js"],
          ["Status", "Menunggu konfirmasi"]]), richFooter(nowWIB(Date.now()))),
      `<b>Pasang Paket Premium</b>\nBot memasang paket telegram sendiri lalu restart sekali. Yakin pasang sekarang?`, rows);
  }
  if (data === "adm:premiumpkg:no") { await answer("Pemasangan dibatalkan."); return showAdmin(chatId, msgId, u); }
  if (data === "adm:premiumpkg:yes") {
    await answer("Memasang paket Premium...");
    logAct(u, "admin:premium-package-install", TELEGRAM_PACKAGE_SPEC);
    await editRich(chatId, msgId,
      richDoc(richTitle("Memasang Paket Premium"),
        richQuote("Sedang memasang paket telegram. Bot restart sendiri setelah terpasang; tunggu lalu tekan /start."),
        richKv([["Paket", TELEGRAM_PACKAGE_SPEC], ["Status", "Memasang"]]), richFooter(nowWIB(Date.now()))),
      `<b>Memasang Paket Premium...</b>\nBot restart sendiri setelah terpasang.`, [backRow("adm")]);
    const res = await ensureTelegramPackageInstalled({ force: true, source: "admin-menu" })
      .catch((e) => ({ status: "failed", error: String(e?.message || e).slice(0, 200) }));
    if (res.status === "installed" || res.status === "already-installed") return res;
    return editRich(chatId, msgId,
      richDoc(richTitle("Pasang Paket Premium Gagal"),
        richQuote("Paket telegram belum terpasang. Bot tetap jalan normal; Premium user lain tampil Tidak diketahui. Coba lagi dari Menu Admin > Pasang Paket Premium."),
        richKv([["Paket", TELEGRAM_PACKAGE_SPEC], ["Status", res.status],
          ["Penyebab", String(res.error || res.status).slice(0, 160)]]), richFooter(nowWIB(Date.now()))),
      `<b>Pasang Paket Premium Gagal</b>\nBot tetap jalan normal. Coba lagi dari Menu Admin.`,
      [[btn("Coba Lagi", "adm:premiumpkg", "success")], backRow("adm")]);
  }
  if (data === "adm:update") {
    // Cek saja, TIDAK langsung update. Update baru dipasang setelah admin
    // klik button Update Sekarang.
    await answer("Memeriksa update...");
    const res = await checkForUpdate({ force: true, checkOnly: true });
    const label = res.dependencyOnly
      ? "Sudah versi terbaru, tapi paket telegram belum terpasang. Klik Update Sekarang untuk memasang dependency lalu restart."
      : ({ "update-available": "Ada update tersedia. Klik Update Sekarang untuk memasangnya.",
      "no-update": "Sudah versi terbaru.",
      "skipped": "Repo GitHub belum diisi di config.js atau auto-update mati.",
      "invalid": "File dari GitHub tidak valid, update tidak bisa dipasang dan versi lama tetap jalan.",
      "failed": "Cek update gagal, bot tetap jalan versi sekarang." }[res.status] || res.status);
    const rows = [];
    if (res.status === "update-available")
      rows.push([btn("Update Sekarang", "adm:update:apply", "success")]);
    rows.push([btn("Cek Lagi", "adm:update")], backRow("adm"));
    const rich = richDoc(richTitle("Update Bot"), richQuote(label),
      richKv([["Versi bot", BOT_VERSION], ["Repo", cfg.githubRepo || "-"], ["Branch", cfg.githubBranch],
        ["Commit sekarang", versionInfo.commit ? String(versionInfo.commit).slice(0, 7) : "-"],
        ["Commit terbaru", res.commit ? String(res.commit).slice(0, 7) : "-"],
        ["Terakhir update", versionInfo.updatedAt ? nowWIB(versionInfo.updatedAt) : "-"],
        ["Status", label]]), richFooter(nowWIB(Date.now())));
    return editRich(chatId, msgId, rich, `<b>Update Bot</b>\n${esc(label)}`, rows);
  }
  if (data === "adm:update:apply") {
    await answer("Memasang update...");
    // Penanda ditulis sebelum update dipasang supaya setelah bot restart
    // versi baru, pesan sukses update terkirim sekali ke admin ini.
    const check = await checkForUpdate({ force: true, checkOnly: true });
    if (check.status === "no-update") {
      clearUpdateNotify();
      return editRich(chatId, msgId,
        richDoc(richTitle("Update Bot"), richQuote("Sudah versi terbaru, tidak ada yang perlu dipasang."),
          richKv([["Versi bot", BOT_VERSION], ["Status", "Sudah versi terbaru"]])),
        `<b>Update Bot</b>\nSudah versi terbaru.`, [[btn("Cek Lagi", "adm:update")], backRow("adm")]);
    }
    if (check.status !== "update-available") {
      clearUpdateNotify();
      const label = check.status === "invalid"
        ? "File dari GitHub tidak valid, update dibatalkan dan versi lama tetap jalan."
        : check.status === "skipped"
          ? "Repo GitHub belum diisi di config.js atau auto-update mati."
          : "Update gagal. Bot tetap jalan memakai versi sekarang.";
      return editRich(chatId, msgId,
        richDoc(richTitle("Update Gagal"), richQuote(label),
          richKv([["Versi bot", BOT_VERSION], ["Status", "Gagal update"]])),
        `<b>Update Gagal</b>\n${esc(label)}`, [[btn("Cek Lagi", "adm:update")], backRow("adm")]);
    }
    writeUpdateNotify({ adminId: u.id, chatId, fromVersion: BOT_VERSION, targetCommit: check.commit });
    const res = await checkForUpdate({ force: true });
    if (res.status === "updated") {
      const out = await editRich(chatId, msgId,
        richDoc(richTitle("Memasang Update"), richQuote("Update terpasang. Bot restart sekarang, pesan sukses update akan dikirim setelah bot versi baru jalan."),
          richKv([["Versi bot", BOT_VERSION], ["Commit baru", String(res.commit || check.commit).slice(0, 7)], ["Status", "Restart"] ])),
        `<b>Memasang Update</b>\nUpdate terpasang, bot restart sekarang. Pesan sukses update akan dikirim setelah bot versi baru jalan.`,
        [backRow("adm")]);
      setTimeout(() => {
        // restartSelf menghentikan polling lama dulu, menunggu handler
        // selesai, baru spawn/exit satu instance (tanpa Conflict).
        Promise.resolve((restartImplForTest || (() => restartSelf({ reason: "Update manual admin terpasang" })))())
          .catch((e) => console.error("[auto-update] restart gagal:", e.message));
      }, restartImplForTest ? 0 : 1500);
      return out;
    }
    // Gagal memasang: penanda dihapus, admin langsung diberi tahu.
    clearUpdateNotify();
    const label = res.status === "invalid"
      ? "File dari GitHub tidak valid, update dibatalkan dan versi lama tetap jalan."
      : "Update gagal. Bot tetap jalan memakai versi sekarang.";
    return editRich(chatId, msgId,
      richDoc(richTitle("Update Gagal"), richQuote(label),
        richKv([["Versi bot", BOT_VERSION], ["Status", "Gagal update"]])),
      `<b>Update Gagal</b>\n${esc(label)}`, [[btn("Coba Lagi", "adm:update")], backRow("adm")]);
  }
  if (data === "adm:monitor") {
    await answer("Memuat...");
    const s = stats();
    let upstream = "Layanan belum dikonfigurasi.";
    if (serviceConfigured()) {
      try { const res = await serviceRequest("limit", {}, 30000); upstream = res.ok ? limitText(res.data) : res.error; }
      catch { upstream = "Server gangguan. Coba lagi nanti."; }
    }
    const prov = Object.entries(s.byProvider).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p}: ${n}`).join("\n") || "-";
    const topLine = (list, key) => list.map((x, i) => `${i + 1}. ${esc(x.name)} (${ROLE_LABEL[x.role]}) — ${x[key] || 0}`).join("\n") || "-";
    const recent = s.recentActivity.map((l) => `${nowWIB(l.ts)} | ${esc(l.name)} | ${esc(l.label)} | ${l.ok ? "sukses" : "gagal"} | ${esc(l.detail)}`).join("\n") || "Belum ada aktivitas.";
    const recentFail = s.recentFail.map((l) => `${nowWIB(l.ts)} | ${esc(l.name)} | ${esc(l.label)} | ${esc(l.detail)}`).join("\n") || "Tidak ada kegagalan.";
    const provRows = Object.entries(s.byProvider).sort((a, b) => b[1] - a[1]).map(([pr, n]) => [pr, String(n)]);
    const failRows = s.recentFail.map((l) => [nowWIB(l.ts), l.name, l.label, l.detail]);
    const recentRows = s.recentActivity.map((l) => [nowWIB(l.ts), l.name, l.label, l.ok ? "Sukses" : "Gagal"]);
    return editRich(chatId, msgId,
      richDoc(richTitle("Monitoring Lengkap"),
        richKv([["Pengguna bot", `${s.users.length} (diblokir ${s.banned})`],
          ["Total Premium aktif", `${s.accounts} (hari ini ${s.accountsToday})`],
          ["Generate", `${s.generate.accounts} akun (hari ini ${s.generate.todayAccounts}) | permintaan ${s.generate.requests} | sukses ${s.generate.okRequests} | gagal ${s.generate.failRequests} | ${s.generate.rate}%`],
          ["Aktivasi Email Sendiri", `${s.aktivasi.accounts} akun (hari ini ${s.aktivasi.todayAccounts}) | link terkirim ${s.aktivasi.sentOk}/${s.aktivasi.sent} | verifikasi ${s.aktivasi.requests} | sukses ${s.aktivasi.okRequests} | gagal ${s.aktivasi.failRequests} | ${s.aktivasi.rate}%`],
          ["Aktivitas hari ini", `${s.today.length} catatan`], ["Layanan", upstream]]),
        richSub("Generate per Provider"), provRows.length ? richTable(["Provider", "Akun"], provRows) : richP("-"),
        richSub("Top Generate"), richList(s.topGenerate.map((x) => `${x.name} (${ROLE_LABEL[x.role]}) - ${x.generateCount || 0}`), true),
        richSub("Top Aktivasi Email Sendiri"), richList(s.topAktivasi.map((x) => `${x.name} (${ROLE_LABEL[x.role]}) - ${x.magicCount || 0}`), true),
        richDetails("Aktivitas terakhir (Generate + Aktivasi)", recentRows.length ? richTable(["Waktu", "Pengguna", "Aksi", "Status"], recentRows) : richP("Belum ada aktivitas."), true),
        richDetails("Kegagalan terakhir", failRows.length ? richTable(["Waktu", "Pengguna", "Aksi", "Detail"], failRows) : richP("Tidak ada kegagalan."), true),
        richFooter(nowWIB(Date.now()))),
      `<b>Monitoring Lengkap</b>\nPengguna bot: <b>${s.users.length}</b> (diblokir ${s.banned})\nTotal Premium aktif: <b>${s.accounts}</b> | hari ini <b>${s.accountsToday}</b>\n` +
      `<b>Generate:</b> ${s.generate.accounts} akun (hari ini ${s.generate.todayAccounts}) | permintaan ${s.generate.requests} | sukses ${s.generate.okRequests} | gagal ${s.generate.failRequests} | ${s.generate.rate}%\n` +
      `<b>Aktivasi Email Sendiri:</b> ${s.aktivasi.accounts} akun (hari ini ${s.aktivasi.todayAccounts}) | link terkirim ${s.aktivasi.sentOk}/${s.aktivasi.sent} | verifikasi ${s.aktivasi.requests} | sukses ${s.aktivasi.okRequests} | gagal ${s.aktivasi.failRequests} | ${s.aktivasi.rate}%\n` +
      `Aktivitas hari ini: <b>${s.today.length}</b> catatan\n${esc(upstream)}\n\n<b>Generate per provider</b>\n${esc(prov)}\n\n<b>Top Generate</b>\n${topLine(s.topGenerate, "generateCount")}\n\n<b>Top Aktivasi Email Sendiri</b>\n${topLine(s.topAktivasi, "magicCount")}\n\n<b>Aktivitas terakhir</b>\n${recent}\n\n<b>Kegagalan terakhir</b>\n${recentFail}`,
      [[btn("Muat Ulang", "adm:monitor")], backRow("adm")]);
  }
  if (data === "adm:users" || data.startsWith("adm:users:")) {
    await answer();
    const page = parseInt(data.split(":")[2]) || 0;
    const all = Object.values(db.users).sort((a, b) => b.lastSeen - a.lastSeen);
    const slice = all.slice(page * 8, page * 8 + 8);
    const rows = slice.map((x) => [btn(`${x.name} | ${ROLE_LABEL[x.role]} | ${x.totalUsed}${x.banned ? " | BLOKIR" : ""}`, `adm:user:${x.id}`)]);
    const nav = [];
    if (page > 0) nav.push(btn("Sebelumnya", `adm:users:${page - 1}`));
    if ((page + 1) * 8 < all.length) nav.push(btn("Berikutnya", `adm:users:${page + 1}`));
    if (nav.length) rows.push(nav);
    rows.push([btn("Cari Pengguna", "adm:search")], backRow("adm"));
    return editRich(chatId, msgId,
      richDoc(richTitle("Kelola Pengguna"), richP("Tekan nama untuk kontrol lengkap."),
        richKv([["Total pengguna", String(all.length)], ["Halaman", String(page + 1)]]),
        slice.length ? richTable(["Nama", "Role", "Generate", "Status"],
          slice.map((x) => [x.name, ROLE_LABEL[x.role], String(x.totalUsed), x.banned ? "BLOKIR" : "Aktif"]), "Pengguna halaman ini") : richP("Belum ada pengguna.")),
      `<b>Kelola Pengguna</b> (${all.length} total, halaman ${page + 1})\nTekan nama untuk kontrol lengkap.`, rows);
  }
  if (data === "adm:search") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Cari Pengguna"), richP("Kirim ID Telegram, username, atau nama pengguna yang dicari.")),
    `Kirim ID Telegram, username, atau nama pengguna yang dicari.`, [[btn("Batal", "adm:users")]]);
    pending.set(u.id, { type: "adm_search", msgId: m?.message_id || msgId }); return m; }
  if (data.startsWith("adm:user:")) { await answer(); const t = db.users[data.slice(9)]; return t ? showAdminUser(chatId, msgId, t) : edit(chatId, msgId, "Tidak ditemukan.", [backRow("adm:users")]); }
  if (data.startsWith("adm:role:")) {
    const [, , id, role] = data.split(":"); const t = db.users[id];
    if (t && !isAdmin(t.id)) { const dari = t.role; t.role = role; save(); logAct(u, "admin:role", `${id} menjadi ${role}`);
      logChannelBg(userEventLog("Role Diubah Admin", t, [["Role", `${ROLE_LABEL[dari]} menjadi ${ROLE_LABEL[role]}`], ["Oleh admin", u.name]])); send(t.id, `Role kamu sekarang <b>${ROLE_LABEL[role]}</b>. Limit harian: <b>${ROLE_QUOTA[role] < 0 ? "tanpa batas" : ROLE_QUOTA[role]}</b>.`, [backRow()]).catch(() => {}); }
    await answer("Role diubah."); return showAdminUser(chatId, msgId, t);
  }
  if (data.startsWith("adm:bonus:")) { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Bonus Limit"), richP("Kirim angka bonus limit harian untuk pengguna ini. Contoh: 50. Kirim 0 untuk menghapus bonus.")),
    `Kirim angka bonus limit harian untuk pengguna ini. Contoh: 50. Kirim 0 untuk menghapus bonus.`, [[btn("Batal", "adm:users")]]);
    pending.set(u.id, { type: "adm_bonus", target: data.slice(10), msgId: m?.message_id || msgId }); return m; }
  if (data.startsWith("adm:reset:")) { const t = db.users[data.slice(10)]; if (t) { t.usedToday = 0; t.quotaDate = todayWIB(); save(); logAct(u, "admin:reset-limit", String(t.id)); } await answer("Limit direset."); return showAdminUser(chatId, msgId, t); }
  if (data.startsWith("adm:ban:")) { const t = db.users[data.slice(8)];
    if (t && !isAdmin(t.id)) { t.banned = !t.banned; save(); logAct(u, t.banned ? "admin:ban" : "admin:unban", String(t.id));
      logChannelBg(userEventLog(t.banned ? "Pengguna Diblokir" : "Blokir Dibuka", t, [["Oleh admin", u.name]])); }
    await answer(); return showAdminUser(chatId, msgId, t); }
  if (data.startsWith("adm:hist:")) {
    await answer(); const t = db.users[data.slice(9)];
    const list = (t?.history || []).slice(0, 15).map((h, i) => `${i + 1}. ${esc(h.email)} | ${esc(h.provider)} | ${nowWIB(h.ts)}`).join("\n") || "Kosong.";
    const histRows = (t?.history || []).slice(0, 15).map((h, i) => [String(i + 1), h.email, h.provider, nowWIB(h.ts)]);
    return editRich(chatId, msgId,
      richDoc(richTitle(`Riwayat ${t?.name || ""}`), histRows.length ? richTable(["No", "Email", "Provider", "Waktu"], histRows) : richP("Kosong.")),
      `<b>Riwayat ${esc(t?.name || "")}</b>\n${list}`, [backRow(`adm:user:${t?.id}`)]);
  }
  if (data.startsWith("adm:del:")) {
    await answer();
    const id = data.slice(8);
    return editRich(chatId, msgId,
      richDoc(richTitle("Hapus Pengguna Ini?"), richQuote("Riwayatnya ikut terhapus dari bot."),
        richKv([["ID Telegram", String(id)]])),
      `<b>Hapus pengguna ini?</b>\nID <code>${esc(id)}</code>. Riwayatnya ikut terhapus dari bot.`,
      [[btn("Ya, Hapus", `adm:delok:${id}`), btn("Batal", `adm:user:${id}`)]]);
  }
  if (data.startsWith("adm:delok:")) {
    const id = data.slice(10);
    if (!isAdmin(Number(id))) { delete db.users[id]; save(); logAct(u, "admin:delete-user", id); }
    await answer("Dihapus."); return edit(chatId, msgId, `Pengguna dihapus.`, [backRow("adm:users")]);
  }
  if (data === "adm:reqs") {
    await answer();
    const list = db.requests.filter((r) => r.status === "pending");
    if (!list.length) return editRich(chatId, msgId,
      richDoc(richTitle("Permintaan Naik Role"), richQuote("Tidak ada yang menunggu.")),
      `<b>Permintaan Naik Role</b>\nTidak ada yang menunggu.`, [backRow("adm")]);
    return editRich(chatId, msgId,
      richDoc(richTitle("Permintaan Menunggu"),
        richTable(["Nama", "Role tujuan", "Waktu"], list.slice(0, 15).map((r) => [r.name, ROLE_LABEL[r.to], nowWIB(r.ts)]), `${list.length} permintaan`)),
      `<b>Permintaan Menunggu</b> (${list.length})`,
      [...list.map((r) => [btn(`${r.name} menjadi ${ROLE_LABEL[r.to]}`, `adm:reqview:${r.id}`)]), backRow("adm")]);
  }
  if (data.startsWith("adm:reqview:")) {
    await answer(); const r = db.requests.find((x) => x.id === data.slice(12));
    if (!r) return edit(chatId, msgId, "Tidak ditemukan.", [backRow("adm:reqs")]);
    return editRich(chatId, msgId,
      richDoc(richTitle("Permintaan Naik Role"),
        richKv([["Nama", r.name], ["Username", r.username ? "@" + r.username : "-"],
          ["ID Telegram", String(r.userId)], ["Role sekarang", ROLE_LABEL[r.from]],
          ["Role tujuan", ROLE_LABEL[r.to]], ["Waktu", nowWIB(r.ts)]])),
      `<b>Permintaan Naik Role</b>\n${esc(r.name)}${r.username ? " (@" + esc(r.username) + ")" : ""}\nID: <code>${r.userId}</code>\n${ROLE_LABEL[r.from]} menjadi <b>${ROLE_LABEL[r.to]}</b>\n${nowWIB(r.ts)}`,
      [[btn("Setujui", `adm:req:${r.id}:ok`), btn("Tolak", `adm:req:${r.id}:no`)], backRow("adm:reqs")]);
  }
  if (data.startsWith("adm:req:")) {
    const [, , id, verdict] = data.split(":");
    const r = db.requests.find((x) => x.id === id);
    if (r && r.status === "pending") {
      r.status = verdict === "ok" ? "approved" : "rejected"; save();
      const t = db.users[String(r.userId)];
      if (verdict === "ok" && t) t.role = r.to, save();
      logAct(u, "admin:role-request", `${r.userId} ${r.status} menjadi ${r.to}`);
      if (t) logChannelBg(userEventLog(verdict === "ok" ? "Naik Role Disetujui" : "Naik Role Ditolak", t,
        [["Role", `${ROLE_LABEL[r.from]} menjadi ${ROLE_LABEL[r.to]}`], ["Oleh admin", u.name]]));
      send(r.userId, verdict === "ok"
        ? `Permintaan naik role disetujui. Role kamu sekarang <b>${ROLE_LABEL[r.to]}</b>, limit <b>${ROLE_QUOTA[r.to]}</b> per hari.`
        : `Permintaan naik role kamu belum disetujui admin.`, [backRow()]).catch(() => {});
    }
    await answer("Selesai.");
    return edit(chatId, msgId, `Permintaan ${verdict === "ok" ? "disetujui" : "ditolak"}.`, [backRow("adm:reqs")]);
  }
  if (data === "adm:logs") {
    await answer();
    const list = db.logs.slice(-15).reverse()
      .map((l) => `${nowWIB(l.ts)}\n${l.ok ? "[OK]" : "[GAGAL]"} ${esc(l.name)} | ${esc(l.action)} | ${esc(l.detail)}`).join("\n\n") || "Belum ada log.";
    const logRows = db.logs.slice(-15).reverse()
      .map((l) => [nowWIB(l.ts), l.ok ? "OK" : "GAGAL", l.name, l.action, l.detail]);
    return editRich(chatId, msgId,
      richDoc(richTitle("Log Aktivitas Terakhir"),
        logRows.length ? richTable(["Waktu", "Status", "Pengguna", "Aksi", "Detail"], logRows, "15 catatan terakhir") : richP("Belum ada log."),
        richDetails("Log mentah", richCode(db.logs.slice(-15).reverse().map((l) => `${nowWIB(l.ts)} | ${l.ok ? "OK" : "GAGAL"} | ${l.name} | ${l.action} | ${l.detail}`).join("\n") || "Belum ada log."))),
      `<b>Log Aktivitas Terakhir</b>\n\n${list}`, [[btn("Export Log (.csv)", "adm:export:logs")], backRow("adm")]);
  }
  if (data === "adm:fj") { await answer(); return showAdminForceJoin(chatId, msgId); }
  if (data === "adm:fj:add") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Tambah Satpam Join"),
      richP("Kirim satu baris dengan format: ID | link join | nama. Contoh di bawah. Bot harus jadi admin di channel/group itu supaya bisa mengecek member."),
      richCode("-1001234567890 | https://t.me/namachannel | Nama Channel")),
    `<b>Tambah Satpam Join</b>\nKirim satu baris format:\n<code>-1001234567890 | https://t.me/namachannel | Nama Channel</code>\nID boleh juga @username. Bot harus jadi admin di channel/group itu.`,
    [[btn("Batal", "adm:fj")]]);
    pending.set(u.id, { type: "adm_fj_add", msgId: m?.message_id || msgId }); return m; }
  if (data.startsWith("adm:fj:del:")) {
    const id = decodeURIComponent(data.slice(11));
    const before = normalizeForceJoin(db.settings.forceJoin).length;
    db.settings.forceJoin = normalizeForceJoin(db.settings.forceJoin).filter((x) => String(x.id) !== id);
    if (db.settings.forceJoin.length !== before) { save(); logAct(u, "admin:force-join-del", id); }
    await answer("Satpam join dihapus.");
    return showAdminForceJoin(chatId, msgId);
  }
  if (data === "adm:redeem") { await answer(); return showAdminRedeem(chatId, msgId); }
  if (data === "adm:redeem:add") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Buat Kode Redeem"),
      richP("Kirim satu baris format: KODE | poin atau limit | jumlah | kuota pakai | hari berlaku (opsional). Kode yang berhasil dibuat otomatis di-broadcast ke semua user dengan button Copy Kode + Redeem manual."),
      richCode("FIK10 | poin | 5 | 100 | 7"),
      richCode("BONUS5 | limit | 5 | 50")),
    `<b>Buat Kode Redeem</b>\nKirim format:\n<code>FIK10 | poin | 5 | 100 | 7</code>\natau\n<code>BONUS5 | limit | 5 | 50</code>`,
    [[btn("Batal", "adm:redeem")]]);
    pending.set(u.id, { type: "adm_redeem_add", msgId: m?.message_id || msgId }); return m; }
  if (data.startsWith("adm:redeem:del:")) {
    const code = normalizeRedeemCode(decodeURIComponent(data.slice(15)));
    const before = (db.redeemCodes || []).length;
    db.redeemCodes = (db.redeemCodes || []).filter((c) => c.code !== code);
    if (db.redeemCodes.length !== before) { save(); logAct(u, "admin:redeem-del", code); }
    await answer("Kode redeem dihapus.");
    return showAdminRedeem(chatId, msgId);
  }
  if (data === "adm:api") { await answer(); return showAdminApiSettings(chatId, msgId); }
  if (data.startsWith("adm:api:mode:")) {
    const mode = data.slice(13) === "fikmotion" ? "fikmotion" : "direct";
    const st = apiSettings(); st.mode = mode; db.settings.apiSettings = normalizeApiSettings(st);
    save(); logAct(u, "admin:api-mode", mode); await answer(`Mode ${apiModeLabel(mode)} aktif.`);
    const c = resolveServiceConfig();
    return showAdminApiSettings(chatId, msgId, serviceConfigured(c)
      ? `Mode aktif sekarang: ${apiModeLabel(mode)}.`
      : `Mode aktif sekarang: ${apiModeLabel(mode)}, tapi kuncinya belum diisi. Isi kuncinya dulu sebelum user generate.`);
  }
  if (data.startsWith("adm:api:set:")) {
    const field = data.slice(12);
    if (!API_FIELD_LABEL[field]) { await answer(); return showAdminApiSettings(chatId, msgId); }
    await answer();
    const isUrl = field === "fikBaseUrl";
    const m = await editRich(chatId, msgId,
      richDoc(richTitle("Pengaturan API & Token"),
        richP(isUrl
          ? "Kirim alamat dasar FIKMOTION API satu baris. Contoh: https://fikmotion.my.id"
          : `Kirim ${API_FIELD_LABEL[field]} baru satu baris tanpa spasi. Pesan kamu akan langsung dihapus bot setelah diterima, dan yang tampil hanya 4 karakter terakhir.`),
        richFooter(nowWIB(Date.now()))),
      isUrl ? "Kirim alamat dasar FIKMOTION API. Contoh: https://fikmotion.my.id"
        : `Kirim ${esc(API_FIELD_LABEL[field])} baru satu baris tanpa spasi. Pesan kamu akan langsung dihapus bot.`,
      [[btn("Batal", "adm:api")]]);
    pending.set(u.id, { type: "adm_api_input", field, msgId: m?.message_id || msgId }); return m;
  }
  if (data.startsWith("adm:api:del:")) {
    const field = data.slice(12);
    if (!API_FIELD_LABEL[field]) { await answer(); return showAdminApiSettings(chatId, msgId); }
    const st = apiSettings(); const had = Boolean(st[field]); st[field] = "";
    db.settings.apiSettings = normalizeApiSettings(st); save();
    if (had) logAct(u, "admin:api-settings", `${field} dihapus dari bot, kembali ke config`);
    await answer(had ? "Dihapus, kembali ke config." : "Tidak ada nilai dari bot.");
    return showAdminApiSettings(chatId, msgId, had
      ? `${API_FIELD_LABEL[field]} dari bot dihapus. Sekarang kembali memakai config.js.`
      : `${API_FIELD_LABEL[field]} memang belum ada nilai dari bot, tetap memakai config.js.`);
  }
  if (data === "adm:api:test") {
    await answer("Mengetes koneksi...");
    const c = resolveServiceConfig();
    const rows = [[btn("Tes Lagi", "adm:api:test", "success")], [btn("Pengaturan API & Token", "adm:api")], backRow("adm")];
    if (!serviceConfigured(c)) return editRich(chatId, msgId,
      richDoc(richTitle("Tes Koneksi"), richQuote(`Mode ${apiModeLabel(c.mode)} belum punya kunci. Isi kuncinya dulu.`),
        richKv([["Mode aktif", apiModeLabel(c.mode)], ["Status", "Kunci belum diisi"]]), richFooter(nowWIB(Date.now()))),
      `<b>Tes Koneksi</b>\nMode ${esc(apiModeLabel(c.mode))} belum punya kunci.`, rows);
    const mulai = Date.now();
    try {
      const res = await serviceRequest("limit", {}, 30000);
      const ms = Math.max(1, Math.round(Date.now() - mulai));
      const ok = Boolean(res.ok);
      logAct(u, "admin:api-test", `${c.mode} ${ok ? "ok" : "gagal"} ${ms}ms`);
      return editRich(chatId, msgId,
        richDoc(richTitle("Tes Koneksi"),
          richQuote(ok ? "Koneksi normal. Tes ini hanya cek limit, tidak generate akun." : "Koneksi gagal. Periksa kunci dan alamatnya."),
          richKv([["Mode aktif", apiModeLabel(c.mode)], ["Status", ok ? "Normal" : "Gagal"],
            ["Up time", `${ms}ms`], ["Limit", ok ? limitText(res.data) : res.error],
            ["Kunci aktif", secretHint(c.mode === "fikmotion" ? c.fikKey : c.serviceKey)]]),
          richFooter(nowWIB(Date.now()))),
        `<b>Tes Koneksi</b>\nMode: <b>${esc(apiModeLabel(c.mode))}</b>\nStatus: <b>${ok ? "Normal" : "Gagal"}</b>\nUp time ${ms}ms\n${esc(ok ? limitText(res.data) : res.error)}`, rows);
    } catch {
      logAct(u, "admin:api-test", `${c.mode} timeout`);
      return editRich(chatId, msgId,
        richDoc(richTitle("Tes Koneksi"), richQuote("Koneksi timeout. Coba lagi nanti."),
          richKv([["Mode aktif", apiModeLabel(c.mode)], ["Status", "Timeout"]]), richFooter(nowWIB(Date.now()))),
        `<b>Tes Koneksi</b>\nMode ${esc(apiModeLabel(c.mode))} timeout.`, rows);
    }
  }
  if (data === "adm:backup" || data.startsWith("adm:backup:list:")) {
    await answer();
    return showAdminBackup(chatId, msgId, data.startsWith("adm:backup:list:") ? Number(data.slice(16)) || 0 : 0);
  }
  if (data === "adm:backup:toggle") {
    const st = backupSettings();
    st.enabled = !st.enabled;
    db.settings.backup = normalizeBackupSettings(st); save();
    logAct(u, "admin:backup-toggle", st.enabled ? "on" : "off");
    if (st.enabled) scheduleNextBackup(BACKUP_INTERVAL_MS); else stopAutoBackupScheduler();
    await answer(st.enabled ? "Auto backup aktif." : "Auto backup mati.");
    return showAdminBackup(chatId, msgId, 0, st.enabled
      ? "Auto backup aktif. Backup berikutnya 1 jam lagi, atau tap Backup Sekarang."
      : "Auto backup dimatikan. Backup manual tetap bisa kapan pun.");
  }
  if (data === "adm:backup:now") {
    await answer("Membuat backup...");
    try {
      const info = createBackup();
      const st = backupSettings();
      st.lastAt = info.createdAt; st.lastFile = info.name; st.lastSize = info.size; st.lastError = "";
      if (st.enabled) st.nextAt = info.createdAt + BACKUP_INTERVAL_MS;
      db.settings.backup = normalizeBackupSettings(st); save();
      if (st.enabled) scheduleNextBackup(BACKUP_INTERVAL_MS);
      await sendBackupFile(chatId, info, "Backup Manual");
      logAct(u, "admin:backup-now", `${info.name} ${formatBytes(info.size)}`);
      logBackupConsole("sukses", [["Jenis", "Backup Manual"], ["File", info.name],
        ["Ukuran", formatBytes(info.size)], ["Isi", `${info.files.length} file`], ["Terkirim admin", "1/1"]]);
      return showAdminBackup(chatId, msgId, 0, `Backup ${info.name} (${formatBytes(info.size)}) sudah dikirim ke chat ini.`);
    } catch (e) {
      logBackupConsole("gagal", [["Jenis", "Backup Manual"], ["Penyebab", cleanConsoleText(e?.message || e, 160)]]);
      return showAdminBackup(chatId, msgId, 0, "Backup gagal dibuat atau dikirim. Cek console panel/laptop, lalu coba lagi.");
    }
  }
  if (data === "adm:backup:last" || data.startsWith("adm:backup:send:")) {
    const wanted = data === "adm:backup:last" ? (listBackups()[0]?.name || "") : data.slice(16);
    const found = listBackups().find((b) => b.name === wanted);
    if (!found) { await answer("Belum ada backup."); return showAdminBackup(chatId, msgId, 0, "Belum ada backup tersimpan. Tap Backup Sekarang dulu."); }
    await answer("Mengirim backup...");
    try {
      await sendBackupFile(chatId, { ...found, path: path.join(backupDir(), found.name), createdAt: found.mtime, files: collectBackupFiles() }, "Backup Tersimpan");
      logAct(u, "admin:backup-get", found.name);
      return showAdminBackup(chatId, msgId, 0, `Backup ${found.name} (${formatBytes(found.size)}) sudah dikirim ke chat ini.`);
    } catch (e) {
      logBackupConsole("gagal", [["Jenis", "Kirim Backup Tersimpan"], ["File", found.name], ["Penyebab", cleanConsoleText(e?.message || e, 160)]]);
      return showAdminBackup(chatId, msgId, 0, "Backup gagal dikirim. File tetap tersimpan lokal, coba lagi nanti.");
    }
  }
  if (data === "adm:providers") { await answer(); return showAdminProviders(chatId, msgId); }
  if (data.startsWith("adm:prov:")) {
    const pr = data.slice(9);
    db.settings.providers[pr] = db.settings.providers[pr] === false ? true : false; save();
    logAct(u, "admin:provider", `${pr} ${db.settings.providers[pr] ? "ON" : "OFF"}`);
    await answer(`${pr} ${db.settings.providers[pr] ? "ON" : "OFF"}`);
    return showAdminProviders(chatId, msgId);
  }
  if (data === "adm:settings") { await answer(); return showAdminSettings(chatId, msgId); }
  if (data === "adm:set:maint") {
    db.settings.maintenance = !db.settings.maintenance; save();
    logAct(u, "admin:maintenance", String(db.settings.maintenance));
    syncMaintenanceState();
    await answer(db.settings.maintenance ? "Maintenance aktif." : "Maintenance mati.");
    return showAdminSettings(chatId, msgId);
  }
  if (data === "adm:set:maintsched") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Jadwal Maintenance"),
      richP("Kirim jadwal maintenance. Semua waktu WIB."),
      richList(["Durasi dari sekarang: 2 jam | Perbaikan server", "Jam hari ini/besok: 01:00-03:00 | Perbaikan server",
        "Tanggal lengkap: 2026-12-26 01:00 - 2026-12-26 03:00 | Perbaikan server"])),
    `<b>Jadwal Maintenance</b>\nKirim jadwal (WIB). Contoh: <code>2 jam | Perbaikan server</code> atau <code>01:00-03:00 | Perbaikan server</code>`,
    [[btn("Batal", "adm:settings")]]);
    pending.set(u.id, { type: "adm_maintsched", msgId: m?.message_id || msgId }); return m; }
  if (data === "adm:set:maintcancel") {
    db.settings.maintenanceSchedule = null; save();
    logAct(u, "admin:maintenance-schedule-cancel", "");
    syncMaintenanceState();
    await answer("Jadwal maintenance dibatalkan.");
    return showAdminSettings(chatId, msgId);
  }
  if (data === "adm:set:reg") { db.settings.registrationOpen = !db.settings.registrationOpen; save(); await answer(); return showAdminSettings(chatId, msgId); }
  if (data === "adm:set:maintmsg") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Pesan Maintenance"), richP("Kirim pesan maintenance untuk user.")), `Kirim pesan maintenance untuk user.`, [[btn("Batal", "adm:settings")]]);
    pending.set(u.id, { type: "adm_maintmsg", msgId: m?.message_id || msgId }); return m; }
  if (data === "adm:set:cooldown") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Jeda Generate"), richP("Kirim angka jeda generate dalam detik. Contoh: 30. Kirim 0 untuk tanpa jeda.")), `Kirim angka jeda generate dalam detik. Contoh: 30. Kirim 0 untuk tanpa jeda.`, [[btn("Batal", "adm:settings")]]);
    pending.set(u.id, { type: "adm_cooldown", msgId: m?.message_id || msgId }); return m; }
  if (data === "adm:set:announce") { await answer(); const m = await editRich(chatId, msgId,
    richDoc(richTitle("Pengumuman Menu"), richP("Kirim teks pengumuman yang tampil di menu user. Kirim tanda - untuk menghapus.")), `Kirim teks pengumuman yang tampil di menu user. Kirim tanda - untuk menghapus.`, [[btn("Batal", "adm:settings")]]);
    pending.set(u.id, { type: "adm_announce", msgId: m?.message_id || msgId }); return m; }
  if (data === "adm:set:resetall") {
    for (const x of Object.values(db.users)) { x.usedToday = 0; x.quotaDate = todayWIB(); }
    save(); logAct(u, "admin:reset-all", ""); await answer("Semua limit direset.");
    return edit(chatId, msgId, `Limit harian semua pengguna sudah direset.`, [backRow("adm")]);
  }
  if (data === "adm:broadcast") { await answer(); return editRich(chatId, msgId,
    richDoc(richTitle("Broadcast"),
      richQuote("Pilih tipe broadcast. Konten bisa teks, foto, video, file, audio, voice, GIF, stiker, video note, album, atau pesan forward. Entities premium/custom emoji dan format teks terjaga."),
      richTable(["Tipe", "Keterangan"], [
        ["Rich Message", "Teks jadi rich message pengumuman, media disalin utuh"],
        ["Biasa", "Pesan asli disalin persis (copyMessage)"],
        ["Forward", "Pesan diteruskan sebagai forward"],
      ])),
    `<b>Broadcast</b>\nPilih tipe broadcast.`,
    [[btn("Rich Message", "adm:bc:type:rich", "success"), btn("Biasa", "adm:bc:type:plain")],
     [btn("Forward", "adm:bc:type:forward")], [btn("Batal", "adm", "danger")]]); }
  if (data.startsWith("adm:bc:type:")) {
    const mode = data.slice(12);
    await answer();
    const m = await editRich(chatId, msgId,
      richDoc(richTitle("Broadcast " + (mode === "rich" ? "Rich Message" : mode === "forward" ? "Forward" : "Biasa")),
        richP("Kirim kontennya sekarang: teks, foto, video, file/dokumen, audio, voice, GIF/animasi, stiker, video note, album, atau forward pesan dari mana pun. Caption dan entities premium/custom emoji ikut terjaga. Setelah itu muncul preview untuk konfirmasi.")),
      `<b>Broadcast</b>\nKirim kontennya sekarang, lalu cek preview.`, [[btn("Batal", "adm")]]);
    pending.set(u.id, { type: "adm_broadcast_content", mode, msgId: m?.message_id || msgId });
    return m;
  }
  if (data === "adm:bc:greet") {
    const draft = broadcastDrafts.get(u.id);
    if (draft) draft.greet = !draft.greet;
    await answer(draft?.greet ? "Sapaan bahasa user aktif." : "Sapaan bahasa user mati.");
    if (draft) return showBroadcastPreview(chatId, u, draft);
    return showAdmin(chatId, msgId, u);
  }
  if (data === "adm:bc:cancel") {
    broadcastDrafts.delete(u.id); pending.delete(u.id);
    await answer("Broadcast dibatalkan.");
    return showAdmin(chatId, msgId, u);
  }
  if (data === "adm:bc:send") {
    const draft = broadcastDrafts.get(u.id);
    if (!draft) { await answer("Draft broadcast tidak ada."); return showAdmin(chatId, msgId, u); }
    broadcastDrafts.delete(u.id); pending.delete(u.id);
    await answer("Broadcast dikirim...");
    const progress = await sendRich(chatId,
      richDoc(richTitle("Broadcast Berjalan"), richP("Mengirim ke semua user...")),
      `<b>Broadcast Berjalan</b>\nMengirim ke semua user...`);
    const result = await runBroadcast(u, draft, {
      onProgress: async ({ done, total, ok, fail }) => {
        if (progress?.message_id) await editRich(chatId, progress.message_id,
          richDoc(richTitle("Broadcast Berjalan"),
            richKv([["Progress", `${done}/${total}`], ["Terkirim", String(ok)], ["Gagal", String(fail)]])),
          `<b>Broadcast Berjalan</b>\n${done}/${total} | Terkirim ${ok} | Gagal ${fail}`);
      },
    });
    return sendRich(chatId,
      richDoc(richTitle("Broadcast Selesai"),
        richKv([["Tipe", draft.mode], ["Target", String(result.total)],
          ["Terkirim", String(result.ok)], ["Gagal", String(result.fail)]]),
        richFooter(nowWIB(Date.now()))),
      `<b>Broadcast Selesai</b>\nTarget: <b>${result.total}</b>\nTerkirim: <b>${result.ok}</b>\nGagal: <b>${result.fail}</b>`,
      [backRow("adm")]);
  }
  if (data === "adm:export") {
    await answer();
    return editRich(chatId, msgId,
      richDoc(richTitle("Export Data"),
        richTable(["Data", "Format"], [["Daftar Pengguna", ".csv"], ["Log Aktivitas", ".csv"]])),
      `<b>Export Data</b>`,
      [[btn("Daftar Pengguna (.csv)", "adm:export:users")], [btn("Log Aktivitas (.csv)", "adm:export:logs")], backRow("adm")]);
  }
  if (data === "adm:export:users") {
    await answer("Menyiapkan file...");
    const rows = ["id,nama,username,role,bonus,terpakai_hari_ini,total_generate,diblokir,bergabung"];
    for (const x of Object.values(db.users))
      rows.push([x.id, `"${x.name.replace(/"/g, '""')}"`, x.username, x.role, x.bonus || 0, x.usedToday, x.totalUsed, x.banned, nowWIB(x.createdAt)].join(","));
    return sendDocument(chatId, "pengguna-fikmotion.csv", rows.join("\n"), "Daftar pengguna bot FIKMOTION.");
  }
  if (data === "adm:export:logs") {
    await answer("Menyiapkan file...");
    const rows = ["waktu,user_id,nama,role,aksi,detail,berhasil"];
    for (const l of db.logs) rows.push([nowWIB(l.ts), l.userId, `"${String(l.name).replace(/"/g, '""')}"`, l.role, l.action, `"${String(l.detail).replace(/"/g, '""')}"`, l.ok].join(","));
    return sendDocument(chatId, "log-fikmotion.csv", rows.join("\n"), "Log aktivitas bot FIKMOTION.");
  }
  await answer();
}
async function handleCallback(cb) {
  let answered = false;
  const answer = async (t) => {
    if (answered) return;
    answered = true;
    await tg("answerCallbackQuery", { callback_query_id: cb.id, text: t ? tr(t) : undefined }).catch(() => {});
  };
  try { return await handleCallbackInner(cb, answer); }
  catch (e) {
    // Klik tombol tidak boleh diam: catat, lalu tampilkan menu rich baru.
    console.error("callback error:", e.message);
    try { await showMenu(cb.message.chat.id, null, getUser(cb.from)); } catch {}
  } finally { await answer(); }
}
async function sendDocument(chatId, filename, content, caption, mimeType = "text/plain") {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", caption);
  form.append("parse_mode", "HTML");
  form.append("document", new Blob([content], { type: mimeType }), filename);
  const r = await fetch(`https://api.telegram.org/bot${cfg.token}/sendDocument`, { method: "POST", body: form });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error("sendDocument: " + (j.description || r.status));
  return j.result;
}

// ---------- polling ----------
const inflight = new Set();
function dispatchUpdate(up) {
  const fromId = up.message?.from?.id || up.callback_query?.from?.id;
  const lang = LANGS.includes(db.users[String(fromId)]?.lang) ? db.users[String(fromId)].lang : (LANGS.includes(db.langPrefs?.[String(fromId)]) ? db.langPrefs[String(fromId)] : "id");
  const run = langAls.run({ lang }, async () => {
    rememberSeenUsers(up, "update");
    if (up.message) await handleMessage(up.message);
    else if (up.callback_query) await handleCallback(up.callback_query);
  }).catch((e) => console.error("update error:", e.message));
  inflight.add(run);
  run.finally(() => inflight.delete(run));
  return run;
}
pollingController = createPollingController({
  tgFn: (method, body, opts) => tg(method, body, opts),
  dispatchFn: dispatchUpdate,
  logError: (e, info = {}) => {
    if (info.conflict) {
      logRestartConsole("peringatan", "Polling Conflict: instance lain sedang jalan", [
        ["Penyebab", "Bot token sama polling di tempat lain"],
        ["Tindakan", "Matikan instance lain (panel atau laptop), sisakan satu"],
        ["Status", "Menunggu 10 detik, tidak rebutan tiap 3 detik"],
      ]);
    }
    console.error("polling error:", e.message);
  },
});
let shutdownStarted = false;
function installShutdownHandlers() {
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
    process.once(signal, async () => {
      if (shutdownStarted) return;
      shutdownStarted = true;
      logRestartConsole("peringatan", `Sinyal ${signal} diterima, berhenti bersih`, [
        ["PID", String(process.pid)], ["Status", "Stop polling lalu exit"],
      ]);
      stopAutoBackupScheduler();
      try { await stopPollingCleanly({ inflightTimeoutMs: 10000 }); } catch {}
      try { await disconnectMtproto(); } catch {}
      try { flushSaveSync(); } catch {}
      releaseInstanceLock();
      process.exit(code);
    });
  }
}

// ---------- Mini App Admin (v1.36, khusus admin) ----------
// UI clean gaya referensi (sidebar, kartu putih, dark/light) tertanam
// di index.js supaya auto-update panel (index/test/package) tetap
// membawa Mini App. Server HTTP bot menyajikan UI + layanan admin.
// Keamanan: setiap request wajib initData Telegram yang lolos
// HMAC bot token DAN id-nya admin; URL bocor tidak memberi akses.
const MINIAPP_HTML = "<!DOCTYPE html>\n<html lang=\"id\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<title>FIKMOTION Admin</title>\n<script src=\"https://telegram.org/js/telegram-web-app.js\"></script>\n<style>\n:root{--bg:#eef3f8;--card:#ffffff;--text:#16283d;--muted:#71879c;--line:#e7edf3;--accent:#2f7fd0;--green:#1f9d63;--red:#d64545;--pill:#ffffff;--shadow:0 2px 14px rgba(35,70,110,.07)}\nhtml[data-theme=\"dark\"]{--bg:#0f1722;--card:#182435;--text:#e8f0f8;--muted:#93a7bb;--line:#26364a;--accent:#5aa7e8;--green:#3ecf8e;--red:#ff7a7a;--pill:#182435;--shadow:0 2px 14px rgba(0,0,0,.35)}\n*{box-sizing:border-box;margin:0;padding:0}\nbody{font-family:-apple-system,\"Segoe UI\",Roboto,Inter,Arial,sans-serif;background:var(--bg);color:var(--text);min-height:100vh}\nheader{position:sticky;top:0;z-index:20;background:var(--bg);padding:14px 16px 10px;display:flex;align-items:center;gap:10px}\n.iconbtn{width:42px;height:42px;border:none;border-radius:50%;background:var(--card);color:var(--text);font-size:19px;cursor:pointer;box-shadow:var(--shadow);flex:none}\n.titlebox{flex:1;min-width:0}\n.titlebox b{font-size:17px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.titlebox span{font-size:12px;color:var(--muted);letter-spacing:.4px}\n.userpill{display:flex;align-items:center;gap:7px;background:var(--pill);border-radius:999px;padding:9px 14px;font-size:14px;font-weight:600;box-shadow:var(--shadow);max-width:38vw;white-space:nowrap;overflow:hidden}\nmain{padding:6px 16px 40px;max-width:640px;margin:0 auto}\n.section-label{font-size:12px;font-weight:700;letter-spacing:1.2px;color:var(--muted);text-transform:uppercase;margin:22px 4px 10px}\n.card{background:var(--card);border-radius:20px;box-shadow:var(--shadow);padding:6px 18px}\n.row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px 0;border-bottom:1px solid var(--line)}\n.row:last-child{border-bottom:none}\n.row .lab{font-size:15px;font-weight:600;min-width:0}\n.row .sub{font-size:12.5px;color:var(--muted);margin-top:3px;font-weight:400;word-break:break-word}\n.row .val{font-size:15px;font-weight:700;text-align:right;flex:none}\n.val .old{color:var(--muted);text-decoration:line-through;font-weight:500;margin-right:8px;font-size:13.5px}\n.badge{display:inline-block;padding:4px 11px;border-radius:999px;font-size:12px;font-weight:700}\n.badge.on{background:rgba(31,157,99,.14);color:var(--green)}\n.badge.off{background:rgba(214,69,69,.13);color:var(--red)}\n.badge.mid{background:rgba(217,164,32,.16);color:#c79412}\nhtml[data-theme=\"dark\"] .badge.mid{color:#f2c94c}\n.switch{position:relative;width:50px;height:29px;flex:none;cursor:pointer}\n.switch input{display:none}\n.switch i{position:absolute;inset:0;background:#c7d3df;border-radius:999px;transition:.2s}\nhtml[data-theme=\"dark\"] .switch i{background:#33465e}\n.switch i:before{content:\"\";position:absolute;width:23px;height:23px;border-radius:50%;background:#fff;top:3px;left:3px;transition:.2s;box-shadow:0 1px 4px rgba(0,0,0,.25)}\n.switch input:checked+i{background:var(--green)}\n.switch input:checked+i:before{transform:translateX(21px)}\n.btn{border:none;border-radius:13px;padding:11px 16px;font-size:14px;font-weight:700;cursor:pointer;background:var(--accent);color:#fff}\n.btn.ghost{background:transparent;color:var(--accent);box-shadow:inset 0 0 0 1.5px var(--accent)}\n.btn.danger{background:var(--red)}\n.btn.green{background:var(--green)}\n.btn.small{padding:8px 13px;font-size:13px;border-radius:11px}\n.btn:disabled{opacity:.5}\n.btnrow{display:flex;gap:10px;flex-wrap:wrap;padding:14px 0}\ninput[type=text],input[type=number],input[type=password],input[type=date],textarea,select{width:100%;border:1.5px solid var(--line);background:var(--card);color:var(--text);border-radius:13px;padding:12px 14px;font-size:15px;font-family:inherit;outline:none}\ninput:focus,textarea:focus{border-color:var(--accent)}\n.field{padding:12px 0;border-bottom:1px solid var(--line)}\n.field:last-child{border-bottom:none}\n.field label{font-size:12.5px;font-weight:700;color:var(--muted);display:block;margin-bottom:8px;letter-spacing:.4px}\n#drawer{position:fixed;inset:0;z-index:40;pointer-events:none}\n#scrim{position:absolute;inset:0;background:rgba(10,22,36,.45);opacity:0;transition:.25s}\n#panel{position:absolute;top:0;left:0;bottom:0;width:min(300px,84vw);background:var(--card);transform:translateX(-105%);transition:.28s;padding:22px 16px;overflow-y:auto;border-radius:0 22px 22px 0}\n#drawer.open{pointer-events:auto}\n#drawer.open #scrim{opacity:1}\n#drawer.open #panel{transform:none}\n#panel h2{font-size:18px;margin:2px 8px 2px}\n#panel .psub{font-size:12px;color:var(--muted);margin:0 8px 18px;letter-spacing:.5px}\n.navitem{display:flex;align-items:center;justify-content:space-between;width:100%;border:none;background:transparent;color:var(--text);font-size:15px;font-weight:600;text-align:left;padding:14px 12px;border-radius:14px;cursor:pointer;font-family:inherit}\n.navitem.active{background:var(--bg);color:var(--accent)}\n.navitem .cnt{background:var(--red);color:#fff;font-size:11.5px;font-weight:800;border-radius:999px;padding:2px 8px}\n#toast{position:fixed;left:50%;bottom:26px;transform:translate(-50%,80px);background:#16283d;color:#fff;padding:13px 20px;border-radius:14px;font-size:14px;font-weight:600;z-index:60;transition:.3s;max-width:88vw;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.3)}\n#toast.show{transform:translate(-50%,0)}\n.state{text-align:center;padding:70px 24px;color:var(--muted)}\n.state b{color:var(--text);font-size:18px;display:block;margin-bottom:8px}\n.spin{width:38px;height:38px;border:4px solid var(--line);border-top-color:var(--accent);border-radius:50%;margin:0 auto 16px;animation:sp .8s linear infinite}\n@keyframes sp{to{transform:rotate(360deg)}}\n.searchwrap{margin-top:14px}\n.hidden{display:none!important}\n.logrow{padding:13px 0;border-bottom:1px solid var(--line);font-size:13.5px}\n.logrow:last-child{border-bottom:none}\n.logrow .lt{color:var(--muted);font-size:12px;margin-bottom:3px}\n.chips{display:flex;gap:8px;flex-wrap:wrap}\n.chip{border:1.5px solid var(--line);background:var(--card);color:var(--text);border-radius:999px;padding:9px 16px;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit}\n.chip.active{background:var(--accent);border-color:var(--accent);color:#fff}\n.progress{height:14px;border-radius:999px;background:var(--line);overflow:hidden;margin:14px 0 6px}\n.progress i{display:block;height:100%;border-radius:999px;background:var(--green);transition:width .6s ease;position:relative}\n.progress.running i{animation:progressPulse 1s ease-in-out infinite}\n@keyframes progressPulse{0%,100%{opacity:1}50%{opacity:.72}}\n.procing{text-align:center;padding:26px 16px}\n.procing .spin{margin-bottom:12px}\n.procing b{font-size:16px;display:block;margin-bottom:5px}\n.procing span{color:var(--muted);font-size:13.5px}\n.dots:after{content:\"\";animation:dots 1.2s steps(4) infinite}\n@keyframes dots{0%{content:\"\"}25%{content:\".\"}50%{content:\"..\"}75%{content:\"...\"}}\n</style>\n</head>\n<body>\n<header>\n  <button class=\"iconbtn\" id=\"burger\" aria-label=\"Menu\">&#9776;</button>\n  <div class=\"titlebox\"><b id=\"pageTitle\">Dashboard</b><span>FIKMOTION ADMIN</span></div>\n  <button class=\"iconbtn\" id=\"themeBtn\" aria-label=\"Tema\">&#9789;</button>\n  <button class=\"iconbtn\" id=\"refreshBtn\" aria-label=\"Muat ulang\">&#8635;</button>\n  <div class=\"userpill\"><span>&#128100;</span><span id=\"userName\">admin</span></div>\n</header>\n\n<div id=\"drawer\">\n  <div id=\"scrim\"></div>\n  <nav id=\"panel\">\n    <h2>FIKMOTION</h2>\n    <div class=\"psub\">PANEL ADMIN</div>\n    <div id=\"navList\"></div>\n    <div class=\"section-label\">Tampilan</div>\n    <div class=\"card\">\n      <div class=\"row\"><div class=\"lab\">Tema gelap<div class=\"sub\">Tersimpan di perangkat ini</div></div>\n      <label class=\"switch\"><input type=\"checkbox\" id=\"themeSwitch\"><i></i></label></div>\n    </div>\n  </nav>\n</div>\n\n<main id=\"main\"><div class=\"state\"><div class=\"spin\"></div>Memuat panel admin...</div></main>\n<div id=\"toast\"></div>\n\n<script>\n\"use strict\";\nconst tg = window.Telegram && window.Telegram.WebApp;\nif (tg) { tg.ready(); tg.expand(); }\nconst initData = tg ? tg.initData : \"\";\nconst demo = !initData;\n\n/* tema: pilihan tersimpan > tema Telegram > terang */\nfunction applyTheme(t){\n  document.documentElement.dataset.theme = t;\n  localStorage.setItem(\"fikmotion-admin-theme\", t);\n  document.getElementById(\"themeSwitch\").checked = t === \"dark\";\n  document.getElementById(\"themeBtn\").innerHTML = t === \"dark\" ? \"&#9728;\" : \"&#9789;\";\n  if (tg && tg.setHeaderColor) try{ tg.setHeaderColor(t === \"dark\" ? \"#0f1722\" : \"#eef3f8\"); }catch(e){}\n}\napplyTheme(localStorage.getItem(\"fikmotion-admin-theme\") || (tg && tg.colorScheme === \"dark\" ? \"dark\" : \"light\"));\nconst toggleTheme = () => applyTheme(document.documentElement.dataset.theme === \"dark\" ? \"light\" : \"dark\");\ndocument.getElementById(\"themeBtn\").onclick = toggleTheme;\ndocument.getElementById(\"themeSwitch\").onchange = (e) => applyTheme(e.target.checked ? \"dark\" : \"light\");\n\nconst NAV = [\n  [\"dashboard\",\"Dashboard\"],[\"monitoring\",\"Monitoring Lengkap\"],[\"users\",\"Pengguna\"],\n  [\"requests\",\"Permintaan Naik Role\"],[\"providers\",\"Provider\"],[\"maintenance\",\"Maintenance\"],\n  [\"satpam\",\"Satpam Join\"],[\"redeem\",\"Kode Redeem\"],[\"broadcast\",\"Broadcast\"],\n  [\"settings\",\"Pengaturan\"],[\"logs\",\"Log Aktivitas\"],[\"system\",\"Sistem\"]\n];\nlet page = new URLSearchParams(location.search).get(\"page\") || \"dashboard\", data = null, userQuery = \"\", lastResult = null;\nlet bcDraft = \"\", bcPollTimer = null, redeemProcessing = false, redeemSuccess = null;\nconst redeemForm = { code:\"\", type:\"points\", amount:10, amountCustom:\"\", quota:10, quotaCustom:\"\",\n  expiryMode:\"date\", date:\"\" };\n\nconst esc = (s) => String(s ?? \"\").replace(/&/g,\"&amp;\").replace(/</g,\"&lt;\").replace(/>/g,\"&gt;\").replace(/\"/g,\"&quot;\");\nlet toastTimer;\nfunction toast(msg){\n  const el = document.getElementById(\"toast\");\n  el.textContent = msg; el.classList.add(\"show\");\n  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove(\"show\"), 2600);\n}\n\nconst DEMO = {\n  admin:{name:\"dika\",id:1}, version:\"1.41.0-broadcast-progress-redeem-form\", commit:\"preview\",\n  stats:{users:128,banned:3,accounts:942,accountsToday:37,rate:96,genOk:310,genTotal:323,pendingReq:2,todayLogs:54,\n    generate:{requests:240,okRequests:228,failRequests:12,accounts:700,todayAccounts:25,todayOk:20,todayFail:2,rate:95},\n    aktivasi:{sent:95,sentOk:90,sentFail:5,todaySent:14,todaySentOk:13,requests:83,okRequests:82,failRequests:1,accounts:242,todayAccounts:12,todayOk:12,todayFail:0,rate:99},\n    byProvider:{akunlama:420,generator:310,emailnator:212},\n    top:[{name:\"Rofik\",username:\"rofikk\",totalUsed:88,generateCount:60,magicCount:28,role:\"partner\"},{name:\"Dika\",username:\"dika\",totalUsed:64,generateCount:40,magicCount:24,role:\"reseller\"}],\n    topGenerate:[{name:\"Rofik\",username:\"rofikk\",totalUsed:88,generateCount:60,magicCount:28,role:\"partner\"}],\n    topAktivasi:[{name:\"Rofik\",username:\"rofikk\",totalUsed:88,generateCount:60,magicCount:28,role:\"partner\"}],\n    recentActivity:[{name:\"Rofik\",label:\"Generate\",ok:true,detail:\"akunlama 5/5 berhasil\",ts:Date.now()-600e3},{name:\"Dika\",label:\"Aktivasi Email Sendiri\",ok:true,detail:\"d***@gmail.com\",ts:Date.now()-900e3}],\n    recentFail:[{name:\"User A\",label:\"Generate\",detail:\"provider timeout\",ts:Date.now()-3600e3}]},\n  settings:{maintenance:false,maintenanceMsg:\"\",registrationOpen:true,cooldownSec:30,announcement:\"\"},\n  providers:[\"akunlama\",\"generator\",\"emailnator\",\"inboxkitten\",\"tmailcloud\",\"emailqu\",\"random\"].map(n=>({name:n,on:true})),\n  users:[{id:111,name:\"Rofik\",username:\"rofikk\",role:\"partner\",banned:false,totalUsed:88,generateCount:60,magicCount:28,usedToday:12,bonus:0,history:40},\n         {id:222,name:\"Dika\",username:\"dika\",role:\"reseller\",banned:false,totalUsed:64,generateCount:40,magicCount:24,usedToday:5,bonus:10,history:31},\n         {id:333,name:\"User Biasa\",username:\"\",role:\"user\",banned:true,totalUsed:9,generateCount:9,magicCount:0,usedToday:9,bonus:0,history:9}],\n  requests:[{id:\"r1\",name:\"Dika\",username:\"dika\",userId:222,from:\"reseller\",to:\"partner\",ts:Date.now()-7200e3}],\n  forceJoin:[{id:\"-100123\",url:\"https://t.me/contoh\",title:\"Channel Contoh\",source:\"admin\"}],\n  redeem:[{code:\"FIK10\",reward:\"5 poin\",used:12,quota:100,status:\"Aktif\",expires:\"7 hari lagi\"}],\n  broadcast:{kind:\"broadcast\",label:\"Broadcast pengumuman\",total:128,ok:96,fail:3,done:99,pending:29,percent:77,status:\"running\",startedAt:Date.now()-60000,updatedAt:Date.now()},\n  logs:[{ts:Date.now()-600e3,ok:true,name:\"Rofik\",action:\"generate\",label:\"Generate\",detail:\"5 akun\"},{ts:Date.now()-900e3,ok:true,name:\"Dika\",action:\"activate/verify\",label:\"Aktivasi Email Sendiri\",detail:\"d***@gmail.com\"},{ts:Date.now()-1800e3,ok:false,name:\"User A\",action:\"generate\",label:\"Generate\",detail:\"timeout\"}],\n  system:{uptimeSec:86400,node:\"v20\",premiumPackage:true,logChannel:true,apiMode:\"direct\",backupCount:12,serviceHealth:\"normal\",restartMode:\"Panel auto-restart\",\n    apiSettings:{mode:\"direct\",modeLabel:\"Langsung\",configured:true,fields:[\n      {field:\"githubToken\",label:\"Token GitHub\",hint:\"belum diisi\",source:\"-\",hasOverride:false,configured:false},\n      {field:\"serviceKey\",label:\"Kunci Layanan\",hint:\"****a1b2\",source:\"config\",hasOverride:false,configured:true},\n      {field:\"fikKey\",label:\"Kunci FIKMOTION API\",hint:\"belum diisi\",source:\"-\",hasOverride:false,configured:false}],\n      fikBaseUrl:\"https://fikmotion.my.id\",fikBaseUrlSource:\"config\",fikBaseUrlHasOverride:false},\n    secretCrypto:{alg:\"ECDH-P256-HKDF-SHA256-AES256GCM\",publicKey:\"\",fingerprint:\"preview\"},\n    backup:{enabled:true,lastAt:Date.now()-3600e3,lastFile:\"fikmotion-backup-preview.zip\",lastSize:123456,lastError:\"\",nextAt:Date.now()+3600e3,count:12,\n      files:[{name:\"fikmotion-backup-preview.zip\",size:123456,mtime:Date.now()-3600e3}]},\n    update:{repo:\"ganzjb11/fikmotion-telegram-bot\",branch:\"main\",autoUpdate:true,currentCommit:\"preview\",checkedAt:Date.now(),updatedAt:0,status:\"terbaru\"}}\n};\n\nasync function api(action, payload){\n  if (demo) { await new Promise(r=>setTimeout(r,250)); return JSON.parse(JSON.stringify(DEMO)); }\n  const res = await fetch(\"/api/admin\", {\n    method:\"POST\", headers:{\"Content-Type\":\"application/json\"},\n    body: JSON.stringify({ initData, action, payload: payload || {} })\n  });\n  const out = await res.json().catch(() => ({}));\n  if (!res.ok || out.ok === false) throw new Error(out.error || (\"Gagal (\" + res.status + \")\"));\n  return out.data;\n}\nasync function act(action, payload, okMsg){\n  try {\n    data = await api(action, payload);\n    lastResult = data.actionResult || null;\n    const msg = (lastResult && lastResult.message) || okMsg;\n    if (msg) toast(msg);\n    render();\n    return data;\n  } catch(e){ toast(e.message); return null; }\n}\nconst b64 = (buf) => { let bin = \"\"; const bytes = new Uint8Array(buf);\n  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));\n  return btoa(bin); };\nconst unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));\nasync function encryptSecret(field, value){\n  const cryptoInfo = data && data.system && data.system.secretCrypto;\n  if (!cryptoInfo || !cryptoInfo.publicKey)\n    throw new Error(\"Kunci publik bot belum ada. Update/restart panel ke v1.40, lalu muat ulang Mini App.\");\n  if (!window.crypto || !crypto.subtle) throw new Error(\"Browser ini tidak mendukung enkripsi aman.\");\n  const botPublic = await crypto.subtle.importKey(\"spki\", unb64(cryptoInfo.publicKey),\n    {name:\"ECDH\",namedCurve:\"P-256\"}, false, []);\n  const eph = await crypto.subtle.generateKey({name:\"ECDH\",namedCurve:\"P-256\"}, true, [\"deriveBits\"]);\n  const epkDer = await crypto.subtle.exportKey(\"spki\", eph.publicKey);\n  const shared = await crypto.subtle.deriveBits({name:\"ECDH\",public:botPublic}, eph.privateKey, 256);\n  const hkdfKey = await crypto.subtle.importKey(\"raw\", shared, \"HKDF\", false, [\"deriveKey\"]);\n  const aesKey = await crypto.subtle.deriveKey(\n    {name:\"HKDF\",hash:\"SHA-256\",salt:epkDer,info:new TextEncoder().encode(\"fikmotion-miniapp-secret-v1\")},\n    hkdfKey, {name:\"AES-GCM\",length:256}, false, [\"encrypt\"]);\n  const ts = Date.now();\n  const nonceBytes = crypto.getRandomValues(new Uint8Array(16));\n  const nonce = [...nonceBytes].map((x) => x.toString(16).padStart(2,\"0\")).join(\"\");\n  const iv = crypto.getRandomValues(new Uint8Array(12));\n  const aad = new TextEncoder().encode(JSON.stringify([field, String(data.admin.id), ts]));\n  const plain = new TextEncoder().encode(JSON.stringify({field, value, ts, nonce}));\n  const ct = await crypto.subtle.encrypt({name:\"AES-GCM\",iv,additionalData:aad}, aesKey, plain);\n  return {v:1, alg:\"ECDH-P256-HKDF-SHA256-AES256GCM\", field, epk:b64(epkDer), iv:b64(iv), ct:b64(ct), ts};\n}\nasync function load(){\n  document.getElementById(\"main\").innerHTML = '<div class=\"state\"><div class=\"spin\"></div>Memuat panel admin...</div>';\n  try { data = await api(\"dashboard\"); render(); }\n  catch(e){\n    document.getElementById(\"main\").innerHTML =\n      '<div class=\"state\"><b>Akses ditolak</b>' + esc(e.message) +\n      '<br><br>Panel ini hanya untuk admin FIKMOTION.</div>';\n  }\n}\n\nfunction navRender(){\n  const pending = data && data.stats ? data.stats.pendingReq : 0;\n  document.getElementById(\"navList\").innerHTML = NAV.map(([id,label]) =>\n    '<button class=\"navitem' + (page===id?\" active\":\"\") + '\" data-nav=\"' + id + '\"><span>' + label + '</span>' +\n    (id===\"requests\" && pending ? '<span class=\"cnt\">' + pending + '</span>' : '') + '</button>').join(\"\");\n  document.querySelectorAll(\"[data-nav]\").forEach(b => b.onclick = () => {\n    page = b.dataset.nav;\n    document.getElementById(\"drawer\").classList.remove(\"open\");\n    render();\n  });\n}\nconst row = (lab, val, sub) => '<div class=\"row\"><div class=\"lab\">' + lab + (sub?'<div class=\"sub\">'+sub+'</div>':'') + '</div><div class=\"val\">' + val + '</div></div>';\nconst label = (t) => '<div class=\"section-label\">' + t + '</div>';\nconst card = (inner) => '<div class=\"card\">' + inner + '</div>';\nconst badge = (on, onT, offT) => '<span class=\"badge ' + (on?\"on\":\"off\") + '\">' + (on?onT:offT) + '</span>';\nconst fmtTs = (ts) => new Date(ts).toLocaleString(\"id-ID\",{day:\"numeric\",month:\"short\",hour:\"2-digit\",minute:\"2-digit\"});\n\nconst chipRow = (group, values, current) => '<div class=\"chips\">' + values.map(v =>\n  '<button type=\"button\" class=\"chip' + (String(current)===String(v)?\" active\":\"\") + '\" data-chip=\"' + group + '\" data-value=\"' + v + '\">' +\n  (v===\"custom\" ? \"Custom\" : v) + '</button>').join(\"\") + '</div>';\nfunction broadcastProgressCard(){\n  const b = data.broadcast;\n  if (!b) return label(\"Progress broadcast\") + card(row(\"Belum ada broadcast\",\"\",\"Bar progress muncul di sini saat broadcast berjalan\"));\n  const running = b.status === \"running\";\n  return label(\"Progress broadcast\") + card(\n    row(esc(b.label || \"Broadcast\"), '<span class=\"badge ' + (running?\"mid\":\"on\") + '\">' + (running?\"Mengirim\":\"Selesai\") + '</span>',\n      \"mulai \" + fmtTs(b.startedAt) + (b.finishedAt ? \" • selesai \" + fmtTs(b.finishedAt) : \"\")) +\n    '<div class=\"progress' + (running?\" running\":\"\") + '\"><i style=\"width:' + Math.min(100,b.percent||0) + '%\"></i></div>' +\n    row(\"Terkirim ke\", (b.done||0) + \" / \" + (b.total||0) + \" user\", (b.percent||0) + \"%\") +\n    row(\"Berhasil\", b.ok||0) + row(\"Gagal\", b.fail||0) + row(\"Menunggu\", b.pending||0));\n}\nfunction redeemSummary(){\n  const amount = redeemForm.amount === \"custom\" ? Number(redeemForm.amountCustom)||0 : redeemForm.amount;\n  const quota = redeemForm.quota === \"custom\" ? Number(redeemForm.quotaCustom)||0 : redeemForm.quota;\n  let expiresAt = 0, expiryLabel = \"tanpa batas\", days = 0;\n  if (redeemForm.expiryMode === \"date\" && redeemForm.date) {\n    expiresAt = new Date(redeemForm.date + \"T23:59:59+07:00\").getTime();\n    days = Math.max(0, Math.ceil((expiresAt - Date.now()) / 86400e3));\n    expiryLabel = new Date(expiresAt).toLocaleDateString(\"id-ID\",{day:\"numeric\",month:\"long\",year:\"numeric\"}) + \" (\" + days + \" hari lagi)\";\n  }\n  return { code: redeemForm.code.trim().toUpperCase().replace(/\\s+/g,\"\"),\n    rewardType: redeemForm.type, amount, quota, expiresAt, expiryLabel, days,\n    rewardLabel: amount + (redeemForm.type === \"points\" ? \" poin\" : \" bonus limit\") };\n}\n\nconst VIEWS = {\n  dashboard(){\n    const s = data.stats, st = data.settings;\n    return label(\"Ringkasan hari ini\") + card(\n      row(\"Pengguna\", s.users, s.banned + \" diblokir\") +\n      row(\"Total Premium aktif\", s.accounts, \"hari ini \" + s.accountsToday) +\n      row(\"Generate\", (s.generate?s.generate.accounts:0) + \" akun\", \"hari ini \" + (s.generate?s.generate.todayAccounts:0) + \" • sukses \" + (s.generate?s.generate.okRequests:0) + \"/\" + (s.generate?s.generate.requests:0) + \" (\" + (s.generate?s.generate.rate:100) + \"%)\") +\n      row(\"Aktivasi Email Sendiri\", (s.aktivasi?s.aktivasi.accounts:0) + \" akun\", \"hari ini \" + (s.aktivasi?s.aktivasi.todayAccounts:0) + \" • sukses \" + (s.aktivasi?s.aktivasi.okRequests:0) + \"/\" + (s.aktivasi?s.aktivasi.requests:0) + \" (\" + (s.aktivasi?s.aktivasi.rate:100) + \"%)\") +\n      row(\"Permintaan naik role\", s.pendingReq, \"menunggu keputusan\") +\n      row(\"Aktivitas hari ini\", s.todayLogs + \" catatan\")) +\n      label(\"Status layanan\") + card(\n      row(\"Maintenance\", badge(!st.maintenance,\"Normal\",\"Maintenance\")) +\n      row(\"Pendaftaran baru\", badge(st.registrationOpen,\"Terbuka\",\"Ditutup\")) +\n      row(\"Versi bot\", esc(data.version), data.commit ? \"commit \" + esc(data.commit) : \"\"));\n  },\n  monitoring(){\n    const s = data.stats, g = s.generate || {}, a = s.aktivasi || {};\n    const prov = Object.entries(s.byProvider||{}).sort((x,y)=>y[1]-x[1])\n      .map(([k,v]) => row(esc(k), v + \" akun\")).join(\"\") || row(\"Belum ada data\",\"\");\n    const topList = (list,key) => (list||[]).map((u,i) => row((i+1)+\". \"+esc(u.name), u[key]||0, (u.username?\"@\"+esc(u.username)+\" • \":\"\") + \"generate \" + (u.generateCount||0) + \" • aktivasi \" + (u.magicCount||0))).join(\"\") || row(\"Belum ada data\",\"\");\n    const recent = (s.recentActivity||[]).map(f => row(esc(f.name), '<span class=\"badge ' + (f.ok?\"on\":\"off\") + '\">' + (f.ok?\"Sukses\":\"Gagal\") + '</span>', esc(f.label||f.action||\"\") + \" • \" + esc(f.detail||\"\") + \" • \" + fmtTs(f.ts))).join(\"\") || row(\"Belum ada aktivitas\",\"\");\n    const fail = (s.recentFail||[]).map(f => row(esc(f.name), '<span class=\"badge off\">Gagal</span>', esc(f.label||f.action||\"\") + \" • \" + esc(f.detail||\"\") + \" • \" + fmtTs(f.ts))).join(\"\") || row(\"Tidak ada kegagalan\",\"\");\n    return label(\"Monitoring lengkap\") + card(\n      row(\"Pengguna bot\", s.users, s.banned + \" diblokir\") +\n      row(\"Total Premium aktif\", s.accounts, \"hari ini \" + s.accountsToday)) +\n      label(\"Generate\") + card(\n      row(\"Akun ter-generate\", g.accounts||0, \"hari ini \" + (g.todayAccounts||0)) +\n      row(\"Permintaan generate\", g.requests||0, \"sukses \" + (g.okRequests||0) + \" • gagal \" + (g.failRequests||0) + \" • \" + (g.rate??100) + \"%\")) +\n      label(\"Aktivasi Email Sendiri\") + card(\n      row(\"Email teraktivasi\", a.accounts||0, \"hari ini \" + (a.todayAccounts||0)) +\n      row(\"Link aktivasi terkirim\", (a.sentOk||0) + \"/\" + (a.sent||0), \"hari ini \" + (a.todaySentOk||0) + \"/\" + (a.todaySent||0)) +\n      row(\"Verifikasi aktivasi\", a.requests||0, \"sukses \" + (a.okRequests||0) + \" • gagal \" + (a.failRequests||0) + \" • \" + (a.rate??100) + \"%\")) +\n      label(\"Generate per provider\") + card(prov) +\n      label(\"Top Generate\") + card(topList(s.topGenerate,\"generateCount\")) +\n      label(\"Top Aktivasi Email Sendiri\") + card(topList(s.topAktivasi,\"magicCount\")) +\n      label(\"Aktivitas terakhir\") + card(recent) +\n      label(\"Kegagalan terakhir\") + card(fail);\n  },\n  users(){\n    const q = userQuery.toLowerCase();\n    const list = (data.users||[]).filter(u => !q || (u.name+\" \"+(u.username||\"\")+\" \"+u.id).toLowerCase().includes(q));\n    const items = list.map(u =>\n      '<div class=\"row\"><div class=\"lab\">' + esc(u.name) + (u.banned?' <span class=\"badge off\">Blokir</span>':'') +\n      '<div class=\"sub\">' + (u.username?\"@\"+esc(u.username)+\" • \":\"\") + \"ID \" + u.id + \" • \" + esc(u.role) +\n      \" • generate \" + (u.generateCount||0) + \" • aktivasi \" + (u.magicCount||0) + \" • hari ini \" + u.usedToday + \"</div></div>\" +\n      '<div class=\"val\"><button class=\"btn ghost small\" data-user=\"' + u.id + '\">Kelola</button></div></div>').join(\"\")\n      || row(\"Tidak ada pengguna cocok\",\"\");\n    return '<div class=\"searchwrap\"><input type=\"text\" id=\"userSearch\" placeholder=\"Cari nama, username, atau ID\" value=\"' + esc(userQuery) + '\"></div>' +\n      label(\"Pengguna (\" + list.length + \")\") + card(items) +\n      '<div id=\"userDetail\"></div>';\n  },\n  requests(){\n    const items = (data.requests||[]).map(r =>\n      '<div class=\"row\"><div class=\"lab\">' + esc(r.name) +\n      '<div class=\"sub\">' + esc(r.from) + \" menjadi \" + esc(r.to) + \" • \" + fmtTs(r.ts) + \"</div></div>\" +\n      '<div class=\"val\"><button class=\"btn green small\" data-req-ok=\"' + esc(r.id) + '\">Setujui</button> ' +\n      '<button class=\"btn danger small\" data-req-no=\"' + esc(r.id) + '\">Tolak</button></div></div>').join(\"\")\n      || row(\"Tidak ada yang menunggu\",\"\");\n    return label(\"Permintaan naik role\") + card(items);\n  },\n  providers(){\n    const items = data.providers.map(p =>\n      '<div class=\"row\"><div class=\"lab\">' + esc(p.name) + '</div>' +\n      '<label class=\"switch\"><input type=\"checkbox\" data-provider=\"' + esc(p.name) + '\"' + (p.on?\" checked\":\"\") + '><i></i></label></div>').join(\"\");\n    return label(\"Provider on / off\") + card(items) +\n      label(\"Catatan\") + card(row(\"Provider mati tidak dipakai generate\",\"\", \"Pilihan random juga melewati provider yang mati\"));\n  },\n  maintenance(){\n    const st = data.settings;\n    return label(\"Maintenance\") + card(\n      '<div class=\"row\"><div class=\"lab\">Maintenance manual<div class=\"sub\">User biasa diblokir total, admin tetap bisa masuk</div></div>' +\n      '<label class=\"switch\"><input type=\"checkbox\" id=\"maintSwitch\"' + (st.maintenance?\" checked\":\"\") + '><i></i></label></div>' +\n      '<div class=\"field\"><label>PESAN MAINTENANCE</label><textarea id=\"maintMsg\" rows=\"3\" placeholder=\"Layanan sedang dirawat. Coba lagi nanti.\">' + esc(st.maintenanceMsg||\"\") + '</textarea></div>' +\n      '<div class=\"btnrow\"><button class=\"btn\" id=\"maintMsgSave\">Simpan pesan</button></div>') +\n      label(\"Jadwal\") + card(row(\"Jadwal maintenance\", esc(data.maintenanceSchedule || \"Tidak ada\"),\n        \"Jadwal maintenance belum tersedia di Mini App\"));\n  },\n  satpam(){\n    const items = (data.forceJoin||[]).map(x =>\n      '<div class=\"row\"><div class=\"lab\">' + esc(x.title) + '<div class=\"sub\">' + esc(String(x.id)) + \" • \" +\n      (x.source===\"config\"?\"config\":\"menu admin\") + '</div></div>' +\n      (x.source===\"admin\" ? '<div class=\"val\"><button class=\"btn danger small\" data-fj-del=\"' + esc(String(x.id)) + '\">Hapus</button></div>' : '') +\n      '</div>').join(\"\") || row(\"Belum ada satpam join\",\"\");\n    return label(\"Wajib join\") + card(items) +\n      label(\"Tambah satpam join\") + card(\n      '<div class=\"field\"><label>ID CHANNEL / GROUP</label><input type=\"text\" id=\"fjId\" placeholder=\"-1001234567890 atau @username\"></div>' +\n      '<div class=\"field\"><label>LINK JOIN</label><input type=\"text\" id=\"fjUrl\" placeholder=\"https://t.me/namachannel\"></div>' +\n      '<div class=\"field\"><label>NAMA</label><input type=\"text\" id=\"fjTitle\" placeholder=\"Nama Channel\"></div>' +\n      '<div class=\"btnrow\"><button class=\"btn\" id=\"fjAdd\">Tambah</button></div>' +\n      row(\"Bot harus jadi admin\",\"\",\"Supaya bot bisa mengecek member channel/group itu\"));\n  },\n  redeem(){\n    const items = (data.redeem||[]).map(c =>\n      '<div class=\"row\"><div class=\"lab\">' + esc(c.code) + '<div class=\"sub\">' + esc(c.reward) + \" • terpakai \" +\n      c.used + \"/\" + c.quota + \" • \" + esc(c.expires||\"tanpa batas\") + '</div></div>' +\n      '<div class=\"val\"><span class=\"badge ' + (c.status===\"Aktif\"?\"on\":\"off\") + '\">' + esc(c.status) + '</span> ' +\n      '<button class=\"btn danger small\" data-redeem-del=\"' + esc(c.code) + '\">Hapus</button></div></div>').join(\"\")\n      || row(\"Belum ada kode redeem\",\"\");\n    if (redeemProcessing) return label(\"Kode redeem\") + card(items) +\n      label(\"Memproses\") + card('<div class=\"procing\"><div class=\"spin\"></div><b>Membuat kode redeem<span class=\"dots\"></span></b>' +\n      '<span>Menyimpan kode dan mulai broadcast ke semua user. Tunggu sebentar.</span></div>');\n    const sum = redeemSummary();\n    const today = new Date(Date.now() + 7*3600e3).toISOString().slice(0,10);\n    const success = redeemSuccess ? label(\"Kode berhasil dibuat\") + card(\n      row(esc(redeemSuccess.code), esc(redeemSuccess.reward), \"kuota \" + redeemSuccess.quota + \" penerima • kedaluwarsa \" + esc(redeemSuccess.expires)) +\n      row(\"Broadcast pengumuman\", redeemSuccess.broadcastTargets + \" user\", \"tanpa banner, tombol Copy Kode + Redeem manual. Pantau bar di halaman Broadcast\")) : \"\";\n    return label(\"Kode redeem\") + card(items) + success +\n      label(\"Buat kode baru\") + card(\n      '<div class=\"field\"><label>KODE</label><input type=\"text\" id=\"redeemCode\" placeholder=\"Contoh: FIKMOTION10\" maxlength=\"32\" value=\"' + esc(redeemForm.code) + '\"></div>' +\n      '<div class=\"field\"><label>HADIAH</label><div class=\"chips\">' +\n      '<button type=\"button\" class=\"chip' + (redeemForm.type===\"points\"?\" active\":\"\") + '\" data-chip=\"type\" data-value=\"points\">Poin</button>' +\n      '<button type=\"button\" class=\"chip' + (redeemForm.type===\"limit\"?\" active\":\"\") + '\" data-chip=\"type\" data-value=\"limit\">Limit</button></div></div>' +\n      '<div class=\"field\"><label>JUMLAH</label>' + chipRow(\"amount\",[10,15,20,50,\"custom\"],redeemForm.amount) +\n      (redeemForm.amount===\"custom\" ? '<div style=\"margin-top:10px\"><input type=\"number\" id=\"redeemAmountCustom\" min=\"1\" max=\"100000\" placeholder=\"Jumlah custom\" value=\"' + esc(redeemForm.amountCustom) + '\"></div>' : '') + '</div>' +\n      '<div class=\"field\"><label>JUMLAH PENERIMA (KUOTA)</label>' + chipRow(\"quota\",[10,15,20,30,50,\"custom\"],redeemForm.quota) +\n      (redeemForm.quota===\"custom\" ? '<div style=\"margin-top:10px\"><input type=\"number\" id=\"redeemQuotaCustom\" min=\"1\" max=\"1000000\" placeholder=\"Kuota custom\" value=\"' + esc(redeemForm.quotaCustom) + '\"></div>' : '') + '</div>' +\n      '<div class=\"field\"><label>KEDALUWARSA</label><div class=\"chips\">' +\n      '<button type=\"button\" class=\"chip' + (redeemForm.expiryMode===\"date\"?\" active\":\"\") + '\" data-chip=\"expiry\" data-value=\"date\">Pilih tanggal</button>' +\n      '<button type=\"button\" class=\"chip' + (redeemForm.expiryMode===\"none\"?\" active\":\"\") + '\" data-chip=\"expiry\" data-value=\"none\">Tanpa batas</button></div>' +\n      (redeemForm.expiryMode===\"date\" ? '<div style=\"margin-top:10px\"><input type=\"date\" id=\"redeemDate\" min=\"' + today + '\" value=\"' + esc(redeemForm.date) + '\"></div>' : '') + '</div>' +\n      row(\"Ringkasan\", esc(sum.rewardLabel), (sum.code||\"KODE\") + \" • kuota \" + sum.quota + \" penerima • kedaluwarsa \" + esc(sum.expiryLabel)) +\n      '<div class=\"btnrow\"><button class=\"btn green\" id=\"redeemAdd\">Buat Kode Redeem</button></div>' +\n      row(\"Otomatis broadcast\",\"\",\"Kode baru diumumkan ke semua user tanpa banner, tombol Copy Kode + Redeem manual (user tempel kode sendiri)\"));\n  },\n  broadcast(){\n    const running = data.broadcast && data.broadcast.status === \"running\";\n    return broadcastProgressCard() +\n      label(\"Broadcast teks\") + card(\n      '<div class=\"field\"><label>ISI PENGUMUMAN</label><textarea id=\"bcText\" rows=\"6\" placeholder=\"Tulis pengumuman untuk semua pengguna...\">' + esc(bcDraft) + '</textarea></div>' +\n      '<div class=\"btnrow\"><button class=\"btn\" id=\"bcSend\"' + (running?\" disabled\":\"\") + '>' +\n      (running ? \"Broadcast sedang berjalan\" : \"Kirim ke \" + data.stats.users + \" pengguna\") + '</button></div>' +\n      row(\"Tanpa banner\",\"\",\"Pesan broadcast dikirim bersih tanpa banner dashboard\") +\n      row(\"Broadcast media / forward\",\"\",\"Broadcast teks tersedia di sini; media/forward belum tersedia di Mini App\"));\n  },\n  settings(){\n    const st = data.settings;\n    return label(\"Pengaturan bot\") + card(\n      '<div class=\"row\"><div class=\"lab\">Pendaftaran baru</div>' +\n      '<label class=\"switch\"><input type=\"checkbox\" id=\"regSwitch\"' + (st.registrationOpen?\" checked\":\"\") + '><i></i></label></div>' +\n      '<div class=\"field\"><label>JEDA GENERATE (DETIK)</label><input type=\"number\" id=\"cooldownInput\" min=\"0\" max=\"3600\" value=\"' + st.cooldownSec + '\"></div>' +\n      '<div class=\"field\"><label>PENGUMUMAN MENU</label><textarea id=\"announceInput\" rows=\"3\" placeholder=\"Kosongkan untuk menghapus\">' + esc(st.announcement||\"\") + '</textarea></div>' +\n      '<div class=\"btnrow\"><button class=\"btn\" id=\"settingsSave\">Simpan pengaturan</button>' +\n      '<button class=\"btn ghost\" id=\"resetAll\">Reset semua limit</button></div>');\n  },\n  logs(){\n    const items = (data.logs||[]).map(l =>\n      '<div class=\"logrow\"><div class=\"lt\">' + fmtTs(l.ts) + ' • ' + (l.ok?\"OK\":\"GAGAL\") + '</div>' +\n      '<b>' + esc(l.name) + '</b> • ' + esc(l.label || l.action) + (l.detail ? '<div class=\"sub\" style=\"color:var(--muted)\">' + esc(l.detail) + '</div>' : '') + '</div>').join(\"\")\n      || row(\"Belum ada log\",\"\");\n    return label(\"Log aktivitas terakhir\") + card(items);\n  },\n  system(){\n    const s = data.system || {};\n    const up = s.uptimeSec ? Math.floor(s.uptimeSec/3600) + \" jam \" + Math.floor(s.uptimeSec%3600/60) + \" menit\" : \"-\";\n    const api = s.apiSettings || {mode:\"direct\",modeLabel:\"Langsung\",fields:[]};\n    const cryptoInfo = s.secretCrypto || {};\n    const backup = s.backup || {files:[]};\n    const upd = s.update || {};\n    const result = lastResult && [\"api-mode\",\"api-secret-set\",\"api-secret-del\",\"api-test\",\"backup-toggle\",\"backup-now\",\"backup-send\",\"update-check\",\"update-apply\",\"restart\"].includes(lastResult.type)\n      ? label(\"Hasil terakhir\") + card(row(lastResult.ok === false ? \"Gagal\" : \"Berhasil\", \"\", esc(lastResult.message || \"\"))) : \"\";\n    const secretFields = (api.fields || []).map((f) =>\n      row(esc(f.label), esc(f.hint || \"belum diisi\"), \"sumber: \" + esc(f.source || \"-\") + (f.hasOverride ? \" • override Mini App/bot\" : \"\")) +\n      '<div class=\"field\"><label>GANTI ' + esc(f.label.toUpperCase()) + '</label>' +\n      '<input type=\"password\" id=\"secret-' + esc(f.field) + '\" autocomplete=\"new-password\" placeholder=\"Nilai baru, terenkripsi di perangkat ini\"></div>' +\n      '<div class=\"btnrow\"><button class=\"btn small\" data-secret-save=\"' + esc(f.field) + '\">Simpan terenkripsi</button>' +\n      '<button class=\"btn ghost small\" data-secret-del=\"' + esc(f.field) + '\"' + (f.hasOverride ? \"\" : \" disabled\") + '>Hapus override</button></div>').join(\"\");\n    const backupFiles = (backup.files || []).map((b) =>\n      '<div class=\"row\"><div class=\"lab\">' + esc(b.name) + '<div class=\"sub\">' + Math.round((b.size||0)/1024) + ' KB • ' + fmtTs(b.mtime) + '</div></div>' +\n      '<div class=\"val\"><button class=\"btn ghost small\" data-backup-send=\"' + esc(b.name) + '\">Kirim</button></div></div>').join(\"\")\n      || row(\"Belum ada backup tersimpan\",\"\");\n    return label(\"Sistem bot\") + card(\n      row(\"Versi bot\", esc(data.version)) +\n      row(\"Commit\", esc(data.commit || \"-\")) +\n      row(\"Uptime\", up) +\n      row(\"Status layanan\", badge(s.serviceHealth!==\"gangguan\", \"Normal\", \"Gangguan\")) +\n      row(\"Paket Premium (MTProto)\", badge(!!s.premiumPackage,\"Terpasang\",\"Belum\")) +\n      row(\"Channel log\", badge(!!s.logChannel,\"Aktif\",\"Mati\")) +\n      row(\"Mode layanan\", esc(api.modeLabel || s.apiMode || \"Langsung\")) +\n      row(\"Backup tersimpan\", s.backupCount ?? backup.count ?? \"-\")) +\n      result +\n      label(\"Pengaturan API & Token\") + card(\n      row(\"Mode aktif\", esc(api.modeLabel || \"Langsung\"), api.configured ? \"kunci mode ini terisi\" : \"kunci mode ini belum diisi\") +\n      '<div class=\"btnrow\"><button class=\"btn ' + (api.mode===\"direct\"?\"green\":\"ghost\") + '\" data-api-mode=\"direct\">Mode Langsung</button>' +\n      '<button class=\"btn ' + (api.mode===\"fikmotion\"?\"green\":\"ghost\") + '\" data-api-mode=\"fikmotion\">Mode FIKMOTION API</button>' +\n      '<button class=\"btn ghost\" id=\"apiTest\">Tes Koneksi</button></div>' +\n      secretFields +\n      row(\"Alamat FIKMOTION API\", esc(api.fikBaseUrl || \"-\"), \"sumber: \" + esc(api.fikBaseUrlSource || \"config\")) +\n      '<div class=\"field\"><label>GANTI ALAMAT FIKMOTION API</label><input type=\"text\" id=\"secret-fikBaseUrl\" value=\"' + esc(api.fikBaseUrl || \"\") + '\" placeholder=\"https://fikmotion.my.id\"></div>' +\n      '<div class=\"btnrow\"><button class=\"btn small\" data-secret-save=\"fikBaseUrl\">Simpan terenkripsi</button>' +\n      '<button class=\"btn ghost small\" data-secret-del=\"fikBaseUrl\"' + (api.fikBaseUrlHasOverride ? \"\" : \" disabled\") + '>Reset ke config</button></div>' +\n      row(\"Enkripsi rahasia\", esc(cryptoInfo.fingerprint || \"-\"),\n        \"Nilai dienkripsi di perangkat ini ke kunci publik bot; antrean hanya menyimpan ciphertext. Yang tampil hanya hint.\")) +\n      label(\"Backup & Export\") + card(\n      '<div class=\"row\"><div class=\"lab\">Auto backup<div class=\"sub\">Tiap 1 jam, zip dikirim hanya ke admin</div></div>' +\n      '<label class=\"switch\"><input type=\"checkbox\" id=\"backupToggle\"' + (backup.enabled ? \" checked\" : \"\") + '><i></i></label></div>' +\n      row(\"Terakhir\", backup.lastAt ? fmtTs(backup.lastAt) : \"Belum pernah\", esc(backup.lastFile || \"\")) +\n      row(\"Berikutnya\", backup.enabled && backup.nextAt ? fmtTs(backup.nextAt) : \"-\") +\n      (backup.lastError ? row(\"Catatan terakhir\", \"\", esc(backup.lastError)) : \"\") +\n      '<div class=\"btnrow\"><button class=\"btn green\" id=\"backupNow\">Backup Sekarang &amp; Kirim</button></div>' +\n      row(\"Isi backup\",\"\",\"Termasuk config dan data bot. Simpan baik-baik, jangan diteruskan.\")) +\n      label(\"Backup tersimpan\") + card(backupFiles) +\n      label(\"Cek Update GitHub / Restart\") + card(\n      row(\"Repo\", esc(upd.repo || \"-\"), \"branch \" + esc(upd.branch || \"main\")) +\n      row(\"Commit sekarang\", esc(upd.currentCommit || data.commit || \"-\")) +\n      row(\"Auto-update saat start\", badge(!!upd.autoUpdate,\"Aktif\",\"Mati\")) +\n      row(\"Mode restart\", esc(s.restartMode || \"-\")) +\n      '<div class=\"btnrow\"><button class=\"btn\" id=\"updateCheck\">Cek Update GitHub</button>' +\n      (lastResult && lastResult.type === \"update-check\" && lastResult.updateAvailable\n        ? '<button class=\"btn green\" id=\"updateApply\">Update Sekarang</button>' : '') +\n      '<button class=\"btn danger\" id=\"restartBot\">Restart Bot</button></div>' +\n      row(\"Update aman\",\"\",\"Cek dulu, pasang hanya setelah konfirmasi. Config dan data tidak ditimpa.\"));\n  }\n};\n\nfunction userDetail(u){\n  const el = document.getElementById(\"userDetail\");\n  if (!el || !u) return;\n  el.innerHTML = label(\"Kelola: \" + esc(u.name)) + card(\n    row(\"ID Telegram\", u.id, u.username ? \"@\"+esc(u.username) : \"\") +\n    row(\"Role\", esc(u.role)) +\n    row(\"Generate\", u.generateCount||0) + row(\"Aktivasi Email Sendiri\", u.magicCount||0) + row(\"Total Premium\", u.totalUsed, \"hari ini \" + u.usedToday + \" • riwayat \" + u.history + \" akun\") +\n    '<div class=\"field\"><label>UBAH ROLE</label><select id=\"roleSelect\">' +\n    [\"user\",\"reseller\",\"partner\"].map(r => '<option value=\"' + r + '\"' + (u.role===r?\" selected\":\"\") + '>' + r + '</option>').join(\"\") +\n    '</select></div>' +\n    '<div class=\"field\"><label>BONUS LIMIT HARIAN</label><input type=\"number\" id=\"bonusInput\" min=\"0\" value=\"' + (u.bonus||0) + '\"></div>' +\n    '<div class=\"btnrow\"><button class=\"btn\" id=\"userSave\">Simpan</button>' +\n    '<button class=\"btn ghost\" id=\"userReset\">Reset limit</button>' +\n    '<button class=\"btn ' + (u.banned?\"green\":\"danger\") + '\" id=\"userBan\">' + (u.banned?\"Buka blokir\":\"Blokir\") + '</button></div>');\n  el.scrollIntoView({behavior:\"smooth\"});\n  document.getElementById(\"userSave\").onclick = () => act(\"user-update\",\n    {id:u.id, role:document.getElementById(\"roleSelect\").value, bonus:Number(document.getElementById(\"bonusInput\").value)||0}, \"Pengguna disimpan\");\n  document.getElementById(\"userReset\").onclick = () => act(\"user-reset\", {id:u.id}, \"Limit direset\");\n  document.getElementById(\"userBan\").onclick = () => act(\"user-ban\", {id:u.id}, u.banned ? \"Blokir dibuka\" : \"Pengguna diblokir\");\n}\n\nfunction bind(){\n  const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el[ev] = fn; };\n  document.querySelectorAll(\"[data-provider]\").forEach(el => el.onchange = () =>\n    act(\"provider-toggle\", {provider: el.dataset.provider}, el.dataset.provider + (el.checked ? \" ON\" : \" OFF\")));\n  document.querySelectorAll(\"[data-req-ok]\").forEach(el => el.onclick = () => act(\"request-decide\", {id:el.dataset.reqOk, verdict:\"ok\"}, \"Permintaan disetujui\"));\n  document.querySelectorAll(\"[data-req-no]\").forEach(el => el.onclick = () => act(\"request-decide\", {id:el.dataset.reqNo, verdict:\"no\"}, \"Permintaan ditolak\"));\n  document.querySelectorAll(\"[data-fj-del]\").forEach(el => el.onclick = () => act(\"satpam-del\", {id:el.dataset.fjDel}, \"Satpam join dihapus\"));\n  document.querySelectorAll(\"[data-redeem-del]\").forEach(el => el.onclick = () => act(\"redeem-del\", {code:el.dataset.redeemDel}, \"Kode redeem dihapus\"));\n  document.querySelectorAll(\"[data-user]\").forEach(el => el.onclick = () =>\n    userDetail((data.users||[]).find(u => String(u.id) === el.dataset.user)));\n  on(\"userSearch\",\"oninput\",(e)=>{ userQuery = e.target.value; const pos = e.target.selectionStart; render();\n    const s = document.getElementById(\"userSearch\"); s.focus(); s.setSelectionRange(pos,pos); });\n  on(\"maintSwitch\",\"onchange\",(e)=> act(\"maintenance\", {on:e.target.checked}, e.target.checked ? \"Maintenance aktif\" : \"Maintenance mati\"));\n  on(\"maintMsgSave\",\"onclick\",()=> act(\"maintenance-msg\", {msg:document.getElementById(\"maintMsg\").value}, \"Pesan disimpan\"));\n  on(\"fjAdd\",\"onclick\",()=> act(\"satpam-add\", {\n    id:document.getElementById(\"fjId\").value, url:document.getElementById(\"fjUrl\").value,\n    title:document.getElementById(\"fjTitle\").value }, \"Satpam join ditambah\"));\n  document.querySelectorAll(\"[data-chip]\").forEach(el => el.onclick = () => {\n    const g = el.dataset.chip, v = el.dataset.value;\n    if (g === \"type\") redeemForm.type = v;\n    else if (g === \"expiry\") redeemForm.expiryMode = v;\n    else if (g === \"amount\") redeemForm.amount = v === \"custom\" ? \"custom\" : Number(v);\n    else if (g === \"quota\") redeemForm.quota = v === \"custom\" ? \"custom\" : Number(v);\n    render(true);\n  });\n  on(\"redeemCode\",\"oninput\",(e)=>{ redeemForm.code = e.target.value; });\n  on(\"redeemAmountCustom\",\"oninput\",(e)=>{ redeemForm.amountCustom = e.target.value; });\n  on(\"redeemQuotaCustom\",\"oninput\",(e)=>{ redeemForm.quotaCustom = e.target.value; });\n  on(\"redeemDate\",\"onchange\",(e)=>{ redeemForm.date = e.target.value; render(true); });\n  on(\"redeemAdd\",\"onclick\", async () => {\n    const sum = redeemSummary();\n    if (!/^[A-Z0-9_-]{3,32}$/.test(sum.code)) return toast(\"Kode wajib 3-32 huruf/angka\");\n    if (sum.amount < 1) return toast(\"Jumlah hadiah belum valid\");\n    if (sum.quota < 1) return toast(\"Kuota penerima belum valid\");\n    if (redeemForm.expiryMode === \"date\" && (!sum.expiresAt || sum.expiresAt <= Date.now()))\n      return toast(\"Pilih tanggal kedaluwarsa di kalender dulu\");\n    if (!confirm(\"Buat kode \" + sum.code + \"?\\nHadiah: \" + sum.rewardLabel + \"\\nKuota: \" + sum.quota +\n      \" penerima\\nKedaluwarsa: \" + sum.expiryLabel + \"\\nKode langsung di-broadcast ke semua user.\"))\n      return;\n    redeemProcessing = true; redeemSuccess = null; render(true);\n    const started = Date.now();\n    const out = await act(\"redeem-create\", { code: sum.code, rewardType: sum.rewardType,\n      amount: sum.amount, quota: sum.quota,\n      expiresAt: redeemForm.expiryMode === \"date\" ? sum.expiresAt : 0,\n      noExpiry: redeemForm.expiryMode === \"none\" }, \"Kode redeem dibuat\");\n    const wait = Math.max(0, 900 - (Date.now() - started));\n    if (wait) await new Promise(r => setTimeout(r, wait));\n    redeemProcessing = false;\n    if (out && lastResult && lastResult.type === \"redeem-create\") redeemSuccess = lastResult;\n    render(true);\n    startBroadcastPoll();\n  });\n  on(\"bcText\",\"oninput\",(e)=>{ bcDraft = e.target.value; });\n  on(\"bcSend\",\"onclick\", async ()=>{\n    const text = document.getElementById(\"bcText\").value.trim();\n    if (!text) return toast(\"Isi pengumumannya dulu\");\n    if (confirm(\"Kirim broadcast ke \" + data.stats.users + \" pengguna?\")) {\n      const out = await act(\"broadcast-text\", {text}, \"Broadcast mulai dikirim\");\n      if (out) { bcDraft = \"\"; startBroadcastPoll(); }\n    }\n  });\n  on(\"regSwitch\",\"onchange\",(e)=> act(\"registration\", {on:e.target.checked}, e.target.checked ? \"Pendaftaran dibuka\" : \"Pendaftaran ditutup\"));\n  on(\"settingsSave\",\"onclick\",()=> act(\"settings\", {\n    cooldownSec:Number(document.getElementById(\"cooldownInput\").value)||0,\n    announcement:document.getElementById(\"announceInput\").value }, \"Pengaturan disimpan\"));\n  on(\"resetAll\",\"onclick\",()=>{ if (confirm(\"Reset limit harian semua pengguna?\")) act(\"reset-all\", {}, \"Semua limit direset\"); });\n  document.querySelectorAll(\"[data-api-mode]\").forEach(el => el.onclick = () =>\n    act(\"api-mode\", {mode: el.dataset.apiMode}, \"Mode layanan diganti\"));\n  document.querySelectorAll(\"[data-secret-save]\").forEach(el => el.onclick = async () => {\n    const field = el.dataset.secretSave;\n    const input = document.getElementById(\"secret-\" + field);\n    const value = input ? input.value.trim() : \"\";\n    if (input && field !== \"fikBaseUrl\") input.value = \"\";\n    if (!value) return toast(\"Isi nilai barunya dulu\");\n    if (demo) return toast(\"Preview: nilai tidak dikirim ke mana pun\");\n    try {\n      el.disabled = true;\n      const envelope = await encryptSecret(field, value);\n      await act(\"api-secret-set\", {field, envelope}, \"Pengaturan tersimpan\");\n    } catch(e){ toast(e.message); }\n    finally { el.disabled = false; }\n  });\n  document.querySelectorAll(\"[data-secret-del]\").forEach(el => el.onclick = () => {\n    if (confirm(\"Hapus override ini dan kembali memakai config.js?\"))\n      act(\"api-secret-del\", {field: el.dataset.secretDel}, \"Override dihapus\");\n  });\n  on(\"apiTest\",\"onclick\",()=> act(\"api-test\", {}, \"Tes koneksi selesai\"));\n  on(\"backupToggle\",\"onchange\",(e)=> act(\"backup-toggle\", {on:e.target.checked}, e.target.checked ? \"Auto backup aktif\" : \"Auto backup mati\"));\n  on(\"backupNow\",\"onclick\",()=>{\n    if (confirm(\"Buat backup sekarang dan kirim zip-nya ke Telegram kamu?\"))\n      act(\"backup-now\", {confirm:true}, \"Backup dikirim\");\n  });\n  document.querySelectorAll(\"[data-backup-send]\").forEach(el => el.onclick = () =>\n    act(\"backup-send\", {name: el.dataset.backupSend}, \"Backup dikirim\"));\n  on(\"updateCheck\",\"onclick\",()=> act(\"update-check\", {}, \"Cek update selesai\"));\n  on(\"updateApply\",\"onclick\",()=>{\n    if (confirm(\"Pasang update GitHub sekarang? Bot akan restart setelah update terpasang.\"))\n      act(\"update-apply\", {confirm:true}, \"Update diproses\");\n  });\n  on(\"restartBot\",\"onclick\",()=>{\n    if (confirm(\"Restart bot sekarang? Bot berhenti bersih lalu jalan lagi satu instance.\"))\n      act(\"restart\", {confirm:true}, \"Bot restart\");\n  });\n}\n\nfunction startBroadcastPoll(){\n  if (bcPollTimer || demo) return;\n  bcPollTimer = setInterval(async () => {\n    try {\n      data = await api(\"dashboard\");\n      if (page === \"broadcast\" || page === \"redeem\") render(true);\n      if (!data.broadcast || data.broadcast.status !== \"running\") {\n        clearInterval(bcPollTimer); bcPollTimer = null;\n        if (page === \"broadcast\") toast(\"Broadcast selesai: \" + data.broadcast.ok + \" berhasil, \" + data.broadcast.fail + \" gagal\");\n      }\n    } catch(e){ clearInterval(bcPollTimer); bcPollTimer = null; }\n  }, 2000);\n}\nfunction render(keepScroll){\n  if (!data) return;\n  document.getElementById(\"userName\").textContent = (data.admin && data.admin.name) || \"admin\";\n  document.getElementById(\"pageTitle\").textContent = (NAV.find(n => n[0]===page) || NAV[0])[1];\n  navRender();\n  document.getElementById(\"main\").innerHTML =\n    (demo ? label(\"Preview tampilan\") + card(row(\"Mode preview\",\"\", \"Buka dari tombol Menu Admin di Telegram untuk data asli. User biasa tidak punya tombol ini.\")) : \"\") +\n    VIEWS[page]();\n  bind();\n  if (!keepScroll) window.scrollTo(0,0);\n  if (data.broadcast && data.broadcast.status === \"running\") startBroadcastPoll();\n}\n\ndocument.getElementById(\"burger\").onclick = () => document.getElementById(\"drawer\").classList.add(\"open\");\ndocument.getElementById(\"scrim\").onclick = () => document.getElementById(\"drawer\").classList.remove(\"open\");\ndocument.getElementById(\"refreshBtn\").onclick = load;\nload();\n</script>\n</body>\n</html>\n";
function validateInitData(initData, token = cfg.token, maxAgeSec = 86400) {
  try {
    if (!initData || !token) return null;
    const params = new URLSearchParams(String(initData));
    const hash = params.get("hash") || "";
    if (!/^[a-f0-9]{64}$/i.test(hash)) return null;
    params.delete("hash");
    const check = [...params.entries()].sort(([a], [b]) => a < b ? -1 : 1)
      .map(([k, v]) => `${k}=${v}`).join("\n");
    const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
    const calc = crypto.createHmac("sha256", secret).update(check).digest("hex");
    const a = Buffer.from(calc), b = Buffer.from(hash.toLowerCase());
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const authDate = Number(params.get("auth_date") || 0);
    if (!authDate || Math.abs(Date.now() / 1000 - authDate) > maxAgeSec) return null;
    const user = JSON.parse(params.get("user") || "null");
    if (!user || !user.id) return null;
    return user;
  } catch { return null; }
}
const miniAppAdmin = (initData) => {
  const user = validateInitData(initData);
  return user && isAdmin(user.id) ? user : null;
};

// ---------- rahasia Mini App: enkripsi kunci publik bot ----------
// Browser admin mengenkripsi nilai rahasia/token dengan kunci publik bot
// (ECDH P-256 + HKDF-SHA256 + AES-256-GCM) SEBELUM request meninggalkan
// perangkat. Mode queue: Vercel/Neon hanya menyimpan envelope ciphertext,
// tidak pernah plaintext. Kunci privat dibuat sekali oleh bot dan hanya
// tersimpan di data.json panel/VPS; snapshot hanya membawa kunci publik
// + fingerprint. Nilai penuh tidak pernah dilog/diecho; UI hanya hint.
const MINIAPP_SECRET_ALG = "ECDH-P256-HKDF-SHA256-AES256GCM";
function miniAppSecretKeypair() {
  db.settings = db.settings || {};
  const cur = db.settings.miniAppCrypto;
  try {
    if (cur && cur.privateKey && cur.publicKey) {
      const priv = crypto.createPrivateKey({ key: Buffer.from(cur.privateKey, "base64"), format: "der", type: "pkcs8" });
      const pubDer = crypto.createPublicKey(priv).export({ format: "der", type: "spki" });
      if (pubDer.toString("base64") === cur.publicKey)
        return { privateKey: priv, publicKey: cur.publicKey,
          fingerprint: crypto.createHash("sha256").update(pubDer).digest("hex").slice(0, 16) };
    }
  } catch {}
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pubDer = publicKey.export({ format: "der", type: "spki" });
  const privDer = privateKey.export({ format: "der", type: "pkcs8" });
  db.settings.miniAppCrypto = { v: 1, alg: MINIAPP_SECRET_ALG,
    publicKey: pubDer.toString("base64"), privateKey: privDer.toString("base64"),
    createdAt: Date.now() };
  save();
  return { privateKey, publicKey: db.settings.miniAppCrypto.publicKey,
    fingerprint: crypto.createHash("sha256").update(pubDer).digest("hex").slice(0, 16) };
}
function decryptMiniAppSecret(adminUser, field, envelope) {
  const bad = (msg) => { throw new Error(msg); };
  if (!API_FIELD_LABEL[field]) bad("Field pengaturan tidak dikenal");
  const e = envelope && typeof envelope === "object" ? envelope : {};
  if (e.v !== 1 || e.alg !== MINIAPP_SECRET_ALG || e.field !== field)
    bad("Envelope rahasia tidak valid; muat ulang Mini App lalu coba lagi");
  const b64 = (v, max) => {
    const x = String(v || "");
    if (!x || x.length > max || !/^[A-Za-z0-9+/=]+$/.test(x)) bad("Envelope rahasia tidak valid");
    return Buffer.from(x, "base64");
  };
  const epkDer = b64(e.epk, 512), iv = b64(e.iv, 64), ct = b64(e.ct, 4096);
  if (iv.length !== 12 || ct.length < 17) bad("Envelope rahasia tidak valid");
  const ts = Number(e.ts || 0);
  if (!ts || Math.abs(Date.now() - ts) > 5 * 60e3) bad("Permintaan rahasia kedaluwarsa; coba lagi");
  let plain;
  try {
    const { privateKey } = miniAppSecretKeypair();
    const epk = crypto.createPublicKey({ key: epkDer, format: "der", type: "spki" });
    const shared = crypto.diffieHellman({ privateKey, publicKey: epk });
    const aad = Buffer.from(JSON.stringify([field, String(adminUser.id), ts]), "utf8");
    const key = Buffer.from(crypto.hkdfSync("sha256", shared, epkDer,
      Buffer.from("fikmotion-miniapp-secret-v1", "utf8"), 32));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(ct.subarray(ct.length - 16));
    plain = Buffer.concat([decipher.update(ct.subarray(0, ct.length - 16)), decipher.final()]).toString("utf8");
  } catch { bad("Rahasia gagal didekripsi bot; muat ulang Mini App lalu coba lagi"); }
  let obj;
  try { obj = JSON.parse(plain); } catch { bad("Isi rahasia tidak valid"); }
  if (!obj || obj.field !== field || Number(obj.ts) !== ts || !obj.nonce)
    bad("Isi rahasia tidak valid");
  if (!Array.isArray(db.miniappSecretNonces)) db.miniappSecretNonces = [];
  const nonceHash = crypto.createHash("sha256").update(String(obj.nonce)).digest("hex");
  if (db.miniappSecretNonces.some((x) => x && x.h === nonceHash))
    bad("Permintaan rahasia sudah pernah dipakai; coba lagi");
  db.miniappSecretNonces = [...db.miniappSecretNonces.filter((x) => x && Date.now() - Number(x.ts || 0) < 10 * 60e3),
    { h: nonceHash, ts: Date.now() }].slice(-100);
  let value = String(obj.value || "").trim();
  let valid = value.length >= 8 && value.length <= 500 && !/\s/.test(value);
  if (field === "fikBaseUrl") {
    value = value.replace(/\/$/, "");
    valid = /^https:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[^\s]*)?$/.test(value);
  }
  if (!valid) bad(`${API_FIELD_LABEL[field]} tidak valid; kirim satu baris tanpa spasi${field === "fikBaseUrl" ? ", alamat harus diawali https://" : ""}`);
  return value;
}
function miniAppApiSettingsInfo() {
  const c = resolveServiceConfig();
  const field = (name) => ({ field: name, label: API_FIELD_LABEL[name],
    hint: secretHint(c[name]), source: c[name + "Source"],
    hasOverride: Boolean(c.overrides[name]), configured: Boolean(c[name]) });
  return { mode: c.mode, modeLabel: apiModeLabel(c.mode), configured: serviceConfigured(c),
    fields: [field("githubToken"), field("serviceKey"), field("fikKey")],
    fikBaseUrl: c.fikBaseUrl, fikBaseUrlSource: c.fikBaseUrlSource,
    fikBaseUrlHasOverride: Boolean(c.overrides.fikBaseUrl) };
}
function miniAppBackupInfo() {
  const st = backupSettings();
  let files = [];
  try { files = listBackups().slice(0, 5).map((b) => ({ name: b.name, size: b.size, mtime: b.mtime })); } catch {}
  return { enabled: !!st.enabled, lastAt: st.lastAt || 0, lastFile: st.lastFile || "",
    lastSize: st.lastSize || 0, lastError: st.lastError || "", nextAt: st.nextAt || 0,
    count: (() => { try { return listBackups().length; } catch { return 0; } })(), files };
}
function miniAppUpdateInfo() {
  return { repo: cfg.githubRepo || "", branch: cfg.githubBranch || "main",
    autoUpdate: !!cfg.autoUpdate,
    currentCommit: versionInfo.commit ? String(versionInfo.commit).slice(0, 7) : "",
    checkedAt: versionInfo.checkedAt || 0, updatedAt: versionInfo.updatedAt || 0,
    status: versionInfo.status || "" };
}
const updateStatusLabel = (res) => res?.dependencyOnly
  ? "Sudah versi terbaru, tapi paket telegram belum terpasang. Update Sekarang akan memasang dependency lalu restart."
  : ({ "update-available": "Ada update tersedia. Tap Update Sekarang untuk memasangnya.",
      "no-update": "Sudah versi terbaru.",
      "skipped": "Repo GitHub belum diisi di config.js atau auto-update mati.",
      "invalid": "File dari GitHub tidak valid, update tidak bisa dipasang dan versi lama tetap jalan.",
      "failed": "Cek update gagal, bot tetap jalan versi sekarang." }[res?.status] || String(res?.status || "tidak diketahui"));
let miniAppRestartTimer = null;
function scheduleMiniAppRestart(reason) {
  if (miniAppRestartTimer) return false;
  miniAppRestartTimer = setTimeout(() => {
    miniAppRestartTimer = null;
    Promise.resolve((restartImplForTest || (() => restartSelf({ reason })))())
      .catch((e) => console.error("[miniapp] restart gagal:", e.message));
  }, restartImplForTest ? 0 : 8000);
  miniAppRestartTimer.unref?.();
  return true;
}

function miniAppData(adminUser) {
  const s = stats();
  const sch = maintenanceSchedule();
  return {
    admin: { id: adminUser.id, name: adminUser.first_name || adminUser.username || "admin" },
    version: BOT_VERSION,
    commit: versionInfo.commit ? String(versionInfo.commit).slice(0, 7) : "",
    stats: { users: s.users.length, banned: s.banned, accounts: s.accounts,
      accountsToday: s.accountsToday, rate: s.rate, genOk: s.genOk.length,
      genTotal: s.gen.length, pendingReq: s.pendingReq, todayLogs: s.today.length,
      generate: s.generate, aktivasi: s.aktivasi,
      byProvider: s.byProvider,
      top: s.top.map((x) => ({ name: x.name, username: x.username || "", role: x.role, totalUsed: x.totalUsed || 0, generateCount: x.generateCount || 0, magicCount: x.magicCount || 0 })),
      topGenerate: s.topGenerate.map((x) => ({ name: x.name, username: x.username || "", role: x.role, totalUsed: x.totalUsed || 0, generateCount: x.generateCount || 0, magicCount: x.magicCount || 0 })),
      topAktivasi: s.topAktivasi.map((x) => ({ name: x.name, username: x.username || "", role: x.role, totalUsed: x.totalUsed || 0, generateCount: x.generateCount || 0, magicCount: x.magicCount || 0 })),
      recentActivity: s.recentActivity, recentFail: s.recentFail },
    settings: { maintenance: !!db.settings.maintenance, maintenanceMsg: db.settings.maintenanceMsg || "",
      registrationOpen: !!db.settings.registrationOpen, cooldownSec: db.settings.cooldownSec ?? 30,
      announcement: db.settings.announcement || "" },
    maintenanceSchedule: sch ? `${nowWIB(sch.startAt)} - ${nowWIB(sch.endAt)}` : "",
    providers: PROVIDERS.map((name) => ({ name, on: db.settings.providers[name] !== false })),
    users: Object.values(db.users).sort((x, y) => (y.totalUsed || 0) - (x.totalUsed || 0)).slice(0, 300)
      .map((x) => ({ id: x.id, name: x.name, username: x.username || "", role: x.role,
        banned: !!x.banned, totalUsed: x.totalUsed || 0, generateCount: x.generateCount || 0, magicCount: x.magicCount || 0,
        usedToday: x.quotaDate === todayWIB() ? (x.usedToday || 0) : 0,
        bonus: x.bonus || 0, history: (x.history || []).length })),
    requests: db.requests.filter((r) => r.status === "pending")
      .map((r) => ({ id: r.id, name: r.name, username: r.username || "", userId: r.userId, from: r.from, to: r.to, ts: r.ts })),
    forceJoin: forceJoinList().map((x) => ({ id: String(x.id), url: x.url, title: x.title, source: x.source })),
    broadcast: broadcastProgressPublic(),
    redeem: (db.redeemCodes || []).map((c) => ({ code: c.code, reward: redeemRewardLabel(c),
      used: c.used || 0, quota: c.quota, status: redeemStatus(c),
      expires: c.expiresAt ? nowWIB(c.expiresAt) : "tanpa batas" })),
    logs: db.logs.slice(-30).reverse()
      .map((l) => ({ ts: l.ts, ok: !!l.ok, name: l.name, action: l.action, label: monitoringActionLabel(l.action), detail: monitoringDetail(l) })),
    system: { uptimeSec: Math.floor(process.uptime()), serviceHealth: serviceHealthState,
      premiumPackage: telegramPackagePresent(), logChannel: !!cfg.logChannelId,
      apiMode: apiModeLabel(apiSettings().mode),
      backupCount: (() => { try { return listBackups().length; } catch { return 0; } })(),
      apiSettings: miniAppApiSettingsInfo(),
      secretCrypto: (() => { const k = miniAppSecretKeypair();
        return { alg: MINIAPP_SECRET_ALG, publicKey: k.publicKey, fingerprint: k.fingerprint }; })(),
      backup: miniAppBackupInfo(),
      update: miniAppUpdateInfo(),
      restartMode: restartModeLabel(restartModeFor()) },
  };
}
async function miniAppAction(adminUser, action, p = {}) {
  const u = db.users[String(adminUser.id)] || { id: adminUser.id, name: adminUser.first_name || "admin", role: "admin" };
  const bad = (msg) => { throw new Error(msg); };
  let actionResult = null;
  switch (action) {
    case "dashboard": break;
    case "provider-toggle": {
      if (!PROVIDERS.includes(p.provider)) bad("Provider tidak dikenal");
      db.settings.providers[p.provider] = db.settings.providers[p.provider] === false ? true : false;
      save(); logAct(u, "admin:provider", `${p.provider} ${db.settings.providers[p.provider] ? "ON" : "OFF"} (mini app)`);
      break;
    }
    case "maintenance":
      db.settings.maintenance = !!p.on; save(); syncMaintenanceState();
      logAct(u, "admin:maintenance", String(db.settings.maintenance) + " (mini app)"); break;
    case "maintenance-msg":
      db.settings.maintenanceMsg = String(p.msg || "").slice(0, 500); save();
      logAct(u, "admin:maintenance-msg", "(mini app)"); break;
    case "registration":
      db.settings.registrationOpen = !!p.on; save();
      logAct(u, "admin:registration", String(db.settings.registrationOpen) + " (mini app)"); break;
    case "settings": {
      const cd = Math.max(0, Math.min(3600, Number(p.cooldownSec) || 0));
      db.settings.cooldownSec = cd;
      db.settings.announcement = String(p.announcement || "").slice(0, 1000);
      save(); logAct(u, "admin:settings", `cooldown ${cd} (mini app)`); break;
    }
    case "reset-all":
      for (const x of Object.values(db.users)) { x.usedToday = 0; x.quotaDate = todayWIB(); }
      save(); logAct(u, "admin:reset-all", "(mini app)"); break;
    case "user-update": {
      const t = db.users[String(p.id)];
      if (!t || isAdmin(t.id)) bad("Pengguna tidak bisa diubah");
      if (["user", "reseller", "partner"].includes(p.role) && t.role !== p.role) {
        const dari = t.role; t.role = p.role;
        logAct(u, "admin:role", `${t.id} menjadi ${p.role} (mini app)`);
        logChannelBg(userEventLog("Role Diubah Admin", t, [["Role", `${ROLE_LABEL[dari]} menjadi ${ROLE_LABEL[p.role]}`], ["Oleh admin", u.name]]));
        send(t.id, `Role kamu sekarang <b>${ROLE_LABEL[p.role]}</b>. Limit harian: <b>${ROLE_QUOTA[p.role] < 0 ? "tanpa batas" : ROLE_QUOTA[p.role]}</b>.`, [backRow()]).catch(() => {});
      }
      t.bonus = Math.max(0, Math.min(100000, Number(p.bonus) || 0));
      save(); break;
    }
    case "user-reset": {
      const t = db.users[String(p.id)]; if (!t) bad("Pengguna tidak ditemukan");
      t.usedToday = 0; t.quotaDate = todayWIB(); save();
      logAct(u, "admin:reset-limit", String(t.id) + " (mini app)"); break;
    }
    case "user-ban": {
      const t = db.users[String(p.id)];
      if (!t || isAdmin(t.id)) bad("Pengguna tidak bisa diblokir");
      t.banned = !t.banned; save();
      logAct(u, t.banned ? "admin:ban" : "admin:unban", String(t.id) + " (mini app)");
      logChannelBg(userEventLog(t.banned ? "Pengguna Diblokir" : "Blokir Dibuka", t, [["Oleh admin", u.name]]));
      break;
    }
    case "request-decide": {
      const r = db.requests.find((x) => x.id === p.id);
      if (!r || r.status !== "pending") bad("Permintaan sudah diproses");
      const ok = p.verdict === "ok";
      r.status = ok ? "approved" : "rejected"; save();
      const t = db.users[String(r.userId)];
      if (ok && t) { t.role = r.to; save(); }
      logAct(u, "admin:role-request", `${r.userId} ${r.status} menjadi ${r.to} (mini app)`);
      if (t) logChannelBg(userEventLog(ok ? "Naik Role Disetujui" : "Naik Role Ditolak", t,
        [["Role", `${ROLE_LABEL[r.from]} menjadi ${ROLE_LABEL[r.to]}`], ["Oleh admin", u.name]]));
      send(r.userId, ok
        ? `Permintaan naik role disetujui. Role kamu sekarang <b>${ROLE_LABEL[r.to]}</b>, limit <b>${ROLE_QUOTA[r.to]}</b> per hari.`
        : `Permintaan naik role kamu belum disetujui admin.`, [backRow()]).catch(() => {});
      break;
    }
    case "satpam-add": {
      const item = normalizeForceJoin([{ id: p.id, url: p.url, title: p.title }])[0];
      if (!item) bad("Format satpam join tidak valid");
      if (forceJoinList().some((x) => String(x.id) === String(item.id))) bad("Sudah ada di daftar");
      db.settings.forceJoin = [...normalizeForceJoin(db.settings.forceJoin), item];
      save(); logAct(u, "admin:force-join-add", String(item.id) + " (mini app)"); break;
    }
    case "satpam-del": {
      const before = normalizeForceJoin(db.settings.forceJoin).length;
      db.settings.forceJoin = normalizeForceJoin(db.settings.forceJoin).filter((x) => String(x.id) !== String(p.id));
      if (db.settings.forceJoin.length === before) bad("Tidak ditemukan / dari config");
      save(); logAct(u, "admin:force-join-del", String(p.id) + " (mini app)"); break;
    }
    case "redeem-create": {
      const parsed = p.code ? parseRedeemStructured(p) : parseRedeemCreate(String(p.text || ""));
      if (!parsed) bad("Data kode redeem tidak valid. Cek kode (3-32 huruf/angka), jumlah, kuota penerima, dan tanggal kedaluwarsa.");
      if ((db.redeemCodes || []).some((c) => c.code === parsed.code)) bad("Kode sudah ada, pakai kode lain");
      db.redeemCodes = [...(db.redeemCodes || []), parsed]; save();
      logAct(u, "admin:redeem-add", parsed.code + " (mini app)");
      const targets = Object.values(db.users).filter((x) => !x.banned).length;
      broadcastRedeemBg(parsed, u);
      actionResult = { type: "redeem-create", ok: true, code: parsed.code,
        reward: redeemRewardLabel(parsed), quota: parsed.quota,
        expires: parsed.expiresAt ? nowWIB(parsed.expiresAt) : "tanpa batas",
        broadcastTargets: targets,
        message: `Kode ${parsed.code} berhasil dibuat: ${redeemRewardLabel(parsed)}, kuota ${parsed.quota} penerima, kedaluwarsa ${parsed.expiresAt ? nowWIB(parsed.expiresAt) : "tanpa batas"}. Broadcast ke ${targets} user berjalan, pantau bar-nya di halaman Broadcast.` };
      break;
    }
    case "redeem-del": {
      const code = normalizeRedeemCode(String(p.code || ""));
      const before = (db.redeemCodes || []).length;
      db.redeemCodes = (db.redeemCodes || []).filter((c) => c.code !== code);
      if (db.redeemCodes.length === before) bad("Kode tidak ditemukan");
      save(); logAct(u, "admin:redeem-del", code + " (mini app)"); break;
    }
    case "broadcast-text": {
      const text = String(p.text || "").trim().slice(0, 3500);
      if (!text) bad("Isi pengumuman kosong");
      if (broadcastProgress?.status === "running") bad("Broadcast lain masih berjalan, tunggu sampai selesai");
      const targets = Object.values(db.users).filter((x) => !x.banned);
      logAct(u, "admin:broadcast", "teks mini app");
      startBroadcastProgress("broadcast", "Broadcast pengumuman", targets.length, u.id);
      (async () => {
        let ok = 0, fail = 0;
        for (let i = 0; i < targets.length; i += 20) {
          const batch = await Promise.allSettled(targets.slice(i, i + 20)
            .map((x) => sendRich(x.id, richDoc(richTitle("Pengumuman FIKMOTION"), richP(text), richFooter(nowWIB(Date.now()))), `<b>Pengumuman FIKMOTION</b>\n\n${esc(text)}`, [backRow()], { noBanner: true })));
          for (const r of batch) r.status === "fulfilled" ? ok++ : fail++;
          updateBroadcastProgress(ok, fail);
        }
        finishBroadcastProgress(ok, fail);
        logAct(u, "admin:broadcast", `${ok} terkirim, ${fail} gagal dari ${targets.length} user (mini app)`);
        send(u.id, `<b>Broadcast Mini App selesai</b>\nTerkirim ${ok}, gagal ${fail} dari ${targets.length} user.`, [backRow("adm")]).catch(() => {});
      })().catch(() => {});
      actionResult = { type: "broadcast-text", ok: true, total: targets.length,
        message: `Broadcast mulai dikirim ke ${targets.length} pengguna. Bar progress jalan di bawah.` };
      break;
    }

    case "api-mode": {
      const mode = p.mode === "fikmotion" ? "fikmotion" : p.mode === "direct" ? "direct" : "";
      if (!mode) bad("Mode layanan tidak dikenal");
      const st = apiSettings(); st.mode = mode; db.settings.apiSettings = normalizeApiSettings(st);
      save(); logAct(u, "admin:api-mode", mode + " (mini app)");
      const c = resolveServiceConfig();
      actionResult = { type: "api-mode", ok: true, mode, modeLabel: apiModeLabel(mode),
        configured: serviceConfigured(c),
        message: serviceConfigured(c) ? `Mode aktif sekarang: ${apiModeLabel(mode)}.`
          : `Mode aktif sekarang: ${apiModeLabel(mode)}, tapi kuncinya belum diisi.` };
      break;
    }
    case "api-secret-set": {
      const field = String(p.field || "");
      const value = decryptMiniAppSecret(adminUser, field, p.envelope);
      const st = apiSettings(); st[field] = value;
      db.settings.apiSettings = normalizeApiSettings(st); save();
      logAct(u, "admin:api-settings", `${field} diganti dari Mini App`);
      actionResult = { type: "api-secret-set", ok: true, field,
        hint: field === "fikBaseUrl" ? value : secretHint(value),
        message: `${API_FIELD_LABEL[field]} tersimpan terenkripsi dari Mini App.` };
      break;
    }
    case "api-secret-del": {
      const field = String(p.field || "");
      if (!API_FIELD_LABEL[field]) bad("Field pengaturan tidak dikenal");
      const st = apiSettings(); const had = Boolean(st[field]); st[field] = "";
      db.settings.apiSettings = normalizeApiSettings(st); save();
      if (had) logAct(u, "admin:api-settings", `${field} dihapus dari Mini App, kembali ke config`);
      actionResult = { type: "api-secret-del", ok: true, field, had,
        message: had ? `${API_FIELD_LABEL[field]} dari bot dihapus, kembali memakai config.js.`
          : `${API_FIELD_LABEL[field]} memang belum ada nilai dari bot.` };
      break;
    }
    case "api-test": {
      const c = resolveServiceConfig();
      if (!serviceConfigured(c)) {
        actionResult = { type: "api-test", ok: false, mode: c.mode, modeLabel: apiModeLabel(c.mode),
          message: `Mode ${apiModeLabel(c.mode)} belum punya kunci. Isi kuncinya dulu.` };
        break;
      }
      const mulai = Date.now();
      try {
        const res = await serviceRequest("limit", {}, 20000);
        const ms = Math.max(1, Math.round(Date.now() - mulai));
        logAct(u, "admin:api-test", `${c.mode} ${res.ok ? "ok" : "gagal"} ${ms}ms (mini app)`);
        actionResult = { type: "api-test", ok: Boolean(res.ok), mode: c.mode,
          modeLabel: apiModeLabel(c.mode), ms,
          hint: secretHint(c.mode === "fikmotion" ? c.fikKey : c.serviceKey),
          message: res.ok ? `Koneksi normal. ${limitText(res.data)}` : String(res.error || "Koneksi gagal") };
      } catch {
        logAct(u, "admin:api-test", `${c.mode} timeout (mini app)`);
        actionResult = { type: "api-test", ok: false, mode: c.mode, modeLabel: apiModeLabel(c.mode),
          ms: Math.max(1, Math.round(Date.now() - mulai)), message: "Koneksi timeout. Coba lagi nanti." };
      }
      break;
    }
    case "backup-toggle": {
      const st = backupSettings();
      st.enabled = typeof p.on === "boolean" ? p.on : !st.enabled;
      db.settings.backup = normalizeBackupSettings(st); save();
      logAct(u, "admin:backup-toggle", (st.enabled ? "on" : "off") + " (mini app)");
      if (st.enabled) scheduleNextBackup(BACKUP_INTERVAL_MS); else stopAutoBackupScheduler();
      actionResult = { type: "backup-toggle", ok: true, enabled: st.enabled,
        message: st.enabled ? "Auto backup aktif tiap 1 jam." : "Auto backup dimatikan." };
      break;
    }
    case "backup-now": {
      let info;
      try {
        info = createBackup();
        const st = backupSettings();
        st.lastAt = info.createdAt; st.lastFile = info.name; st.lastSize = info.size; st.lastError = "";
        if (st.enabled) st.nextAt = info.createdAt + BACKUP_INTERVAL_MS;
        db.settings.backup = normalizeBackupSettings(st); save();
        if (st.enabled) scheduleNextBackup(BACKUP_INTERVAL_MS);
        await sendBackupFile(adminUser.id, info, "Backup Manual");
      } catch (e) {
        logBackupConsole("gagal", [["Jenis", "Backup Manual Mini App"],
          ["Penyebab", cleanConsoleText(e?.message || e, 160)]]);
        bad(info ? `Backup ${info.name} tersimpan lokal, tapi gagal dikirim ke Telegram kamu.`
          : "Backup gagal dibuat. Cek console panel, lalu coba lagi.");
      }
      logAct(u, "admin:backup-now", `${info.name} ${formatBytes(info.size)} (mini app)`);
      logBackupConsole("sukses", [["Jenis", "Backup Manual Mini App"], ["File", info.name],
        ["Ukuran", formatBytes(info.size)], ["Isi", `${info.files.length} file`], ["Terkirim admin", "1/1"]]);
      actionResult = { type: "backup-now", ok: true, file: info.name, size: info.size,
        message: `Backup ${info.name} (${formatBytes(info.size)}) sudah dikirim ke Telegram kamu.` };
      break;
    }
    case "backup-send": {
      const wanted = String(p.name || "");
      const found = listBackups().find((b) => b.name === wanted);
      if (!found) bad("Backup tidak ditemukan. Muat ulang Mini App.");
      try {
        await sendBackupFile(adminUser.id,
          { ...found, path: path.join(backupDir(), found.name), createdAt: found.mtime, files: collectBackupFiles() },
          "Backup Tersimpan");
      } catch (e) {
        logBackupConsole("gagal", [["Jenis", "Kirim Backup Mini App"], ["File", found.name],
          ["Penyebab", cleanConsoleText(e?.message || e, 160)]]);
        bad("Backup gagal dikirim. File tetap tersimpan lokal, coba lagi nanti.");
      }
      logAct(u, "admin:backup-get", found.name + " (mini app)");
      actionResult = { type: "backup-send", ok: true, file: found.name, size: found.size,
        message: `Backup ${found.name} (${formatBytes(found.size)}) sudah dikirim ke Telegram kamu.` };
      break;
    }
    case "update-check": {
      const res = await checkForUpdate({ force: true, checkOnly: true });
      logAct(u, "admin:update-check", `${res.status} (mini app)`);
      actionResult = { type: "update-check", ok: res.status !== "failed" && res.status !== "invalid",
        status: res.status, commit: res.commit ? String(res.commit).slice(0, 7) : "",
        dependencyOnly: !!res.dependencyOnly, updateAvailable: res.status === "update-available",
        message: updateStatusLabel(res) };
      break;
    }
    case "update-apply": {
      if (p.confirm !== true) bad("Konfirmasi update diperlukan");
      const check = await checkForUpdate({ force: true, checkOnly: true });
      if (check.status === "no-update") {
        clearUpdateNotify();
        actionResult = { type: "update-apply", ok: true, status: check.status,
          commit: check.commit ? String(check.commit).slice(0, 7) : "",
          message: "Sudah versi terbaru, tidak ada yang perlu dipasang." };
        break;
      }
      if (check.status !== "update-available") {
        clearUpdateNotify();
        actionResult = { type: "update-apply", ok: false, status: check.status,
          message: updateStatusLabel(check) };
        break;
      }
      writeUpdateNotify({ adminId: adminUser.id, chatId: adminUser.id,
        fromVersion: BOT_VERSION, targetCommit: check.commit });
      const res = await checkForUpdate({ force: true });
      if (res.status !== "updated") {
        clearUpdateNotify();
        actionResult = { type: "update-apply", ok: false, status: res.status,
          message: updateStatusLabel(res) };
        break;
      }
      logAct(u, "admin:update-apply", `${String(res.commit || check.commit).slice(0, 7)} (mini app)`);
      scheduleMiniAppRestart("Update manual Mini App terpasang");
      actionResult = { type: "update-apply", ok: true, status: res.status, restarting: true,
        commit: String(res.commit || check.commit).slice(0, 7),
        message: "Update terpasang. Bot restart beberapa detik lagi; pesan sukses update dikirim ke Telegram kamu setelah versi baru jalan." };
      break;
    }
    case "restart": {
      if (p.confirm !== true) bad("Konfirmasi restart diperlukan");
      logAct(u, "admin:restart", BOT_VERSION + " (mini app)");
      scheduleMiniAppRestart("Restart manual Mini App");
      actionResult = { type: "restart", ok: true, restarting: true,
        message: "Bot restart beberapa detik lagi. Tunggu, lalu buka Mini App lagi." };
      break;
    }
    default: bad("Aksi tidak dikenal");
  }
  const data = miniAppData(adminUser);
  if (actionResult) data.actionResult = actionResult;
  return data;
}
function miniAppConfigStatus() {
  const urlOk = miniAppConfigured();
  const portOk = Number.isInteger(cfg.miniAppPort) && cfg.miniAppPort > 0 && cfg.miniAppPort <= 65535;
  return { urlOk, portOk, ready: urlOk && portOk,
    host: cfg.miniAppHost || "127.0.0.1", port: cfg.miniAppPort || 0, url: cfg.miniAppUrl || "" };
}
function startMiniAppServer(port = cfg.miniAppPort, host = cfg.miniAppHost || "127.0.0.1") {
  if (!port && port !== 0) return null;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error("[miniapp] MINIAPP_PORT tidak valid: " + port + " (isi 1-65535, contoh 3000)");
    return null;
  }
  const server = http.createServer((req, res) => {
    const sendJson = (code, obj) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(obj));
    };
    const url = new URL(req.url || "/", "http://localhost");
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(MINIAPP_HTML);
    }
    if (req.method === "GET" && url.pathname === "/health")
      return sendJson(200, { ok: true, version: BOT_VERSION });
    if (req.method === "POST" && url.pathname === "/api/admin") {
      let body = "", tooLarge = false;
      req.on("data", (c) => {
        if (tooLarge) return;
        body += c;
        if (body.length > 65536) { tooLarge = true; sendJson(413, { ok: false, error: "Permintaan terlalu besar" }); req.destroy(); }
      });
      req.on("end", async () => {
        if (tooLarge) return;
        try {
          const parsed = JSON.parse(body || "{}");
          const adminUser = miniAppAdmin(parsed.initData);
          if (!adminUser) return sendJson(403, { ok: false, error: "Hanya admin FIKMOTION yang bisa membuka panel ini." });
          const data = await miniAppAction(adminUser, String(parsed.action || "dashboard"), parsed.payload || {});
          sendJson(200, { ok: true, data });
        } catch (e) { sendJson(400, { ok: false, error: String(e?.message || e) }); }
      });
      return;
    }
    sendJson(404, { ok: false, error: "Tidak ditemukan" });
  });
  server.on("error", (e) => console.error("[miniapp] server gagal: " + e.message));
  server.listen(port, host, () => {
    const addr = server.address();
    console.log(`[miniapp] panel admin HTTP di ${host}:${addr && addr.port ? addr.port : port} (satu proses bot, data.json sama)`);
    const st = miniAppConfigStatus();
    if (st.urlOk && !st.portOk) console.error("[miniapp] MINIAPP_URL terisi tapi MINIAPP_PORT kosong/tidak valid; tombol Mini App akan gagal dibuka.");
    if (!st.urlOk && st.portOk) console.log("[miniapp] server lokal jalan, tapi MINIAPP_URL kosong; Menu Admin menampilkan setup Mini App sampai domain HTTPS diisi.");
  });
  server.unref?.();
  return server;
}


// ---------- Mini App mode queue (Vercel, testing sebelum VPS) ----------
// UI + antrean perintah di Vercel/Neon. Bot panel polling tiap 2 detik:
// kirim snapshot admin tersanitasi + hasil perintah, terima perintah
// baru, jalankan lewat miniAppAction yang sama dengan mode direct.
// Di VPS nanti MINIAPP_MODE=direct mematikan antrean ini total.
const MINIAPP_QUEUE_INTERVAL_MS = 2000;
let miniAppQueueTimer = null, miniAppQueueBusy = false;
const miniAppQueueEndpoint = () => cfg.miniAppQueueUrl.endsWith("/api/bot")
  ? cfg.miniAppQueueUrl : cfg.miniAppQueueUrl + "/api/bot";
function miniAppSnapshot() {
  const id = cfg.adminIds[0] || 0;
  const u = db.users[String(id)];
  return miniAppData({ id, first_name: u?.name || "admin", username: u?.username || "" });
}
async function processQueueCommands(commands) {
  const results = [];
  if (!Array.isArray(db.miniappResults)) db.miniappResults = [];
  for (const cmd of Array.isArray(commands) ? commands : []) {
    const id = String(cmd?.id || "");
    if (!id) continue;
    const cached = db.miniappResults.find((r) => r.id === id);
    if (cached) { results.push(cached); continue; }
    let result;
    try {
      if (cmd.expiresAt && Date.now() > Number(cmd.expiresAt)) throw new Error("Perintah kedaluwarsa");
      if (!isAdmin(cmd.adminId)) throw new Error("Bukan admin");
      const data = await miniAppAction(
        { id: Number(cmd.adminId), first_name: cmd.adminName || "admin" },
        String(cmd.action || "dashboard"), cmd.payload || {});
      result = { id, ok: true, data };
    } catch (e) { result = { id, ok: false, error: String(e?.message || e) }; }
    db.miniappResults.push({ id: result.id, ok: result.ok, error: result.error || "" });
    db.miniappResults = db.miniappResults.slice(-200);
    save();
    results.push(result);
  }
  return results;
}
async function miniAppQueueSync(fetchImpl = fetch, pendingResults = []) {
  const res = await fetchImpl(miniAppQueueEndpoint(), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-queue-secret": cfg.miniAppQueueSecret },
    body: JSON.stringify({ snapshot: miniAppSnapshot(), results: pendingResults }),
    signal: AbortSignal.timeout(10000),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.ok === false) throw new Error(out.error || ("Antrean Mini App gagal (" + res.status + ")"));
  const results = await processQueueCommands(out.commands || []);
  return { commands: (out.commands || []).length, results };
}
async function miniAppQueueTick(fetchImpl = fetch) {
  if (miniAppQueueBusy) return;
  miniAppQueueBusy = true;
  try {
    let { results } = await miniAppQueueSync(fetchImpl, []);
    // Hasil perintah langsung dikirim balik tanpa menunggu interval
    // berikutnya, supaya delay admin tetap 2-5 detik.
    if (results.length) await miniAppQueueSync(fetchImpl, results);
  } catch (e) {
    console.error("[miniapp-queue] " + String(e?.message || e));
  } finally { miniAppQueueBusy = false; }
}
function startMiniAppQueue() {
  if (miniAppMode() !== "queue") return null;
  if (!cfg.miniAppQueueSecret) {
    console.error("[miniapp-queue] MINIAPP_MODE=queue tapi MINIAPP_QUEUE_SECRET kosong; antrean mati, Menu Admin menampilkan setup Mini App.");
    return null;
  }
  console.log("[miniapp-queue] polling antrean Vercel tiap 2 detik (mode testing, direct di VPS nanti)");
  miniAppQueueTick();
  miniAppQueueTimer = setInterval(() => miniAppQueueTick(), MINIAPP_QUEUE_INTERVAL_MS);
  miniAppQueueTimer.unref?.();
  return miniAppQueueTimer;
}

async function main() {
  // Proses baru hasil restart: tunggu proses lama exit sebelum lock
  // dan polling, supaya tidak pernah ada dua getUpdates bersamaan.
  const parentWait = await waitForParentExit();
  if (parentWait.waited && parentWait.timeout) {
    logRestartConsole("gagal", "Proses lama belum exit, bot baru tidak polling", [
      ["PID lama", String(parentWait.parentPid)], ["PID baru", String(process.pid)],
      ["Tindakan", "Matikan proses lama, lalu jalankan npm run supervisor manual sekali"],
    ]);
    console.error("[auto-update] Proses lama PID " + parentWait.parentPid +
      " belum exit. Bot baru berhenti supaya tidak Conflict; matikan proses lama lalu jalankan npm run supervisor manual sekali.");
    process.exit(1);
    return;
  }
  if (parentWait.waited) {
    logRestartConsole("sukses", "Proses lama sudah exit, bot baru mengambil alih", [
      ["PID lama", String(parentWait.parentPid)], ["PID baru", String(process.pid)],
      ["Status", "Satu instance"],
    ]);
    // Beri Telegram sesaat melepas long-polling proses lama.
    await sleepMs(750);
  }
  try {
    currentInstanceLock = acquireInstanceLock();
  } catch (e) {
    logRestartConsole("gagal", "Lock single-instance gagal dibuat", [
      ["Penyebab", cleanConsoleText(e?.message || e)],
      ["Tindakan", "Periksa izin folder bot, lalu npm start manual"],
    ]);
    process.exit(1);
    return;
  }
  if (!currentInstanceLock.ok) {
    logRestartConsole("gagal", "Bot sudah jalan di folder ini, instance kedua berhenti", [
      ["PID instance aktif", String(currentInstanceLock.existingPid || "-")],
      ["PID instance ini", String(process.pid)],
      ["Tindakan", "Jangan npm start lagi; pakai instance yang sudah jalan"],
    ]);
    console.error("[single-instance] Bot sudah jalan (PID " +
      (currentInstanceLock.existingPid || "-") + ") di folder ini. Instance kedua berhenti supaya tidak polling Conflict.");
    currentInstanceLock = null;
    process.exit(1);
    return;
  }
  installShutdownHandlers();
  logStartupSelfCheck();
  const upd = await checkForUpdate().catch((e) => { console.error("[auto-update] " + e.message); return { status: "failed" }; });
  if (upd.status === "updated") {
    logRestartConsole("sukses", "Update terpasang, restart satu instance", [
      ["Commit", String(upd.commit || "-").slice(0, 7)],
      ["Mode", restartModeLabel(restartModeFor())],
    ]);
    await restartSelf({ reason: "Auto-update saat start terpasang" });
    return;
  }
  if (!cfg.token) {
    console.error("BOT_TOKEN belum diisi. Isi di config.js (lihat README).");
    releaseInstanceLock();
    process.exit(1);
    return;
  }
  // Paket Premium auto-install: konfigurasi MTProto terisi tapi paket
  // telegram belum ada (console panel rusak) -> install sekali lalu
  // restart sekali. Gagal/cooldown = lanjut jalan normal di bawah.
  const premiumPkg = await ensureTelegramPackageInstalled({ source: "startup" })
    .catch((e) => { console.error("[premium-package] " + String(e?.message || e)); return { status: "failed" }; });
  if (premiumPkg.status === "installed") return; // restartSelf sudah jalan
  if (!cfg.adminIds.length) console.error("Peringatan: ADMIN_IDS kosong, tidak ada admin.");
  if (!serviceConfigured()) console.error("Peringatan: kunci layanan kosong, generate/aktivasi tidak jalan.");
  const me = await tg("getMe");
  setBotIdentity(me);
  console.log(`Bot jalan: @${me.username} | admin: ${cfg.adminIds.join(",") || "-"}`);
  startAutoBackupScheduler();
  if (miniAppMode() === "queue") startMiniAppQueue(); else startMiniAppServer();
  checkMaintenanceTransition();
  setInterval(() => checkMaintenanceTransition(), 30000).unref?.();
  // Update manual dari admin: kirim pesan sukses/gagal sekali setelah
  // bot versi baru jalan, lalu penanda dihapus.
  await notifyPendingUpdate().catch((e) => console.error("[auto-update] gagal kirim notifikasi update:", e.message));
  await deleteCommandMenu().catch(() => {});
  await pollingController.start(0);
}
if (require.main === module) main();
module.exports = { esc, cleanDisplay, quotaOf, stats, monitoringActionLabel, monitoringDetail, miniAppData, isAdmin, parseAdminIds, PROVIDERS, ROLE_QUOTA, userMenuRows, cfg,
  btn, urlBtn, copyBtn, buttonStyleFor, upstreamCallUsing, upstreamErrorMessage, parseBulk, limitText, inboxLinkFor,
  richTitle, richSub, richP, richQuote, richList, richTable, richKv, richDetails, richCode, richFooter, richDoc, richMessage, richFromPlainHtml,
  sendRichUsing, editRichUsing, editUsing, isNotModified, isNotEditable, handleCallback, handleText, showMenu, showAdmin,
  START_LOADING_TEXT, START_LOADING_DELAY_MS, START_MENU_READY_TEXT, START_MENU_READY_DELAY_MS, startLoadingRich, DASHBOARD_BANNER_URL, dashboardFrame, dashboardRich, dashboardStatusBadge, dashboardTimestampLabel, limitProgressBar, _setServiceHealthForTest, LANG_FLAGS, richBannerImg, bannerMediaBinding, bannerMediaSource, extractBannerFileId, cacheBannerFileId, clearBannerFileIdCache, sendDashboard, miniAppUrlFor, dateLabelWIB, showStartAnimation, GUIDE, FAQ, _setTgForTest,
  BOT_VERSION, checkForUpdate, checkForUpdateUsing, validateBotFile, hashContent, validGithubRepo, restartSelf,
  parsePackageJson, dependenciesChanged, runNpmInstall, telegramPackagePresent, loadTelegramGramjs, mtprotoStatus, mtprotoAdminHint, startupSelfCheckLines, logStartupSelfCheck, _setTelegramRequireForTest,
  TELEGRAM_PACKAGE_SPEC, PREMIUM_INSTALL_MARKER_FILE, PREMIUM_INSTALL_LOCK_FILE, PREMIUM_INSTALL_COOLDOWN_MS,
  premiumInstallMarker, writePremiumInstallMarker, telegramPackagePresentIn, ensureTelegramPackageInstalled, _setPremiumInstallForTest,
  INSTANCE_LOCK_FILE, isPidAlive, acquireInstanceLock, releaseInstanceLock, waitForParentExit,
  detectPanelRuntime, restartModeFor, restartModeLabel, RESTART_EXIT_CODE, SUPERVISOR_ENV, createPollingController, waitForInflight, stopPollingCleanly,
  logRestartConsole, flushSaveSync,
  dispatchUpdate, activeOps, tryAcquireOp, releaseOp, MAX_CONCURRENT_OPS, doGenerate, generateProgressBar, generateProgressView, requestGenerateStop, activeGenerations,
  featureMenuRows, showFeatures, LANGS, LANG_NAMES, t, translateText, tr, curLang, langAls, langButtonLabel, showLanguage, deleteCommandMenu, COMMAND_MENU_SCOPES, COMMAND_MENU_LANGS, kb, translateRows, richButtonRows, richWithButtons, richScreenHtml, richScreenMessage, I18N_PHRASES, showId, showIdMenu, showIdOtherPrompt, showIdOther, showIdCard, parseIdLookupInput, resolveIdTarget,
  ID_PICKER_REQUESTS, idPickerKeyboard, showIdPicker, cancelIdPicker, handleSharedIdPick, showChatIdCard, chatIdCardInfo, rawChatId,
  rememberKnownUser, findKnownUserByUsername, rememberSeenUsers, extractIdTargetFromMessage, handleMessage,
  setBotIdentity, ensureBotIdentity, _setBotIdentityForTest, resolveUsernameViaMtproto, _setMtprotoResolverForTest, normalizeMtprotoUser, disconnectMtproto, unresolvedUsernameError, estimateAccountYear, estimateAccountDate, estimateAccountDateLabel, estimateAccount, ACCOUNT_DATE_ANCHORS, parseTelegramFileId, dcFromFileId, profileColorFor, accountStatusLabel, premiumSignalFrom, fetchPremiumSignal, bannerDisplayName, bannerTextClean, idCardInfo, fetchIdCardData, fetchProfilePhotoFileId, decodeJpegImage, decodePngImage,
  decodeProfileImage, encodePngImage, drawIdBanner, fetchProfilePhotoPixels, sendIdBannerPhoto, idCardRichHtml, sendIdCardRich, deliverIdCard,
  ID_BANNER_W, ID_BANNER_H,
  normalizeMaintenanceSchedule, maintenanceSchedule, isMaintenanceActive, maintenanceMessage, maintenanceGateActive, maintenanceScreen, showMaintenance, userLangOf,
  maintenanceStatusLabel, parseMaintenanceScheduleInput, checkMaintenanceTransition,
  bonusBucketsToday, transferableBalance, transferBalanceLabel, isUnlimitedTransfer, findTransferRecipient, parseTransferInput, parseTransferAmount,
  executeTransfer, pendingTransfers, showTransfer, showTransferAmount, prepareTransfer, mentionLink, maskEmail, sendLogChannelRich, logChannelBg, userEventLog, sendRichWithBanner, notifyAdminsRich, notifyAdminsBg,
  channelLogRow, validLogChannelUrl, generateNowRows, redeemDeepLink, redeemNowRows, setBotUsername, ensureBotUsername,
  normalizeForceJoin, forceJoinList, checkForceJoin, showForceJoin, gateForceJoin, showAdminForceJoin,
  REF_PACKAGES, referralLink, processReferral, showReferral, buyReferralPackage,
  normalizeRedeemCode, parseRedeemCreate, parseRedeemStructured, redeemStatus, broadcastProgressPublic, showAdminRedeem, redeemCodeForUser,
  broadcastMediaKind, broadcastFileId, broadcastSendOne, runBroadcast, broadcastDrafts, captureBroadcastContent, showBroadcastPreview, redeemExpiryLabel, redeemBroadcastMessage, broadcastRedeemCode, broadcastRedeemBg,
  dailyClaimAmount, showDailyClaim, claimDaily, MINI_GAME_REWARD, MINI_GAME_DAILY_WIN_CAP, MINI_GAME_COOLDOWN_MS, MINI_GAME_LABELS, MAHJONG_TILES, MINI_QUIZ, normalizeMiniGame, miniGameStatus, miniGameCooldownLabel, miniGameNextRewardLabel, startMiniGameSession, resolveMiniGame, showMiniGames, showMiniGamePlay, showMiniGameResult, LB_CATEGORIES, LB_PAGE_SIZE, leaderboardData, showLeaderboard,
  writeUpdateNotify, readUpdateNotify, clearUpdateNotify, notifyPendingUpdateUsing, notifyPendingUpdate,
  _setUpdateDirForTest, _setRestartForTest,
  CONSOLE_COLORS, cleanConsoleText, formatConsoleLog, logGenerateConsole, logMagicConsole, _setConsoleLogForTest,
  normalizeApiSettings, apiSettings, secretHint, resolveServiceConfig, effGithubToken, serviceConfigured,
  SERVICE_ROUTES, serviceRequestUsing, serviceRequest, API_FIELD_LABEL, apiModeLabel, showAdminApiSettings,
  normalizeBackupSettings, backupSettings, BACKUP_INTERVAL_MS, BACKUP_RETENTION, BACKUP_PAGE_SIZE,
  backupDir, formatBytes, backupFileName, collectBackupFiles, crc32, createZipBuffer,
  listBackups, pruneBackups, createBackup, backupCaption, sendBackupFile, sendBackupToAdmins,
  logBackupConsole, runAutoBackup, scheduleNextBackup, startAutoBackupScheduler, stopAutoBackupScheduler,
  showAdminBackup, sendDocument, _setBackupDirForTest,
  isTikTokUrl, extractTikTokUrl, isPublicHttpsUrl, resolveTikTok, ttNormalize, ttChoiceRows, ttChoiceView, ttResolutionRows, ttPreview, ttUpload, ttSessions, startTtDownload, showTtPrompt, ttDeliver, _setTtResolverForTest, inboxProviderOf, parseKittenList, parseJsonList, parseJsonDetail, parseGeneratorList, parseGeneratorDetail,
  validateInitData, miniAppAdmin, miniAppData, miniAppAction, MINIAPP_SECRET_ALG, miniAppSecretKeypair, decryptMiniAppSecret, miniAppApiSettingsInfo, miniAppBackupInfo, miniAppUpdateInfo, scheduleMiniAppRestart, startMiniAppServer, miniAppConfigStatus, MINIAPP_HTML, webAppBtn, miniAppConfigured, miniAppMode, effectiveMiniAppUrl, miniAppSnapshot, processQueueCommands, miniAppQueueSync, miniAppQueueTick, startMiniAppQueue, MINIAPP_QUEUE_INTERVAL_MS,
  htmlToText, extractLinks, extractCodes, fetchInboxListUsing, fetchInboxDetailUsing, inboxState, lastResult, db };
