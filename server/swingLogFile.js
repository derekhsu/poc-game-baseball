// server/swingLogFile.js
// 把揮棒紀錄附加到檔案，每筆一行 JSON。內容由 swingRecord.js 產生。

const fs = require('node:fs/promises');

const MAX_PENDING_LINES = 1000; // 硬碟太慢時最多積這麼多行，之後的丟掉

/**
 * 依序附加到檔案。任何失敗都只記錄並丟掉那一批，不影響比賽；之後仍會再試。
 * @param {object} options
 * @param {string | null} options.file null 表示不記錄
 * @param {number} options.maxBytes 檔案大小上限，到了就不再寫
 * @param {(line: string) => void} options.log
 * @param {Pick<typeof fs, 'appendFile' | 'stat'>} [options.fileSystem]
 */
function createSwingLogFile({ file, maxBytes, log, fileSystem = fs }) {
  let pending = [];
  let writing = null; // 正在寫入的 Promise
  let status = file ? 'ok' : 'off'; // 'off' | 'ok' | 'full' | 'error'

  const writeBatch = async () => {
    const text = pending.join('');
    pending = [];
    try {
      await fileSystem.appendFile(file, ''); // 檔案不存在時先建立，stat 才不會失敗
      const { size } = await fileSystem.stat(file);
      if (size + Buffer.byteLength(text) > maxBytes) {
        if (status !== 'full') log('揮棒紀錄已達大小上限，不再寫入');
        status = 'full';
        return;
      }
      if (text) await fileSystem.appendFile(file, text);
      status = 'ok';
    } catch (err) {
      status = 'error';
      log(`揮棒紀錄寫入失敗：${err.code ?? err.name}`);
    }
  };

  const flush = () => {
    writing ??= (async () => {
      do await writeBatch(); while (pending.length > 0);
      writing = null;
    })();
    return writing;
  };

  return {
    /** 啟動時先確認能不能寫，設定錯誤才會立刻看到 */
    async check() {
      if (file) await flush();
      return status;
    },
    write(record) {
      if (!file || pending.length >= MAX_PENDING_LINES) return;
      pending.push(`${JSON.stringify(record)}\n`);
      flush();
    },
    /** 等已經收下的紀錄寫完，結束程序前呼叫 */
    async close() {
      if (writing) await writing;
    },
    get status() {
      return status;
    },
  };
}

module.exports = { createSwingLogFile };
