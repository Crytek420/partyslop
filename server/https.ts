/**
 * Optional HTTPS for the player port (HTTPS_PORT): phones only allow the microphone on secure
 * pages. Uses TLS_CERT/TLS_KEY if given, otherwise a self-signed certificate that is created
 * once in DATA_DIR/tls (every phone confirms the browser warning once).
 *
 * The certificate is built by hand (a few lines of DER) so no openssl is needed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Config } from './config.ts';

// ------------------------------------------------------------------ DER

const len = (n: number) => {
  if (n < 0x80) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let x = n; x > 0; x >>= 8) bytes.unshift(x & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
};
const tlv = (tag: number, ...content: Buffer[]) => {
  const body = Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), len(body.length), body]);
};
const seq = (...c: Buffer[]) => tlv(0x30, ...c);
const set = (...c: Buffer[]) => tlv(0x31, ...c);
const oid = (s: string) => {
  const [a, b, ...rest] = s.split('.').map(Number);
  const out = [40 * a + b];
  for (const n of rest) {
    const chunk: number[] = [n & 0x7f];
    for (let x = n >> 7; x > 0; x >>= 7) chunk.unshift((x & 0x7f) | 0x80);
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
};
const utf8 = (s: string) => tlv(0x0c, Buffer.from(s, 'utf8'));
const octets = (b: Buffer) => tlv(0x04, b);
const bits = (b: Buffer) => tlv(0x03, Buffer.from([0]), b);
const time = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  const s = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return tlv(0x17, Buffer.from(s, 'ascii'));
};
const explicit = (n: number, c: Buffer) => tlv(0xa0 | n, c);

const ECDSA_SHA256 = '1.2.840.10045.4.3.2';

/** A self-signed server certificate (EC P-256, SHA-256) for the given names and IP addresses. */
export function selfSignedCert(
  names: string[],
  ips: string[],
  days = 3650,
): { key: string; cert: string } {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  serial[0] |= 0x01;
  const name = seq(
    set(seq(oid('2.5.4.3'), utf8('partyslop'))),
    set(seq(oid('2.5.4.10'), utf8('partyslop (selbst signiert)'))),
  );
  const from = new Date(Date.now() - 86_400_000);
  const to = new Date(Date.now() + days * 86_400_000);
  const san = seq(
    ...names.map((n) => tlv(0x82, Buffer.from(n, 'ascii'))),
    ...ips.map((ip) => tlv(0x87, Buffer.from(ip.split('.').map(Number)))),
  );
  const extensions = seq(
    seq(oid('2.5.29.17'), octets(san)),
    seq(oid('2.5.29.19'), octets(seq())),
    seq(oid('2.5.29.37'), octets(seq(oid('1.3.6.1.5.5.7.3.1')))),
  );
  const tbs = seq(
    explicit(0, tlv(0x02, Buffer.from([2]))),
    tlv(0x02, serial),
    seq(oid(ECDSA_SHA256)),
    name,
    seq(time(from), time(to)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    explicit(3, extensions),
  );
  const sig = crypto.sign('sha256', tbs, privateKey);
  const der = seq(tbs, seq(oid(ECDSA_SHA256)), bits(sig));
  const pem = (label: string, b: Buffer) =>
    `-----BEGIN ${label}-----\n${b
      .toString('base64')
      .match(/.{1,64}/g)!
      .join('\n')}\n-----END ${label}-----\n`;
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    cert: pem('CERTIFICATE', der),
  };
}

/** IPv4 addresses of this machine (for the certificate). */
function localIps(): string[] {
  const out = new Set(['127.0.0.1']);
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || []) if (a.family === 'IPv4') out.add(a.address);
  return [...out];
}

/** Key and certificate for the HTTPS server. */
export function tlsOptions(config: Pick<Config, 'dataDir' | 'tlsCert' | 'tlsKey'>): {
  key: string;
  cert: string;
} {
  if (config.tlsCert && config.tlsKey)
    return {
      key: fs.readFileSync(config.tlsKey, 'utf8'),
      cert: fs.readFileSync(config.tlsCert, 'utf8'),
    };
  const dir = path.join(config.dataDir, 'tls');
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  if (fs.existsSync(keyFile) && fs.existsSync(certFile))
    return { key: fs.readFileSync(keyFile, 'utf8'), cert: fs.readFileSync(certFile, 'utf8') };
  const made = selfSignedCert(
    ['localhost', os.hostname()].filter((n) => /^[\w.-]+$/.test(n)),
    localIps(),
  );
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(keyFile, made.key, { mode: 0o600 });
  fs.writeFileSync(certFile, made.cert);
  console.log(`[partyslop] Selbst signiertes HTTPS-Zertifikat erstellt (${certFile})`);
  return made;
}
