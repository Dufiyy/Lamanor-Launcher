# Lamanor Feedback API — PATCH 27

1. Bu paketteki `api/feedback.js` dosyasını GitHub'daki Vercel projesinin `api/feedback.js` dosyasıyla değiştirin.
2. `DISCORD_WEBHOOK_URL` Environment Variable değerini değiştirmeyin veya bu dosyaya eklemeyin.
3. `main` branch'ine commit edin ve Vercel Production deployment'ın `Ready` olmasını bekleyin.
4. Şu adresi GET ile test edin: `https://lamanor-feedback-api.vercel.app/api/feedback`
5. Beklenen alanlar: `templateVersion: PATCH27`, `embedTemplate: category-color-map-v5-compact-header`.

Bu sürümde kategori adı doğrudan gösterilir; genel `Geri Bildirim Kategorisi` alanı yoktur. Takip kodu yalnızca Embed başlığında kalır. Tarih/saat `Europe/Istanbul` olarak hesaplanır, fakat `(TSİ)` eki gösterilmez.
