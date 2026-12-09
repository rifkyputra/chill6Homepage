# Panduan menulis cerita kasir (untuk agen)

Ikuti aturan repository chill6Homepage. Daftar field lengkap ada di [README.md](README.md); dokumen ini tentang **cara menulisnya dengan benar**. Contoh minimal: [template/story.json](template/story.json). Contoh penuh: `content/kembalian/story.json`, relatif terhadap `apps/web/src/stories`.

## Kapan memakai engine ini

Cerita yang dilihat dari **balik sebuah meja**: kasir minimarket, apotek jaga malam, loket SPBU, warung 24 jam, loket karcis. Pemain tidak pergi ke mana-mana; dunia datang kepadanya satu orang demi satu orang. Daya tariknya ada dua:

1. **Belanjaan bercerita sebelum orangnya bicara.** Mi instan, plester besar, dan test pack jam satu pagi sudah sebuah cerita. Pembaca menebak hidup seseorang dari barangnya.
2. **Dua uang yang berbeda.** Uang laci milik toko dan dihitung di akhir shift; uang dompet milik pemain. Setiap kebaikan harus dibayar dari salah satunya, atau tidak sama sekali.

Tekanannya **antrean** (`queue`) dan laci yang akan dihitung, bukan batas waktu. Jangan tambah hitung mundur.

## Bentuk cerita

```
intro ─ pembeli 1 (pemanasan, kenalkan tokoh pendukung)
      ─ pembeli 2–3 (dilema kecil soal uang)
      ─ pembeli kunci (benang utama; barangnya mencurigakan, uangnya kurang)
      ─ pembeli 4 (tokoh pendukung yang bisa menolong nanti)
      ─ benang utama kembali ─ tamu yang mencari dia ─ uang yang ditinggalkan
      ─ jeda (pembeli lucu) ─ balasan dari pilihan awal ─ hitung laci ─ next bercabang ─ akhir
```

- **7–9 pembeli**, 1 shift. Setiap pembeli = 1 node dengan `customer` + `scan` + `pay`, lalu pilihan.
- Satu **benang utama** (di Kembalian: Nadia) yang muncul ≥2 kali, dan 2–3 **tokoh pendukung** yang hadir lagi kalau pemain baik pada mereka (Bang Jali di teras, Pak Harun, Rafi yang kembali membayar).
- Satu node = tepat satu dari `choices`, `next`, `end`.

## Pola yang dipakai

| Butuh | Tulis |
| --- | --- |
| Pembeli datang | Node dengan `"customer": "Bapak berseragam satpam pabrik"` (deskripsi, bukan nama; nama baru muncul kalau dia menyebutnya) dan `queue` |
| Barang yang bercerita | `scan.items[].note` hanya untuk 1 barang per pembeli, yang paling penting. Taruh barang itu **terakhir** supaya pembaca memindainya paling akhir |
| Uangnya kurang | `pay` dengan `given` < total, lalu 3 pilihan: dompet (`"wallet": -X`), laci (`"till": -X`, "Tekan LUNAS"), atau kurangi belanjaan (`void` + `scan` pengganti) |
| Kebaikan yang dibayar kemudian | Flag di pilihan awal, lalu node bersyarat di akhir shift (`next: [{if: "rafiKind", to: "r1"}, …]`) |
| Uang tak terduga | `ledger` dengan `wallet` (tip, pengembalian) atau pilihan untuk memasukkannya ke `wallet` / `till` / memberikannya ke orang lain |
| Hitung laci di akhir | Pesan `{"f": "count"}` lalu tanggapan atasan bersyarat `maxTill` / `minTill` |
| Ucapanmu | Label diawali `“`. Label tanpa `“` = tindakan ("Tekan LUNAS, biar laci yang kurang") |

`set`, `if`, `ifnot` menerima string atau daftar. Flag tidak pernah padam. **Untuk "salah satu dari dua flag" (OR)**, setel flag gabungan di pilihannya: `"set": ["hide", "inside"]` dan `"set": ["gudang", "inside"]`, lalu pakai `if: "inside"`.

## Menyeimbangkan uang

Validator mencetak rentang laci dan dompet per akhir:

```
  Lampu Teras (terang): 2208 jalur, laci −Rp 18.000 s.d. Rp 65.000, dompet Rp 14.500 s.d. Rp 48.500
```

- Atur `wallet` awal supaya pemain yang menalangi **semua** orang dari dompet masih punya sedikit tersisa (Kembalian: 48.000 → 14.500). Dompet kosong tidak dihukum oleh engine, tapi bisa memunculkan pikiran bersyarat `maxWallet`.
- Atur kekurangan pembeli supaya membebankan **semua** ke laci melewati `tillLimit` (18.000 + 6.000 > 20.000), tapi satu saja tidak. Pemain harus memilih siapa yang ditolong dengan uang toko.
- Beri satu jalan untuk menyelamatkan laci yang punya harga moral (uang lebih dari tamu yang mencurigakan).
- Harga realistis minimarket: sachet Rp 1.500–2.500, mi Rp 3.500, air Rp 4.000, susu formula Rp 34.000–62.000, rokok Rp 30.000-an.

## Menulis pesannya

- `narr`: deskripsi pembeli dari yang **terlihat dari kasir** (seragam, sandal, rambut basah, memar). Satu detail per orang.
- `think`: apa yang kamu sadari tapi tidak katakan. Jangan menjelaskan moralnya; cukup fakta yang membuat pembaca berpikir.
- `say`: pembeli bicara pendek. Orang di kasir jam dua pagi tidak bercerita panjang kecuali ditanya.
- `customer`: deskripsi, bukan nama, sampai tokoh itu memperkenalkan diri.
- Atasan (Bu Wati) hanya muncul di awal (lewat catatan) dan di akhir. Ancamannya harus jelas sejak awal (`think` di `intro`).

## Akhir

- Cabang di node akhir shift dari **paling spesifik ke paling umum**; pelanggaran berat (menyerahkan orang, melanggar SOP) di atas.
- Pesan penutup 1 baris sebelum `end`. `end.text` 1–2 kalimat akibat, tanpa moral.
- Kembalian memakai 1 good, 2 neutral, 2 bad. Akhir good harus butuh benang utama **dan** laci yang aman.
- `img` 400×220: lihat `content/kembalian/tools/make_endings.py`.

## Kesalahan yang sering terjadi

| Gejala | Sebab |
| --- | --- |
| `harus punya tepat satu dari choices/next/end` | Node tanpa jalan keluar, atau dengan dua |
| `barang scan butuh name dan price (angka)` | `price` ditulis sebagai string "3.500" |
| `pay butuh given` | `pay` tanpa jumlah uang |
| `tidak ada pilihan tersedia untuk {…}` | Semua pilihan bersyarat; tambahkan satu tanpa syarat |
| Struk "Total" salah setelah `void` | `void.amount` harus sama dengan harga × qty barang yang dibatalkan |
| Pembaca bingung siapa yang di kasir | Lupa `customer` di node pembeli baru, atau lupa `"customer": null` saat toko kosong |
| Tes "progres lanjut setelah reload" gagal | Struktur berubah tanpa menaikkan `version` |

## Tes

Jalankan homepage melalui perintah dev/preview milik aplikasi web; engine ini tidak punya build atau server sendiri. Sesuaikan `BASE` dengan server yang berjalan. Dari akar chill6Homepage:

```sh
cd apps/web/src/stories
node engines/kasir/validate.mjs content/<slug>/story.json /tmp/<slug>-paths.json
STORY=content/<slug>/story.json PATHS=/tmp/<slug>-paths.json \
  BASE=http://127.0.0.1:5173/cerita/<slug> PW=<playwright-core> CHROME=<chrome> \
  node engines/kasir/tests/play.mjs
```

Screenshot di `engines/kasir/tests/out/`: **lihat** layar memindai (`phone-scan.png`), layar pilihan (struk dan ucapan terakhir harus terlihat di atas tombol), dan setiap akhir.

Tes mengakses ShadowRoot milik `[data-story-player]`, mengubah pengaturan lewat kontrol asli, dan memeriksa hasil akhir serta saldo/struk/pilihan setelah reload tanpa debug state global. Setiap ketukan barang harus menonaktifkan tombolnya dan menambah baris struk.


## Daftar periksa sebelum selesai

- [ ] Dalam 3 pesan pertama: siapa kamu, kapan laci dihitung, dan ancamannya.
- [ ] Setiap pembeli punya satu detail yang terlihat dan, kalau penting, satu `note` barang.
- [ ] Minimal 2 dilema uang yang memaksa memilih antara dompet, laci, atau menolak.
- [ ] Setiap flag yang di-`set` dipakai di `if`/`ifnot`.
- [ ] Rentang laci dari validator: semua kebaikan dari laci melewati batas, satu saja tidak.
- [ ] Setiap akhir punya `tone`; `meta.card.format` menyebut jumlah akhir yang benar.
- [ ] Validator bersih, tes headless semua LULUS, screenshot sudah dilihat.
