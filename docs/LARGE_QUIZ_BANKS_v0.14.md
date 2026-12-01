# Noodl v0.14 — Quiz bank 1.000 soal, batch MCP, dan ujian besar

## Perubahan nyata

- **Maksimum 1.000 soal per bank Quiz**, bukan 100 saat `create_quiz_set` dan 200 saat penggantian. Bank dibuat dengan `create_quiz_set` (1–100 soal awal), lalu `append_quiz_questions` (1–50 soal per panggilan). Contoh: 100 pertama + 18 × 50 = 1.000 soal.
- `append_quiz_questions` memakai `operationId` dan `expectedRevision`. Penambahan tersimpan dalam satu transaksi D1, punya pengecekan kepemilikan, duplikasi ID, validitas jawaban/kunci, serta ketersediaan metadata media. Retry dengan `operationId` dan isi sama mengembalikan hasil lama; reuse `operationId` dengan isi berbeda ditolak.
- Query penyimpanan memakai `json_each` dan maksimal 20 soal dalam satu `INSERT...SELECT`, sehingga tidak perlu satu operasi SQL untuk setiap soal dan jumlah bind tetap lima per statement.
- Bank besar bisa dibaca oleh ChatGPT melalui `list_quiz_questions` (maksimal 50 soal per halaman), dan `get_quiz_question_order` (100 ID per halaman secara default). `get_quiz_set` lama tetap tersedia untuk kompatibilitas, tetapi menghasilkan respons besar pada bank 1.000 soal.
- `update_quiz_set` tetap bisa memperbarui metadata; mengganti seluruh daftar tetap dibatasi 200 soal per operasi demi menjaga beban payload. Menambah soal besar **gunakan append**, jangan pakai operasi replace. Reordering hingga 1.000 ID didukung lewat `questionOrder`, dilindungi oleh revisi dan transaksi.
- Satu ujian boleh mengambil **seluruh bank hingga 1.000 soal** jika ukuran data aman, atau pilihan bagian 1–250, 251–500, dan seterusnya. Pilihan bagian dilakukan **sebelum pengacakan urutan**, supaya tidak ada soal yang terlewat antarbagian. UI tetap memuat 10/20/50 soal per halaman.
- Hasil ujian ditampilkan **20 pembahasan per halaman**, bukan me-render 1.000 panel sekaligus. `get_quiz_attempt_analysis` untuk ChatGPT hanya membaca 50 item per halaman secara default; lanjutkan dengan `offset` selama `hasMore=true`.
- Riwayat ujian hanya membaca metadata dan nilai, tidak memuat `snapshot_json` dan `result_json` penuh untuk 30–60 attempt secara bersamaan. Snapshot saat ujian dimulai tetap membekukan kunci dan penjelasan, sehingga bank yang diedit tidak mengubah nilai lama.
- Opsi reset/hapus satu attempt via MCP, sinkronisasi yang menolak revisi kedaluwarsa, dan Clue opsional tetap tersedia.

## Mengapa tidak cukup menaikkan angka maksimum?

Cloudflare D1 membatasi **seluruh baris** database menjadi 2.000.000 byte, bukan sekadar nilai kolom tertentu, dan **maksimum 50 query dalam satu invokasi Worker Free**. Karena `quiz_attempts` menyimpan snapshot soal, jawaban, serta hasil pada satu baris, memuat 1.000 soal yang masing-masing memiliki penjelasan sangat panjang dapat melebihi batas. Kode v0.14 memeriksa estimasi ukuran **gabungan** sebelum sesi dibuat (anggaran maksimal 1.850.000 byte, termasuk estimasi jawaban) dan memeriksa ulang sebelum submit. Jika data melewati anggaran, API mengembalikan error 413 yang meminta pengguna memilih bagian 250/500 soal. Ini lebih baik daripada membiarkan sesi tak dapat dinilai setelah dikerjakan.

Rujukan: https://developers.cloudflare.com/d1/platform/limits/

## Alur ChatGPT membuat Quiz 350 soal

1. Panggil `create_quiz_set` dengan 50–100 soal, `title`, dan `operationId` unik. Catat `quizId`, `revision`, `questionCount` dari respons asli.
2. Buat soal berikutnya dan panggil `append_quiz_questions` dengan `quizId`, `expectedRevision`, `operationId` **baru**, serta `questions` berisi 1–50 soal.
3. Ulangi sampai `questionCount=350`. Selalu teruskan `revision` terbaru; jangan menduplikasi 50 soal pada retry dan jangan memanggil `update_quiz_set({questions:[...]})` untuk penambahan.
4. Verifikasi melalui `list_quiz_sets` atau `list_quiz_questions` dengan pagination. Soal teks tidak membutuhkan gambar. Soal yang membutuhkan gambar wajib `requiresImage:true` dan media yang valid.
5. Untuk diskusi riwayat, panggil `list_quiz_attempts`, lalu `get_quiz_attempt_analysis({attemptId,onlyMistakes:true,offset:0,limit:50})`; lanjutkan selama `hasMore=true`.

**Contoh append:**

```json
{
  "quizId": "<quizId dari respons create_quiz_set>",
  "expectedRevision": 1,
  "operationId": "<UUID baru untuk potongan ini>",
  "questions": [
    {"stem":"Contoh soal", "options":[{"id":"A","text":"Opsi A"},{"id":"B","text":"Opsi B"}], "correctOptionId":"B", "explanation":"Alasan opsi B lebih tepat."}
  ]
}
```

## Edge case yang ditangani

- 200, 201, 250, 301, 500, dan 1.000 soal; request 1.001 ditolak tanpa menyentuh soal lama.
- Kegagalan sinkronisasi tidak mengizinkan submit sebelum jawaban benar-benar tersimpan.
- Panggilan append diulang tanpa membuat pertanyaan duplikat; operationId reused dengan isi berbeda ditolak.
- Revisi bank stale ditolak; bank, folder, dan attempt lama tetap aman.
- Halaman riwayat dan halaman pembahasan tidak memuat seluruh hasil ujian sekaligus.
- Bank dengan gambar opsional tetap valid saat tidak ada gambar; gambar inti wajib tersedia saat menjawab.
- Untuk lebih dari 20 gambar inti dalam satu sesi, pemeriksaan metadata dilakukan sekali, dan byte gambar diverifikasi saat ditampilkan/disimpan jawabannya. Ini menghindari ribuan subrequest R2 pada saat mulai ujian.
- Tidak ada perubahan SRS flashcard, deck, folder pribadi, serta data Quiz lama.

## Perintah tes

```bash
npm run check
npm test
python scripts/smoke_large_quiz_v014.py
python scripts/smoke_batch_retry_v0131.py
```

## Upgrade dari v0.13.1

1. **Backup D1 dan R2** serta catat versi aplikasi dan commit GitHub yang sedang aktif.
2. Gabungkan perubahan Worker (`quizzes.js`, `index.js`, `media.js`), UI (`app.js`, `styles.css`, `sw.js`), metadata paket, dan tes. Perhatikan ada beberapa commit GitHub setelah source v0.13.1 awal yang menangani reset, ordering, dan retries; **jangan menimpanya dengan snapshot sumber lama tanpa merge**. Paket ini menyertakan implementasi yang kompatibel pada fitur tersebut, tetapi bukan bukti bahwa konflik merge pada HEAD sudah diperiksa.
3. **Tidak ada migrasi D1 baru**; gunakan tabel `0008_batch_quiz.sql` yang sama.
4. Deploy Worker dan aset UI bersama ke proyek ChatGPT Sites yang **sama**, kemudian refresh MCP tool registry agar `append_quiz_questions` dan `list_quiz_questions` terlihat di ChatGPT.
5. Pada produksi, cek `get_capabilities().version === '0.14.0'`; buat 201 soal melalui beberapa append, jalankan sesi, simpan, submit, dan pastikan riwayat dapat dibaca.

**Source ZIP dan GitHub commit bukan deployment produksi.**
