# Panduan menulis cerita driver (untuk agen)

Ikuti aturan repo chill6Homepage. Daftar field lengkap ada di [README.md](README.md); dokumen ini tentang **cara menulisnya dengan benar**. Contoh minimal: [template/story.json](template/story.json). Contoh penuh: `apps/web/src/stories/content/narik-malam/story.json`. Jangan ubah ID, versi, atau kunci penyimpanan hanya karena pemindahan engine.

## Kapan memakai engine ini

Cerita tentang **satu shift kerja dengan target uang**, dilihat lewat aplikasi kerja di ponsel: order masuk, peta, penumpang, grup sesama pekerja, WhatsApp keluarga. Ketegangannya selalu sama: **angka vs orang**. Setiap kali pembaca menolong seseorang, ia kehilangan waktu atau uang; setiap kali ia mengejar angka, ia melewatkan cerita seseorang.

Engine ini tidak terbatas pada taksi online. Ganti `ui.appName`, `ui.labels`, `target`, dan teks, maka bisa jadi kurir makanan, ojek, atau sopir ambulans swasta, selama bentuknya "order masuk → perjalanan → bayaran".

Batas waktu order (`ui.offerSeconds`) adalah alasan dalam cerita untuk tekanan waktu: aplikasi memang mengalihkan order yang tidak diterima. Jangan tambah tekanan lain yang tidak punya padanan di dunia nyata.

## Bentuk cerita

```
intro ─ Online ─ o1 (offer) ─┬─ terima → t1 (perjalanan, pilihan) → t1end (pay) ─┐
                             └─ lewati → o1x (narasi singkat) ───────────────────┴─ g1 (grup, pilihan menolong?) ─ o2 (offer) ─ … ─ dawn ─ next bercabang (flag + uang) ─ akhir
```

- Satu malam = **5–8 order**, diselingi 2–3 momen **grup/WA** yang meminta pembaca berkorban (transfer uang, memutar balik, berhenti menunggu).
- Setiap order punya pasangan `accept` / `skip`. Jalur `skip` pendek (1–2 pesan), tapi **jangan selalu tanpa akibat**: kadang yang dilewati muncul lagi di grup.
- Penumpang terbaik membawa **benang** yang muncul lagi nanti (gelang tertinggal → dokter yang mencarinya; mobil stiker kucing → penabrak). Benang ini = flag.
- Satu node = tepat satu dari `offer`, `choices`, `next`, `end`. Validator menolak yang lain.

## Pola yang dipakai

| Butuh | Tulis |
| --- | --- |
| Order masuk | Node `"status": "Menunggu order"` + `offer: {name, rating, fare, km, from, to, note, accept, skip}`. `note` = catatan penumpang, cara tercepat memberi watak |
| Mulai perjalanan | Node tujuan `accept`: `"status": "Mengantar · <nama>"` + `route: {from, to}` (menggambar peta). Perjalanan tanpa `offer` (penumpang memberhentikanmu di jalan): tambahkan `route.pax` sebagai nama |
| Selesai perjalanan | Pesan `{"f": "pay", "fare": 24000, "tip": 5000, "rating": 5, "note": "…"}` lalu node berikutnya dengan `status` yang diawali "Menunggu" (menutup perjalanan) |
| Bayaran tergantung sikapmu | Dua `pay` dengan `if`/`ifnot`. **Selalu `fare` sama**, beda di `tip`, `rating`, `note`: penumpang tidak menawar argo |
| Uang keluar/masuk di luar argo | Pesan `{"f": "cash", "amount": -15000, "t": "Bensin"}`, atau `"cash": -50000` di pilihan |
| Ucapanmu | Label pilihan diawali `“` tampil sebagai gelembung bicaramu (teks dalam kurung di akhir dibuang: `“Iya, Pak.” (fokus nyetir)`). Label tanpa `“` tampil sebagai tindakan `→ …` |
| Kabar dari luar mobil | `group` (grup driver), `sms` (WA pribadi; keluarga, pemilik rental), `chat` (chat aplikasi dari penumpang), `alert` (peringatan aplikasi: rating turun, akun ditinjau) |
| Waktu berjalan | `time` di setiap node yang melompat waktu ("22:41"). Jaga urutan jam tetap naik di semua jalur |
| Suasana | `mood`: `night` → `warm` (momen hangat) / `danger` → `dawn` di akhir |
| Pilihan bersyarat | `if`/`ifnot`/`minCash`/`maxCash` di pilihan, pesan, atau cabang `next`. **Selalu sisakan satu pilihan tanpa syarat** |

`set`, `if`, `ifnot` menerima string atau daftar. `if` daftar = semua nyala; `ifnot` daftar = tidak satu pun nyala. Flag tidak pernah padam; uang bisa naik-turun.

## Menyeimbangkan uang

Validator mencetak rentang uang per akhir. Pakai angka itu, jangan menebak:

```
  Sebelum Jam Dua (tepat): 2 jalur, uang Rp 250.000 s.d. Rp 297.000
  Malam yang Biasa (biasa): 1440 jalur, uang Rp -26.000 s.d. Rp 249.000
```

- Atur supaya **mengambil semua order tanpa menolong siapa pun hampir pas mencapai target** (sedikit di atas). Menolong harus membuat target *terancam*, bukan mustahil: pembaca yang menolong satu–dua orang lalu kerja keras masih bisa mencapai keduanya. Itu akhir terbaik.
- Melewatkan order besar (bandara, luar kota) di akhir malam harus terasa mahal; taruh satu menjelang subuh.
- Tarif realistis Jakarta: Rp 12.000–40.000 dalam kota, Rp 80.000–120.000 ke bandara. Tip Rp 2.000–20.000.
- Akhir bersyarat uang memakai `minCash` (≥) dan `maxCash` (≤) di cabang `next`, urut dari yang paling spesifik:
  ```json
  "next": [
    { "if": ["helped", "confront"], "to": "e_subuh" },
    { "if": "helped", "minCash": 250000, "to": "e_tepat" },
    { "if": "helped", "to": "e_kurang" },
    { "minCash": 250000, "to": "e_aman" },
    { "to": "e_biasa" }
  ]
  ```
- Rentang akhir yang tumpang tindih itu wajar (akhir "subuh" di Narik Malam bisa di atas atau di bawah target). Yang salah: akhir yang **jalurnya 0** atau hanya 1 dari ribuan, kecuali memang dimaksudkan sebagai rahasia.

## Menulis pesannya

- `narr`: kala kini, kalimat pendek, satu detail indrawi per adegan (bau bawang di bagasi, AC yang berdecit). Maksimal 2 `narr` berturut-turut.
- `say`: penumpang bicara seperti orang Jakarta sungguhan, setiap orang dengan suaranya sendiri (Bapak tua, mahasiswi, dokter jaga).
- `group`: ramai, saling sahut, emoji wajar (🙏, wkwk). Gunakan nama panggilan (Bang Ucok, Mbak Yanti). `who: "Kamu"` untuk pesanmu sendiri.
- `pay.note`: ulasan bintang lima singkat seperti di aplikasi sungguhan.
- Teks antarmuka (`ui.start`, `ui.labels`, `ui.end`) mengikuti dunia cerita: "Setoran" bukan "Target" kalau mobilnya sewaan.

## Akhir

```json
"end": { "id": "tepat", "title": "Sebelum Jam Dua", "text": "Satu–dua kalimat akibat.", "tone": "good",
         "img": "/img/akhir/tepat.svg", "imgAlt": "Deskripsi gambar" }
```

- Node akhir punya 1–3 pesan penutup (WA dari keluarga, ucapan di grup) sebelum layar akhir; pesan ini memberi rasa, judul memberi nama.
- `tone`: good = uang dan orang sama-sama selamat, atau pengorbanan yang berarti; neutral = salah satunya; bad = malam yang lewat tanpa makna. Jangan jadikan "kurang setoran" otomatis bad.
- `ui.end.stats` dari `earnings`, `target`, `gap` (Lebih/Kurang otomatis), `passengers`, `rating`, `endings`. `showPassengers: true` menampilkan daftar penumpang malam itu (dari pesan `pay`).
- `img` 400×220, buat lewat skrip seperti `stories/narik-malam/tools/make_endings.py`.

## Kesalahan yang sering terjadi

| Gejala | Sebab |
| --- | --- |
| `harus punya tepat satu dari offer/choices/next/end` | Node punya `offer` dan `next` sekaligus, atau tidak punya keduanya |
| `pesan say tanpa who` | `say`, `group`, `sms`, `chat` wajib `who` |
| `tidak ada pilihan tersedia untuk {…}` | Semua pilihan bersyarat dan tidak ada yang cocok untuk kombinasi flag/uang itu |
| `cabang next terakhir harus tanpa syarat` | Tambahkan `{ "to": "…" }` di akhir |
| `kemungkinan loop` | Ada siklus node. Engine ini linear per malam; jangan kembali ke node yang sudah lewat |
| Peta tidak berubah / penumpang lama tetap "diantar" | Lupa `route` di node perjalanan, atau lupa `status: "Menunggu order"` setelahnya |
| Nama di struk "Penumpang" | `pay` muncul tanpa perjalanan aktif. Nama diambil dari `route.pax`, atau dari `offer` terakhir yang diterima |
| Jam mundur | `time` di jalur `skip` lebih besar dari jam di node berikutnya |

## Tes

```sh
# Dari apps/web:
node src/stories/engines/driver/validate.mjs src/stories/content/<slug>/story.json /tmp/<slug>-paths.json
bun run dev # situs di :3001; jalankan tes dari terminal lain
STORY=src/stories/content/<slug>/story.json PATHS=/tmp/<slug>-paths.json \
  BASE=http://127.0.0.1:3001/cerita/<slug> PW=<playwright-core> CHROME=<chrome> \
  node src/stories/engines/driver/tests/play.mjs
```

Tes "batas waktu order" mengandaikan pilihan pertama di `start` membawa ke sebuah `offer` (seperti tombol "Online ▶" di template). Tes memakai ShadowRoot pemain native, bukan iframe atau debug global. Screenshot ada di `src/stories/engines/driver/tests/out/`; **lihat** layar order, perjalanan, dan setiap akhir.

## Daftar periksa sebelum selesai

- [ ] `ui.start.lede` menyebut target (`{target}`) dan tenggatnya dalam satu kalimat.
- [ ] Setiap order punya penumpang dengan watak yang terlihat dari `note` atau kalimat pertamanya.
- [ ] Ada ≥2 momen menolong yang **mengorbankan** uang atau waktu, dan akibatnya terlihat di akhir.
- [ ] Rentang uang dari validator masuk akal: jalur "kerja keras tanpa menolong" sedikit di atas target.
- [ ] Jam naik di semua jalur; `mood` berakhir `dawn`.
- [ ] Setiap akhir punya `tone`; `meta.card.format` menyebut jumlah akhir yang benar.
- [ ] Validator bersih, tes headless semua LULUS, screenshot sudah dilihat.
