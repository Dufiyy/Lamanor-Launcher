#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');

process.env.SUPABASE_URL = 'https://supabase.example.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
process.env.LAMANOR_PUBLIC_URL = 'https://lamanor-skin-network.vercel.app';

const calls = [];
function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload), headers: { get: () => null } };
}
global.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const body = init.body ? JSON.parse(init.body) : {};
  calls.push({ url, method: String(init.method || 'GET').toUpperCase(), body, headers: init.headers || {} });
  if (url.hostname === 'supabase.example.test' && url.pathname === '/auth/v1/signup') {
    if (body.email === 'partial@example.test') return response({ access_token: 'partial-access-token-which-is-long-enough', user: { id: 'user-partial', email: body.email } });
    if (body.email === 'session@example.test') return response({ access_token: 'access-token'.padEnd(80, 'a'), refresh_token: 'refresh-token'.padEnd(80, 'r'), expires_in: 3600, user: { id: 'user-session', email: body.email, user_metadata: { display_name: 'Dufiy' } } });
    return response({ user: { id: 'user-1', email: body.email, user_metadata: { display_name: body.data?.display_name || '' } }, session: null });
  }
  if (url.hostname === 'supabase.example.test' && url.pathname === '/auth/v1/resend') return response({ message_id: 'resend-1' });
  if (url.hostname === 'supabase.example.test' && url.pathname === '/auth/v1/token') {
    return response({ access_token: 'access-token'.padEnd(80, 'a'), refresh_token: 'refresh-token'.padEnd(80, 'r'), expires_in: 3600, user: { id: 'user-1', email: body.email || 'player@example.test' } });
  }
  throw new Error(`Unexpected request ${init.method || 'GET'} ${url}`);
};
function makeResponse() {
  return { statusCode: 200, headers: {}, body: '', setHeader(k,v){this.headers[k.toLowerCase()]=v;}, end(v=''){this.body=String(v);} };
}
async function invoke(handler, method, action, body = {}) {
  const req = { method, query: { action }, headers: {}, body };
  const res = makeResponse();
  await handler(req, res);
  return { status: res.statusCode, headers: res.headers, payload: res.body ? JSON.parse(res.body) : {} };
}
(async () => {
  const handler = require('../api/skin-network');
  const expectedRedirect = 'https://lamanor-skin-network.vercel.app/verify-email.html';

  const pending = await invoke(handler, 'POST', 'auth.signup', { email: 'pending@example.test', password: 'A-long-test-password-123', displayName: 'Dufiy' });
  assert.equal(pending.status, 201);
  assert.equal(pending.payload.needsEmailVerification, true);
  assert.equal(pending.payload.session, null);
  assert.equal(pending.payload.confirmationRedirect, expectedRedirect);
  const signupCall = calls.find(call => call.url.pathname === '/auth/v1/signup');
  assert.equal(signupCall.url.searchParams.get('redirect_to'), expectedRedirect, 'Supabase signup must receive the Lamanor verification landing page as redirect_to.');
  assert.equal(signupCall.body.data.display_name, 'Dufiy');

  const resent = await invoke(handler, 'POST', 'auth.resend', { email: 'pending@example.test' });
  assert.equal(resent.status, 200);
  const resendCall = calls.find(call => call.url.pathname === '/auth/v1/resend');
  assert.equal(resendCall.url.searchParams.get('redirect_to'), expectedRedirect);
  assert.deepEqual(resendCall.body, { type: 'signup', email: 'pending@example.test' });

  const partial = await invoke(handler, 'POST', 'auth.signup', { email: 'partial@example.test', password: 'A-long-test-password-123', displayName: '' });
  assert.equal(partial.status, 502);
  assert.equal(partial.payload.code, 'AUTH_SESSION_INCOMPLETE');
  assert.ok(partial.payload.error.includes('refresh_token'));

  const withSession = await invoke(handler, 'POST', 'auth.signup', { email: 'session@example.test', password: 'A-long-test-password-123', displayName: 'Dufiy' });
  assert.equal(withSession.status, 201);
  assert.equal(withSession.payload.needsEmailVerification, false);
  assert.ok(withSession.payload.session.accessToken);
  assert.ok(withSession.payload.session.refreshToken);

  const oldPublicUrl = process.env.LAMANOR_PUBLIC_URL;
  delete process.env.LAMANOR_PUBLIC_URL;
  const missingRedirect = await invoke(handler, 'POST', 'auth.signup', { email: 'no-redirect@example.test', password: 'A-long-test-password-123' });
  assert.equal(missingRedirect.status, 503);
  assert.equal(missingRedirect.payload.code, 'LAMANOR_EMAIL_REDIRECT_NOT_CONFIGURED');
  process.env.LAMANOR_PUBLIC_URL = oldPublicUrl;

  const healthResponse = makeResponse();
  await handler({ method: 'GET', query: {}, headers: {} }, healthResponse);
  const healthPayload = JSON.parse(healthResponse.body);
  assert.equal(healthPayload.emailConfirmationConfigured, true);
  console.log('Auth email flow tests passed: explicit Vercel confirmation redirect, signup without immediate session, resend confirmation, complete/partial token handling and safe public-origin configuration.');
})().catch(error => { console.error(error); process.exitCode = 1; });
