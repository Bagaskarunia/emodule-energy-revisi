# Modul Digital CKCM Usaha dan Energi

Modul revisi berisi 64 halaman, dua kegiatan belajar, LKPD, latihan, dan refleksi.

## Belajar dan menyimpan jawaban

Buka https://bagaskarunia.github.io/emodule-energy-revisi/ dan isi nama, kelas, serta sekolah. Jawaban, catatan, anotasi, dan kemajuan disimpan di browser. Ketika modul terbuka dan internet tersedia, cadangan dikirim setelah jeda pengeditan 10 detik. Status **Cadangan online tersimpan** baru ditampilkan setelah server mengonfirmasi penerimaan.

Jika offline, lanjutkan pada perangkat dan browser yang sama. Buka kembali modul saat internet tersedia untuk mengirim perubahan yang masih tertunda. Gunakan **Unduh cadangan progres** dan **Pulihkan cadangan** ketika berpindah perangkat. Cadangan online dibatasi 2 juta karakter per siswa; cadangan CKCM tetap dapat diunduh dari modul.

## Unduh seluruh hasil

Tombol **Unduh Semua Jawaban** menghasilkan satu HTML berisi seluruh 64 halaman, jawaban, catatan, dan goresan. Gambar halaman disertakan dalam berkas sehingga hasilnya dapat dibuka tanpa internet. Gunakan tombol **Cetak / Simpan PDF** pada hasil unduhan untuk membuat PDF lengkap. Pengunduhan awal memerlukan internet dan ukuran berkas bergantung pada gambar serta jawaban.

## Database guru

Data dicadangkan ke Google Sheets privat guru melalui Apps Script. Layanan hanya menyediakan fungsi penerimaan cadangan, tanpa fungsi publik untuk membaca atau mendaftar data siswa. **Ruang guru → Buka database guru** memerlukan akun pemilik atau akun yang telah diberi akses. Jangan menjadikan folder atau spreadsheet database dapat diakses publik.

**Rekap Siswa** menampilkan identitas, waktu simpan, kemajuan, dan revisi terakhir. **Cadangan JSON** menyimpan seluruh respons dalam beberapa bagian. **Indeks Internal** digunakan oleh layanan dan sebaiknya tidak diedit. Identitas cadangan tersimpan per browser; siswa yang mengerjakan pada perangkat lain dapat menghasilkan entri terpisah.

Untuk menelaah laporan lengkap dalam modul, guru tetap dapat mengimpor HTML atau cadangan CKCM melalui **Ruang guru**, lalu mengunduh rekap CSV.

## Publikasi

GitHub Pages menggunakan cabang `main` dan direktori akar. Halaman asli berada di `assets/revisi`. Berkas aplikasi adalah `index.html`, `app.js`, `cloud-sync.js`, `module-data.js`, dan `style.css`.
