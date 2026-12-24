#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const api = fs.readFileSync('api/skin-network.js','utf8');
const client = fs.readFileSync('src/lamanor-skin-network.js','utf8');
const page = fs.readFileSync('verify-email.html','utf8');
const template = fs.readFileSync('docs/email-templates/CONFIRM_SIGNUP_TR.html','utf8');
const config = JSON.parse(fs.readFileSync('src/remote-config.json','utf8'));
const script = page.match(/<script[^>]*>([\s\S]*?)<\/script>/i);
assert(script, 'Verification page script missing');
new Function(script[1]);
assert(api.includes('LAMANOR_PUBLIC_URL') && api.includes('redirect_to=') && api.includes('/verify-email.html'));
assert(api.includes("action === 'auth.resend'") && client.includes('resendSignupConfirmation'));
assert(page.includes('E-posta adresin doğrulandı') && page.includes('history.replaceState') && page.includes('no-referrer'));
assert(!page.includes('github.com') && !template.includes('github.com'));
assert(template.includes('{{ .ConfirmationURL }}') && template.includes('Lamanor'));
assert(config.skinNetworkApiUrl && new URL(config.skinNetworkApiUrl).pathname === '/api/skin-network');
console.log('Email redirect contract tests passed: Vercel landing page, explicit Supabase redirect, custom confirmation template, token-fragment cleanup and resend action.');
