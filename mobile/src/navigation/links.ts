const defaultBase = 'https://vspomin.ai/app';

export function websiteBase() {
  try {
    const url = new URL(process.env.EXPO_PUBLIC_WEB_URL || defaultBase);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return defaultBase;
    const basePath = url.pathname.replace(/\/+$/, "");
    const path = !basePath && ["vspomin.ai", "www.vspomin.ai"].includes(url.hostname) ? "/app" : basePath;
    return url.origin + path;
  } catch { return defaultBase; }
}

/** Match a known website and strip its configured app prefix, never a lookalike origin. */
export function websitePath(url: URL) {
  if (url.username || url.password) return null;
  const base = new URL(websiteBase());
  const prefix = base.pathname.replace(/\/+$/, "");
  if (url.origin === base.origin && url.pathname.startsWith(prefix + "/")) {
    return url.pathname.slice(prefix.length);
  }
  if (!["https:", "http:"].includes(url.protocol) ||
      !["vspomin.ai", "www.vspomin.ai"].includes(url.host)) return null;
  return url.pathname.replace(/^\/app\//, "/");
}

export function memorialPath(input: string): string | null {
  try {
    const url = new URL(input, 'https://vspomin.ai');
    if (url.username || url.password) return null;
    const path = url.protocol === 'vspomin:'
      ? url.hostname === 'm' ? `/m${url.pathname}` : !url.hostname ? url.pathname : null
      : websitePath(url);
    const match = path?.match(/^\/m\/(\d+)\/?$/);
    if(!match)return null;
    const id=Number(match[1]);
    return Number.isSafeInteger(id)&&id>0?`/m/${id}`:null;
  } catch { return null; }
}

export function directoryPath(text: string) {
  const raw = text.trim();
  const id = raw.replace(/^#/, "");
  return /^#?[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(id)) ? "/m/" + id : memorialPath(raw);
}
