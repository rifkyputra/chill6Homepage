# Engine: kasir

Cerita yang terjadi di balik meja kasir: pembeli datang satu per satu, pemain **mengetuk setiap barang untuk memindainya**, struk tercetak, uang dibayar (kadang kurang), lalu pemain memilih apa yang dikatakan dan dilakukan. Ada dua uang yang terpisah: **selisih laci** (uang toko, dihitung di akhir shift) dan **dompet** (uang pemain sendiri). Dipakai oleh `content/kembalian` pada `/cerita/kembalian`.

## Native player

`src/main.js` exports synchronous `mount(root: ShadowRoot, story)` and returns an idempotent cleanup. The homepage supplies the story, route, metadata, and `--story-height` (fallback: `100svh`); `view.html` is a trusted body fragment, not a standalone page.

Queries and keyboard input stay inside the shadow root; mood and font settings belong to its host. Cleanup cancels scoped timers/animation frames, aborts listeners, disconnects the feed observer, disposes audio, and restores host overrides. The default audio theme remains `toko`; `story.audio.theme` can override it. Save/settings/ending keys and story versioning are unchanged.

There is no engine build, iframe, install prompt, or service worker. All home links lead to `/cerita`.


## Cara main

- **Ketuk** untuk lanjut, **tahan** untuk mempercepat. Pilihan muncul di bawah, dengan efek uangnya tertulis (mis. "Dompet −Rp 6.000").
- **Barang di meja** harus diketuk satu per satu untuk dipindai. Catatan barang (`note`) muncul sebagai pikiranmu saat barang itu dipindai. Pemindaian bisa dibuat otomatis di pengaturan.
- **Struk** semua pembeli malam itu ada di tombol struk (atau panel kanan di tablet).
- HUD: jam, selisih laci (hijau ≥ 0, kuning di bawah 0, merah melewati `tillLimit`), dompet, dan antrean.

## Format story.json

Selain field umum (`id`, `engine`, `version`, `meta`):

| Field | Arti |
| --- | --- |
| `wallet` | Uang di dompet pemain saat shift dimulai |
| `tillLimit` | Batas selisih laci (angka negatif, mis. `-20000`). Hanya untuk warna HUD dan `{limit}`; akibatnya ditulis di cerita lewat `maxTill` |
| `start` | Id node pertama |
| `ui.storeName` | Nama toko (status HUD, kepala struk, kartu beranda) |
| `ui.startTime` | Jam awal di HUD |
| `ui.start` | Layar awal: `kicker`, `titleLines`, `lede`, `how` (`[[tebal, sisa], …]`), `tip`, `button`. `{wallet}` dan `{limit}` di `lede`/`how` diganti angka |
| `ui.labels` | Opsional: `till`, `wallet`, `queue`, `customers`, `sales`, `empty`, `atCounter`, `roll`, `cash`, `change`, `short`, `total`, `count`, `scanHint` |
| `ui.end` | Layar akhir (lihat Akhir cerita) |
| `meta.card.art` | Kartu beranda: `{items: [{name, price}], total, short?}` struk contoh |

### Node

| Field | Arti |
| --- | --- |
| `time`, `mood`, `status` | Jam di HUD, suasana (`night` / `warm` / `danger` / `dawn`), teks status (bawaan: nama toko) |
| `customer` | Pembeli baru datang ke kasir (string deskripsi, mis. "Perempuan berjaket kuning"): bel pintu berbunyi, struk baru. `null` = meja kosong |
| `queue` | Jumlah orang yang mengantre di belakangnya (tekanan tanpa batas waktu buatan) |
| `msgs` | Pesan berurutan (lihat bawah) |
| tepat satu dari: | |
| `choices` | `[{label, to, set?, till?, wallet?, if?, ifnot?, minTill?, …}]`. Label diawali “ tampil sebagai ucapanmu |
| `next` | Id node, atau cabang `[{if, ifnot, minTill, maxTill, minWallet, maxWallet, to}]` (cabang terakhir tanpa syarat) |
| `end` | Akhir: `{id, title, text, tone?, img?, imgAlt?, kicker?}` |

### Pesan (`f`)

| `f` | Isi |
| --- | --- |
| `narr` | Narasi (`t`) |
| `think` | Pikiranmu (`t`), garis merah di kiri |
| `say` / `me` | Ucapan pembeli (`who`, `t`) / ucapanmu (`t`) |
| `scan` | Barang di meja: `items: [{name, price, qty?, kind?, color?, note?}]`. Pemain mengetuk tiap barang. `kind`: `bottle`, `box`, `pack`, `can`, `cup`, `sachet`, `bar`, `tube`, `carton`, `cig`, `strip` |
| `void` | Batalkan barang yang sudah dipindai: `name`, `amount` |
| `pay` | Pembeli membayar: `given` (uang yang diserahkan). Struk menulis kembalian, atau **Kurang Rp …** jika kurang. Opsional `total` (bawaan: total pembeli ini) |
| `ledger` | Uang berpindah di luar transaksi: `t`, `till?`, `wallet?` |
| `count` | Hitung laci: menampilkan selisih saat ini (`t` opsional) |

Setiap pesan bisa punya syarat (`if`, `ifnot`, `minTill`, `maxTill`, `minWallet`, `maxWallet`) dan efek (`set`, `till`, `wallet`). `pay` dan `scan` **tidak** mengubah laci atau dompet: uang yang dibayar pembeli masuk ke laci sebagai penjualan biasa. Selisih hanya berubah lewat `till` (pilihan "tekan LUNAS walau kurang", uang lebih yang dimasukkan ke laci).

## Akhir cerita

Sama seperti engine lain: `end.id`, `title`, `text` wajib; `tone` (`good`/`neutral`/`bad`), `img` + `imgAlt`, `kicker` opsional.

| Field `ui.end` | Arti | Bawaan |
| --- | --- | --- |
| `kicker`, `found`, `locked` | Label, penghitung (`{n}/{total}`), teks akhir yang belum ditemukan | `Akhir`, `Akhir ditemukan: {n}/{total}`, `belum ditemukan` |
| `buttons.review`, `buttons.again`, `buttons.home` | Tombol | `Lihat lagi`, `Main lagi`, `← Semua cerita` |
| `stats` | `[{key, label?}]`. Key: `till`, `wallet`, `customers`, `sales`, `endings` | `till`, `wallet`, `customers`, `sales` |
| `showCustomers`, `customersTitle` | Daftar pembeli malam itu dengan total belanjanya | `true`, `Pembeli` |

## Validasi dan tes

Dari `apps/web/src/stories`, `node engines/kasir/validate.mjs content/<slug>/story.json [paths.json]` menelusuri semua kombinasi pilihan sambil menghitung flag, laci, dan dompet; mencetak rentang laci dan dompet per akhir; menulis 2 contoh urutan pilihan per akhir.

`tests/play.mjs` memainkan urutan itu dengan ketukan sentuh (termasuk memindai setiap barang) di HP dan tablet; lihat [STORY_GUIDE.md](STORY_GUIDE.md).

Tambahkan `--resume-only` untuk menguji pemulihan progres lalu bermain sampai akhir. Simpanan merekam pilihan, bukan urutan pindai barang: tes membandingkan setiap isi struk (termasuk duplikat), urutan transaksi, saldo, waktu dan pilihan yang tersedia tanpa mengunci urutan pindai.
