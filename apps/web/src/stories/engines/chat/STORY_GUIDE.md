# Panduan menulis cerita chat (untuk agen)

Daftar field lengkap ada di [README.md](README.md); dokumen ini tentang **cara menulisnya dengan benar**. Contoh minimal: [template/story.json](template/story.json). Contoh penuh: `apps/web/src/stories/content/nomor-tak-dikenal/story.json`.

## Kapan memakai engine ini

Cerita yang terjadi **di dalam ponsel pembaca**: chat dari orang (atau nomor tak dikenal), foto, voice note, pesan yang dihapus. Cocok untuk misteri, drama relasi, rahasia yang terungkap pelan-pelan. Pembaca berperan sebagai "aku" yang membalas. Kalau ceritamu butuh pembaca *mengerjakan* sesuatu di bawah tekanan (waktu, uang), pakai engine `driver`.

## Bentuk cerita

```
start (bab 1) ─ pilihan ─┬─ node ─┐
                         └─ node ─┴─ node dengan chapterEnd → next ─ node "chapter": 2 ─ … ─ next bercabang ─┬─ end good
                                                                                                             ├─ end neutral
                                                                                                             └─ end bad
```

- **Node** = satu ketukan cerita: beberapa pesan, lalu tepat satu jalan keluar: `choices`, `next`, atau `end`. (`chapterEnd` selalu bersama `next`.)
- **Pilihan menyimpan flag** (`set`), dan flag menentukan pesan mana yang tampil (`if`/`ifnot` di pesan), pilihan mana yang tersedia, dan cabang `next` mana yang diambil. Inilah cara pilihan awal "diingat" di akhir.
- Struktur yang terbukti enak: **2–3 bab, 15–30 node, 3–5 akhir, 3–5 pilihan per jalur**. Bercabang lalu menyatu lagi (lihat `who`/`how` → `mid` di template) jauh lebih murah daripada pohon penuh, dan flag menjaga perbedaannya.

## Pola yang dipakai

| Butuh | Tulis |
| --- | --- |
| Balasan berbeda tergantung pilihan lalu | Dua pesan berurutan, satu `"if": "x"`, satu `"ifnot": "x"` |
| Pilihan yang hanya muncul jika pembaca tahu sesuatu | `{"label": …, "to": …, "if": "botol"}`. **Pastikan selalu ada ≥1 pilihan tanpa syarat**, atau validator melaporkan "semua pilihan tersembunyi" |
| Memberi tahu bahwa pilihan ini diingat | `"note": "Nayla akan mengingat ini."` di pilihan (muncul setelah dipilih). Pakai hemat, 2–3 kali per cerita |
| Identitas kontak anonim terungkap | `contact: {unknown, revealed}` + `"reveal": true` di pesan saat terungkap |
| Pindah ke chat orang lain | `"chat": "<id tokoh>"` di node (setelah kartu adegan) atau di pesan |
| Lompatan waktu/tempat | Pesan `{"f": "scene", "t": "Rabu, 05.52", "s": "Gerbang belakang"}` di awal node |
| Petunjuk yang dikumpulkan | `"clue": {id, title, detail}` di pesan. `title` 2–4 kata, `detail` satu kalimat yang memancing pertanyaan |
| Profil tokoh yang bertambah | `characters.<id>.facts[]` dengan `if`, `ifnot`, `clue`, atau `visited` (id node) |
| Ketegangan | `"del": true` (pesan terhapus), `"shake": true` (getar, untuk HURUF BESAR), `"status": "terakhir dilihat 23.52"`, `mood: "danger"` |
| Mulai bab baru | Node terakhir bab: `chapterEnd` + `next`. Node pertama bab berikutnya: `"chapter": N` + `recap` (satu kalimat untuk "Sebelumnya…") |
| Akhir | Node berisi `msgs` + `end` (lihat Akhir) |

`set` dan `if`/`ifnot` menerima satu string (`"knew"`) atau daftar (`["knew", "brave"]`). `if` berupa daftar = semua harus nyala; `ifnot` berupa daftar = tidak satu pun boleh nyala. Flag tidak pernah padam.

## Menulis pesannya

- `them`: huruf kecil, kalimat terpotong, typo ringan sesekali. Satu gagasan per gelembung; 2–4 gelembung per giliran. Gunakan kata-kata yang memang akan diketik orang itu.
- `me`: **jangan menaruh kata-kata di mulut pembaca** selain yang ia pilih. Pesan `me` di node sesudah pilihan boleh melanjutkan pilihan itu, tapi jangan menambah keputusan baru.
- Label pilihan = kalimat yang akan dikirim pembaca, ≤ 60 karakter, beda nada dengan jelas (bertanya vs menuduh vs diam), bukan beda kata saja.
- `narr`: hanya untuk adegan di luar chat (bertemu langsung, membuka loker). Satu atau dua kalimat pendek, kala kini, sudut pandang "kamu".
- `sys`: waktu dan kejadian sistem ("Selasa, 23.47", "Panggilan tak terjawab").
- Gambar: SVG/PNG di `assets/img/`, rasio bebas untuk foto chat; **`alt` wajib** dan isinya apa yang terlihat (bukan "gambar"). `caption` menulis konteks seperti di WhatsApp ("Foto dari Nayla, 23.49").
- Voice note: `voice: {dur, text}`. `text` adalah transkrip yang tampil; tulis petunjuk suara dalam kurung: "(berbisik) …".

## Akhir

```json
"end": { "id": "terang", "title": "Terang", "text": "Satu–dua kalimat akibat, bukan ringkasan.", "tone": "good",
         "img": "/img/akhir/terang.svg", "imgAlt": "Deskripsi gambar" }
```

- `id` pendek dan stabil. `title` 1–4 kata tanpa awalan "Tamat:" (label itu dari `ui.end.kicker`).
- `tone`: sebaran yang sehat untuk 4 akhir kira-kira 1 good, 2 neutral, 1 bad. Akhir good harus *diperjuangkan* (butuh ≥2 flag), akhir bad jangan jadi jalur bawaan pembaca yang pasif kecuali memang itu maknanya.
- Pilih cabang di node sebelum akhir dengan `next` bercabang, dari syarat **paling spesifik ke paling umum**, dan cabang terakhir tanpa syarat:
  ```json
  "next": [{ "if": ["told", "bottle"], "to": "end_good" }, { "if": "told", "to": "end_mid" }, { "to": "end_bad" }]
  ```
- `img` opsional, 400×220 (20:11), buat lewat skrip seperti `apps/web/src/stories/content/nomor-tak-dikenal/tools/make_endings.py`.
- `ui.end.stats`: pilih dari `chapter`, `clues`, `met`, `endings`.

## Kesalahan yang sering terjadi

| Gejala dari validator / layar | Sebab |
| --- | --- |
| `tidak pernah terjangkau` | Node tidak dirujuk, atau hanya dirujuk dari pilihan/cabang yang syaratnya mustahil |
| `semua pilihan tersembunyi untuk flag {…}` | Semua pilihan punya `if`; tambahkan satu tanpa syarat |
| `cabang next terakhir harus tanpa syarat` | Tambahkan `{ "to": "…" }` di akhir daftar |
| `chapterEnd tanpa next` | `chapterEnd` butuh `next` ke node bab berikutnya |
| `chat "x" bukan id tokoh` | Tambahkan `characters.x` (wajib `name`, `role`, `img`) |
| Potret tokoh kosong di layar | File `img` tokoh tidak ada di `assets/` (validator tidak memeriksanya; tes headless melaporkan 404) |
| Progres pembaca lama "loncat" ke tempat aneh | Struktur berubah tanpa menaikkan `version` |

## Tes

```sh
node apps/web/src/stories/engines/chat/validate.mjs apps/web/src/stories/content/<slug>/story.json /tmp/<slug>-paths.json
bun run --cwd apps/web dev                                                       # aplikasi di :3001
# Jalankan di terminal lain setelah aplikasi siap:
STORY=apps/web/src/stories/content/<slug>/story.json PATHS=/tmp/<slug>-paths.json \
  BASE=http://127.0.0.1:3001/cerita/<slug> PW=<playwright-core> CHROME=<chrome> \
  node apps/web/src/stories/engines/chat/tests/play.mjs                             # semua akhir, HP + tablet
```

Tes menyimpan screenshot setiap akhir di `apps/web/src/stories/engines/chat/tests/out/`. **Lihat screenshotnya**: teks yang kepanjangan atau gambar yang hilang tidak tertangkap validator.

## Daftar periksa sebelum selesai

- [ ] Layar kunci (`lock.preview`) membuat orang ingin membuka.
- [ ] Dalam 3 pesan pertama pembaca tahu siapa/apa yang dipertaruhkan.
- [ ] Setiap pilihan mengubah flag, balasan, atau tujuan.
- [ ] Setiap flag yang di-`set` dipakai di suatu `if`/`ifnot` (kalau tidak, hapus).
- [ ] Setiap akhir punya `tone`, judul tanpa awalan, dan teks ≤ 2 kalimat.
- [ ] `meta.card.format` menyebut jumlah bab dan akhir yang benar.
- [ ] Validator bersih, tes headless semua LULUS, screenshot sudah dilihat.
