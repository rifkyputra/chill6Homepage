# Engine: driver

Cerita yang terjadi di dalam aplikasi driver fiktif: order masuk dengan batas waktu, peta rute, chat penumpang, grup driver, WhatsApp pribadi, struk perjalanan, dan pendapatan menuju target. Dipakai oleh `src/stories/content/narik-malam`.

## Integrasi native

`src/main.js` mengekspor `mount(root, story)` sinkron. `root` adalah ShadowRoot yang sudah terhubung ke halaman; URL gambar dalam `story` sudah disesuaikan oleh pemanggil. Fungsi mengembalikan cleanup idempoten untuk dipanggil saat meninggalkan rute `/cerita/<slug>`.

View dan CSS dipasang di dalam root. Mood dan ukuran teks hanya menyentuh host; tinggi mengikuti `--story-height` (bawaan `100svh`). Keyboard hanya ditangani di root, dan scroll feed/grup tidak memindahkan halaman induk. Semua timer dan RAF memakai `shared/lifecycle.js`; cleanup juga menutup audio serta melepas listener-nya. Cache peta memakai WeakMap per elemen agar navigasi ulang tidak memakai SVG yang sudah terlepas.

Tidak ada iframe, pemasangan PWA, service worker, atau perubahan judul/tema dokumen dari engine. Tombol pulang menuju `/cerita`. ID, versi, log pilihan, serta kunci `<id>.save`, `<id>.settings`, dan `<id>.endings` tetap sama.

## Cara main

- **Order masuk** muncul dengan batas waktu (`ui.offerSeconds`, bawaan 15 detik). Kalau tidak diterima, order dialihkan dan cabang ceritanya hilang. Batas waktu bisa dimatikan pemain di pengaturan.
- **Ketuk** untuk lanjut, **tahan** untuk mempercepat. Pilihan muncul di bawah.
- **Grup** (ikon chat, atau panel kanan di tablet) berisi pesan `group`.
- **Akhir** ditentukan oleh flag dan uang (`minCash` / `maxCash`).

## Format story.json

Selain field umum (`id`, `engine`, `version`, `meta`; lihat README di akar repo):

| Field | Arti |
| --- | --- |
| `target` | Angka target pendapatan (mis. setoran), ditampilkan di HUD dan layar akhir |
| `group` | `{name, members}` grup driver |
| `driver` | `{name, car}` identitas pemain (opsional, untuk teks) |
| `start` | Id node pertama |
| `ui.appName` | Nama aplikasi fiktif (dipakai di peringatan `alert`) |
| `ui.startTime` | Jam awal di HUD |
| `ui.offerSeconds` | Batas waktu order |
| `ui.start` | Layar awal: `kicker`, `titleLines` (baris judul), `lede` (`{target}` diganti angka target), `how` (`[[tebal, sisa], …]`), `tip`, `button` |
| `ui.labels` | Label HUD dan statistik: `earnings`, `target`, `passengers`, `rating` |
| `ui.end` | Layar akhir (lihat Akhir cerita) |
| `meta.card.art` | Kartu beranda: `{fare, route, note}` order contoh |

### Node

| Field | Arti |
| --- | --- |
| `time`, `mood`, `status` | Jam di HUD, suasana (`night` / `warm` / `danger` / `dawn`), teks status. Status yang diawali "Menunggu" menutup perjalanan sebelumnya |
| `route` | `{from, to, pax?}`: menggambar peta dan memulai perjalanan |
| `msgs` | Pesan berurutan (lihat bawah) |
| tepat satu dari: | |
| `offer` | Order masuk: `name`, `rating`, `fare`, `km`, `from`, `to`, `note`, `accept`, `skip` (id node) |
| `choices` | `[{label, to, set?, cash?, if?, ifnot?}]`. Label diawali “ ditampilkan sebagai ucapanmu |
| `next` | Id node, atau cabang `[{if, ifnot, minCash, maxCash, to}]` (cabang terakhir tanpa syarat) |
| `end` | Akhir: `{id, title, text, tone?, img?, imgAlt?, kicker?}` (lihat Akhir cerita) |

### Pesan (`f`)

| `f` | Isi |
| --- | --- |
| `narr` | Narasi (`t`) |
| `say` / `me` | Ucapan penumpang (`who`, `t`) / ucapanmu (`t`) |
| `chat` | Chat dari aplikasi (`who`, `t`) |
| `group` | Pesan grup (`who`, `t`; `who: "Kamu"` = pesanmu sendiri) |
| `sms` | WhatsApp pribadi (`who`, `t`) |
| `pay` | Perjalanan selesai: `fare`, opsional `tip`, `rating` (1–5), `note` |
| `cash` | Uang masuk/keluar di luar perjalanan: `amount`, `t` |
| `alert` | Peringatan dari aplikasi (`t`) |

Setiap pesan bisa punya `if` / `ifnot` / `minCash` / `maxCash` (syarat tampil), `set` (flag), dan `mood`.

## Akhir cerita

Setiap node dengan `end` adalah satu akhir. Jumlahnya bebas; engine, validator, dan beranda menghitungnya otomatis.

| Field `end` | Arti |
| --- | --- |
| `id`, `title`, `text` | Wajib. `id` dipakai untuk galeri akhir yang sudah ditemukan |
| `tone` | `good` / `neutral` / `bad`: warna layar akhir dan bunyi penutup (arpeggio naik / nada menggantung / minor turun) |
| `img`, `imgAlt` | Gambar akhir dari `assets/` (mis. `/img/akhir/terang.svg`), rasio 20:11. `imgAlt` wajib jika ada `img` |
| `kicker` | Opsional: menimpa label di atas judul untuk akhir ini saja |

Validator menolak `tone` yang tidak dikenal, gambar yang tidak ada, gambar tanpa `imgAlt`, dan key statistik yang tidak dikenal.

Teks layar akhir diatur di `ui.end`:

| Field `ui.end` | Arti | Bawaan |
| --- | --- | --- |
| `kicker` | Label di atas judul | `Akhir` |
| `found` | Teks penghitung; `{n}` dan `{total}` diganti angka | `Akhir ditemukan: {n}/{total}` |
| `locked` | Teks untuk akhir yang belum ditemukan | `belum ditemukan` |
| `buttons.review`, `buttons.again`, `buttons.home` | Tombol lihat lagi, main lagi, kembali ke beranda | `Lihat lagi`, `Main lagi`, `← Semua cerita` |
| `stats` | Daftar `{key, label?}`. Key: `earnings`, `target`, `gap` (selisih ke target, label otomatis Lebih/Kurang), `passengers`, `rating`, `endings`. Tanpa `label`, dipakai `ui.labels` | `earnings`, `target`, `passengers`, `rating` |
| `showPassengers`, `passengersTitle` | Tampilkan daftar penumpang malam itu dan judulnya | `true`, `Penumpang` |

## Validasi dan tes

Dari `apps/web`, jalankan `node src/stories/engines/driver/validate.mjs src/stories/content/<slug>/story.json /tmp/<slug>-paths.json`. Validator menelusuri semua kombinasi pilihan (termasuk terima/lewati order), menghitung flag dan uang, menolak jalan buntu atau node tak terjangkau, mencetak rentang pendapatan per akhir, dan menulis contoh urutan pilihan per akhir.

Dengan situs berjalan, jalankan `STORY=src/stories/content/<slug>/story.json PATHS=/tmp/<slug>-paths.json BASE=http://127.0.0.1:3001/cerita/<slug> PW=<playwright-core> CHROME=<chrome> node src/stories/engines/driver/tests/play.mjs`. Tes membaca `[data-story-player].shadowRoot`, memainkan pilihan nyata di HP/tablet, memeriksa akhir, batas waktu, grup, ukuran sentuh, dan pemulihan progres setelah reload tanpa debug global.
