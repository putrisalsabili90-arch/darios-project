# Dario's Project — Game Brief v0.1

Tanggal: 29 Desember 2026
Status: konsep awal, disepakati bertahap oleh Jack D dan Dario

## Visi

Game interaktif open world 3D bergaya Disney/Pixar yang hidup, ramah, dan
terus berkembang lewat update berkala. Dunia dimulai dari air: laut adalah
fondasi utama, lalu daratan berupa pulau tumbuh di dalamnya.

## Keputusan yang sudah diambil

### Platform

- Mulai dari web dengan desain mobile-first, karena mayoritas pemain ada di HP.
- Alasan: pemain tinggal klik link tanpa install, dan update bisa dirilis
  cepat tanpa menunggu review toko aplikasi.
- Pintu ke Android tetap dibuka. Jika game ramai, versi web yang sama dapat
  dibungkus menjadi aplikasi Android pada tahap berikutnya.

### Dunia

- Open world yang dibangun modular per zona.
- Fondasi pertama adalah air, sebelum daratan.
- Bentuk dunia awal: laut mengelilingi pulau.
- Laut berfungsi sebagai batas alami dunia, sumber warna dan cahaya, serta
  ruang gameplay masa depan seperti berenang, perahu, memancing, dan
  menjelajah antar pulau.
- Versi pertama cukup satu pulau kecil yang hidup. Update berikutnya
  menambah zona baru seperti pulau, kota, hutan, pantai, atau dungeon tanpa
  membongkar zona lama.
- Quest, item, dan NPC dirancang berbasis data agar konten baru mudah
  ditambahkan.

### Arah grafis

- Gaya visual Disney/Pixar: karakter 3D membulat dan ramah, mata besar,
  ekspresi jelas, warna cerah dan hangat, pencahayaan lembut, bayangan halus.
- Referensi karakter: maskot Dario, tukang ledeng berkumis putih dengan topi
  merah berlogo D dan overall biru.
- Targetnya adalah gaya Pixar yang berjalan real-time dan ringan di browser
  HP, bukan render film. Model stylized yang bersih, material lembut, dan
  lighting yang diatur hemat adalah jalannya.
- Air adalah bintang visual pertama: biru toska jernih, buih putih lembut,
  kilau matahari di permukaan, dan gerakan ombak yang tenang.

## Milestone pertama: Prototype 0.1 "Air"

Tujuan: membuktikan rasa dunia dan performa sebelum daratan dibuat.

- Permukaan laut 3D bergaya Pixar dengan ombak animasi dan buih tepian.
- Langit, matahari, dan pencahayaan hangat.
- Kamera yang nyaman digerakkan dengan sentuhan di HP dan mouse di desktop.
- Pengukuran performa di HP: target gerakan halus tanpa membuat perangkat
  panas berlebihan.
- Belum ada daratan, karakter, atau quest pada milestone ini. Air dulu.

Kriteria selesai: membuka link di HP terasa "wah", air terlihat hidup,
kamera enak digerakkan, dan performa stabil.

## Milestone berikutnya (urutan tentatif)

1. Pulau pertama muncul dari laut: pasir, rumput, pohon, dan jalur sederhana.
2. Karakter Dario bisa berjalan dan berinteraksi di pulau.
3. NPC pertama dan quest sederhana pertama.
4. Sistem save, menu, dan pengaturan kualitas grafis.
5. Zona kedua sebagai update konten pertama.

## Pertanyaan terbuka

- Tema pulau pertama: desa nelayan, kota kecil, atau pulau fantasi?
- Aktivitas utama pemain: membantu warga (quest), membangun, bertani,
  memancing, bertarung, atau campuran?
- Apakah Dario adalah karakter utama yang dimainkan, atau pemandu/NPC?
- Nama resmi game dan nama pulaunya.
- Engine final, dipilih setelah prototype air membuktikan performa di HP.

## Prinsip pengembangan

- Kecil dulu, playable dulu, baru meluas.
- Setiap update harus bisa dimainkan, bukan hanya menambah janji.
- Performa di HP kelas menengah adalah batas desain, bukan pikiran belakangan.
- Semua keputusan besar dicatat di dokumen ini dan di-push ke repository.
