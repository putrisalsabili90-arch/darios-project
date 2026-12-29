# Dario's Project

Game interaktif open world 3D bergaya Disney/Pixar, dibangun bertahap dan
di-update berkala. Dunia dimulai dari air: laut adalah fondasi utama, lalu
daratan berupa pulau tumbuh di dalamnya.

## Mainkan prototype-nya

**Prototype 0.1 "Air"** — air murni dulu: laut jernih dengan ombak,
refraction, caustics di dasar pasir, buih, dan awan. Belum ada daratan,
pelampung, burung, ikan, atau karang. Air dulu, polos.

- Buka di browser HP atau desktop: https://putrisalsabili90-arch.github.io/darios-project/
- Seret untuk melihat sekeliling, cubit atau scroll untuk zoom.
- Ketuk air untuk membuat riak dan cipratan.
- Coba tombol mode senja untuk melihat laut berubah warna.

## Dokumen

- [Game Brief v0.1](docs/GAME_BRIEF.md) — visi, keputusan platform, arah
  grafis, dan urutan milestone.

## Status

- [x] Repository dan akses pengembangan
- [x] Game Brief v0.1
- [x] Prototype 0.1 "Air" — laut mengelilingi calon pulau
- [ ] Pulau pertama muncul dari laut
- [ ] Karakter Dario bisa berjalan dan berinteraksi
- [ ] NPC dan quest pertama
- [ ] Save, menu, dan pengaturan kualitas grafis
- [ ] Zona kedua sebagai update konten pertama

## Teknologi

Web mobile-first tanpa build step: HTML, CSS, dan JavaScript dengan
Three.js (WebGL). Shader air ditulis khusus agar gaya Pixar-nya terasa
tetapi tetap ringan di HP, lengkap dengan kualitas adaptif untuk perangkat
yang lebih lemah.
