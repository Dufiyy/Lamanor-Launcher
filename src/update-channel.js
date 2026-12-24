'use strict';

function normalizeUpdateChannel(value) {
  return String(value || '').trim().toLowerCase() === 'beta' ? 'beta' : 'stable';
}

module.exports = { normalizeUpdateChannel };
