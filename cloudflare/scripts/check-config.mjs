// 部署前檢查設定檔。它是公開的，不可放機密；覆寫 Google 網址的設定只供本機測試，不可部署。
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const FORBIDDEN = ['GOOGLE_AUTH_URL', 'GOOGLE_TOKEN_URL', 'AUTH_TIMEOUT_MS', 'GOOGLE_CLIENT_SECRET', 'SESSION_KEY'];

/** 設定內容（註解除外）出現的不允許項目 */
export function findForbiddenSettings(text) {
  const code = text.replace(/("(?:\\.|[^"\\])*")|\/\/.*$/gm, (_, string) => string ?? '');
  return FORBIDDEN.filter((name) => code.includes(name));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const path of ['../wrangler.jsonc', '../pages/wrangler.jsonc']) {
    const found = findForbiddenSettings(readFileSync(new URL(path, import.meta.url), 'utf8'));
    if (found.length > 0) {
      console.error(`${path.slice(3)} 不可有：${found.join('、')}`);
      process.exit(1);
    }
  }
}
