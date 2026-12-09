# Engine: chat

Cerita dalam format percakapan chat: layar kunci, notifikasi, gelembung pesan bertahap, foto, voice note, tokoh dengan profil, petunjuk, bab, dan beberapa akhir. Dipakai oleh `apps/web/src/stories/content/nomor-tak-dikenal`.

## Format story.json

Selain field umum (`id`, `engine`, `version`, `meta`; lihat README di akar repo), cerita chat punya `chapters` (`{"1": "Judul bab"}`), `contact` (`{unknown, revealed}`: id tokoh kontak anonim dan identitas aslinya), `lock` (`{date, time, preview}` layar kunci pembuka, juga dipakai kartu beranda), `characters`, `start`, dan `nodes`. Setiap node berisi:

| Field | Arti |
| --- | --- |
| `msgs` | Pesan berurutan. `f`: `them` / `me` / `sys` / `narr` (narasi adegan) / `scene` (`t` waktu, `s` tempat). Bisa berupa `t` (teks), `img` (+ `alt`, `caption`), atau `voice` (`dur`, `text`) |
| `if` / `ifnot` | Syarat flag (string atau daftar) untuk pesan, pilihan, atau cabang `next` |
| `set` | Menyalakan flag saat node/pesan/pilihan terjadi |
| `chat` | Pindah percakapan ke id tokoh (mis. `"raka"`); per node (diterapkan setelah kartu adegan) atau per pesan |
| `del` / `shake` / `status` / `reveal` | Pesan terhapus sendiri / layar bergetar / ubah status header / nama asli kontak terungkap |
| `clue` | Menambah petunjuk (`id`, `title`, `detail`, opsional `img`) |
| `mood` | `night` / `warm` / `danger` / `dawn`: warna latar dan ambience berganti dengan crossfade |
| `chapter` | Node pertama sebuah bab (titik awal untuk "Ulangi bab") |
| `choices` | `label`, `to`, opsional `set`, `note`, `if`/`ifnot` |
| `next` | Id node, atau cabang `[{ "if": "bottle", "to": "..." }, { "to": "default" }]` |
| `chapterEnd` | Kartu akhir bab + tombol "Lanjut ke Bab N" (wajib bersama `next`) |
| `end` | Akhir cerita (lihat bagian Akhir cerita), masuk ke galeri ending |
| `recap` | Satu kalimat untuk layar "Sebelumnya…" |

**Tokoh** didefinisikan di `characters`: `name`, `role`, `img` (path di `assets/` cerita, mis. `/img/tokoh/nayla.svg`), dan `facts`. Setiap fakta muncul di profil tokoh hanya jika syaratnya terpenuhi: `if`/`ifnot` (flag), `clue` (petunjuk sudah ditemukan), `visited` (adegan sudah dilalui). Pertemuan pertama dengan tokoh menampilkan kartu "Tokoh baru"; ketuk header chat untuk membuka profil.

Jalankan `node apps/web/src/stories/engines/chat/validate.mjs apps/web/src/stories/content/<slug>/story.json` dari akar repo setelah mengedit. Validator menelusuri semua kombinasi pilihan dan menolak jalan buntu, target yang hilang, node yang tak terjangkau, serta gambar tanpa `alt`.

**Naikkan `version`** setiap kali struktur cerita berubah. Progres pembaca disimpan sebagai log aksi; jika versinya berbeda, log lama dibuang supaya tidak diputar di cerita yang sudah berubah.

Gambar disimpan di `apps/web/src/stories/content/<slug>/assets/img/`. Audio rekaman (`.mp3`/`.ogg`) bisa diletakkan di `assets/`. Pengelolaan PWA dan cache mengikuti aplikasi utama; engine tidak memasang service worker sendiri.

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
| `kicker` | Label di atas judul | `Tamat` |
| `newBadge` | Penanda akhir baru | `✨ Ending baru!` |
| `found` | Teks penghitung; `{n}` dan `{total}` diganti angka | `{n}/{total} ending ditemukan` |
| `buttons.again`, `buttons.restart` | Tombol ulangi bab (`{chapter}` = nomor bab) dan mulai dari awal | `Ulangi Bab {chapter}`, `Mulai dari awal` |
| `stats` | Daftar `{key, label}`. Key: `chapter` (bab tercapai), `clues` (petunjuk ditemukan), `met` (tokoh ditemui), `endings` (akhir ditemukan) | tidak ada |
