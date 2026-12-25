'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  normalizeUuid,
  normalizeUsername,
  validateMinecraftSkinPng,
  decodeSkinBase64,
  isMinecraftTextureUrl,
  extractSignedSessionTexture,
  safeSkinName,
  generateMinecraftLinkCode,
  normalizeMinecraftLinkCode,
  hashMinecraftLinkCode,
  extractMineSkinTexture
} = require('../vercel-skin-network/lib/core');

function makePng(width = 64, height = 64) {
  // Core validation checks the PNG signature and IHDR dimensions. The full
  // PNG decoder remains in the launcher/UI import path.
  const png = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png, 0);
  png.writeUInt32BE(13, 8);
  png.write('IHDR', 12, 'ascii');
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  png[24] = 8; png[25] = 6;
  png[26] = 0; png[27] = 0; png[28] = 0;
  png.writeUInt32BE(0, 29);
  return png;
}

assert.equal(normalizeUuid('0123456789ABCDEF0123456789ABCDEF'), '01234567-89ab-cdef-0123-456789abcdef');
assert.equal(normalizeUuid('not-a-uuid'), '');
assert.equal(normalizeUsername('Dufiy_1'), 'Dufiy_1');
assert.equal(normalizeUsername('invalid username'), '');
const png = makePng();
const validated = validateMinecraftSkinPng(png);
assert.equal(validated.width, 64);
assert.equal(validated.height, 64);
assert.equal(validated.sha256, crypto.createHash('sha256').update(png).digest('hex'));
assert.equal(decodeSkinBase64(png.toString('base64')).bytes, 33);
assert.throws(() => validateMinecraftSkinPng(makePng(64, 63)), /64×64/);
assert.throws(() => decodeSkinBase64('not-base64'), /Base64/);

const value = Buffer.from(JSON.stringify({
  timestamp: 1735000000000,
  profileId: '0123456789abcdef0123456789abcdef',
  textures: { SKIN: { url: `https://textures.minecraft.net/texture/${'a'.repeat(64)}`, metadata: { model: 'slim' } } }
})).toString('base64');
const signature = 's'.repeat(256);
const signed = extractSignedSessionTexture({ id: '0123456789abcdef0123456789abcdef', properties: [{ name: 'textures', value, signature }] }, `https://textures.minecraft.net/texture/${'a'.repeat(64)}`, '01234567-89ab-cdef-0123-456789abcdef');
assert.ok(signed);
assert.equal(signed.model, 'slim');
// Reject a Session Server response for a different profile UUID.
assert.equal(extractSignedSessionTexture({ id: 'ffffffffffffffffffffffffffffffff', properties: [{ name: 'textures', value, signature }] }, `https://textures.minecraft.net/texture/${'a'.repeat(64)}`, '01234567-89ab-cdef-0123-456789abcdef'), null);
assert.match(signed.skinUrl, /textures\.minecraft\.net/);
assert.equal(isMinecraftTextureUrl('https://textures.minecraft.net/texture/' + 'a'.repeat(64)), true);
assert.equal(isMinecraftTextureUrl('https://evil.example/skin.png'), false);
assert.equal(extractSignedSessionTexture({ id: '0123456789abcdef0123456789abcdef', properties: [{ name: 'textures', value, signature }] }, 'https://textures.minecraft.net/texture/' + 'b'.repeat(64), '01234567-89ab-cdef-0123-456789abcdef'), null);
assert.equal(extractSignedSessionTexture({ id: '0123456789abcdef0123456789abcdef', properties: [{ name: 'textures', value, signature: '' }] }, `https://textures.minecraft.net/texture/${'a'.repeat(64)}`, '01234567-89ab-cdef-0123-456789abcdef'), null);
assert.equal(safeSkinName('  Test\nSkin\u0000  '), 'Test Skin');

const deterministicCode = generateMinecraftLinkCode(() => Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
assert.match(deterministicCode, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
assert.equal(normalizeMinecraftLinkCode(deterministicCode.toLowerCase()), deterministicCode.replace('-', ''));
assert.equal(normalizeMinecraftLinkCode('bad-code'), '');
assert.equal(hashMinecraftLinkCode(deterministicCode).length, 64);
assert.notEqual(hashMinecraftLinkCode(deterministicCode), hashMinecraftLinkCode(generateMinecraftLinkCode(() => Buffer.from([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]))));

const mineSkinUrl = `https://textures.minecraft.net/texture/${'b'.repeat(64)}`;
const mineSkinValue = Buffer.from(JSON.stringify({
  timestamp: 1735000000000,
  // MineSkin's generated profile is not the linked player's Minecraft UUID.
  profileId: 'fedcba9876543210fedcba9876543210',
  textures: { SKIN: { url: mineSkinUrl, metadata: { model: 'slim' } } }
})).toString('base64');
const mineSkinSigned = extractMineSkinTexture({
  success: true,
  skin: { variant: 'slim', texture: { data: { value: mineSkinValue, signature: 'm'.repeat(256) }, url: { skin: mineSkinUrl } } }
}, 'slim');
assert.ok(mineSkinSigned, 'MineSkin signed texture should be accepted for a linked player despite a different signed profileId.');
assert.equal(mineSkinSigned.profileId, 'fedcba9876543210fedcba9876543210');
assert.equal(mineSkinSigned.skinUrl, mineSkinUrl);
assert.equal(extractMineSkinTexture({ skin: { variant: 'classic', texture: { data: { value: mineSkinValue, signature: 'm'.repeat(256) }, url: { skin: mineSkinUrl } } } }, 'classic'), null, 'MineSkin model mismatch must be rejected.');

console.log('Lamanor Skin Network core tests passed: UUID/username and PNG validation, Mojang/MineSkin signed texture validation, one-time link code generation/normalization/hash, and safe names.');
