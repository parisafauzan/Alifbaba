# LAPORAN IMPLEMENTASI KEAMANAN APLIKASI ALIFBABA

**Penerapan Threat Modeling (STRIDE), RBAC & ABAC, OAuth 2.0 & OpenID Connect (OIDC), serta Encryption & Audit Trail**

---

## 1. Pendahuluan

Aplikasi **AlifBaBa** merupakan platform pembelajaran Islam interaktif berbasis web yang dibangun menggunakan **Next.js 14 (App Router)** dan **Supabase PostgreSQL**. Pada kondisi awal sebelum penguatan keamanan dilakukan, mekanisme autentikasi masih berjalan secara *standalone* dari sisi *client* dengan menyimpan password dalam bentuk *plaintext* di tabel `profiles` serta menyimpan data sesi dalam format JSON biasa pada cookie browser. Kondisi tersebut memiliki risiko keamanan apabila terjadi kebocoran data maupun manipulasi cookie dari sisi pengguna.

Pada tugas ini, dilakukan penerapan empat elemen keamanan utama secara terstruktur dan *step-by-step* tanpa merusak fungsi maupun alur penggunaan awal aplikasi, yaitu:
1. **Threat Modeling (STRIDE)** untuk memetakan alur data, *trust boundary*, dan daftar ancaman pada setiap aktor.
2. **RBAC dan ABAC** untuk mengatur hak akses berdasarkan peran (*role*) dan atribut kontekstual.
3. **OAuth 2.0 dan OpenID Connect (OIDC)** sebagai mekanisme autentikasi *Single Sign-On* (SSO) menggunakan Authorization Code Flow + PKCE (`S256`).
4. **Encryption dan Audit Trail** untuk mengamankan kredensial, sesi, data sensitif, serta mencatat seluruh aktivitas penting secara *tamper-evident*.

---

## 2. Identifikasi Seluruh Aktor yang Terlibat

Agar kebijakan keamanan mencakup keseluruhan sistem, seluruh aktor yang berinteraksi dengan AlifBaBa dipetakan ke dalam tabel berikut:

| No | Nama Aktor | Role / Identitas | Deskripsi Tugas & Halaman yang Diakses | Atribut Keamanan Utama |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Guest (Pengguna Publik)** | `guest` | Pengguna yang belum login. Hanya mengakses halaman landing (`/`), login (`/login`), registrasi siswa (`/register`), dan memulai proses SSO OIDC. | Tidak memiliki sesi; ditolak oleh middleware jika mencoba mengakses halaman internal. |
| 2 | **Student (Siswa)** | `student` | Pengguna yang belajar materi (`/learn`, `/hijaiyah`, `/iqro`, `/hadith`, `/stories`, `/quests`), berbelanja poin di `/shop`, melihat `/leaderboard`, dan mengelola `/account`. | `userId`, `is_active`, `teacher_id` (opsional, untuk membatasi lingkup leaderboard per kelas guru). |
| 3 | **Teacher (Pengajar)** | `teacher` | Pengguna pengajar yang memantau perkembangan siswa bimbingannya melalui `/dashboard` dan mengekspor laporan nilai ke Excel/PDF. | `userId`, `role = 'teacher'`, `is_active`. Hanya boleh melihat siswa dengan `profiles.teacher_id` miliknya. |
| 4 | **Superadmin (Admin)** | `superadmin` | Pengelola sistem yang mengakses `/admin` untuk menambah, mengubah, dan menghapus akun user, menghubungkan siswa ke guru, memantau progress global, serta membuka tab **Keamanan & Audit**. | `userId`, `role = 'superadmin'`, `is_active`. Dilindungi aturan agar tidak bisa menghapus/menonaktifkan akun sendiri. |
| 5 | **Identity Provider (IdP)** | `AlifBaBa OIDC Provider` | Layanan penerbit identitas pada alur OAuth 2.0 & OIDC lokal (`/api/oauth/authorize`, `/oauth/consent`, `/api/oauth/token`, `/api/oauth/userinfo`, `/.well-known/openid-configuration`). | Memvalidasi kredensial/persetujuan pengguna, PKCE (`S256`), `state`, dan `nonce`, lalu menerbitkan `id_token` serta `access_token`. |

---

## 3. Elemen 1: Threat Modeling (STRIDE)

### 3.1 Arsitektur Aliran Data (Data Flow Diagram) dan Trust Boundaries

Sebelum menentukan kontrol keamanan, aliran data aplikasi dipetakan ke dalam empat batas kepercayaan (*trust boundary*) sebagai berikut:

```text
[Trust Boundary 1: Client Browser - Zona Tidak Tepercaya]
  Aktor: Guest, Student, Teacher, Superadmin
  Komponen: Halaman UI (/login, /register, /learn, /dashboard, /admin, /oauth/consent)
        |
        |  (HTTPS / Cookie HttpOnly terenkripsi AES-256-GCM)
        v
[Trust Boundary 2: Next.js Edge Middleware - middleware.ts]
  Komponen: updateSession() -> dekripsi token sesi & cek ROUTE_PERMISSIONS
        |
        v
[Trust Boundary 3: Next.js Server API & Security Layer - Zona Tepercaya]
  - API Auth (/api/auth/login, register, logout, me)
  - API OAuth 2.0 & OIDC (/api/oauth/*, /api/auth/oidc/*)
  - Policy Engine: RBAC (rbac.ts) + ABAC (abac.ts)
  - Kriptografi: scrypt + AES-256-GCM + HMAC-SHA256 (crypto.ts)
  - Audit Logger: SHA-256 Hash Chain (audit.ts)
        |                               |
        v                               v
[Trust Boundary 4A: Database]     [Trust Boundary 4B: Audit Store]
  Supabase PostgreSQL               File Log Server Lokal
  (profiles, user_progress, dll.)   (data/audit-logs.jsonl)
```

### 3.2 Langkah-Langkah Threat Modeling (Step-by-Step)
1. **Identifikasi Aset Kritis:** Kredensial user (`password`), token sesi (`alifbaba_session`), kode dan token OAuth/OIDC (`authorization_code`, `code_verifier`, `id_token`), data progress nilai siswa, dan log aktivitas (`audit_logs`).
2. **Pemetaan Alur Data:** Memastikan proses sensitif seperti login, registrasi, CRUD user admin, pengambilan data siswa guru, dan pemeriksaan audit tidak lagi dijalankan langsung dari browser ke Supabase, melainkan melewati API server.
3. **Analisis Ancaman dengan Metode STRIDE:** Mengidentifikasi potensi serangan pada setiap kategori (**Spoofing**, **Tampering**, **Repudiation**, **Information Disclosure**, **Denial of Service**, dan **Elevation of Privilege**) untuk seluruh aktor.
4. **Penentuan Mitigasi:** Menghubungkan setiap temuan ancaman ke kontrol nyata yang diimplementasikan pada kode program.

### 3.3 Tabel Analisis Ancaman STRIDE

| Kategori | ID | Ancaman yang Teridentifikasi | Aktor Terkait | Dampak | Mitigasi yang Diterapkan | Lokasi Implementasi |
| :--- | :---: | :--- | :--- | :---: | :--- | :--- |
| **Spoofing** | S-01 | Pemalsuan cookie `alifbaba_session` di browser untuk menyamar sebagai `teacher` atau `superadmin`. | Guest, Student | Tinggi | Cookie sesi dienkripsi dan diautentikasi dengan **AES-256-GCM** (`HttpOnly`, `SameSite=Lax`) di server sehingga tidak dapat dibaca maupun diubah lewat browser. | `lib/security/session-token.ts`, `lib/supabase/middleware.ts` |
| **Spoofing** | S-02 | Serangan CSRF atau pemalsuan identitas pada saat login ulang lewat OAuth/OIDC callback. | Guest, IdP | Tinggi | Penggunaan parameter `state` yang disimpan pada cookie terenkripsi `alifbaba_oidc_tx`, pengecekan `nonce`, dan verifikasi tanda tangan JWT `id_token`. | `lib/security/oidc.ts`, `app/api/auth/oidc/callback/route.ts` |
| **Tampering** | T-01 | Penyadapan `authorization_code` OAuth saat redirect untuk ditukar menjadi token oleh pihak lain. | Guest, IdP | Tinggi | Penerapan **PKCE (`S256`)** yang mencocokkan `SHA-256(code_verifier)` dengan `code_challenge`, serta kode otorisasi dibatasi *single-use* dan masa berlaku 120 detik. | `app/api/oauth/authorize/route.ts`, `app/api/oauth/token/route.ts` |
| **Tampering** | T-02 | Perubahan atau penghapusan catatan Audit Trail secara manual untuk menghilangkan jejak aktivitas. | Superadmin, Penyerang | Sedang | Penerapan **SHA-256 Hash Chain** (`prev_hash` dan `entry_hash`) pada setiap baris log serta fitur verifikasi integritas rantai hash di panel admin. | `lib/security/audit.ts`, `components/admin/security-center.tsx` |
| **Repudiation** | R-01 | Pengajar atau Admin menyangkal pernah mengekspor data siswa, mengubah role, atau menghapus akun pengguna. | Teacher, Superadmin | Sedang | Setiap aksi penting (login sukses/gagal, OIDC, CRUD user, ekspor Excel/PDF, pembelian shop, akses ditolak) dicatat dengan identitas aktor, role, waktu, IP, user-agent, dan `entry_hash`. | `lib/security/audit.ts`, `app/api/audit/route.ts` |
| **Information Disclosure** | I-01 | Kebocoran database `profiles` membuat password pengguna terbaca secara langsung karena tersimpan *plaintext*. | Semua Aktor | Kritis | Password di-hash memakai **`scrypt` + 16-byte random salt** dengan `timingSafeEqual`. Endpoint `/api/auth/me`, `/api/auth/login`, dan `/api/admin/users` menyaring field `password` agar tidak dikirim ke browser. | `lib/security/crypto.ts`, `app/api/auth/login/route.ts`, `app/api/auth/me/route.ts` |
| **Information Disclosure** | I-02 | Pengajar A dapat membaca nilai atau daftar siswa yang bukan bimbingannya (milik Pengajar B). | Teacher | Tinggi | Endpoint `/api/teacher/students` menegakkan filter `teacher_id = session.userId` di server dengan evaluasi `ABAC-03-TEACHER-CLASS-SCOPE`. | `lib/security/abac.ts`, `app/api/teacher/students/route.ts` |
| **Denial of Service** | D-01 | Superadmin tidak sengaja menghapus/menonaktifkan akunnya sendiri, atau akun yang sudah dinonaktifkan tetap bisa masuk. | Student, Teacher, Superadmin | Sedang | Policy `ABAC-05` melarang superadmin menghapus dirinya sendiri, `ABAC-06` melarang menonaktifkan dirinya sendiri, dan `ABAC-01` menolak akun dengan `is_active = false`. | `lib/security/abac.ts`, `app/api/admin/users/route.ts` |
| **Elevation of Privilege** | E-01 | Siswa atau Guest memanggil langsung API `/api/admin/users` atau `/api/audit` untuk mengubah role atau melihat log sistem. | Guest, Student | Kritis | Semua endpoint sensitif wajib melewati `authorizeAccess()` (RBAC + ABAC) di server. Jika tidak berhak, API mengembalikan `403 Forbidden` dan mencatat event `DENY` ke Audit Trail. | `lib/security/policy.ts`, `app/api/admin/users/route.ts`, `app/api/audit/route.ts` |

---

## 4. Elemen 2: RBAC dan ABAC

Agar pengendalian akses berjalan konsisten di level halaman maupun API server, sistem menggabungkan **Role-Based Access Control (RBAC)** sebagai lapisan pertama dan **Attribute-Based Access Control (ABAC)** sebagai lapisan kedua melalui fungsi terpusat `authorizeAccess()` di `lib/security/policy.ts`.

### 4.1 Langkah Implementasi RBAC & ABAC (Step-by-Step)
1. **Mendefinisikan Matriks Role & Permission (`lib/security/rbac.ts`):**
   Memetakan seluruh *permission* ke masing-masing peran (`guest`, `student`, `teacher`, `superadmin`) dalam konstanta `RBAC_ROLE_PERMISSIONS`, serta memetakan prefix URL halaman pada `ROUTE_PERMISSIONS`.
2. **Membuat Policy Decision Point ABAC (`lib/security/abac.ts`):**
   Menyusun fungsi `evaluateAbac(subject, permission, resource, environment)` yang mengevaluasi atribut subjek (`userId`, `role`, `isActive`, `teacherId`, `authMethod`), atribut objek (`ownerId`, `teacherId`, `isActiveTarget`), serta konteks aksi.
3. **Menggabungkan PEP di `lib/security/policy.ts`:**
   Fungsi `authorizeAccess()` memeriksa RBAC terlebih dahulu (`evaluateRbac`), lalu apabila lolos dilanjutkan ke pengecekan kontekstual ABAC (`evaluateAbac`).
4. **Menegakkan Policy di Middleware & API Server:**
   * Pada `lib/supabase/middleware.ts`, setiap request ke route terproteksi didekripsi tokennya lalu dicek terhadap `ROUTE_PERMISSIONS` dan `authorizeAccess()`.
   * Pada `/api/admin/users`, `/api/teacher/students`, `/api/audit`, dan `/api/security/demo-crypto`, setiap request dicek ulang di server sebelum mengakses database.

### 4.2 Matriks RBAC untuk Seluruh Aktor

| Hak Akses / Permission | Guest | Student | Teacher | Superadmin |
| :--- | :---: | :---: | :---: | :---: |
| Akses halaman publik, login, registrasi (`public:read`, `auth:*`) | Ya | Ya (OIDC) | Ya (OIDC) | Ya (OIDC) |
| Akses materi belajar (`learn:read`: `/learn`, `/hijaiyah`, `/iqro`, `/hadith`, `/stories`, `/quests`) | Tidak | Ya | Ya | Tidak |
| Baca & simpan progress belajar sendiri (`progress:read_own`, `progress:write_own`) | Tidak | Ya | Tidak | Tidak |
| Belanja item poin di toko (`shop:purchase`) | Tidak | Ya | Ya | Tidak |
| Melihat papan peringkat (`leaderboard:read`) | Tidak | Ya | Ya | Tidak |
| Melihat & ubah profil sendiri (`account:read_own`, `account:update_own`) | Tidak | Ya | Ya | Ya |
| Dashboard pengajar & pantau siswa bimbingan (`teacher:dashboard_read`, `teacher:students_read_assigned`, `teacher:report_export`) | Tidak | Tidak | Ya | Tidak |
| Manajemen seluruh user & progress (`admin:dashboard_read`, `admin:users_*`, `admin:progress_read_all`, `admin:report_export`) | Tidak | Tidak | Tidak | Ya |
| Akses Audit Trail & uji kriptografi (`security:audit_read`, `security:audit_verify`, `security:crypto_inspect`) | Tidak | Tidak | Tidak | Ya |

### 4.3 Daftar Aturan ABAC yang Diterapkan

| Kode Policy | Atribut yang Diperiksa | Aturan Keputusan |
| :--- | :--- | :--- |
| `ABAC-01-ACTIVE-ACCOUNT` | `subject.isActive` | Menolak akses apabila akun berstatus nonaktif (`is_active = false`). |
| `ABAC-02-RESOURCE-OWNERSHIP` | `subject.userId`, `subject.role`, `resource.ownerId` | Aktor selain `superadmin` hanya dapat mengakses atau memodifikasi data milik dirinya sendiri. |
| `ABAC-03-TEACHER-CLASS-SCOPE` | `subject.role`, `subject.userId`, `resource.teacherId` | Aktor `teacher` hanya dapat membaca dan mengekspor siswa yang memiliki `teacher_id` sesuai ID pengajar tersebut. |
| `ABAC-04-LEADERBOARD-TENANCY` | `subject.role`, `subject.teacherId`, `resource.teacherId` | Siswa yang terikat pada guru tertentu hanya melihat peringkat teman satu kelas bimbingannya. |
| `ABAC-05-ADMIN-SELF-DELETE-GUARD` | `subject.userId`, `resource.ownerId` | Mencegah `superadmin` menghapus akunnya sendiri yang sedang aktif. |
| `ABAC-06-ADMIN-SELF-LOCKOUT-GUARD` | `subject.userId`, `resource.ownerId`, `resource.isActiveTarget` | Mencegah `superadmin` menonaktifkan akunnya sendiri. |
| `ABAC-07-SECURITY-ADMIN-ONLY` | `subject.role`, `permission` | Membatasi pembacaan Audit Trail dan uji enkripsi hanya untuk `superadmin` aktif. |

---

## 5. Elemen 3: OAuth 2.0 dan OpenID Connect (OIDC)

Untuk memfasilitasi autentikasi standar industri tanpa ketergantungan pada konfigurasi layanan eksternal saat demo lokal, dibangun alur **OAuth 2.0 Authorization Code Flow dengan PKCE (`S256`)** dan **OpenID Connect (OIDC) Core 1.0** pada aplikasi AlifBaBa. Login OIDC ini berjalan berdampingan dengan form login username/password lama sehingga alur awal tetap terjaga.

### 5.1 Langkah Implementasi OAuth 2.0 & OIDC (Step-by-Step)
1. **Menyediakan Endpoint Discovery & JWKS:**
   * `GET /.well-known/openid-configuration` (`app/.well-known/openid-configuration/route.ts`) mengembalikan metadata standar OIDC (*issuer*, *authorization_endpoint*, *token_endpoint*, *userinfo_endpoint*, *jwks_uri*, dukungan PKCE `S256`, serta daftar *scopes* `openid profile email role`).
   * `GET /api/oauth/jwks` (`app/api/oauth/jwks/route.ts`) menyediakan metadata kunci verifikasi token.
2. **Inisiasi Login oleh Relying Party (`GET /api/auth/oidc/login`):**
   * Ketika pengguna menekan tombol **"Masuk dengan OAuth 2.0 / OIDC SSO"** di halaman `/login`, server membuat nilai acak `state` (anti-CSRF), `nonce` (anti-replay `id_token`), `code_verifier`, dan `code_challenge = BASE64URL(SHA256(code_verifier))`.
   * Parameter transaksi (`state`, `nonce`, `codeVerifier`) disegel menggunakan `AES-256-GCM` ke dalam cookie `HttpOnly` bernama `alifbaba_oidc_tx`, lalu browser diarahkan ke `/api/oauth/authorize`.
3. **Validasi Permintaan Otorisasi (`GET /api/oauth/authorize`):**
   * Endpoint memeriksa kelengkapan `client_id` (`alifbaba-web-client`), `response_type=code`, `redirect_uri`, `scope` harus memuat `openid`, `code_challenge_method=S256`, `state`, dan `nonce`, lalu meneruskan ke halaman persetujuan `/oauth/consent`.
4. **Halaman Login & Consent IdP (`/oauth/consent` & `POST /api/oauth/consent`):**
   * Menampilkan detail *client* dan *scope* yang diminta (`openid`, `profile`, `email`, `role`).
   * Pengguna dapat login dengan kredensial akun AlifBaBa atau menggunakan tombol uji cepat per aktor (`siswa1`, `guru1`, `admin`).
   * Jika user menekan **Izinkan & Masuk**, server menerbitkan `authorization_code` terenkripsi `AES-256-GCM` (berlaku 120 detik, *single-use* `jti`). Jika menekan **Tolak**, event `OIDC_CONSENT_DENIED` dicatat ke Audit Trail dan dikembalikan dengan `error=access_denied`.
5. **Penukaran Kode & Verifikasi Callback (`POST /api/oauth/token`, `GET /api/oauth/userinfo`, `GET /api/auth/oidc/callback`):**
   * Callback memeriksa kecocokan `state` terhadap cookie `alifbaba_oidc_tx`, memvalidasi `authorization_code` beserta **PKCE `code_verifier`**, memverifikasi tanda tangan JWT `id_token` (`HS256`) dan klaim `iss`, `aud`, `exp`, serta `nonce`.
   * Setelah valid, server membuat sesi `alifbaba_session` (`authMethod: "oidc"`), mencatat event `AUTH_OIDC_LOGIN_SUCCESS` ke Audit Trail, lalu mengarahkan aktor sesuai role-nya (`/learn` untuk `student`, `/dashboard` untuk `teacher`, `/admin` untuk `superadmin`).

---

## 6. Elemen 4: Encryption dan Audit Trail

### 6.1 Langkah Implementasi Encryption (Step-by-Step)
1. **Password Hashing dengan `scrypt` (`lib/security/crypto.ts`):**
   * Password baru (saat registrasi siswa di `/api/auth/register` maupun tambah/ubah user di `/api/admin/users`) di-hash dengan `crypto.scryptSync(password, salt16Bytes, 64)` dalam format `scrypt$<saltHex>$<hashHex>`.
   * Proses pengecekan password (`verifyPassword`) menggunakan `crypto.timingSafeEqual` agar aman terhadap serangan *timing*.
   * **Migrasi Otomatis Akun Lama (*Lazy Migration*):** Akun lama yang password-nya masih *plaintext* di database tetap bisa login di `/api/auth/login` atau `/api/oauth/consent`. Ketika password cocok pertama kali, server langsung meng-hash password tersebut dengan `scrypt` dan menyimpannya ke tabel `profiles`.
   * Untuk menjaga kompatibilitas kolom tabel `profiles` pada database Supabase yang sudah berjalan, query di `/api/auth/login` dan `/api/auth/me` menggunakan `.select("*")` dan selalu mengganti field `password` menjadi `"[REDACTED]"` sebelum respons dikirim ke browser.
2. **Enkripsi Cookie Sesi & Data Sensitif dengan `AES-256-GCM`:**
   * `lib/security/session-token.ts` memakai **Web Crypto API (`crypto.subtle`)** agar bisa berjalan di Edge Middleware dan Node.js API. Payload sesi (`userId`, `username`, `role`, `email`, `teacherId`, `isActive`, `authMethod`, `iat`, `exp`) dienkripsi menjadi format `v1.<iv_base64url>.<ciphertext_and_tag_base64url>`.
   * `lib/security/crypto.ts` menyediakan `encryptAES256GCM()` dan `decryptAES256GCM()` (format `enc:v1:<ivHex>:<authTagHex>:<ciphertextHex>`) untuk menyandikan data sensitif, transaksi OIDC, kode otorisasi, dan konteks sensitif pada Audit Trail.

### 6.2 Langkah Implementasi Audit Trail (Step-by-Step)
1. **Desain Struktur & Hash Chain (`lib/security/audit.ts`):**
   * Setiap kejadian mencatat: `id`, `timestamp`, `actor_id`, `actor_username`, `actor_role`, `auth_method`, `action`, `resource_type`, `resource_id`, `decision` (`ALLOW`/`DENY`), `policy_id`, `status` (`SUCCESS`/`FAILURE`/`BLOCKED`), `ip_address`, `user_agent`, `details`, `prev_hash`, dan `entry_hash`.
   * Nilai `entry_hash` dihitung dengan `SHA-256` dari isi log + `prev_hash` entri sebelumnya (dimulai dari `GENESIS_ALIFBABA_AUDIT_CHAIN_V1`), membentuk rantai hash yang mendeteksi modifikasi (*tamper-evident*).
2. **Penyimpanan Hibrida untuk Demo Lokal & Supabase:**
   * Setiap log ditulis secara berurutan ke file server lokal `data/audit-logs.jsonl` agar langsung bisa didemokan tanpa hambatan konfigurasi, dan dikirim secara *best-effort* ke tabel `public.audit_logs` apabila skema SQL `supabase/3-security-audit.sql` sudah dijalankan.
3. **Integrasi Logging pada Seluruh Aktor:**
   * **Guest:** Login gagal (`AUTH_LOGIN_FAILED`), registrasi siswa (`AUTH_REGISTER_SUCCESS`), OIDC consent ditolak (`OIDC_CONSENT_DENIED`), akses API terlarang (`403`).
   * **Student:** Login password/OIDC, logout, pembelian item di `/shop` (`SHOP_PURCHASE`), percobaan akses endpoint admin/audit (`DENY`).
   * **Teacher:** Login/logout, melihat daftar siswa bimbingan (`TEACHER_STUDENTS_VIEW`), ekspor laporan (`REPORT_EXPORT_EXCEL`, `REPORT_EXPORT_PDF`).
   * **Superadmin:** Login/logout, CRUD user (`ADMIN_USER_CREATE`, `ADMIN_USER_UPDATE`, `ADMIN_USER_DELETE`), guard ABAC (`ADMIN_USER_DELETE_DENIED`), ekspor data (`ADMIN_REPORT_EXPORT_*`), serta uji enkripsi (`CRYPTO_INSPECT`).
4. **Antarmuka Audit & Verifikasi (`components/admin/security-center.tsx`):**
   * Pada halaman `/admin` ditambahkan tab ke-5 **Keamanan & Audit** khusus `superadmin` untuk melihat Live Audit Trail, memfilter keputusan `ALLOW`/`DENY`, memverifikasi keutuhan rantai SHA-256, melihat matriks RBAC, serta menguji langsung enkripsi `AES-256-GCM` & `scrypt`.

### 6.3 Perlindungan terhadap Clickjacking
1. **Menambahkan HTTP security headers (`next.config.mjs`):**
   * Header `Content-Security-Policy` dengan direktif `frame-ancestors 'none'` melarang halaman aplikasi ditampilkan di dalam frame oleh situs lain.
   * Header `X-Frame-Options: DENY` ditambahkan sebagai perlindungan tambahan untuk browser lama yang belum mendukung direktif `frame-ancestors`.
   * Aturan diterapkan ke seluruh path aplikasi melalui konfigurasi `headers()` Next.js.
2. **Pengujian:**
   * Jalankan aplikasi, lalu periksa respons halaman melalui tab **Network** pada Developer Tools browser.
   * Pastikan respons memiliki `Content-Security-Policy: frame-ancestors 'none'` dan `X-Frame-Options: DENY`. Pengujian ini memastikan browser menerima instruksi agar halaman tidak dapat dimuat di dalam frame.

---

## 7. Panduan Pengujian & Demo Lokal (Step-by-Step)

1. **Menjalankan Aplikasi Secara Lokal:**
   * Pastikan file `.env.local` berisi `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   * *(Opsional)* Jalankan isi `supabase/3-security-audit.sql` di Supabase SQL Editor jika ingin tabel `audit_logs` ikut tersimpan di PostgreSQL Supabase.
   * Jalankan perintah `npm run dev` pada terminal lalu buka `http://localhost:3000`.

2. **Skenario Uji 1 — Login & Lazy Hashing (`Student`, `Teacher`, `Superadmin`):**
   * Buka `http://localhost:3000/login`.
   * Masuk sebagai siswa (`siswa1` beserta password yang terdaftar di tabel `profiles`), lalu buka menu belajar atau `/shop` dan lakukan pembelian item.
   * Logout, lalu periksa bahwa password di database telah ter-upgrade ke format `scrypt$...` tanpa mengganggu proses login.

3. **Skenario Uji 2 — Alur OAuth 2.0 & OpenID Connect (PKCE):**
   * Buka `http://localhost:3000/.well-known/openid-configuration` untuk menunjukkan metadata OIDC Discovery.
   * Kembali ke `/login`, klik **Masuk dengan OAuth 2.0 / OIDC SSO**.
   * Pada halaman `/oauth/consent`, pilih salah satu aktor (misalnya `guru1`) lalu klik **Izinkan & Masuk (Authorize)** sehingga diarahkan ke `/dashboard`.

4. **Skenario Uji 3 — Pengujian RBAC & ABAC:**
   * Saat login sebagai **Pengajar (`guru1`)** di `/dashboard`, verifikasi bahwa siswa yang tampil hanya siswa dengan `teacher_id` milik `guru1` (`ABAC-03`). Klik **Export → Excel/PDF** untuk mencatat event ekspor.
   * Coba buka `/admin` menggunakan akun `guru1` atau `siswa1` → middleware otomatis menolak dan mengarahkan kembali ke halaman perannya.
   * Saat login sebagai `siswa1`, coba akses `http://localhost:3000/api/audit` → server mengembalikan `403 Forbidden` dan mencatat event `AUDIT_LOG_READ_DENIED`.

5. **Skenario Uji 4 — Pengujian Encryption & Audit Trail (`Superadmin`):**
   * Login sebagai `admin` → buka `/admin` → pilih tab **Keamanan & Audit**.
   * Perlihatkan daftar aktivitas seluruh aktor pada tabel **Live Audit Trail** beserta status hijau **Integritas SHA-256 Hash Chain terverifikasi**.
   * Uji fitur **Uji Enkripsi (AES-256-GCM & scrypt)** dengan memasukkan teks email dan password contoh untuk melihat hasil *ciphertext* `enc:v1:...`, hasil dekripsi, dan hash `scrypt` secara langsung.

---

## 8. Kesimpulan

Keempat elemen keamanan—**Threat Modeling (STRIDE)**, **RBAC dan ABAC**, **OAuth 2.0 dan OpenID Connect**, serta **Encryption dan Audit Trail**—telah berhasil diimplementasikan secara menyeluruh pada aplikasi **AlifBaBa** untuk seluruh aktor yang terlibat. Pendekatan server-side melalui Next.js API Routes, Edge Middleware dengan cookie `HttpOnly` terenkripsi `AES-256-GCM`, hashing `scrypt` dengan *lazy migration*, OIDC PKCE `S256`, dan pencatatan Audit Trail berbasis *SHA-256 hash chain* membuat aplikasi siap didemokan secara lokal dengan tetap mempertahankan seluruh fungsi dan alur pembelajaran awal.
