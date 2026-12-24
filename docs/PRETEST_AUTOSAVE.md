# Pemulihan draf pre-test pendaftaran

## Panduan untuk peserta dan panitia

- Simpan tautan pribadi dari konfirmasi pendaftaran. Jika mendaftar dengan akun, gunakan akun yang sama saat kembali.
- Peserta tetap dapat menjawab selama halaman soal masih terbuka saat koneksi terputus. Setiap pilihan jawaban dan perpindahan soal dicatat di perangkat. Status di atas soal menunjukkan apakah draf sudah sampai di server.
- Jika tab tertutup, sambungkan internet lalu buka tautan pribadi atau masuk kembali dengan akun pendaftaran. Gunakan browser, profil, dan perangkat yang sama untuk memulihkan perubahan yang belum sampai di server. Nomor soal terakhir bisa berbeda dari soal kosong pertama.
- Jika perangkat memblokir penyimpanan lokal, biarkan tab tetap terbuka sampai muncul **Draf tersimpan di server**. Hindari mode privat dan jangan hapus data situs selama pengerjaan.
- Jika dua perangkat mengubah jawaban yang sama, pilih jawaban yang ingin disimpan. Jawaban lain yang tidak bertentangan digabungkan otomatis.
- **Draf tersimpan di server** berarti tes masih bisa diedit. Setelah semua soal dijawab, peserta perlu memilih **Kirim jawaban** dan mengonfirmasi **Kirim pre-test**. Hanya **Pre-test terkirim** yang menandakan pengiriman akhir.
- Pencarian di Cek Status tetap memerlukan data pendaftaran yang cocok. Membuka pre-test memerlukan akun yang berhak atau tautan pribadi. Penerbitan tautan baru oleh panitia membatalkan tautan lama beserta izin pengiriman draf di latar belakang.

## Perilaku teknis

1. Frontend memeriksa akses melalui RPC `admission_pretest_candidate` sebelum membaca draf. Soal tidak disimpan untuk dibuka tanpa verifikasi. Kunci penyimpanan lokal dibatasi pada pilihan program dan nomor percobaan. Draf dari tab versi lama ikut dipulihkan bila masih tersedia.
2. Setiap perubahan memperbarui cadangan lokal secara sinkron. Penyimpanan ke server menggabungkan perubahan dalam jeda 900 ms dan membatasi satu permintaan aktif per sesi. Saat draf terkonfirmasi, salinan jawaban lokal dibuang dan hanya penanda posisi yang diperlukan untuk pemulihan yang dipertahankan.
3. Aksi `autosave` membawa jawaban, indeks soal mulai dari nol, dan versi terakhir yang dilihat. Server memvalidasi akses, revisi, kelengkapan jawaban sebelumnya, nomor soal, dan pilihan. Respons ringkas menghindari pengunduhan seluruh soal berulang kali.
4. Saat permintaan terputus, klien membaca kembali draf sebelum mencoba menyimpan. Versi server, jawaban terakhir yang dikirim, dan perubahan lokal dipakai untuk menghindari penimpaan. Pengiriman akhir yang tidak terkonfirmasi diperiksa ulang tanpa mengirim ulang secara otomatis.
5. Jika didukung, browser menggunakan `keepalive` saat halaman ditinggalkan dan Background Sync untuk antrean saat koneksi terputus. Waktu eksekusi setelah tab ditutup ditentukan browser. Pemulihan pada pembukaan berikutnya tetap tersedia walau fitur ini tidak didukung atau browser tidak menjalankannya.
6. Antrean latar belakang memakai izin satu kali untuk aksi `sync`, terbatas pada pengajuan dan revisi terkait, berlaku maksimal 24 jam. Antrean tidak berisi tautan pribadi, sesi pengguna, kunci jawaban atau soal. Izin tersebut tidak bisa membaca data atau menyelesaikan pre-test. Draf lokal tetap dapat disinkronkan melalui akses peserta yang sah setelah izin antrean kedaluwarsa.

## Rilis dan verifikasi

Terapkan [migrasi 202612110001](../supabase/migrations/202612110001_admission_pretest_autosave.sql) setelah 202612070004. Rilis frontend beserta `/pretest-sync.js` melalui HTTPS. Tidak ada perubahan pada Edge Function pendaftaran. Selama transisi, server lama masih menerima jawaban melalui aksi `save`, dengan posisi terakhir hanya tersedia di browser yang sama.

Jalankan `npm run check` dan `npm run test:sql`. Untuk uji browser gunakan pengajuan uji terpisah. Putuskan koneksi pada soal 73 dari 80, ubah jawaban, tutup tab, lalu buka kembali setelah internet pulih. Pastikan pilihan tetap tercentang dan nomor soal sesuai. Ulangi dengan lompatan ke soal lain, dua tab, dan pengiriman saat penyimpanan draf berjalan. Cek bahwa hanya ada satu hasil akhir.
