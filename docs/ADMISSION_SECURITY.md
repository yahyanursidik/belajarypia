# Pendaftaran Publik

Pendaftaran program diproses oleh Supabase Edge Function `submit-admission`. Setelah formulir dikirim, fungsi database memeriksa periode pendaftaran, isian wajib, dan pendaftaran ganda sebelum menyimpan data.

## Deployment

Terapkan migration database ke proyek Supabase tujuan. Deploy Edge Function dari root repo yang sudah ditautkan ke proyek tersebut, lalu deploy frontend.

```bash
supabase functions deploy submit-admission
```

Frontend memakai kunci anon Supabase proyek untuk pengunjung. Untuk pengguna yang sudah login, Edge Function memverifikasi sesi sebelum mengaitkan pendaftaran dengan akun.

## Perubahan Perilaku

- Nomor WhatsApp selalu dapat diedit pada formulir pendaftaran.
- Untuk pengguna yang sudah login, email mengikuti akun aktif dan tidak dapat diganti dari formulir.
- Nama serta nomor WhatsApp pengguna yang sudah login diperbarui ke profil hanya setelah pendaftaran berhasil disimpan.
- Pendaftaran aktif dengan email yang sama untuk program yang sama ditolak untuk mencegah duplikasi.
- Data pendaftar, pilihan program, dan jawaban formulir dibuat dalam satu transaksi.
- Unggahan formulir dibatasi ke PDF, dokumen Office, JPG, PNG, dan WebP hingga 10MB. Audio dan video ditolak.
