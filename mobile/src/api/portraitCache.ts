// Memory only. Never persist portraits, tickets or credentials to disk.
export function createPortraitCache(now = Date.now) {
  type Entry = { expires: number; pending: Promise<string>; size: number };
  const entries = new Map<string, Entry>();
  let session = "";
  const clear = () => { entries.clear(); session = ""; };
  function load(token: string, uri: string, read: () => Promise<string>) {
    if (session !== token) { clear(); session = token; }
    const hit = entries.get(uri);
    if (hit && hit.expires > now()) return hit.pending;
    const pending = read().then(value => {
      const current = entries.get(uri);
      if (current?.pending === pending) {
        current.size = value.length;
        let size = 0;
        for (const [key, item] of [...entries].reverse()) {
          size += item.size;
          if (size > 8_000_000) entries.delete(key);
        }
      }
      return value;
    }).catch(error => {
      if (entries.get(uri)?.pending === pending) entries.delete(uri);
      throw error;
    });
    entries.delete(uri);
    entries.set(uri, { expires: now() + 90_000, pending, size: 0 });
    if (entries.size > 24) entries.delete(entries.keys().next().value!);
    return pending;
  }
  return { load, clear };
}
export const portraits = createPortraitCache();

export function readPortrait(uri: string, token: string) {
  return portraits.load(token, uri, async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(uri, { headers: { Authorization: token }, signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("Портрет недоступен");
      const blob = await response.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(blob);
      });
    } finally { clearTimeout(timer); }
  });
}
