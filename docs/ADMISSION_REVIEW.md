# Panduan keputusan pendaftaran dan ekspor

Buka **Admisi & Pendaftaran → Antrean pendaftar** di `/system/pendaftaran?tab=review` atau `/admin/pendaftaran?tab=review`. Pilih program, lalu gunakan filter **Semua dengan pre-test** untuk menampilkan pengajuan yang memiliki penugasan tes. Keputusan berlaku untuk satu pengajuan pada satu program.

## Mencatat keputusan

1. Pilih **Tinjau** dan periksa hasil pada tab **Pre-test**. Jika program memiliki tahap persetujuan, gunakan **Luluskan seleksi** sebelum menerima pendaftar. Tes seleksi mewajibkan nilai minimum.
2. Buka **Proses pendaftaran** dan pilih keputusan. Isi catatan internal jika diperlukan. Catatan wajib untuk penolakan.
3. Pilih **Lanjut**, periksa ringkasan dan tekan **Simpan keputusan**. Pendaftar dapat membaca statusnya melalui **Cek Status**.

| Keputusan pada pendaftaran dengan tes | Tindak lanjut panitia |
| --- | --- |
| Terima untuk sesi ini | Peserta terdaftar dalam program. Lengkapi penempatan angkatan dan kelas jika diperlukan. |
| Terima untuk sesi berikutnya | Penerimaan tercatat untuk sesi berikutnya pada program yang sama. Peserta tidak perlu mendaftar ulang. Setelah sesi siap, buka **Lihat hasil → Proses penempatan → Aktifkan penerimaan**. Jika kelas penuh, keputusan semula tetap tercatat. |
| Tolak untuk sesi ini | Pesan kepada pendaftar menyatakan panitia akan memasukkannya ke rombongan belajar sesi berikutnya. Koordinasikan rombongan tersebut. Untuk memproses penerimaan di LMS, buka kembali review dan penuhi syarat seleksi yang berlaku. |

Filter **Rombel sesi berikutnya** menghimpun pendaftar yang diterima untuk sesi berikutnya serta pendaftar dengan pre-test yang ditolak, termasuk pengajuan lama. Pilih rentang tanggal agar daftar sesuai dengan periode yang sedang ditangani. Kedua kelompok ini tetap memiliki status berbeda. Penempatan kelas memerlukan tindakan panitia.

## Menghubungi pendaftar

Setelah keputusan tersimpan, buka **Tinjau pesan WhatsApp**. Periksa nama, nomor, program, dan isi pesan. Perubahan teks berlaku untuk pesan yang sedang dibuka. Pilih **Salin pesan** atau **Buka WhatsApp**. Tautan `wa.me` menyiapkan pesan, lalu panitia menekan **Kirim** di WhatsApp. Jika nomor tidak valid, konfirmasikan nomor tujuan sebelum mengirim. Nilai dan catatan internal tidak disisipkan ke templat.

## Mengunduh daftar

**Ekspor Excel** menghasilkan berkas `.xlsx` sesuai urutan dan filter yang aktif di semua halaman. Setiap baris mewakili satu pilihan program. Nilai disimpan sebagai angka, nomor WhatsApp sebagai teks, dan waktu menggunakan WIB. Kolom keputusan dan tindak lanjut dapat difilter langsung di Excel. Batasi akses berkas kepada panitia yang berwenang karena berkas memuat identitas dan kontak pendaftar.

## Penerapan

Terapkan migrasi yang belum terpasang sesuai urutan Supabase sebelum merilis antarmuka. Migrasi `202612110001` menyimpan progres pre-test, `202612110002` menambahkan keputusan dan aktivasi sesi berikutnya, dan `202612110003` menambahkan hitungan tersendiri di dasbor. Jalankan `npm run check` dan `npm run test:sql` untuk memeriksa perubahan.
