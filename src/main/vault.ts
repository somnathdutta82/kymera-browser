import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { app } from 'electron';

type VaultEntry = {
  id: string;
  origin: string; // e.g., https://example.com
  username: string;
  password: string; // stored only in-memory when unlocked
  updatedAt: number;
};

type VaultData = {
  version: 1;
  entries: VaultEntry[];
};

type EncodedVault = {
  v: number; // format version
  kdf: 'scrypt';
  salt: string; // base64
  iv: string;   // base64 (12 bytes)
  tag: string;  // base64 (16 bytes)
  cipher: string; // base64
};

let memory: { key?: Buffer; vault?: VaultData } = {};

function vaultPath() {
  const dir = app.getPath('userData');
  // Ensure the directory exists (paranoid guard; Electron typically creates this)
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  } catch {
    // If directory creation fails, subsequent writes will throw with a clearer error
  }
  return path.join(dir, 'vault.enc');
}

function deriveKey(password: string, salt: Buffer) {
  // Use parameters that fit within Node/OpenSSL default maxmem on Windows.
  // N=2^14 keeps ~16MB working memory; raise maxmem to be safe across builds.
  const params = { N: 2 ** 14, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
  return new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 32, params as any, (err, dk) => {
      if (err) reject(err); else resolve(dk as Buffer);
    });
  });
}

async function encryptVault(data: VaultData, password: string): Promise<EncodedVault> {
  const salt = crypto.randomBytes(16);
  let key: Buffer;
  try {
    key = await deriveKey(password, salt);
  } catch (e) {
    // Fallback to lighter params if memory error bubbles from scrypt
    key = await new Promise<Buffer>((resolve, reject) => {
      (crypto as any).scrypt(password, salt, 32, { N: 2 ** 13, r: 8, p: 1, maxmem: 32 * 1024 * 1024 }, (err: any, dk: Buffer) => {
        if (err) reject(err); else resolve(dk);
      });
    });
  }
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from('kymera-vault-v1');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const c1 = cipher.update(plaintext);
  const c2 = cipher.final();
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    kdf: 'scrypt',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    cipher: Buffer.concat([c1, c2]).toString('base64'),
  };
}

async function decryptVault(encoded: EncodedVault, password: string): Promise<{ key: Buffer; data: VaultData }> {
  if (encoded.kdf !== 'scrypt' || encoded.v !== 1) throw new Error('Unsupported vault format');
  const salt = Buffer.from(encoded.salt, 'base64');
  const iv = Buffer.from(encoded.iv, 'base64');
  const tag = Buffer.from(encoded.tag, 'base64');
  const ciphertext = Buffer.from(encoded.cipher, 'base64');
  let key: Buffer;
  try {
    key = await deriveKey(password, salt);
  } catch (e) {
    key = await new Promise<Buffer>((resolve, reject) => {
      (crypto as any).scrypt(password, salt, 32, { N: 2 ** 13, r: 8, p: 1, maxmem: 32 * 1024 * 1024 }, (err: any, dk: Buffer) => {
        if (err) reject(err); else resolve(dk);
      });
    });
  }
  const aad = Buffer.from('kymera-vault-v1');
  const dec = crypto.createDecipheriv('aes-256-gcm', key, iv);
  dec.setAAD(aad);
  dec.setAuthTag(tag);
  const p1 = dec.update(ciphertext);
  const p2 = dec.final();
  const plaintext = Buffer.concat([p1, p2]).toString('utf8');
  const data = JSON.parse(plaintext) as VaultData;
  return { key, data };
}

export function vaultExists(): boolean {
  try { return fs.existsSync(vaultPath()); } catch { return false; }
}

export function getStatus() {
  return { exists: vaultExists(), unlocked: !!memory.vault };
}

export async function createVault(masterPassword: string) {
  const data: VaultData = { version: 1, entries: [] } as any;
  const enc = await encryptVault(data, masterPassword);
  const p = vaultPath();
  // Double-check parent exists in case userData path was redirected
  try {
    const parent = path.dirname(p);
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
  } catch { /* noop */ }
  fs.writeFileSync(p, JSON.stringify(enc, null, 2), 'utf8');
  memory = { key: undefined, vault: undefined };
  return true;
}

export async function unlockVault(masterPassword: string) {
  const p = vaultPath();
  if (!fs.existsSync(p)) throw new Error('No vault');
  const raw = fs.readFileSync(p, 'utf8');
  const enc = JSON.parse(raw) as EncodedVault;
  const { key, data } = await decryptVault(enc, masterPassword);
  memory.key = key;
  memory.vault = data;
  return true;
}

export function lockVault() {
  memory = { key: undefined, vault: undefined };
  return true;
}

export async function changeMasterPassword(oldPass: string, newPass: string) {
  // Verify old password
  await unlockVault(oldPass);
  const data = memory.vault!;
  const enc = await encryptVault(data, newPass);
  const p = vaultPath();
  try { const parent = path.dirname(p); if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true }); } catch { /* noop */ }
  fs.writeFileSync(p, JSON.stringify(enc, null, 2), 'utf8');
  memory = { key: undefined, vault: undefined };
  return true;
}

function requireUnlocked() {
  if (!memory.vault) throw new Error('Vault locked');
}

export function listEntries(): Omit<VaultEntry, 'password'>[] {
  requireUnlocked();
  return (memory.vault!.entries || []).map(({ password, ...rest }) => rest);
}

export function getForOrigin(origin: string): VaultEntry[] {
  requireUnlocked();
  const o = (origin || '').toLowerCase();
  return (memory.vault!.entries || []).filter(e => e.origin.toLowerCase() === o);
}

export function addOrUpdate(entry: { id?: string; origin: string; username: string; password: string }) {
  requireUnlocked();
  const now = Date.now();
  const id = entry.id || crypto.randomUUID();
  const existingIdx = memory.vault!.entries.findIndex(e => e.id === id);
  const payload: VaultEntry = { id, origin: entry.origin, username: entry.username, password: entry.password, updatedAt: now };
  if (existingIdx >= 0) memory.vault!.entries[existingIdx] = payload;
  else memory.vault!.entries.unshift(payload);
  return { id };
}

export function remove(id: string) {
  requireUnlocked();
  const before = memory.vault!.entries.length;
  memory.vault!.entries = memory.vault!.entries.filter(e => e.id !== id);
  return before !== memory.vault!.entries.length;
}

export async function persist(masterPassword?: string) {
  // Persist current in-memory vault back to disk; requires a password.
  if (!memory.vault) throw new Error('Vault locked');
  const p = vaultPath();
  if (!fs.existsSync(p) && !masterPassword) throw new Error('No master password to create vault');
  if (!masterPassword) throw new Error('Master password required');
  const enc = await encryptVault(memory.vault!, masterPassword);
  try { const parent = path.dirname(p); if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true }); } catch { /* noop */ }
  fs.writeFileSync(p, JSON.stringify(enc, null, 2), 'utf8');
  return true;
}
