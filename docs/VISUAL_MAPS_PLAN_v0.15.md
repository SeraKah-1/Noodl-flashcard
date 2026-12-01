# Noodl v0.15 — Visual Maps (Rencana & kontrak MCP)

**Status:** PROPOSAL / DESIGN ONLY — belum diimplementasikan atau dideploy.
**Tanggal:** 2026-12-01.
**Repo acuan:** `SeraKah-1/Noodl-flashcard`, `main` (kode terakhir yang dikonfirmasi saat rencana ditulis: v0.13.1). Rilis v0.14 Large Quiz Banks yang dibuat terpisah harus di-merge bila nanti masuk ke repo; jangan ditimpa.
**Tujuan:** materi panjang dapat dipahami melalui peta ringkas dengan pembukaan detail bertahap, quick review, sumber yang bisa dilacak, dan gambar opsional.
**Bukan tujuan:** editor diagram serbaguna, pengganti Flashcards/Batch Quiz, generator gambar otomatis, atau implementasi ulang LLM di Worker.

## 1. Produk minimal

Tambahkan ruang **Visual Maps** dengan navigasi/folder sendiri, mengikuti gaya violet/cream, kartu membulat, responsif Noodl. Flashcards dan Batch Quiz tidak diubah.

Dukung tiga layout pertama:
- `mindmap`: klasifikasi dan gambaran besar.
- `flowchart`: sebab-akibat, keputusan, langkah prosedur.
- `comparison`: kontras penyakit, tes, obat, konsep yang mirip.

`timeline` dapat menyusul setelah tiga format pertama stabil. Pilih layout berdasarkan makna hubungan, bukan karena diagram tertentu sedang populer.

Dua mode dalam satu peta:
- **Learn:** lihat 4–6 cabang inti; klik untuk membuka ringkasan, detail, gambar dan halaman sumber. Subpeta dapat membuka peta anak.
- **Quick Review:** simpul inti tetap terlihat; ringkasan/detail disembunyikan sampai ditekan untuk mengingat kembali (*active recall*). Tanpa timer atau skor untuk MVP.

Semua gambar opsional. Peta teks murni selalu valid. Foto yang penting untuk memahami satu simpul dapat diberi `imageRequirement: "required_for_node"` sehingga hanya simpul tersebut diberi status tidak lengkap saat gambar hilang; jangan rusak seluruh peta. Peta bisa dipakai untuk pengantar dan review, bukan untuk menggantikan uraian panjang saat penalaran rinci diperlukan.

## 2. Prinsip arsitektur

1. **ChatGPT = penulis struktur dan koneksi konsep.** ChatGPT membaca sumber, merangkum, memilih diagram, dan menyebut sumber. Ia tidak mengirim koordinat piksel, HTML arbitrer, atau kode JavaScript.
2. **Noodl = penyimpanan, tata letak, interaksi.** Worker memvalidasi struktur; UI merender peta dari data bertipe, mengelola expand/collapse, pan/zoom, aksesibilitas, mode, dan tampilan HP.
3. **JSON terstruktur = sumber kebenaran.** Mermaid boleh digunakan sebagai mesin render/ekspor untuk subset flowchart bila aman dan konsisten, **bukan** sebagai bentuk data induk. Untuk interaksi nodal dan gambar, renderer terkontrol (SVG/HTML) lebih mudah dijamin. Jika memakai Mermaid, gunakan `securityLevel: "strict"` dan jangan menerima skrip atau HTML mentah dari pengguna/model.
4. **Media terverifikasi = referensi, bukan lampiran yang wajib.** Gunakan `assetId` media milik akun dari pipeline impor R2 yang sudah ada. Jangan menyimpan base64 gambar ke JSON peta atau menerima URL arbitrary.
5. **Kesederhanaan:** maksimal sekitar 60 simpul dan 100 relasi per peta, kedalaman hierarki 4. Pecah materi besar menjadi subpeta; jangan membuat kanvas seribu simpul.
6. **Kompatibilitas:** menu, folder, SRS Flashcards, Quiz History, shared decks, dan 351 kartu lama tidak disentuh.

## 3. Model data MVP

`visual_maps` (D1): `id`, `owner_id`, `folder_id` nullable, `title`, `layout`, `content_json`, `revision`, `created_at`, `updated_at`, `deleted_at` nullable.
`visual_map_folders` (D1): `id`, `owner_id`, `name`, `parent_id`, `revision`. Jangan gabungkan dengan folder Flashcards/Quiz.
`operations` yang sudah ada dapat dipakai untuk idempotensi per akun/operasi; periksa kompatibilitas sebelum reuse.

Satu `content_json` dibatasi, misalnya <=128 KiB UTF-8; bila melampaui, pecah menjadi peta anak. Simpan ID simpul stabil, bukan berdasarkan indeks array; revisi membuat edit aman.

Struktur konsep:

    {
      "title": "Asma — gambaran besar",
      "layout": "mindmap",
      "folderId": null,
      "nodes": [
        {
          "id": "n-asthma",
          "parentId": null,
          "label": "Asma",
          "summary": "Penyakit saluran napas dengan gejala yang bervariasi.",
          "detail": "Penjelasan lebih panjang bila dibuka.",
          "imageAssetId": null,
          "imageRequirement": "none",
          "source": {"document": "modul-respirasi.pdf", "page": 8},
          "childMapId": null
        },
        {
          "id": "n-mechanism",
          "parentId": "n-asthma",
          "label": "Mekanisme",
          "summary": "Peradangan dan perubahan hambatan aliran udara.",
          "detail": "Jelaskan proses sesuai referensi, bukan klaim tanpa sumber.",
          "imageAssetId": null,
          "imageRequirement": "optional",
          "source": {"document": "modul-respirasi.pdf", "page": 9},
          "childMapId": null
        }
      ],
      "edges": [
        {"from": "n-asthma", "to": "n-mechanism", "label": "memiliki mekanisme"}
      ]
    }

Ketentuan:
- `id`, `label`, dan `parentId` bersifat stabil. Root tunggal untuk mindmap; flowchart boleh mempunyai beberapa akar terdefinisi.
- `summary` singkat (mis. <=240 karakter), `detail` opsional (mis. <=1500), `label` <=80.
- `source` opsional jika referensi memang tidak tersedia; **jangan membuat nomor halaman palsu**. Tampilkan “sumber tidak diverifikasi” bila relevan.
- `imageAssetId` null/absen = normal. `imageRequirement`: `none` | `optional` | `required_for_node` (default `none`). Nilai `required_for_node` tanpa gambar tidak melarang menyimpan draf, tetapi tampilkan status simpul belum lengkap.
- `edges` menyatakan hubungan nyata, bukan dekorasi. Tidak boleh menunjuk ID yang tidak ada; siklus `parentId` dilarang, sedangkan relasi flowchart yang bersiklus perlu ditangani terpisah.
- Node dengan `childMapId` hanya boleh membuka peta yang dimiliki akun sama. Hindari siklus antar-subpeta.
- Untuk `comparison`, gunakan struktur simpul/relasi yang sama; UI mengubah cara menyusunnya menjadi kolom, tidak perlu skema tersendiri.

## 4. Rancangan MCP — tool kecil dan dapat diprediksi

Lima tool inti (semuanya **baru, belum ada di server**):

| Tool | Aksi | Parameter kunci |
| --- | --- | --- |
| `list_visual_maps` | Daftar ringkas peta yang dimiliki | `folderId?`, `query?`, `limit?`, `cursor?` |
| `get_visual_map` | Baca struktur lengkap dan revision untuk edit | `mapId` |
| `create_visual_map` | Buat peta valid atau draf tanpa gambar | `operationId`, `title`, `layout`, `folderId?`, `nodes`, `edges` |
| `patch_visual_map` | Ubah hanya bagian yang diminta, atomik | `operationId`, `mapId`, `expectedRevision`, `changes[]` |
| `delete_visual_map` | Hapus satu peta secara eksplisit | `operationId`, `mapId`, `expectedRevision` |

Dua tool organisasi opsional untuk MVP:
- `list_visual_map_folders` — membaca folder khusus Visual Maps.
- `create_visual_map_folder` — membuat folder Visual Maps terpisah.

UI dapat memakai endpoint app-only untuk snapshot dan membaca status media; **tidak perlu memaparkan 1 tool MCP per aksi zoom/pan/tutup cabang**. Interaksi itu lokal di aplikasi.

`patch_visual_map.changes[]` menerima operasi terdefinisi, misalnya `add_node`, `update_node`, `remove_node`, `add_edge`, `remove_edge`, `set_layout`, `set_folder`. Batas <=25 operasi per call; semua gagal bersama bila satu tidak valid. Pemindahan subtree menghitung ulang risiko siklus. Panggilan sukses mengembalikan `mapId`, `revision`, `updatedAt`, jumlah node/edge, dan `warnings`.

Contoh alur ChatGPT:
1. `list_visual_maps` untuk cek duplikasi / `list_visual_map_folders` memilih folder.
2. Membaca PDF/catatan yang benar-benar tersedia; susun 4–6 cabang besar dan sumber.
3. `create_visual_map` dengan ID operasi unik. **Tanpa gambar pun sukses.**
4. Bila gambar asli tersedia: impor melalui tool media Noodl **yang benar-benar ada pada katalog**, verifikasi kepemilikan/hash/kecocokan, lalu `get_visual_map` + `patch_visual_map` pada node sasaran menggunakan revision terkini. Jangan menciptakan `assetId` atau berpura-pura melihat gambar.
5. `get_visual_map` setelah perubahan, cocokkan jumlah node, label, sumber dan gambar. UI baru menampilkan hasil.

Contoh edit kecil:
    
    {
      "operationId": "uuid-unik-per-perubahan",
      "mapId": "id-peta-asli",
      "expectedRevision": 3,
      "changes": [
        {"op": "update_node", "nodeId": "n-mechanism",
         "fields": {"summary": "Ringkasan mekanisme yang dikoreksi."}}
      ]
    }

**Skema MCP wajib eksplisit:** `inputSchema` dengan `required`, `enum`, `minItems/maxItems`, batas panjang, dan `additionalProperties: false` pada objek terkontrol; `outputSchema` bila membantu. Laporan kesalahan harus spesifik, misal `Invalid layout; expected mindmap|flowchart|comparison`, bukan “Invalid type”. Ini mengikuti spesifikasi MCP terkini untuk struktur tools dan respons terstruktur.

## 5. Keamanan, sinkronisasi dan edge case

- Semua read/write memeriksa `owner_id`. Jangan menyajikan peta atau gambar lintas akun; resolusi `imageAssetId` selalu memeriksa kepemilikan dan status media.
- `operationId` = kunci idempotensi. Retry identik tidak membuat dua peta/simpul; operasi sama dengan payload berbeda harus ditolak.
- `expectedRevision` = pembatas edit bersamaan. Tidak overwrite diam-diam saat ChatGPT dan UI mengedit peta yang sama.
- Node teks saja, tanpa gambar, draf tanpa sourcePage, dan peta tanpa detail harus tetap valid bila struktur inti benar.
- Gambar opsional hilang: tampilkan teks; gambar `required_for_node` hilang: tandai hanya node itu sebagai tidak lengkap, bukan merusak peta lainnya.
- Gambar harus `object-fit: contain`; tetap terbaca saat zoom/pan dan di HP 320/390px; hindari label sumber gambar yang membocorkan jawaban di Quick Review.
- Render simpul/edge sebagai teks ter-escape; jangan pernah menjalankan HTML/JS model. Bila Mermaid dipakai, sandbox/strict config dan batas ukuran graf.
- Root, referensi silang, parent, dan `childMapId` harus divalidasi; hapus simpul memerlukan kebijakan jelas: tolak bila masih punya anak (kecuali `cascade: true` eksplisit dan konfirmasi).
- Refresh UI tidak boleh menghapus draf lokal yang belum tersinkronisasi; kegagalan server menampilkan status jujur. Menyimpan peta harus atomik.
- Jangan membuat tautan publik peta otomatis. Fitur share memerlukan alur izin baca-saja sendiri di rilis lanjutan.
- Pastikan link map→flashcard/quiz berdasarkan ID yang benar-benar ada; jika referensi hilang, tampilkan unavailable tanpa menghapus peta.
- Peta kosong/rusak/materi tak dapat diverifikasi: tampilkan draft/error yang dapat diperbaiki, bukan klaim belajar lengkap.

## 6. Implementasi berurutan

**Tahap A — Data & MCP**
- Migrasi D1 baru untuk map dan folder, dengan rollback/backup. Unit test validasi node/edge/media dan ownership.
- Daftarkan 5 tool inti + 2 tool folder secara penuh pada server `tools/list` dan router `tools/call`.
- `get_capabilities.visualMaps = {enabled: true, layouts: ["mindmap","flowchart","comparison"], imagesOptional:true, modes:["learn","quick_review"]}` **hanya setelah fungsi benar-benar siap**.

**Tahap B — UI dan interaksi**
- Menu, folder dan daftar peta terpisah; Learn, Quick Review, node detail drawer, source link, gambar opsional.
- Layout otomatis, collapse/expand, keyboard/touch, scroll/zoom, mobile-friendly dan SVG/HTML aman.
- Tidak perlu editor koordinat manual pada MVP.

**Tahap C — Pipeline ChatGPT ke Noodl**
- Uji 1 dokumen teks tanpa gambar, 1 gambar asli, dan 1 flowchart keputusan berbasis sumber.
- Baca ulang peta dari MCP lalu uji UI setelah refresh. Demonstrasikan patch satu node tanpa mengganti node lain.
- Pastikan penjelasan source-verification tidak mengklaim pemeriksaan yang tidak dilakukan.

**Tahap D — Regresi dan integrasi belakangan**
- Tes kartu teks, Deep Cards, gambar depan-belakang, OSCE, Batch Quiz >200, riwayat dan sharing (fitur lama tidak berubah).
- Linking salah Quiz → cabang Map adalah enhancement berikutnya; jangan menambahnya ke MVP sebelum tiga layout stabil.
- `timeline`, ekspor Mermaid/PNG, impor diagram, berbagi peta, auto-conversion ke flashcard menjadi opsi setelah rilis awal.

## 7. Acceptance criteria

- Membuat peta murni teks lewat MCP tanpa gambar; menampilkan dan membuka detail dengan benar.
- Mengedit satu node lewat MCP; node lain dan revision/owner tetap benar.
- Peta dengan gambar yang terverifikasi tampil sesudah reload; gambar hilang ditangani sesuai requirement tanpa merusak bagian lain.
- Peta 4–6 cabang mudah dibaca di 320, 390, 1366px; diagram besar dipisahkan ke subpeta, bukan dipaksakan ke satu layar.
- UI Quick Review tidak langsung membuka detail; pengguna sendiri yang mengungkapkannya.
- Peta dan folder akun lain tidak dapat dibaca/diubah; raw HTML/XSS ditolak.
- Percobaan edit bersamaan dan retry identik berakhir aman tanpa data hilang atau duplikasi.
- `get_capabilities` dan katalog MCP sesuai versi yang benar-benar terpasang di produksi.
- Semua tes lama lulus sebelum rilis; deploy ke D1 dan R2 **yang sama**, tanpa menghapus isi flashcard dan quiz.

## 8. Catatan untuk implementer

Dokumen ini **menyimpan rencana, bukan mengimplementasikan tool baru**. Pada saat penulisan, plugin yang terhubung masih `0.13.1` dan belum mempunyai `create_visual_map` atau fitur Visual Maps. Pastikan perubahan repo, migrasi, deploy, dan refresh registrasi MCP dilakukan terpisah dan diverifikasi.

Referensi publik:
- MCP tools specification: https://modelcontextprotocol.io/specification/2025-11-25/server/tools (atau versi resmi terbaru yang didukung client).
- Mermaid flowchart security: https://mermaid.js.org/syntax/flowchart.html dan https://mermaid.ai/open-source/config/usage.html.
