'use strict';

const MAX_MESSAGE_LENGTH = 3500;
const MAX_DESCRIPTION_LENGTH = 1000;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const API_TEMPLATE_VERSION = 'PATCH27';

const CATEGORY_STYLES = Object.freeze({
  'Hata Bildirimi': {
    emoji: '🐞',
    color: 0xE05252,
    label: 'Hata Bildirimi',
  },
  'Özellik Önerisi': {
    emoji: '💡',
    color: 0x3498DB,
    label: 'Özellik Önerisi',
  },
  'Performans / FPS': {
    emoji: '⚡',
    color: 0xF39C12,
    label: 'Performans / FPS',
  },
  'Tasarım / Arayüz': {
    emoji: '🎨',
    color: 0xFFFFFF,
    label: 'Tasarım / Arayüz',
  },
  'Mod Uyumluluğu': {
    emoji: '🧩',
    color: 0x2ECC71,
    label: 'Mod Uyumluluğu',
  },
  'Diğer': {
    emoji: '📨',
    color: 0x87929D,
    label: 'Diğer',
  },
});

function cleanText(value, maxLength = 500) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

function readLegacyField(message, label) {
  const safeLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = String(message || '').match(new RegExp(`^${safeLabel}:\\s*(.*)$`, 'mi'));
  return match ? cleanText(match[1], 500) : '';
}

function readLegacyBlock(message, label, maxLength) {
  const lines = String(message || '').split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^${label}:\\s*$`, 'i').test(line.trim()) || new RegExp(`^${label}:\\s+`, 'i').test(line.trim()));
  if (start < 0) return '';
  const firstLine = lines[start].replace(new RegExp(`^${label}:\\s*`, 'i'), '').trim();
  const collected = firstLine ? [firstLine] : [];
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^(İletişim|Takip kodu|Sistem bilgisi|Tanılama özeti):/i.test(lines[index].trim())) break;
    collected.push(lines[index]);
  }
  return cleanText(collected.join('\n'), maxLength);
}

function normalizeDiscordId(value) {
  const raw = cleanText(value, 32);
  if (!raw) return '';
  const match = raw.match(/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/);
  if (!match) {
    const error = new Error('Discord ID 17–20 rakamdan oluşmalı. Kullanıcı adını değil, Kullanıcı Kimliğini girin.');
    error.statusCode = 400;
    throw error;
  }
  return match[1] || match[2];
}

function makeTrackingCode(value, message) {
  let candidate = cleanText(value, 40) || readLegacyField(message, 'Takip kodu');
  candidate = candidate.replace(/^#/, '').toUpperCase();
  if (/^LMN-[A-Z0-9-]{4,24}$/.test(candidate)) return `#${candidate}`;
  const random = require('crypto').randomBytes(3).toString('hex').toUpperCase();
  return `#LMN-${random}`;
}

function formatIstanbulDate(date) {
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function buildFeedbackEmbed(input, now = new Date()) {
  const body = input && typeof input === 'object' ? input : {};
  const legacyMessage = cleanText(body.message, MAX_MESSAGE_LENGTH);
  const requestedCategory = cleanText(body.category || readLegacyField(legacyMessage, 'Kategori'), 80);
  const style = CATEGORY_STYLES[requestedCategory] || CATEGORY_STYLES['Diğer'];
  const category = style.label;
  const trackingCode = makeTrackingCode(body.refCode, legacyMessage);
  const version = cleanText(body.version, 40) || 'Bilinmiyor';
  const subject = cleanText(body.subject || readLegacyField(legacyMessage, 'Konu'), 100) || 'Başlık belirtilmedi';
  const description = cleanText(body.description, MAX_DESCRIPTION_LENGTH)
    || readLegacyBlock(legacyMessage, 'Açıklama', MAX_DESCRIPTION_LENGTH)
    || (legacyMessage && !/^Kategori:|^Konu:/m.test(legacyMessage) ? legacyMessage : 'Açıklama belirtilmedi.');
  const discordId = normalizeDiscordId(body.discordId || readLegacyField(legacyMessage, 'Discord ID'));
  const diagnostics = cleanText(body.diagnostics, 1000);
  const hasScreenshot = Boolean(body.screenshot && typeof body.screenshot === 'object' && body.screenshot.dataBase64);

  const embed = {
    title: `📨 Lamanor Launcher Geri Bildirim | ${trackingCode}`,
    author: { name: '🌿 LAMANOR LAUNCHER  •  GERİ BİLDİRİM MERKEZİ' },
    color: style.color,
    fields: [
      {
        name: '📦 Sürüm',
        value: `\`${version}\``,
        inline: true,
      },
      {
        // A zero-width field creates a deliberate visual gap between
        // version and timestamp without repeating the tracking code.
        name: '\u200b',
        value: '\u200b',
        inline: true,
      },
      {
        name: '🕒 Tarih / Saat',
        value: `\`${formatIstanbulDate(now)}\``,
        inline: true,
      },
      {
        // Show the actual category directly; omit the generic label.
        name: `${style.emoji} ${category}`,
        value: '\u200b',
        inline: false,
      },
      {
        name: '📌 Konu Başlığı',
        value: subject,
        inline: false,
      },
      {
        name: '📝 Detaylı Açıklama',
        value: description || 'Açıklama belirtilmedi.',
        inline: false,
      },
      {
        name: '📬 İletişim Bilgileri',
        value: discordId ? `👤 <@${discordId}>` : '🔕 Discord ID paylaşılmadı.',
        inline: false,
      },
      {
        name: '🖼️ Fotoğraf ve Ekran Görüntüsü',
        value: hasScreenshot
          ? '✅ Eklendi.'
          : '📭 Eklenmedi.',
        inline: false,
      },
    ],
    footer: {
      text: '🌿 Lamanor Launcher  •  Geri Bildirim Merkezi',
    },
    timestamp: now.toISOString(),
  };

  if (diagnostics) {
    embed.fields.push({
      name: '🛠️ Teknik Tanılama Bilgileri',
      value: diagnostics,
      inline: false,
    });
  }

  return {
    embed,
    category,
    trackingCode,
    discordId,
  };
}

function decodeScreenshot(screenshot) {
  if (!screenshot || typeof screenshot !== 'object' || !screenshot.dataBase64) return null;

  const dataUrl = String(screenshot.dataBase64);
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i);
  if (!match) {
    const error = new Error('Görsel PNG, JPEG veya WEBP data URL biçiminde olmalı.');
    error.statusCode = 400;
    throw error;
  }

  const declaredMime = match[1].toLowerCase();
  const encoded = match[2];
  if (encoded.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 8) {
    const error = new Error('Görsel 2 MB sınırını aşıyor.');
    error.statusCode = 413;
    throw error;
  }

  const buffer = Buffer.from(encoded, 'base64');
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) {
    const error = new Error('Görsel 2 MB sınırını aşıyor veya boş.');
    error.statusCode = 413;
    throw error;
  }

  let actualMime = '';
  let extension = '';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    actualMime = 'image/png'; extension = 'png';
  } else if (buffer.length >= 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
    actualMime = 'image/jpeg'; extension = 'jpg';
  } else if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    actualMime = 'image/webp'; extension = 'webp';
  }

  if (!actualMime || actualMime !== declaredMime) {
    const error = new Error('Görselin dosya içeriği ile biçim bilgisi eşleşmiyor.');
    error.statusCode = 400;
    throw error;
  }

  // Keep the uploaded attachment name generic: Discord should not expose
  // the user's local wallpaper/screenshot filename in the message UI.
  return {
    buffer,
    mime: actualMime,
    fileName: `lamanor-gorsel.${extension}`,
  };
}

function validWebhookUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && url.hostname === 'discord.com'
      && /^\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9._-]+$/.test(url.pathname);
  } catch (_) {
    return false;
  }
}

async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Lamanor-Feedback-Template', API_TEMPLATE_VERSION);

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      service: 'Lamanor Feedback API',
      templateVersion: API_TEMPLATE_VERSION,
      embedTemplate: 'category-color-map-v5-compact-header',
    });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Bu endpoint yalnızca GET ve POST isteklerini kabul eder.' });
  }

  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook || !validWebhookUrl(webhook)) {
    return res.status(503).json({ ok: false, error: 'Discord webhook yapılandırması bulunamadı veya geçersiz. Vercel Environment Variables ayarını kontrol edin.' });
  }

  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BODY_BYTES) {
      return res.status(413).json({ ok: false, error: 'Geri bildirim isteği 4 MB sınırını aşıyor.' });
    }

    const message = cleanText(body.message, MAX_MESSAGE_LENGTH);
    const category = cleanText(body.category || readLegacyField(message, 'Kategori'), 80);
    const subject = cleanText(body.subject || readLegacyField(message, 'Konu'), 100);
    const description = cleanText(body.description, MAX_DESCRIPTION_LENGTH);
    if (!message && (!subject || !description)) {
      return res.status(400).json({ ok: false, error: 'Konu başlığı ve detaylı açıklama boş olamaz.' });
    }

    const screenshot = decodeScreenshot(body.screenshot);
    const { embed, trackingCode, discordId } = buildFeedbackEmbed(body);
    if (screenshot) {
      embed.image = { url: `attachment://${screenshot.fileName}` };
      const photoField = embed.fields.find((field) => field.name === '🖼️ Fotoğraf ve Ekran Görüntüsü');
      if (photoField) photoField.value = '✅ Eklendi.';
    }

    const payload = {
      username: 'Lamanor Feedback',
      allowed_mentions: { parse: [], users: discordId ? [discordId] : [] },
      embeds: [embed],
    };

    let discordResponse;
    if (screenshot) {
      const form = new FormData();
      form.set('payload_json', JSON.stringify(payload));
      form.set('files[0]', new Blob([screenshot.buffer], { type: screenshot.mime }), screenshot.fileName);
      discordResponse = await fetch(`${webhook}?wait=true`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(12000),
      });
    } else {
      discordResponse = await fetch(`${webhook}?wait=true`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000),
      });
    }

    if (!discordResponse.ok) {
      // Never log or return the webhook URL/token. Return a sanitized status only.
      const status = discordResponse.status;
      console.error('Discord feedback delivery failed with HTTP', status);
      if (status === 429) {
        return res.status(502).json({ ok: false, error: 'Discord gönderim sınırına ulaştı. Biraz sonra yeniden deneyin.' });
      }
      return res.status(502).json({ ok: false, error: `Discord geri bildirimi kabul etmedi (HTTP ${status}). Vercel Function Logs bölümünü kontrol edin.` });
    }

    return res.status(200).json({
      ok: true,
      message: 'Geri bildirim Discord kanalına iletildi.',
      refCode: trackingCode,
      category,
      templateVersion: API_TEMPLATE_VERSION,
      embedTemplate: 'category-color-map-v5-compact-header',
    });
  } catch (error) {
    const statusCode = Number(error && error.statusCode) || 500;
    if (statusCode >= 500) console.error('Lamanor feedback API error:', cleanText(error && error.message, 300));
    return res.status(statusCode).json({
      ok: false,
      error: cleanText(error && error.message, 300) || 'Geri bildirim işlenirken beklenmeyen bir hata oluştu.',
    });
  }
}

handler.config = {
  api: {
    bodyParser: { sizeLimit: '4mb' },
  },
};
handler.buildFeedbackEmbed = buildFeedbackEmbed;
handler.decodeScreenshot = decodeScreenshot;
handler.normalizeDiscordId = normalizeDiscordId;
handler.CATEGORY_STYLES = CATEGORY_STYLES;
module.exports = handler;
