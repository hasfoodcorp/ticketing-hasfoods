# IT Helpdesk Hasfoods

Web statis (HTML/CSS/JS) dengan database dan login di Supabase, di-hosting di GitHub Pages.

## 1. Supabase
1. Buat project di https://supabase.com (region Singapore paling dekat).
2. Buka **SQL Editor**, tempel seluruh isi `supabase/schema.sql`, klik **Run** (cukup sekali).
3. **Authentication > Sign In / Providers**: matikan **Allow new users to sign up**.
4. **Authentication > Users > Add user**: buat akun admin (email + password, centang Auto Confirm).
5. Di SQL Editor, jadikan akun itu admin (ganti emailnya):
   ```sql
   update public.hd_profiles set role = 'admin', nama = 'Administrator' where email = 'it@perusahaan.com';
   ```
6. Salin **Project URL** dan **publishable / anon key** (tombol Connect atau Settings > API Keys) ke `config.js`.

`anon/publishable key` aman ada di GitHub karena data dilindungi Row Level Security.
**Jangan pernah** memasukkan `secret` / `service_role` key atau password database.

## 2. GitHub
1. Buat repository baru, misalnya `it-helpdesk`.
2. Unggah semua isi folder ini (lewat **Add file > Upload files**), atau:
   ```bash
   git init && git add . && git commit -m "IT Helpdesk Hasfoods"
   git branch -M main
   git remote add origin https://github.com/NAMA-ANDA/it-helpdesk.git
   git push -u origin main
   ```
3. **Settings > Pages > Deploy from a branch > main / (root) > Save**.
4. Aplikasi terbuka di `https://NAMA-ANDA.github.io/it-helpdesk/`.

GitHub Pages gratis membutuhkan repository **public** (kode dan logo bisa dilihat siapa saja).

## Coba di komputer sendiri
`python -m http.server 8000`, lalu buka http://localhost:8000

## Mengelola user
Tambah akun dan reset password dilakukan di Supabase (Authentication > Users).
Nama, role, departemen, dan status aktif diatur di menu **User** aplikasi.
