import { app, session } from 'electron';
import fs from 'fs';
import path from 'path';

export type Cookie = Electron.CookiesSetDetails & { name: string; value: string };

function dataDir() {
  const dir = path.join(app.getPath('userData'), 'browsing-data');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return dir;
}

export async function getCacheSize(): Promise<number> {
  const s = session.defaultSession;
  if (!s) return 0;
  try { return await s.getCacheSize(); } catch { return 0; }
}

export async function clearCache(): Promise<boolean> {
  const s = session.defaultSession;
  if (!s) return false;
  try { await s.clearCache(); return true; } catch { return false; }
}

export async function listCookies(filter: Electron.CookiesGetFilter = {}): Promise<Electron.Cookie[]> {
  const s = session.defaultSession;
  if (!s) return [];
  try { return await s.cookies.get(filter); } catch { return []; }
}

export async function setCookie(cookie: Cookie): Promise<boolean> {
  const s = session.defaultSession;
  if (!s) return false;
  try { await s.cookies.set(cookie); return true; } catch { return false; }
}

export async function removeCookie(url: string, name: string): Promise<boolean> {
  const s = session.defaultSession;
  if (!s) return false;
  try { await s.cookies.remove(url, name); return true; } catch { return false; }
}

export async function exportAll(): Promise<{ cookiesPath: string; metaPath: string } | null> {
  try {
    const dir = dataDir();
    const cookies = await listCookies({});
    const meta = {
      exportedAt: Date.now(),
      cacheSize: await getCacheSize(),
      cookiesCount: cookies.length,
    };
    const cookiesPath = path.join(dir, 'cookies.json');
    const metaPath = path.join(dir, 'meta.json');
    fs.writeFileSync(cookiesPath, JSON.stringify(cookies, null, 2), 'utf8');
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
    return { cookiesPath, metaPath };
  } catch {
    return null;
  }
}

export async function importCookies(filePath?: string): Promise<number> {
  try {
    const p = filePath || path.join(dataDir(), 'cookies.json');
    if (!fs.existsSync(p)) return 0;
    const raw = fs.readFileSync(p, 'utf8');
    const arr = JSON.parse(raw) as any[];
    let count = 0;
    for (const c of arr) {
      // Map Electron.Cookie to CookiesSetDetails
      const det: Cookie = {
        url: c.url || (c.domain ? `http${c.secure ? 's' : ''}://${c.domain.replace(/^\./,'')}${c.path || '/'}` : ''),
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        secure: c.secure,
        httpOnly: c.httpOnly,
        expirationDate: typeof c.expirationDate === 'number' ? c.expirationDate : undefined,
        sameSite: c.sameSite,
      } as any;
      const ok = await setCookie(det);
      if (ok) count++;
    }
    return count;
  } catch {
    return 0;
  }
}
