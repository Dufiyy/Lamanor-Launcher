'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createMinecraftAccountManager } = require('../src/minecraft-account');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lamanor-pending-ms-auth-'));
const accountFile = path.join(root, 'microsoft-account.json');
const CLIENT_ID = '07149722-042b-417c-a323-9497e4a5420b';
const initialRefreshToken = 'mock-ms-refresh-token-after-oauth';
const rotatedRefreshToken = 'mock-ms-refresh-token-rotated';
let browserOpenCount = 0;
const tokenGrants = [];

const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: value => Buffer.from(String(value), 'utf8'),
  decryptString: value => Buffer.from(value).toString('utf8')
};

async function mockedFetch(url, init = {}) {
  const address = String(url);
  if (address === 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token') {
    const body = new URLSearchParams(String(init.body || ''));
    const grant = body.get('grant_type');
    tokenGrants.push(grant);
    if (grant === 'authorization_code') {
      return new Response(JSON.stringify({ access_token: 'mock-ms-access-token', refresh_token: initialRefreshToken, expires_in: 3600 }), { status: 200 });
    }
    if (grant === 'refresh_token') {
      return new Response(JSON.stringify({ access_token: 'mock-ms-refreshed-access-token', refresh_token: rotatedRefreshToken, expires_in: 3600 }), { status: 200 });
    }
  }
  if (address === 'https://user.auth.xboxlive.com/user/authenticate') {
    return new Response(JSON.stringify({ Token: 'mock-xbl-token', DisplayClaims: { xui: [{ uhs: 'mock-user-hash', xid: '2533274790000000' }] } }), { status: 200 });
  }
  if (address === 'https://xsts.auth.xboxlive.com/xsts/authorize') {
    return new Response(JSON.stringify({ Token: 'mock-xsts-token' }), { status: 200 });
  }
  if (address === 'https://api.minecraftservices.com/authentication/login_with_xbox') {
    return new Response(JSON.stringify({ path: '/authentication/login_with_xbox', errorMessage: 'Invalid app registration, see https://aka.ms/AppRegInfo for more information' }), { status: 403 });
  }
  throw new Error(`Unexpected mocked endpoint: ${address}`);
}

(async () => {
  try {
    const manager = createMinecraftAccountManager({
      accountFile,
      safeStorage,
      shell: {
        openExternal: async authUrl => {
          browserOpenCount += 1;
          const parsed = new URL(authUrl);
          const redirectUri = parsed.searchParams.get('redirect_uri');
          const state = parsed.searchParams.get('state');
          assert.ok(redirectUri && state, 'OAuth redirect_uri and state are generated');
          setImmediate(() => {
            fetch(`${redirectUri}/?code=mock-authorization-code&state=${encodeURIComponent(state)}`).catch(() => {});
          });
        }
      },
      http,
      fetch: mockedFetch,
      getClientId: () => CLIENT_ID,
      requestTimeoutMs: 5000
    });

    await assert.rejects(manager.login(), error => {
      assert.equal(error.code, 'MS_MINECRAFT_APP_NOT_APPROVED');
      assert.equal(error.status, 403);
      assert.match(error.message, /Minecraft Services/);
      assert.match(error.message, new RegExp(CLIENT_ID));
      return true;
    });

    const pending = manager.status();
    assert.equal(pending.connected, true, 'OAuth refresh token is retained securely after the Minecraft Services rejection');
    assert.equal(pending.minecraftVerified, false, 'No Minecraft identity is claimed before Minecraft Services returns a profile');
    assert.equal(pending.pendingMinecraftVerification, true);
    assert.equal(pending.username, '');
    assert.equal(browserOpenCount, 1, 'Interactive Microsoft login only runs once');

    const persisted = fs.readFileSync(accountFile, 'utf8');
    assert.equal(persisted.includes(initialRefreshToken), false, 'Plain Microsoft refresh token is not written to disk');
    const record = JSON.parse(persisted);
    assert.equal(safeStorage.decryptString(Buffer.from(record.refreshTokenEncrypted, 'base64')), initialRefreshToken);

    await assert.rejects(manager.refreshMinecraftSession(), error => {
      assert.equal(error.code, 'MS_MINECRAFT_APP_NOT_APPROVED');
      assert.equal(error.status, 403);
      return true;
    });
    assert.equal(browserOpenCount, 1, 'Retry after HTTP 403 uses the stored refresh token and does not reopen the browser');
    assert.deepEqual(tokenGrants, ['authorization_code', 'refresh_token']);
    const afterRefresh = JSON.parse(fs.readFileSync(accountFile, 'utf8'));
    assert.equal(safeStorage.decryptString(Buffer.from(afterRefresh.refreshTokenEncrypted, 'base64')), rotatedRefreshToken, 'Rotated refresh token is retained securely');

    console.log('Microsoft pending-auth regression passed: OAuth token is encrypted and retained after Minecraft Services 403; Minecraft profile is not falsely marked verified; retry does not reopen the browser.');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
