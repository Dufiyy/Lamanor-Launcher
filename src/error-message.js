'use strict';

function isObjectString(value) {
  return /^\[object(?:\s*:\s*|\s+)[^\]]+\]$/i.test(String(value || '').trim());
}

function describeError(value, fallback = 'İşlem başarısız oldu.', seen = new Set()) {
  if (value instanceof Error) {
    const message = typeof value.message === 'string' ? value.message.trim() : '';
    if (message && !isObjectString(message)) return message.slice(0, 360);
    for (const nested of [value.cause, value.data, value.body, value.response?.data, value.error]) {
      const resolved = describeError(nested, '', seen);
      if (resolved) return resolved;
    }
    const code = typeof value.code === 'string' ? value.code.trim() : '';
    const status = Number(value.status || value.statusCode || 0);
    if (code || status) return [code, status ? `HTTP ${status}` : ''].filter(Boolean).join(' · ').slice(0, 360);
    return fallback;
  }
  if (typeof value === 'string' && value.trim() && !isObjectString(value)) return value.trim().slice(0, 360);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const message = describeError(item, '', seen);
      if (message) return message;
    }
    return fallback;
  }
  if (value && typeof value === 'object') {
    if (seen.has(value)) return fallback;
    seen.add(value);
    for (const key of ['userMessage', 'message', 'error_description', 'detail', 'details', 'hint', 'description', 'reason', 'error', 'title', 'data', 'body', 'cause']) {
      if (value[key] !== undefined && value[key] !== null) {
        const message = describeError(value[key], '', seen);
        if (message) return message;
      }
    }
    if (Array.isArray(value.errors)) {
      const message = describeError(value.errors, '', seen);
      if (message) return message;
    }
    const code = typeof value.code === 'string' ? value.code.trim() : '';
    const status = Number(value.status || value.statusCode || 0);
    if (code || status) return [code, status ? `HTTP ${status}` : ''].filter(Boolean).join(' · ').slice(0, 360);
    try {
      const json = JSON.stringify(value);
      if (json && json !== '{}' && json !== '[]') return json.slice(0, 360);
    } catch (_) {}
  }
  return fallback;
}

module.exports = { describeError, isObjectString };
