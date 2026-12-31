# FIKMOTION Telegram Bot

Bot Telegram untuk generate dan aktivasi Alight Motion Premium. Menu user dan admin terpisah total: tombol Menu Admin hanya muncul untuk ID Telegram yang terdaftar sebagai admin, dan semua aksi admin ditolak diam-diam untuk user biasa. Semua aksi memakai tombol inline berwarna, tanpa emoji.

Navigasi tombol mengedit satu pesan yang sama, jadi bolak-balik menu tidak membuat pesan baru berulang. Pesan baru hanya untuk hasil penting, file export, broadcast, dan notifikasi admin, atau bila pesan lama memang tidak bisa diedit lagi.

Tampilan memakai Template 2 Dark Premium yang diterjemahkan ke Telegram asli: label FIKMOTION PREMIUM, heading elegan, kutipan, tabel rapi, details, dan footer waktu. Log dan output memakai Telegram Rich Messages: heading, tabel, daftar, kutipan, details yang bisa dibuka-tutup, dan blok kode. Bila format rich gagal, bot otomatis memakai format HTML lama pada pesan yang sama. Perintah /start meniru pola dashboard referensi: bubble kecil satu baris Menu Ready muncul sekitar 2,5 detik lalu dihapus, kemudian dashboard final dikirim sebagai Rich Message besar Template 2 Dark Premium (banner galaxy biru https://fikmotion.my.id/banner-bot.jpg disematkan di rich message lewat media binding `tg://photo?id=banner` + `InputMediaPhoto` (v1.28.3; `<img src=https://...>` eksternal tidak dirender Telegram Web, URL banner bisa diganti lewat BANNER_URL di config.js, file_id hasil kirim pertama di-cache di data.json `settings.bannerFileId`), sapaan, tanggal/jam WIB, status, role, tabel info akun/limit, info fitur) dan tombol berwarna pola baris 1-2-1-2. Dashboard tidak memakai pesan foto caption karena pesan foto tidak bisa diedit teksnya dan membuat tombol tidak respon; klik tombol dari pesan foto lama pun ditangani dengan menghapus pesan lama lalu mengirim rich baru. Bila gambar di rich ditolak, rich yang sama dikirim ulang tanpa gambar. Tombol berwarna: biru untuk aksi utama dan navigasi, hijau untuk konfirmasi dan generate, merah untuk batal, hapus, blokir, dan tolak.

Cek Status Server menampilkan log sederhana: Server normal dan Up time dalam milidetik hasil pengukuran, atau Server gangguan bila pemeriksaan gagal.

Generate dan aktivasi tidak pernah dicoba ulang otomatis oleh bot, supaya limit tidak terpotong dua kali. Proses generate biasanya sekitar 30-60 detik per akun.

## Broadcast Admin

Menu Admin > Broadcast: pilih tipe **Rich Message**, **Biasa** (pesan asli), atau **Forward**, lalu kirim konten apa pun — teks dengan entities premium/custom emoji dan format (bold/italic/link/spoiler/code/blockquote/quote), foto, video, file/dokumen, audio, voice, animasi/GIF, stiker, video note, album/media group, caption, atau forward pesan dari mana pun. Biasa memakai `copyMessage` sehingga entities/media/caption utuh, Forward memakai `forwardMessage`, Rich memakai `sendRichMessage` untuk teks dan salinan utuh untuk media, lengkap tombol Menu Utama (kecuali Forward). Bot menampilkan preview salinan persis + ringkasan tipe/konten/target, opsi sapaan sesuai bahasa user, lalu konfirmasi Kirim Broadcast. Pengiriman batch 20 dengan progress, hitung terkirim/gagal, dan retry otomatis sekali saat kena rate limit 429.

## Bahasa

Bot mendukung 4 bahasa: Bahasa Indonesia (default), English, 中文（简体）, dan العربية. Pilihan bahasa ada di menu utama sebagai tombol blok panjang sendiri di baris kedua (tombol **Bahasa: ID/EN/ZH/AR**), supaya tombol Aktivasi Email Sendiri di baris pertama tidak ketutup/kepepet; tap untuk membuka picker, pilihan tersimpan per-user di `data.json` (`users[id].lang`) dan menu utama langsung tampil dalam bahasa itu. Semua layar user (menu, tombol, tabel rich, panduan, FAQ, hasil generate/aktivasi, inbox, Cek ID, transfer, referral, redeem, leaderboard) diterjemahkan; menu admin, notifikasi admin, dan **log channel selalu Bahasa Indonesia** apa pun bahasa user yang memicu event (bahasa bot hanya untuk user). Menu command `/` Telegram dihapus saat startup di semua scope (default, all_private_chats, all_group_chats, all_chat_administrators) dan semua bahasa (tanpa kode, id, en, zh, ar) — 20 kombinasi `deleteMyCommands`, fallback `setMyCommands` kosong per kombinasi, hasil dicatat di console `[command-menu]`; bot full tombol; command yang diketik manual (`/start`, `/id`, dll) tetap berfungsi kecuali `/menu` yang dihapus dan diabaikan diam-diam (v1.28.5; pakai /start).

## Menu Utama

Menu utama `/start` bersih dengan layout: baris pertama **Generate** | **Aktivasi Email Sendiri**, baris kedua **Bahasa** blok panjang, baris ketiga **Fitur** blok panjang, baris keempat **Channel Log** blok panjang bila `LOG_CHANNEL_URL` diisi di config. Banner gambar selalu ada di menu utama jalur mana pun yang membuka (/start, callback Menu Utama/Kembali, ganti bahasa, satpam lolos, maintenance selesai) dan di `/bantuan`. Teks random tanpa pending input (mis. cuma `p`), media random, dan command tidak dikenal diabaikan total: tidak membalas menu, tidak membuat akun, hemat CPU; hanya command dikenal, callback tombol, pending input, dan picker share yang direspon. Admin dapat tombol tambahan Menu Admin. Tombol Channel Log juga tampil di hasil generate berhasil. Menu utama gaya referensi: banner di atas rich message, badge FIKMOTION PREMIUM, sapaan, tabel Info / Data (Akun, Role, Paket / Limit, Total Fitur, Status, Tanggal), panduan singkat lipat (details), lalu tombol kategori biru besar dua kolom: Generate | Aktivasi Email Sendiri, Fitur | Mini Game Gratis, Bahasa | Panduan, baris bawah Channel Log hijau (atau Cek Status Premium), dan Menu Admin | Monitoring Lengkap khusus admin. Tombol Fitur membuka submenu kategori biru dua kolom: Cek Status Premium, Profil & Limit, Riwayat, Inbox, Status Server, Cek ID, Transfer Limit, Referral, Mini Game Gratis, Leaderboard, Klaim Bonus Harian, Kode Redeem, Panduan, FAQ, Naik Role, dan Web FIKMOTION. Transfer Limit hanya ada di menu Fitur atau perintah `/transfer`, tidak ada di kartu ID.

## Transfer Limit

Alur bertahap: Fitur > Transfer Limit (atau `/transfer`) -> kirim username/ID penerima saja -> kirim jumlah saja -> preview penerima + jumlah + saldo -> tekan **Submit** (atau Batal). Shortcut satu baris `123456789 5` / `@username 10` tetap diterima. **Owner/Admin unlimited bisa transfer berapa pun (mint, saldo tidak berkurang)**; Partner/Reseller/User transfer dari sisa limit hari ini. Penerima dinotifikasi dan transfer dicatat ke log channel Bahasa Indonesia.

## Satpam Join dan Referral

Satpam join: user wajib join channel/group yang ditentukan sebelum bisa memakai bot. Tampilan satpam memakai Rich Message berisi daftar channel/group, tombol join, dan tombol Sudah Join / Cek Lagi. Daftar default diisi di `FORCE_JOIN` pada `config.js` (array `{id,url,title}`), dan admin juga bisa tambah/hapus/list dari Menu Admin > Satpam Join (tersimpan di `data.json`; yang dari config tidak bisa dihapus dari menu admin). Bot harus jadi admin di channel/group itu supaya bisa mengecek member. Bila cek gagal karena bot bukan admin, item itu dilewati dengan catatan supaya user tidak terkunci selamanya. Admin bypass satpam. Keanggotaan dicek ulang real-time di setiap /start dan klik button (hasil lolos tidak di-cache), jadi user yang keluar channel/group langsung tertahan satpam lagi. User baru yang bergabung dan user yang lolos satpam hanya dinotifikasi rich message ke admin, tidak masuk log channel.

Referral: tiap user punya link `https://t.me/<bot>?start=ref_<id>` di menu Fitur > Referral (atau perintah `/referral`), lengkap dengan jumlah diundang, poin, link ketuk-salin, tombol salin, dan tombol bagikan. User baru yang pertama kali start lewat link itu memberi pengundang 1 poin, hanya sekali per user baru, tidak bisa referral diri sendiri, dan user lama tidak dihitung. Poin ditukar bonus limit hari ini: 1 limit = 5 poin, 3 limit = 10 poin, 5 limit = 12 poin, 10 limit = 15 poin. Bonus reset 00.00 WIB. Tukar poin dicatat ke log channel.

## Log Channel

Isi `LOG_CHANNEL_ID` di `config.js` panel dengan ID channel kamu (contoh `-1001234567890`) dan jadikan bot admin di channel itu. Isi juga `LOG_CHANNEL_URL` dengan link publik channel yang sama (contoh `https://t.me/fikmotionlog`) supaya tombol Channel Log tampil di menu utama dan hasil generate. Bot mengirim log rich message ke channel untuk generate **berhasil saja** (proses dan gagal tidak masuk log channel), aktivasi email sendiri terkirim/berhasil/gagal, kode redeem baru/ditukar, permintaan dan keputusan naik role, perubahan role, dan blokir/buka blokir. Pengguna baru dan pengguna yang lolos satpam join tidak masuk log channel, hanya dinotifikasi ke admin. Di log channel pengguna cukup ditampilkan namanya saja tanpa username, dan nama itu bisa diklik ke akun pengguna tersebut. Pesan log channel ada tombol **Generate Sekarang** yang mengarah ke bot ini, kecuali log Kode Redeem Baru yang tombolnya **Redeem Sekarang** deep link `https://t.me/<bot>?start=redeem_<KODE>` sehingga tap langsung membuka bot dan menukar kode itu (satpam join tetap berlaku; bila tertahan, kode otomatis ditukar setelah lolos satpam). Email di log disamarkan. Kosongkan `LOG_CHANNEL_ID` bila tidak mau memakai log channel; gagal kirim log tidak mengganggu pengguna.

## Fitur User

- Generate akun Premium: pilih provider (akunlama, generator, emailnator, inboxkitten, tmailcloud, emailqu, random), pilih jumlah 1-5, hasil berisi email dengan tombol Buka Inbox di Bot, Buka di Provider, Salin Email, dan Salin Link Inbox. Inbox dibaca langsung di Telegram (daftar pesan, Refresh Inbox, Baca Pesan, Salin Kode, Buka/Salin Link Aktivasi, tombol kembali), sama lengkapnya dari hasil generate maupun Riwayat Saya. Provider inbox: akunlama, generator, emailnator, inboxkitten, tmailcloud, emailqu; bila inbox belum terbaca dari bot, ada tombol Buka di Provider sebagai cadangan.
- Aktivasi Email Sendiri: kirim email, link aktivasi dikirim, kirim balik link-nya, Premium aktif.
- Cek status Premium dari riwayat akun pengguna di bot.
- Limit dan profil: User 10/hari, Reseller 500/hari, Partner 1.500/hari, Admin tanpa batas. Reset 00.00 WIB, jeda generate 30 detik (bisa diubah admin).
- Riwayat akun dan export .txt.
- Status server sederhana dengan up time terukur.
- Cara penggunaan dan tanya jawab.
- Minta naik role ke Reseller/Partner, admin menyetujui atau menolak lewat tombol.


## Fitur Admin (hanya ID admin)

- Monitoring lengkap: total pengguna, akun ter-generate, hari ini, tingkat keberhasilan, per provider, pengguna teratas, kegagalan terakhir, dan limit layanan.
- Kelola pengguna: daftar, cari, lihat detail, ubah role, bonus limit, reset limit, blokir/buka blokir, lihat riwayat, hapus.
- Permintaan naik role: setujui/tolak, pengguna diberi tahu otomatis.
- Log aktivitas dan export .csv, export daftar pengguna .csv.
- Provider on/off per provider.
- Pengaturan: maintenance on/off dan pesan, buka/tutup pendaftaran, jeda generate, pengumuman di menu user, reset limit semua user.
- Broadcast ke semua pengguna bot.
- Satpam Join: list/tambah/hapus channel/group wajib join (yang dari config tidak bisa dihapus di sini).
- Cek Update GitHub: lihat versi bot dan commit, cek apakah ada update (cek saja, tidak langsung memasang). Bila ada update, muncul tombol Update Sekarang; update baru dipasang setelah tombol itu diklik, dan setelah bot restart versi baru bot mengirim pesan sukses update ke admin yang mengklik. Bila update gagal, admin langsung diberi tahu.
- Notifikasi otomatis ke admin: pengguna baru, generate gagal, permintaan naik role.

## Cara Pasang di Panel

1. Upload `fikmotion-telegram-bot.zip` ke panel, lalu extract di File Manager. Pastikan `index.js` dan `package.json` ada di folder utama server.
2. Startup panel: Docker image Node.js 20, MAIN_FILE `index.js`. Panel menjalankan `npm start`, dan sejak v1.25.4 `scripts.start` = `node index.js` (panel tidak punya `start.js`; supervisor laptop dipindah ke `npm run supervisor`). Auto-update mengambil `package.json` juga, jadi script ini ikut terpasang saat update. Bot tetap jalan tanpa `npm install` dan tanpa `node_modules`: satu-satunya dependency (`telegram`/GramJS untuk deteksi Premium MTProto) bersifat opsional dan hanya di-load saat dibutuhkan. Auto-update memasangnya otomatis bila bisa.
3. Isi konfigurasi di `config.js` lewat File Manager panel: ganti `BOT_TOKEN`, `ADMIN_IDS`, dan `DSMOTION_API_KEY` dengan nilai kamu. Bot hanya membaca `config.js`.
4. Tekan Start. Console harus menampilkan `Bot jalan: @usernamebot`.

## Nilai yang Harus Diisi

- `BOT_TOKEN`: token bot dari @BotFather. Jangan kirim token ini lewat chat ke siapa pun. Isi langsung di panel.
- `ADMIN_IDS`: ID Telegram admin, angka saja. Contoh satu admin: `123456789`. Lebih dari satu: `123456789,987654321`. ID bisa dilihat dengan perintah `/id` di bot setelah jalan, atau lewat bot @userinfobot.
- `DSMOTION_API_KEY`: kunci layanan kamu. Isi langsung di `config.js` panel, jangan kirim lewat chat. Nama field ini hanya ada di config dan tidak ditampilkan di pesan bot.
- `DSMOTION_BASE_URL`: biarkan nilai bawaannya.
- `WEB_URL`: biarkan `https://fikmotion.my.id` (hanya untuk tombol Buka Web).
- `GITHUB_REPO`: repo auto-update format `owner/repo`, contoh `rofikk/fikmotion-telegram-bot`. Kosongkan kalau belum mau pakai auto-update.
- `GITHUB_BRANCH`: branch repo, bawaan `main`.
- `GITHUB_TOKEN`: kosong untuk repo publik. Untuk repo privat, isi token GitHub read-only (akses Contents saja) langsung di panel, jangan kirim lewat chat.
- `AUTO_UPDATE`: `true` untuk cek update tiap bot start, `false` untuk mematikan.
- `RESTART_MODE`: kosongkan untuk otomatis (panel exit lalu panel auto-restart; `npm run supervisor` di terminal memakai supervisor `start.js` yang spawn ulang di terminal sama setelah update; `index.js` langsung fallback jendela terminal baru/manual). Isi `"exit"` bila panel tidak terdeteksi otomatis, `"supervisor"` untuk paksa exit kode restart, atau `"terminal"` untuk fallback. Config lama tanpa baris ini tetap jalan dengan deteksi otomatis.
- `LOG_CHANNEL_ID`: ID channel log, contoh `-1001234567890`. Bot harus jadi admin channel. Kosong = log channel mati.
- `LOG_CHANNEL_URL`: link publik channel log, contoh `https://t.me/fikmotionlog`. Bila diisi, tombol Channel Log tampil di menu utama dan hasil generate berhasil. Kosong = tombol tidak tampil.
- `BOT_USERNAME`: opsional, username bot tanpa `@`. Kosongkan saja, bot mengambilnya otomatis untuk tombol Generate Sekarang di log channel dan link referral.
- `MINIAPP_URL`: opsional, URL publik HTTPS panel bot untuk Mini App Admin (v1.36), contoh `https://panel.example.com`. Bila terisi, tombol Menu Admin (hanya tampil untuk admin) membuka Mini App; user biasa tidak melihat tombolnya dan server menolak non-admin walau URL bocor (validasi initData Telegram + ADMIN_IDS). Kosong = Menu Admin tetap menu lama di bot.
- `MINIAPP_PORT`: port HTTP internal panel untuk server Mini App, contoh `3000`. Panel harus mempublikasikan port ini sebagai HTTPS publik yang sama dengan `MINIAPP_URL` (domain panel / reverse proxy / tunnel). Tanpa domain HTTPS publik, Mini App tidak bisa dibuka Telegram; menu admin lama tetap jalan.
- `FORCE_JOIN`: daftar satpam join default, array `{id,url,title}`. Contoh: `[{ id: "-1001234567890", url: "https://t.me/namachannel", title: "Nama Channel" }]`. Bot harus jadi admin di channel/group itu. Kosong = tidak ada satpam dari config (admin tetap bisa menambah dari Menu Admin > Satpam Join).

## Auto-Update dari GitHub

Jadi setelah ini kamu cukup restart panel, bot update sendiri:

1. Buat repo GitHub (publik atau privat), upload `index.js` dan `test.js` terbaru ke root repo. Jangan upload `config.js` dan `data.json` ke repo, itu rahasia dan data kamu.
2. Isi `GITHUB_REPO` di `config.js` panel dengan format `owner/repo`. Repo privat: isi juga `GITHUB_TOKEN` read-only di panel.
3. Restart/Start bot di panel. Saat start bot mengecek commit terbaru di branch, membandingkan isi `index.js` + `test.js` + `package.json` dengan file lokal.
4. Kalau beda, file baru divalidasi dulu (penanda bot + syntax), file lama di-backup jadi `index.js.bak` dan `test.js.bak`, file baru dipasang, versi/commit dicatat di `.bot-version.json`, lalu bot restart bersih satu instance (lihat bagian Restart Bersih di bawah). Marker anti-loop membuat start berikutnya tidak update berulang.
5. `config.js` dan `data.json` tidak pernah ditimpa auto-update. `package.json` ikut diperbarui; bila `dependencies` berubah atau paketnya belum ada di `node_modules`, bot menjalankan `npm install --omit=dev` (timeout 180 detik) sebelum restart. Install gagal tidak membatalkan update/restart: bot tetap jalan tanpa dependency opsional itu dan pesan sukses update ke admin menyebut install gagal.
6. Kalau GitHub offline, repo belum diisi, atau file di repo rusak, bot tetap jalan memakai versi lama dan alasannya tertulis di console panel. File rusak tidak dipasang.
7. Admin juga bisa cek manual dari Menu Admin, tombol Cek Update GitHub. Cek itu hanya melihat apakah ada update, tidak langsung memasang. Bila ada update, klik tombol Update Sekarang untuk memasangnya; bot restart sekali dan setelah versi baru jalan bot mengirim pesan sukses update ke admin yang mengklik. Bila update gagal, admin langsung menerima pesan gagal dan bot tetap jalan versi lama.

Catatan: auto-update mengambil `index.js`, `test.js`, dan `package.json` dari root repo. `start.js` tetap dipasang manual sekali dari ZIP lengkap untuk pemakaian terminal.

## Catatan

- Data pengguna, riwayat, log, dan pengaturan tersimpan di `data.json` di folder bot. File ini dibuat otomatis. Jangan hapus kalau tidak mau data hilang; backup berkala lewat File Manager.
- `config.js` berisi rahasia setelah diisi. Jangan bagikan file itu dan jangan upload ke tempat publik.
- Bot berjalan dengan long polling, tidak butuh domain atau port terbuka.
- Test lokal: `node test.js` (mock layanan, parser inbox tiap provider, navigasi inbox satu pesan, tombol berwarna, Rich Message, status server, fallback, dan mock /start bubble Menu Ready, jeda, hapus, rich dashboard, klik semua tombol utama dari pesan foto lama, dan fallback, mock auto-update GitHub update/no-update/gagal/rollback/no-loop, tanpa token atau kunci asli).


Animasi /start: bubble "Menu Almost Ready..." diedit jadi "Menu Ready" lalu mengembang jadi rich dashboard dalam satu pesan. Isi `LOADING_EMOJI_ID` di config.js bila punya ID custom emoji loading; kosongkan bila tidak.

## Concurrency

Generate berjalan paralel antar pengguna (maksimal 8 proses upstream bersamaan); pengguna yang sama tidak bisa dobel generate. Menu dan tombol pengguna lain tetap respon saat ada yang generate.


## Kode Redeem, Klaim Harian, Leaderboard (v1.14.0)

- Kode redeem: admin buat/list/hapus dari Menu Admin > Kode Redeem dengan format `KODE | poin atau limit | jumlah | kuota pakai | hari berlaku (opsional)`. User tukar di Fitur > Kode Redeem, sekali per user per kode, kuota dan kedaluwarsa divalidasi, hasil rich message, tercatat log channel dan notifikasi admin.
- Broadcast kode redeem (v1.16.0): kode yang berhasil dibuat admin otomatis di-broadcast rich message ke semua user terdaftar yang tidak diblokir, berisi kode tap-copy, hadiah poin/limit, kuota pakai, dan kedaluwarsa, plus button hijau **Redeem Sekarang** yang langsung menukar kode itu untuk user tersebut dalam satu tap (validasi sekali per user/kuota/kedaluwarsa tetap berlaku) dan button Salin Kode. Broadcast jalan di latar per batch, admin langsung dapat konfirmasi rich lalu ringkasan terkirim/gagal setelah broadcast selesai.
- Deep link redeem di log channel (v1.17.0): log Kode Redeem Baru memakai button hijau **Redeem Sekarang** dengan URL `https://t.me/<bot>?start=redeem_<KODE>`; tap langsung membuka bot dan menukar kode itu. Log Kode Redeem Ditukar tetap button Generate Sekarang. Log pengguna baru/bergabung dihapus dari log channel, notifikasi admin tetap ada.
- Klaim bonus harian: Fitur > Klaim Bonus Harian (atau `/klaim`), sekali sehari WIB, bonus 2 limit hari itu, streak berturut-turut, hari ke-7 bonus 5 limit, bolong sehari streak reset.
- Leaderboard: Fitur > Leaderboard (atau `/leaderboard`), kategori terpisah Referral, Generate, Aktivasi Email Sendiri, Poin dengan tombol kategori, tabel rich peringkat, nama bisa diklik tanpa username, peringkat sendiri ditandai, pagination tombol Back dan Next plus indikator halaman.

## Pengaturan API & Token (v1.18.0, khusus admin)

Menu Admin > **Pengaturan API & Token** (user biasa tidak melihat dan tidak bisa membuka menu ini):

- **Ganti Token GitHub** dari bot: tersimpan di `data.json`, mengalahkan `GITHUB_TOKEN` di `config.js`, dipakai Cek Update dan auto-update. Yang tampil hanya hint 4 karakter terakhir. **Hapus Token GitHub** mengembalikan ke config.
- **Ganti Kunci Layanan** dari bot: sama, tersimpan di `data.json`, hint saja, dipakai generate/aktivasi email sendiri/status mode Langsung. Hapus = kembali ke `DSMOTION_API_KEY` config.
- **Mode layanan** tombol tap: **Langsung** (layanan sekarang) atau **FIKMOTION API** (web FIKMOTION sendiri). Mode FIKMOTION API memakai endpoint `POST /api/v1/generate`, `POST /api/v1/activate/send`, `POST /api/v1/activate/verify`, `GET /api/v1/limit`, dan cek premium `POST /api/public/check-email`, header `x-apikey` berisi kunci FIKMOTION API yang diisi admin dari bot (hint saja) atau `FIKMOTION_API_KEY` di config. Alamat dasar bawaan `https://fikmotion.my.id`, bisa diganti/reset dari bot atau `FIKMOTION_BASE_URL` di config.
- **Tes Koneksi**: cek limit mode aktif tanpa generate, hasil rich berisi mode, status, up time, limit, dan hint kunci aktif.
- Inbox tetap dibaca langsung dari provider email di bot pada kedua mode, karena web FIKMOTION tidak punya endpoint inbox berbasis kunci (endpoint inbox web khusus sesi login).
- Keamanan: token/kunci tidak pernah tampil penuh, tidak masuk log channel/console/broadcast. Pesan admin berisi token/kunci langsung dihapus bot setelah diterima.


## Restart Terminal Supervisor + Single-Instance (v1.20.0)

Auto-update dan tombol Update Sekarang tidak lagi spawn detached dari terminal. Cara lama di Windows membuat prompt PowerShell langsung kembali sementara bot jalan detached dan log proses baru tidak mengalir di terminal yang sama.

- **Terminal/laptop (Windows PowerShell/CMD):** jalankan `npm run supervisor`. Itu menjalankan supervisor ringan `start.js`, yang spawn `index.js` sebagai child `stdio inherit` di terminal yang sama dan menunggu. Semua log bot mengalir di terminal itu dan prompt tidak kembali selama bot jalan. Setelah update terpasang, `index.js` menghentikan polling bersih (`getUpdates` long-polling di-abort), menunggu handler selesai (maksimal 30 detik), menyimpan data, melepas lock, lalu exit kode khusus `75`. Supervisor langsung spawn ulang `index.js` di terminal yang sama, jadi log versi baru lanjut di PowerShell/CMD yang sama tanpa menjalankan ulang manual lagi.
- **Ctrl+C:** supervisor meneruskan sinyal ke bot, bot berhenti bersih, supervisor ikut berhenti dan tidak restart. Exit normal berhenti. Crash lain berhenti dengan pesan jelas, supervisor tidak restart loop diam-diam.
- **`index.js` langsung tanpa supervisor:** di Windows fallback membuka jendela terminal baru `FIKMOTION Bot` lewat `cmd start`; di platform lain bot berhenti dengan pesan jalankan `npm run supervisor` manual sekali. Untuk pemakaian terminal sehari-hari pakai `npm run supervisor`; `npm start` sekarang menjalankan `index.js` langsung (untuk panel).
- **Panel Pterodactyl:** MAIN_FILE tetap `index.js` dan `npm start` menjalankan `node index.js` (v1.25.4; sebelumnya `node start.js` bikin panel crash `Cannot find module '/home/container/start.js'` karena `start.js` tidak ada di panel). Supervisor tidak dipakai di panel. Bot mendeteksi runtime panel, berhenti polling bersih lalu exit `0` sekali, panel auto-restart proses utamanya.
- **Lock anti-dobel:** file `.bot-instance.lock` berisi PID instance aktif di folder bot. Menjalankan bot kedua di folder yang sama akan berhenti dengan pesan jelas (menyebut PID aktif), bukan rebutan polling Conflict. Lock sisa dari proses yang sudah mati otomatis diganti. Jangan hapus lock saat bot masih jalan.
- **Manual sekali untuk install lama:** auto-update GitHub mengambil `index.js` + `test.js` + `package.json`; `start.js` (supervisor laptop, `npm run supervisor`) tetap dipasang manual sekali dari ZIP lengkap (jangan timpa `config.js`/`data.json` yang sudah terisi).
- Log console tahap update/restart berwarna: proses cyan, sukses hijau, peringatan kuning, gagal merah.
- Catatan: lock hanya menjaga folder yang sama. Token yang sama tetap tidak boleh polling bersamaan dari dua tempat berbeda (misalnya panel dan laptop); matikan salah satu. Bila Conflict dari tempat lain terjadi, bot memberi peringatan console dan backoff 10 detik.
- Config dan token tetap hanya dari `config.js`; env yang dipakai hanya penanda internal supervisor/restart dan deteksi runtime panel.

## Auto Backup (v1.21.0, khusus admin)

Menu Admin > **Backup** (user biasa tidak melihat dan tidak bisa membuka menu ini):

- **Auto backup tiap 1 jam** (bawaan aktif): bot membuat zip semua file penting di folder bot — `index.js`, `test.js`, `start.js`, `package.json`, `config.js`, `data.json`, `README.md`, dan file lain di folder bot — kecuali `node_modules`, folder `backups` itu sendiri, file `.bak`, lock single-instance, dan file sementara. Nama zip memakai timestamp WIB, misalnya `fikmotion-backup-20261224-113700-WIB.zip`.
- Zip disimpan di folder `backups/` dengan retensi **24 backup terakhir** (yang lebih lama dihapus otomatis), lalu dikirim sebagai file ke **admin ID config saja** dengan caption ringkas (waktu, ukuran, daftar nama file, versi bot). Bila kirim gagal, zip tetap tersimpan lokal dan kegagalannya dicatat di console berwarna + status menu Backup.
- **Backup Sekarang**: buat zip saat itu juga dan langsung kirim ke chat admin. **Backup Terakhir**: kirim ulang file backup terakhir. Daftar backup tersimpan tampil dengan button **Kirim** per file dan pagination Back/Next, jadi admin bisa get backup kapan pun.
- **Toggle auto backup** on/off tap dari menu Backup; status aktif, terakhir, berikutnya, dan jumlah tersimpan tampil rich di menu yang sama.
- Keamanan: isi zip termasuk `config.js` dan `data.json` yang berisi rahasia, jadi backup **tidak pernah** dikirim ke log channel, user, atau broadcast. Caption tidak menampilkan isi rahasia. Simpan file backup baik-baik dan jangan diteruskan ke user.


## Maintenance Terjadwal, Transfer Limit, Kartu ID (v1.23.0)

- **Maintenance terjadwal (admin):** Menu Admin > Pengaturan > Jadwalkan Maintenance. Format yang diterima, semua WIB: durasi dari sekarang `2 jam | Perbaikan server` atau `120 menit | Perbaikan server`; jam hari ini/besok `01:00-03:00 | Perbaikan server`; tanggal lengkap `2026-12-26 01:00 - 2026-12-26 03:00 | Perbaikan server`. Jadwal tersimpan di `data.json`, maintenance nyala/mati otomatis mengikuti jadwal, bisa dibatalkan dari Pengaturan, dan admin dapat notifikasi saat mulai/selesai. Maintenance manual tetap ada. Saat aktif user biasa **terblokir total** (v1.28.0): /start, command, callback, teks, dan media apa pun hanya menampilkan layar maintenance rich (pesan custom, waktu selesai bila terjadwal, tombol Coba Lagi + pilihan bahasa ID/EN/ZH/AR). Akun user baru tidak dibuat dan referral/redeem deep-link ditahan sampai maintenance mati lalu user menekan Coba Lagi. Admin tetap bypass penuh (v1.28.1: ADMIN_IDS tahan format string/array/angka, layar maintenance pesan hanya sekali sebagai paragraf, tabel hanya waktu selesai terjadwal; semua rich message + fallback tanpa elemen quote/blockquote, termasuk dashboard /start).
- **Transfer limit antar user:** menu Fitur > Transfer Limit atau `/transfer` (bisa langsung `/transfer 123456789 5`). Bebas tanpa batas jumlah, frekuensi, biaya, dan jeda, dengan layar konfirmasi sebelum kirim. Penerima dicari dari ID Telegram atau username user yang sudah pernah membuka bot; transfer ke diri sendiri dan penerima belum terdaftar ditolak jelas. Yang ditransfer adalah saldo limit hari ini milik pengirim (sisa limit hari ini berkurang, bonus limit hari ini penerima bertambah, reset 00.00 WIB), jadi tidak ada limit tercipta dari nol. Role tanpa batas hanya bisa mentransfer bonus hari ini yang benar-benar dimiliki, kuota tanpa batasnya tidak bisa dicetak jadi saldo. Penerima dapat notifikasi, riwayat transfer tersimpan di `data.json` dan log aktivitas.
- **Kartu ID banner generate:** menu Fitur > Cek ID > Cek ID Saya, atau Cek ID User Lain dengan `@username`/`t.me/username`/ID Telegram (juga `/id @username`), menggenerate gambar kartu PNG 1280x720 sendiri di bot (pure JS tanpa dependency baru), layout kartu gelap dengan foto profil lingkaran ber-ring warna profil di kiri dan baris Nama Lengkap, User ID, Username, Data Center, Warna Profil (dengan titik warna dan ring pilihan), Premium Account, Status Akun, dan Estimasi Buat ter-render sebagai teks di dalam gambar itu sendiri (bukan cuma caption). DC didecode dari `file_id` foto profil (blob TL Telegram: base64url + RLE, int32 tipe lalu int32 DC) dari `getUserProfilePhotos` dan/atau foto `getChat`; hanya bila tidak ada foto/file_id DC ditampilkan tidak terdeteksi. Warna profil diambil dari `profile_accent_color_id`/`accent_color_id` hasil `getChat` (0 merah, 1 oranye, 2 ungu, 3 hijau, 4 cyan, 5 biru, 6 pink), fallback warna default Telegram dari ID mod 7. Estimasi Buat adalah interpolasi anchor ID-ke-tanggal sampai 2026 (contoh ID 8647070655 terestimasi 24 Agustus 2025), bukan tanggal daftar resmi Telegram. Status Akun menampilkan Scam/Fake/Restricted hanya bila field itu ada di respons Telegram, selain itu User Normal. Tanpa foto profil banner tetap digenerate dengan inisial nama. Caption pendek tetap berisi ID ketuk-salin, DC, dan estimasi, plus tombol Salin ID/Username, Cek ID Saya, Cek ID User Lain, dan Pilih User / Bot / Group / Channel; tombol Transfer Limit tidak ada di kartu ID karena fitur itu hanya di menu Fitur. Format tidak valid serta username channel/grup ditolak dengan pesan jelas. Username bot sendiri ter-resolve dari identitas `getMe` yang di-cache (status Bot), dan username user yang sudah terdaftar/pernah terlihat bot ter-resolve dari cache `knownUsers` di `data.json` (diisi otomatis dari pengirim pesan/callback, forward, kontak, dan member yang terlihat) sebelum mencoba `getChat(@username)`. Batasan Telegram: jalur bot biasa tidak bisa resolve username user pribadi yang belum pernah interaksi dengan bot dari username saja, jadi bot tidak lagi mengklaim username tidak ditemukan; pesannya menjelaskan username mungkin tetap ada dan memberi solusi forward pesan target ke bot, share kontak target, kirim ID numerik, atau target pernah start bot dulu. Di prompt Cek ID User Lain, forward pesan target (`forward_origin` user/`forward_from`) dan share kontak berisi `user_id` langsung menghasilkan kartu target; forward dengan privasi tersembunyi dan kontak tanpa ID Telegram dijelaskan. Jalur MTProto opsional tersedia tanpa dependency wajib: isi sendiri `TELEGRAM_API_ID` + `TELEGRAM_API_HASH` di `config.js` panel (jangan lewat chat; `TELEGRAM_SESSION` biasanya kosong karena login memakai `BOT_TOKEN`) dan install paket `telegram` di panel, maka username asing dicoba di-resolve lewat `contacts.ResolveUsername`. Bila config kosong atau paket belum terpasang, bot tetap jalan normal memakai cache/forward/kontak. Premium user lain ditampilkan Ya/Tidak bila diketahui dari data bot/respons Telegram, selain itu Tidak diketahui. Bila foto profil gagal diunduh/di-decode (misalnya JPEG progresif), bot fallback ke foto profil + caption data yang sama.

- **Picker kontak/chat bawaan Telegram (v1.23.0):** Fitur > Cek ID > **Pilih User / Bot / Group / Channel** mengirim reply keyboard di bawah chat berisi **Pilih User**, **Pilih Bot**, **Pilih Group**, **Pilih Channel**, dan **Batal**, memakai `KeyboardButtonRequestUsers` (`user_is_bot` false/true, satu pilihan, minta nama/username/foto) dan `KeyboardButtonRequestChat` (`chat_is_channel` false/true, minta judul/username/foto). Menekan tombol membuka picker native Telegram ("Pilih Pengguna"/daftar chat); hasil pilihan datang sebagai `users_shared`/`chat_shared`, reply keyboard ditutup otomatis, lalu kartu banner digenerate. User/bot memakai kartu Telegram Card ID yang sama (DC dari `file_id` foto pilihan/profil, warna profil, Premium, status, estimasi) dan masuk cache `knownUsers`. Group/channel memakai kartu Telegram Group/Channel ID berisi nama group/channel, chat ID bentuk Bot API (`-100...`), username, data center dari `file_id` foto chat, warna profil, tipe Group/Supergroup/Channel, jumlah member dari `getChatMembersCount` bila tersedia, dan estimasi buat dari raw ID, plus tombol Salin ID/Username, Pilih Chat, Cek ID Saya, Kembali, dan Fitur. Tombol **Batal** menutup reply keyboard dan kembali ke menu Cek ID. Jalur ketik `@username`/ID, forward pesan, dan share kontak tetap tersedia.

## Full Rich Message (v1.24.0)

Semua layar user dan admin sekarang Rich Message penuh (`sendRichMessage` / `editMessageText` dengan `rich_message`): dashboard, menu Fitur, generate/aktivasi email sendiri proses-hasil-gagal, inbox daftar/detail, profil & limit, riwayat, status server, panduan/FAQ, naik role, referral, redeem, klaim harian, leaderboard, transfer limit, cek ID, satpam join, broadcast/pengumuman, monitoring, kelola pengguna, permintaan role, provider on/off, pengaturan bot/API & token, maintenance terjadwal, backup, update bot, prompt input, dan pesan error. Data terstruktur tampil sebagai tabel (label-nilai atau kolom), pesan penting sebagai quote, daftar sebagai list, dan footer waktu WIB. Jalur kirim/edit biasa pun rich-first: teks lama dikonversi otomatis menjadi judul + quote/tabel/list + footer, dengan input pengguna di-escape dan tabel panjang dibatasi aman.

Pengecualian non-rich hanya yang diwajibkan Telegram: prompt reply keyboard picker kontak/chat dan pesan penutup keyboard-nya, caption foto kartu ID, caption file export/backup, tombol copy-text, toast jawaban callback, dan log console. Bila Rich Message ditolak Telegram, bot otomatis fallback ke HTML lama pada pesan yang sama supaya tombol tetap respon.
## Kartu ID: Nama Fancy + Deteksi Premium (v1.24.1)

- **Kartu ID Rich Message:** banner PNG kartu user/bot/group/channel sekarang dikirim sebagai Rich Message beneran (`sendRichMessage` multipart): blok foto `<img src="tg://photo?id=card">` diikat ke `InputMediaPhoto` `attach://card`, diikuti judul, quote, tabel data lengkap, dan footer WIB, dengan tombol Salin ID/Username tetap bekerja. Caption foto plain hanya fallback bila Telegram menolak rich media.

- **Nama di banner tidak lagi jadi deretan `?`:** font bitmap banner hanya ASCII, jadi nama dibersihkan khusus untuk gambar: huruf matematis/fullwidth diubah jadi ASCII (NFKD), small-caps dipetakan, emoji/simbol/custom-emoji dibuang, dan glyph `|[]{}*~^$;<>\` ditambah. Contoh `|Dayydream✳` tampil `|Dayydream`. Nama yang isinya emoji saja atau huruf CJK saja (font tidak punya glyph CJK) fallback ke `@username` di banner. Nama asli tetap utuh di caption dan rich text.
- **Deteksi Premium user lain diperkuat:** picker `users_shared` dan `getChat` user pribadi sering tidak membawa `is_premium`, jadi bot memakai rantai sinyal: field Premium eksplisit dari update user/data terdaftar/MTProto opsional/`getChatMember` di chat yang bot kenal (satpam join + channel log), lalu indikator fitur Premium dari `getChat` (emoji status custom, background custom emoji, `profile_accent_color_id` terisi, username aktif lebih dari satu). Indikator hanya dipakai untuk menyatakan **Ya** dan menang atas data lama "Tidak". Batasan Telegram: bila tidak ada sinyal apa pun yang diberikan Telegram, hasilnya tetap **Tidak diketahui** — bot tidak mengklaim "Tidak" untuk akun yang sebenarnya mungkin Premium.


## Fix Premium False Negative (v1.24.2)

Picker `users_shared` tidak membawa `is_premium`; dulu ketiadaan field itu berubah menjadi `isPremium:false` default lalu ditampilkan **Tidak**, padahal akun target bisa Premium (kasus CEO Fengsu Group dengan emoji status Premium). Sekarang `isPremium:false` default dari picker/cache tidak dihitung sebagai bukti. **Tidak** hanya tampil dari false eksplisit update user sendiri, record db, `getChatMember`, atau MTProto. Indikator Premium dari `getChat(targetId)` yang selalu diambil dan digabung untuk user pilihan — emoji status custom, background/profile custom emoji, `profile_accent_color_id`, username aktif lebih dari satu, field verified/emoji status varian nama lain — menyatakan **Ya** dan menang atas false lama/default. `accent_color_id` biasa bukan indikator Premium. Tanpa sinyal apa pun hasilnya **Tidak diketahui**, bukan Tidak.

## Deteksi Premium MTProto Bot-Session (v1.25.0)

Bot API tidak memberi flag Premium untuk user pilihan picker yang belum pernah interaksi dengan bot (kasus CEO Fengsu Group @FengsuGroup tampil "Tidak diketahui" padahal Premium). Jalur MTProto sekarang memakai **session bot** (GramJS `telegram`, `TelegramClient` + `StringSession` + login `botAuthToken` dari `BOT_TOKEN`), **bukan userbot/akun pribadi**. Untuk user ber-username (picker/shared/ketik), bot memanggil `contacts.ResolveUsername` dan membaca flag `premium` asli (flag absen = Tidak eksplisit), plus emoji status, verified (bukan indikator Premium), scam/fake/restricted, dan warna profil. Hasil true/false di-cache di `knownUsers` (`data.json`) dengan `premiumCheckedAt`, jadi picker by ID berikutnya tetap bisa memakai hasil itu (segar 24 jam). User tanpa username dan tanpa cache tetap "Tidak diketahui". Satu client MTProto dipakai ulang (lazy), timeout 15 detik, disconnect saat shutdown, dan `api_hash`/session/token tidak pernah masuk log.

### Langkah panel (sekali saja)

Sejak v1.25.2 auto-update juga mengambil `package.json` dan menjalankan `npm install` otomatis sebelum restart, jadi langkah manual di bawah hanya cadangan bila install otomatis gagal:

1. Di `config.js` panel isi `TELEGRAM_API_ID` (angka) dan `TELEGRAM_API_HASH` dari https://my.telegram.org > API development tools. Jangan kirim lewat chat. `TELEGRAM_SESSION` biarkan kosong.
2. Di console/terminal panel jalankan persis: `npm install telegram@^2.26.22`
   (atau upload `package.json` terbaru dari zip lengkap lalu jalankan `npm install`).
3. Restart bot sekali dari panel (instance laptop harus mati). Update `index.js`/`test.js` bisa lewat Menu Admin > Cek Update GitHub > Update Sekarang.
4. Tes: Fitur > Cek ID > Pilih User / Bot / Group / Channel > Pilih User > pilih CEO Fengsu Group. Premium Account harus tampil **Ya**.

## Restart Bot dari Menu Admin (v1.25.1)

Menu Admin punya tombol merah **Restart Bot** untuk restart tanpa membuka panel (mis. panel muter terus). Klik tombol itu membuka layar konfirmasi rich message **Ya, Restart / Batal**; batal kembali ke Menu Admin tanpa restart. Konfirmasi menampilkan pesan **Bot Restart**, lalu bot restart bersih satu instance memakai mesin restart yang sama dengan update: polling berhenti, handler yang sedang jalan ditunggu selesai, lock single-instance dilepas, lalu respawn/exit mengikuti `RESTART_MODE` (panel auto-restart saat proses exit, supervisor laptop spawn ulang di terminal yang sama). Fitur ini khusus admin; user biasa tidak melihat tombolnya dan callback-nya ditolak diam-diam. Cek Update GitHub > Update Sekarang tetap otomatis restart setelah update terpasang.

## Dependency Opsional Tidak Boleh Mematikan Bot (v1.25.2)

Insiden panel lama (package.json versi lama, tanpa `node_modules`, console panel tidak bisa dipakai) membuat bot tidak bangun setelah update v1.25.0. Sekarang paket `telegram` (GramJS) murni opsional: hanya di-`require` lazy di dalam resolver MTProto dan dibungkus try/catch. Startup, polling, semua menu, dan Cek ID jalur bot biasa wajib tetap jalan walau paket itu tidak ada; Premium user lain tampil **Tidak diketahui** dan admin melihat catatan cara memasang paketnya di kartu ID. Auto-update ikut mengambil `package.json` dari GitHub dan, bila `dependencies` berubah atau paket belum ada di `node_modules`, menjalankan `npm install --omit=dev` dengan timeout 180 detik sebelum restart; install gagal tetap restart dan dilaporkan di pesan sukses update ke admin. `config.js` dan `data.json` tidak pernah ditimpa. Saat start, console menampilkan self-check: versi bot, paket telegram terpasang/tidak ada, konfigurasi MTProto terisi/belum, dan status deteksi Premium (tanpa nilai secret apa pun). Bila panel sedang offline, tekan Start sekali saat panel pulih; bot versi ini akan bangun walau `node_modules` kosong.

## Paket Premium Auto-Install Tanpa Console Panel (v1.25.3)

Console panel bisa rusak (websocket gagal/muter terus) sehingga `npm install` manual tidak bisa dijalankan dan paket `telegram` tidak pernah terpasang walau bot sudah update. Sekarang bot memasang paketnya sendiri:

- **Saat start:** bila `TELEGRAM_API_ID` + `TELEGRAM_API_HASH` terisi di `config.js` tapi paket `telegram` belum ada, bot menjalankan `npm install telegram@^2.26.22 --omit=dev --no-audit --no-fund` otomatis (timeout 180 detik), lalu restart sendiri sekali supaya paket ter-load. Selama install bot belum polling (bisa sampai sekitar 3 menit).
- **Anti-loop:** marker `.premium-package-install.json` (cooldown 1 jam antar percobaan otomatis) + lock `.premium-package-install.lock`. Install gagal = bot tetap jalan normal, Premium user lain tampil **Tidak diketahui** + catatan admin, dan percobaan otomatis berikutnya baru setelah cooldown.
- **Menu Admin > Pasang Paket Premium:** tombol hijau hanya tampil bila paket belum terpasang. Konfirmasi **Ya, Pasang Sekarang / Batal**; konfirmasi memasang paket (bypass cooldown) lalu restart sekali. Paket sudah terpasang = tombol hilang.
- **Cek Update paksa dependency:** bila `node_modules/telegram` hilang, Cek Update GitHub tetap menawarkan **Update Sekarang** walau file sudah versi terbaru; klik itu memasang dependency lalu restart.

Urutan live setelah update ke v1.25.3 lewat bot: bot restart versi baru -> start mendeteksi paket hilang -> install otomatis -> restart sekali lagi -> polling normal dengan MTProto siap -> tes picker CEO Fengsu Group, Premium Account harus **Ya**. Bila install otomatis gagal (network panel), bot tetap hidup; tekan Menu Admin > Pasang Paket Premium untuk coba lagi tanpa console.

## Estimasi tanggal buat akun (v1.26.0)

Telegram tidak mempublikasikan tanggal daftar akun, jadi tanggal persis 100% tidak mungkin dari ID. Estimasi memakai dataset publik 59 titik referensi ID ke tanggal: tdage (43 titik, Nov 2013-Okt 2021) dan CreationDate (16 median kuartalan, Des 2021-Nov 2025), keduanya lisensi MIT, lewat tabel CSV agedsocials.com (atribusi: agedsocials.com, tdage, CreationDate). Metode dipilih lewat validasi leave-one-out: interpolasi log-ID MAE 0,80 bulan, median error 0,40 bulan (linear 1,07 bulan; polinomial 3,4+ bulan). Kartu ID menampilkan bulan-tahun estimasi, rentang kemungkinan antar titik referensi terdekat, dan keyakinan. ID di atas titik terakhir (Nov 2025) adalah ekstrapolasi berkeyakinan rendah. Contoh: ID 7996522732 estimasi Mei 2025, rentang Maret-Agustus 2025.
