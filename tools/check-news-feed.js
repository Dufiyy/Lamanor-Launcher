const fs = require('fs');
const path = require('path');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'remote-config.json'), 'utf8'));
const owner = encodeURIComponent(cfg.owner), repo = encodeURIComponent(cfg.repo), branch = encodeURIComponent(cfg.branch || 'main');
const file = String(cfg.newsPath || 'updates/news.json').split('/').map(encodeURIComponent).join('/');
const urls = [`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${file}`];
(async () => {
  const errors = [];
  for (const base of urls) {
    try {
      const url = base + (base.includes('?') ? '&' : '?') + '_lamanor_test=' + Date.now();
      const response = await fetch(url, { headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache', 'User-Agent': 'Lamanor-Launcher-Diagnostics' }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (data.schemaVersion !== 1 || !Array.isArray(data.items)) throw new Error('JSON şeması geçersiz: schemaVersion=1 ve items[] gerekli.');
      const items = data.items.filter(x => x && typeof x.title === 'string' && x.title.trim());
      console.log(`[OK] ${new URL(base).hostname} erişilebilir.`);
      console.log(`[OK] schemaVersion=${data.schemaVersion}, duyuru=${items.length}, updatedAt=${data.updatedAt || 'yok'}`);
      items.slice(0, 5).forEach((item, i) => console.log(`  ${i + 1}. ${item.title}`));
      console.log('SONUÇ: Bu bilgisayardan canlı duyuru JSON dosyası okunabiliyor.');
      process.exit(0);
    } catch (e) {
      errors.push(`${new URL(base).hostname}: ${e.message}`);
      console.error(`[HATA] ${errors[errors.length - 1]}`);
    }
  }
  console.error('SONUÇ: Hiçbir yayın kaynağına erişilemedi. DNS, güvenlik duvarı, proxy veya internet bağlantısını kontrol edin.');
  process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
