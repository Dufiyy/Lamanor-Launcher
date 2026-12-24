'use strict';

const assert = require('assert');
const handler = require('../vercel-api/api/feedback');

function mockResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    ended: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { this.ended = true; return this; },
  };
}

async function run() {
  const healthReq = { method: 'GET' };
  const healthRes = mockResponse();
  await handler(healthReq, healthRes);
  assert.strictEqual(healthRes.statusCode, 200);
  assert.strictEqual(healthRes.body.ok, true);
  assert.strictEqual(healthRes.body.templateVersion, 'PATCH27');
  assert.strictEqual(healthRes.headers['x-lamanor-feedback-template'], 'PATCH27');
  assert.strictEqual(healthRes.body.embedTemplate, 'category-color-map-v5-compact-header');

  const now = new Date('2026-12-18T20:19:00.000Z');
  const sample = {
    refCode: '#LMN-A1B2',
    version: '0.0.1',
    category: 'Hata Bildirimi',
    subject: 'Mod ekranında görsel görünmüyor',
    description: 'Bazı modların görselleri yüklenmiyor.',
    discordId: '123456789012345678',
    diagnostics: 'Windows 11 • 16 GB RAM',
  };

  const red = handler.buildFeedbackEmbed(sample, now);
  assert.strictEqual(red.embed.title, '📨 Lamanor Launcher Geri Bildirim | #LMN-A1B2');
  assert.strictEqual(red.embed.color, 0xE05252);
  assert(red.embed.fields.some((x) => x.name === '📦 Sürüm' && x.inline === true));
  assert(red.embed.fields.some((x) => x.name === '🕒 Tarih / Saat' && x.inline === true));
  assert.strictEqual(red.embed.description, undefined, 'Eski embed giriş açıklaması kaldırılmalı.');
  assert(red.embed.fields.some((x) => x.name === '🐞 Hata Bildirimi'), 'Kategori başlığı doğrudan kategori adını göstermeli.');
  assert(!red.embed.fields.some((x) => /Geri Bildirim Kategorisi|Takip Kodu/.test(x.name)), 'Genel kategori etiketi ve yinelenen takip kodu kaldırılmalı.');
  assert(red.embed.fields[1].name === '\u200b' && red.embed.fields[1].inline === true, 'Sürüm ve tarih arasında boşluk alanı olmalı.');
  assert(red.embed.fields.some((x) => x.name === '📌 Konu Başlığı' && x.value === sample.subject));
  assert(red.embed.fields.some((x) => x.name === '📝 Detaylı Açıklama' && x.value === sample.description));
  assert(red.embed.fields.some((x) => x.name === '📬 İletişim Bilgileri' && x.value === '<@123456789012345678>' || x.name === '📬 İletişim Bilgileri' && x.value.includes('<@123456789012345678>')));
  assert.strictEqual(red.discordId, sample.discordId);
  assert.strictEqual(handler.normalizeDiscordId('<@123456789012345678>'), '123456789012345678');
  assert.throws(() => handler.normalizeDiscordId('dufiy#1234'), /17–20 rakam/);
  const noContact = handler.buildFeedbackEmbed({ category: 'Diğer', subject: 'Test', description: 'Açıklama' }, now);
  const noContactField = noContact.embed.fields.find((x) => x.name === '📬 İletişim Bilgileri');
  assert(noContactField && noContactField.value.includes('Discord ID paylaşılmadı'));
  assert.strictEqual(noContact.discordId, '');
  assert(red.embed.fields.some((x) => x.name === '🖼️ Fotoğraf ve Ekran Görüntüsü'));
  assert(red.embed.fields.some((x) => x.name === '🛠️ Teknik Tanılama Bilgileri'));
  const dateField = red.embed.fields.find((x) => x.name === '🕒 Tarih / Saat');
  assert(dateField && dateField.value.includes('18.12.2026'));
  assert(!dateField.value.includes('TSİ'), 'Tarih alanında TSİ eki bulunmamalı.');
  assert(red.embed.title.includes('#LMN-A1B2'), 'Takip kodu yalnızca başlıkta yer almalı.');
  assert(!red.embed.fields.some((x) => /Ek dosyalar|Görsel aşağıda görüntüleniyor|wallpaper_minecraft_pc_bundle/i.test(x.value)), 'Ek dosya adı veya gereksiz görsel açıklaması embed içinde kalmamalı.');

  const colors = [
    ['Özellik Önerisi', 0x3498DB],
    ['Performans / FPS', 0xF39C12],
    ['Tasarım / Arayüz', 0xFFFFFF],
    ['Mod Uyumluluğu', 0x2ECC71],
    ['bilinmeyen kategori', 0x87929D],
  ];
  for (const [category, expectedColor] of colors) {
    const built = handler.buildFeedbackEmbed({ ...sample, category }, now);
    assert.strictEqual(built.embed.color, expectedColor, `Renk eşleşmedi: ${category}`);
  }

  const oldClient = handler.buildFeedbackEmbed({
    message: 'Kategori: Hata Bildirimi\nKonu: Eski istemci\nAçıklama:\nEski biçimli mesaj',
    version: '0.0.1',
  }, now);
  assert(oldClient.embed.fields.some((x) => x.name === '🐞 Hata Bildirimi'));
  assert(!oldClient.embed.fields.some((x) => /Geri Bildirim Kategorisi|Takip Kodu/.test(x.name))); 

  // Exercise the HTTP handler with a mocked Discord fetch; no real webhook is called.
  process.env.DISCORD_WEBHOOK_URL = 'https://discord.com/api/webhooks/123456789012345678/test_token_value';
  const originalFetch = global.fetch;
  let capturedPayload;
  let capturedAttachmentName = '';
  global.fetch = async (_url, options) => {
    if (options.body instanceof FormData) {
      capturedPayload = JSON.parse(options.body.get('payload_json'));
      capturedAttachmentName = options.body.get('files[0]').name;
    } else {
      capturedPayload = JSON.parse(options.body);
    }
    return { ok: true, status: 200 };
  };

  try {
    const req = { method: 'POST', body: sample };
    const res = mockResponse();
    await handler(req, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.ok, true);
    assert.strictEqual(res.body.refCode, '#LMN-A1B2');
    assert.strictEqual(capturedPayload.embeds[0].color, 0xE05252);
    assert.strictEqual(capturedPayload.allowed_mentions.parse.length, 0);
    assert.deepStrictEqual(capturedPayload.allowed_mentions.users, ['123456789012345678']);

    const pngHeaderBase64 = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64');
    const imageReq = {
      method: 'POST',
      body: {
        ...sample,
        screenshot: {
          dataBase64: `data:image/png;base64,${pngHeaderBase64}`,
          fileName: 'launcher-ekran.png',
        },
      },
    };
    const imageRes = mockResponse();
    await handler(imageReq, imageRes);
    assert.strictEqual(imageRes.statusCode, 200);
    assert(capturedPayload.embeds[0].image.url === 'attachment://lamanor-gorsel.png');
    assert.strictEqual(capturedAttachmentName, 'lamanor-gorsel.png');
    const screenshotField = capturedPayload.embeds[0].fields.find((x) => x.name === '🖼️ Fotoğraf ve Ekran Görüntüsü');
    assert.strictEqual(screenshotField.value, '✅ Eklendi.');
    assert(!JSON.stringify(capturedPayload.embeds[0].fields).includes('launcher-ekran.png'), 'Görsel dosya adı embed alanlarına yazılmamalı.');
  } finally {
    global.fetch = originalFetch;
    delete process.env.DISCORD_WEBHOOK_URL;
  }

  console.log('Feedback Embed tests passed: compact category heading, tracking code de-duplication, version/date spacing, no TSİ suffix, category colors, Discord ID mention, API response, image attachment.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
