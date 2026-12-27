// client/src/modelLoader.js
// 載入一組檔案：進度、停滯逾時、失敗後只重試沒成功的。
// 不碰 DOM 與 three.js，下載與解析由外部傳入，可用 node:test 測試；由 scene/playerAssets.js 使用。

/** 這段時間內沒有收到任何資料就放棄（毫秒）；只要還有進度，再慢也會繼續 */
export const STALL_MS = 20000;

/** 帶有原因代碼的載入錯誤，說明文字見 components/errorText.js */
class LoadError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason; // 'network' | 'stalled' | 'http' | 'parse'
  }
}

/**
 * 下載一個檔案並回報進度。
 * @param {typeof fetch} fetchFn
 * @param {string} url
 * @param {(received: number, total: number | null) => void} onProgress 解壓縮後的位元組數；不知道總量時 total 為 null
 * @returns {Promise<ArrayBuffer>}
 */
export async function download(fetchFn, url, onProgress) {
  const controller = new AbortController();
  let stalled = false;
  let timer = null;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, STALL_MS);
  };

  touch();
  try {
    const response = await fetchFn(url, { signal: controller.signal });
    if (!response.ok) throw new LoadError('http');
    // 有壓縮時 Content-Length 是壓縮後的大小，對不上實際讀到的量，當作不知道總量
    const isEncoded = response.headers.get('content-encoding') !== null;
    const total = isEncoded ? null : Number(response.headers.get('content-length')) || null;
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      touch();
      chunks.push(value);
      received += value.length;
      onProgress(received, total);
    }
    return await new Blob(chunks).arrayBuffer();
  } catch (err) {
    if (err instanceof LoadError) throw err;
    throw new LoadError(stalled ? 'stalled' : 'network');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {object} options
 * @param {Record<string, string>} options.urls 名稱 → 網址
 * @param {typeof fetch} options.fetchFn
 * @param {(data: ArrayBuffer) => object} options.parse
 * @param {(state: { status: 'loading' | 'ready' | 'error', progress: number | null, error: string | null }) => void} options.onChange
 *   progress 為 0 到 1，還不知道總量時為 null；error 為第一個失敗的原因
 */
export function createModelLoader({ urls, fetchFn, parse, onChange }) {
  const names = Object.keys(urls);
  const loaded = new Map();
  let isLoading = false;

  const load = async () => {
    if (isLoading || loaded.size === names.length) return;
    isLoading = true;
    const sizes = new Map(); // 這次要下載的檔案 → [已收到, 總量]
    const todo = names.filter((name) => !loaded.has(name));

    const getProgress = () => {
      const all = [...sizes.values()];
      if (all.length < todo.length || all.some(([, total]) => !total)) return null;
      const received = all.reduce((sum, [n]) => sum + n, 0);
      return Math.min(1, received / all.reduce((sum, [, total]) => sum + total, 0));
    };

    onChange({ status: 'loading', progress: null, error: null });
    const results = await Promise.allSettled(todo.map(async (name) => {
      const data = await download(fetchFn, urls[name], (received, total) => {
        sizes.set(name, [received, total]);
        onChange({ status: 'loading', progress: getProgress(), error: null });
      });
      try {
        loaded.set(name, parse(data));
      } catch {
        throw new LoadError('parse');
      }
    }));
    isLoading = false;

    const failed = results.find((result) => result.status === 'rejected');
    if (failed) onChange({ status: 'error', progress: null, error: failed.reason.reason });
    else onChange({ status: 'ready', progress: 1, error: null });
  };

  return {
    /** 開始載入；載入中或已完成時不做事，失敗後再呼叫就是重試 */
    load,
    get: (name) => loaded.get(name),
  };
}
