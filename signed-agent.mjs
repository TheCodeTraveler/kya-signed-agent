#!/usr/bin/env node
// signed-agent.mjs: a tiny AI agent that proves who it is.
//
// It signs every request it sends with its own private key (RFC 9421 HTTP
// Message Signatures, in the KYA-OS HTTP profile, "kya-http/2"). Its public key
// lives in a DID document on a website it controls (did:web), so any site
// running Vouched KYA can check the signature without a shared secret.
//
//   node signed-agent.mjs init       create the agent's key and its DID document
//   node signed-agent.mjs identity   check the published DID document matches the key
//   node signed-agent.mjs visit      send a signed GET to the site
//   node signed-agent.mjs impostor   claim to be this agent, signed with a different key
//   node signed-agent.mjs unsigned   send the same GET with no signature
//
// The site is the first argument after the command, or the address saved in
// .site-url by tunnel.sh. Requires Node 20 or newer. No dependencies.

import crypto from 'node:crypto';
import fs from 'node:fs';

const KEY_FILE = 'agent-key.json';
const DID_FILE = 'did.json';
// The agent's ID: AGENT_DID when you set it, otherwise the one init saved, otherwise ours.
const DID =
  process.env.AGENT_DID ??
  (fs.existsSync(KEY_FILE) ? JSON.parse(fs.readFileSync(KEY_FILE, 'utf8')).did : null) ??
  'did:web:thecodetraveler.github.io:kya-signed-agent';
const USER_AGENT = 'kya-signed-agent/1.0';

function fail(message) {
  console.error(message);
  process.exit(1);
}

// did:web:example.com            -> https://example.com/.well-known/did.json
// did:web:example.com:my-agent   -> https://example.com/my-agent/did.json
function didDocumentUrl(did) {
  const parts = did.slice('did:web:'.length).split(':').map(decodeURIComponent);
  const [host, ...path] = parts;
  return path.length === 0 ? `https://${host}/.well-known/did.json` : `https://${host}/${path.join('/')}/did.json`;
}

// The origin a site can look at to see who signed: the host in the DID.
function signatureAgent(did) {
  return `"https://${decodeURIComponent(did.slice('did:web:'.length).split(':')[0])}"`;
}

function didDocument(did, x) {
  const keyId = `${did}#key-1`;
  return {
    '@context': ['https://www.w3.org/ns/did/v1', 'https://w3id.org/security/suites/jws-2020/v1'],
    id: did,
    verificationMethod: [{ id: keyId, type: 'JsonWebKey2020', controller: did, publicKeyJwk: { kty: 'OKP', crv: 'Ed25519', x } }],
    authentication: [keyId],
    assertionMethod: [keyId],
  };
}

function loadKey() {
  if (!fs.existsSync(KEY_FILE)) fail(`No ${KEY_FILE} here yet. Run: node signed-agent.mjs init`);
  const saved = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
  if (saved.did !== DID) fail(`${KEY_FILE} belongs to ${saved.did}, not ${DID}.`);
  return crypto.createPrivateKey({ key: { kty: 'OKP', crv: 'Ed25519', x: saved.x, d: saved.d }, format: 'jwk' });
}

function siteUrl(arg) {
  const raw = arg ?? (fs.existsSync('.site-url') ? fs.readFileSync('.site-url', 'utf8').trim() : null);
  if (!raw) fail('Which site? Run bash tunnel.sh first, or pass the address: node signed-agent.mjs visit https://your-site.example/');
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`Not a valid address: ${raw}`);
  }
  if (url.protocol !== 'https:') fail('Use an https:// address. The signature covers the full address, and sites check it as https.');
  return url;
}

// Sign one request. The signature covers the method, the host and the full
// address, so it can't be replayed against another page or another site, and
// it expires after 5 minutes.
function sign(method, url, privateKey) {
  const created = Math.floor(Date.now() / 1000);
  const params =
    `("@method" "@authority" "@target-uri");created=${created};keyid="${DID}#key-1";` +
    `expires=${created + 300};nonce="${crypto.randomBytes(16).toString('hex')}";tag="kya-http/2";alg="ed25519"`;
  const base = [
    `"@method": ${method}`,
    `"@authority": ${url.host}`,
    `"@target-uri": ${url.href}`,
    `"@signature-params": ${params}`,
  ].join('\n');
  const signature = crypto.sign(null, Buffer.from(base, 'utf8'), privateKey).toString('base64');
  return {
    'Signature-Agent': signatureAgent(DID),
    'Signature-Input': `kya=${params}`,
    Signature: `kya=:${signature}:`,
  };
}

async function send(url, signatureHeaders, label) {
  console.log(`GET ${url.href}  (${label})`);
  for (const [name, value] of Object.entries(signatureHeaders)) console.log(`  ${name}: ${value}`);
  let response;
  try {
    response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...signatureHeaders }, redirect: 'manual' });
  } catch (err) {
    fail(`Request failed: ${err.cause?.message ?? err.message}`);
  }
  console.log(`\nResponse: ${response.status} ${response.statusText}`);
  for (const [name, value] of response.headers) {
    if (/^x-checkpoint-(mode|would-have-been|would-have-been-reason|decision|reason|verified-protocol|verified-tier|verified-vendor)$/i.test(name)) {
      console.log(`  ${name}: ${value}`);
    }
  }
  const body = await response.text();
  if (response.status >= 400) console.log(`  body: ${body.slice(0, 200)}`);
}

const [command, arg] = process.argv.slice(2);

if (command === 'init') {
  if (fs.existsSync(KEY_FILE)) fail(`${KEY_FILE} already exists. Delete it first to start over with a new key.`);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const { x } = publicKey.export({ format: 'jwk' });
  const { d } = privateKey.export({ format: 'jwk' });
  fs.writeFileSync(KEY_FILE, JSON.stringify({ did: DID, x, d }, null, 2) + '\n', { mode: 0o600 });
  fs.writeFileSync(DID_FILE, JSON.stringify(didDocument(DID, x), null, 2) + '\n');
  console.log(`Agent:            ${DID}`);
  console.log(`Private key:      ${KEY_FILE} (keep it secret, never commit it)`);
  console.log(`DID document:     ${DID_FILE} (public: publish it at ${didDocumentUrl(DID)})`);
} else if (command === 'identity') {
  if (!fs.existsSync(KEY_FILE)) fail(`No ${KEY_FILE} here yet. Run: node signed-agent.mjs init`);
  const saved = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8'));
  const url = didDocumentUrl(DID);
  const response = await fetch(url, { redirect: 'manual' }).catch((err) => fail(`Couldn't reach ${url}: ${err.cause?.message ?? err.message}`));
  console.log(`GET ${url}\n  ${response.status} ${response.statusText}, content-type: ${response.headers.get('content-type')}`);
  if (response.status >= 300 && response.status < 400) fail(`  Redirects to ${response.headers.get('location')}. Sites won't follow redirects for a DID document.`);
  if (!response.ok) fail('  Not published yet. GitHub Pages can take a minute or two after you turn it on.');
  const doc = await response.json().catch(() => fail('  The page is not JSON. Publish the did.json file that init wrote.'));
  const published = doc.verificationMethod?.find((m) => m.id === `${DID}#key-1`)?.publicKeyJwk?.x;
  if (doc.id !== DID) fail(`  The document's id is ${doc.id}, not ${DID}.`);
  if (published !== saved.x) fail('  The published key does not match agent-key.json. Publish the did.json that init wrote.');
  console.log(`  IDENTITY OK: ${DID} publishes the key in ${KEY_FILE}`);
} else if (command === 'visit') {
  const url = siteUrl(arg);
  await send(url, sign('GET', url, loadKey()), 'signed by the agent');
} else if (command === 'impostor') {
  const url = siteUrl(arg);
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  await send(url, sign('GET', url, privateKey), "claims to be the agent, signed with someone else's key");
} else if (command === 'unsigned') {
  const url = siteUrl(arg);
  await send(url, {}, 'no signature');
} else {
  console.log('Usage: node signed-agent.mjs init | identity | visit | impostor | unsigned [https://site/]');
  process.exit(command ? 1 : 0);
}
