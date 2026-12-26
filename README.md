# SaskaTV

Aplikasi nonton **TV Live & Radio Online Indonesia** modern berbasis React, Vite, Tailwind CSS, Express, dan Capacitor Android — dikembangkan oleh **Aed Studio Creative**.

## Fitur Utama

- **2.557+ Saluran TV Live & Internasional** dari playlist M3U bawaan (`public/assets/aistudio/dhanytv_cccbcbad.m3u`) yang dikelompokkan dalam 63 kategori (diprioritaskan mulai dari saluran Indonesia, nasional, TVRI, olahraga, berita, film, anak, hingga hiburan).
- **Pemutar Video Lengkap**: mendukung **HLS** (`hls.js`), **DASH** (`shaka-player` termasuk ClearKey DRM), dan **Radio Audio Streaming**, lengkap dengan pemilih kualitas video, kontrol volume/bisukan, Picture-in-Picture, mode teater, dan layar penuh.
- **Auto Scan Radio Online Indonesia**: memindai hingga 100 stasiun radio online aktif wilayah Indonesia melalui API publik Radio Browser dan langsung mengelompokkannya ke kategori **Radio Indonesia**.
- **Opsi Alternatif & Kompatibilitas Jaringan**: otomatis mendeteksi saluran alternatif/mirror dengan nama serupa di playlist, pilihan jalur **Auto / Proxy / Langsung**, serta tombol **Salin URL** untuk pemutar eksternal (seperti VLC atau Kodi).
- **Navigasi Bottom Nav yang Bersih**: tab **Live** (fokus pemutar & Saluran Indonesia Populer), **Saluran**, **Jelajahi**, **Favorit**, dan **Riwayat**.
- **Dukungan Android APK & Dialog Konfirmasi Keluar**: dilengkapi ikon & splash screen senada dengan brand **SaskaTV**, serta penanganan tombol kembali Android dengan dialog konfirmasi keluar.

---

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
```

Aplikasi akan berjalan di `http://localhost:3000`.

Untuk build produksi web:

```bash
npm run build
npm start
```

---

## Generate Keystore Permanen (Alias `AED`)

Agar setiap update APK memiliki tanda tangan yang sama (**permanen**), buat file keystore **satu kali** dan simpan backup-nya di tempat aman (**jangan commit file `.jks` ke GitHub**).

Detail sertifikat yang dikonfigurasi:
- **Alias**: `AED` (menghasilkan `META-INF/AED.SF` & `META-INF/AED.RSA`)
- **Sertifikat (DN)**: `CN=AED STUDIO CREATIVE, OU=MALANGBONG, O=GARUT, C=ID`
- **Algoritma**: RSA 2048-bit, masa berlaku 10.000 hari (~27 tahun)

### Opsi 1 — Langsung di GitHub Actions (Tanpa Install JDK Lokal)
1. Buka tab **Actions** → pilih **Generate Permanent Keystore (AED)**.
2. Klik **Run workflow** dan masukkan `keystore_password` pilihan Anda (minimal 6 karakter).
3. Setelah selesai, unduh artifact **`saskatv-permanent-keystore-aed`** (berlaku 1 hari).
4. Simpan file `saskatv-release.jks` di backup pribadi Anda, lalu **hapus artifact** tersebut dari tab Actions.

### Opsi 2 — Linux / macOS / Git Bash
```bash
bash scripts/generate-keystore.sh
```

### Opsi 3 — Windows (PowerShell)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\generate-keystore.ps1
```

### Simpan ke GitHub Secrets
Buka **Repository → Settings → Secrets and variables → Actions → New repository secret**, lalu tambahkan:

| Nama Secret | Isi |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Seluruh teks Base64 dari `ANDROID_KEYSTORE_BASE64.txt` |
| `ANDROID_KEYSTORE_PASSWORD` | Password keystore yang Anda buat |
| `ANDROID_KEY_PASSWORD` | Sama dengan `ANDROID_KEYSTORE_PASSWORD` |

---

## Build APK Rilis di GitHub Actions

File konfigurasi: `.github/workflows/build-apk.yml`

- Otomatis berjalan saat `push` ke branch `main` / `master`, tag versi `v*`, atau manual lewat **Actions → Build SaskaTV Android APK → Run workflow**.
- Otomatis merender ikon launcher, ikon adaptif, dan splash screen **SaskaTV** dari folder `resources/`.
- Mengaktifkan **v1 & v2 signing** dengan alias **`AED`**, memverifikasi keberadaan **`META-INF/AED.SF`** dan **`META-INF/AED.RSA`**, lalu mengunggah hasil build **`SaskaTV-release.apk`** di tab **Artifacts** (dan otomatis melampirkannya ke **Releases** jika dipicu lewat tag `v*`).

---

## Deploy ke GitHub Pages

File konfigurasi: `.github/workflows/deploy-pages.yml`

1. Buka **Repository → Settings → Pages**.
2. Pada bagian **Build and deployment → Source**, pilih **GitHub Actions**.
3. Lakukan `push` ke branch `main` / `master` (atau jalankan manual lewat **Actions → Deploy SaskaTV to GitHub Pages → Run workflow**).
4. Situs **SaskaTV** akan otomatis terbit dengan path aset yang sudah disesuaikan dengan nama repository Anda.

> **Catatan untuk GitHub Pages / APK Mandiri:** Karena versi statis (GitHub Pages) dan APK Android tidak menjalankan server proxy Express lokal, pemutaran stream menggunakan koneksi langsung dari browser/WebView (HTTP cleartext tetap diizinkan di APK Android) serta fitur **Auto Scan Radio ID** otomatis terhubung langsung ke API publik Radio Browser.

---

## Lisensi & Hak Cipta

**SaskaTV @ 2026 | Aed Studio Creative**
