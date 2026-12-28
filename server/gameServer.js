// server/gameServer.js
// 組成一個遊戲伺服器：連線管理、遊戲訊息、心跳與揮棒紀錄。
// 不碰網路，由各執行環境的轉接層呼叫：Node.js 是 index.js，Cloudflare 是 cloudflare/src/index.js。

const { createConnections } = require('./connections');
const { createLimitedLog } = require('./limitedLog');
const { configure, handleMessage, handleDisconnect } = require('./messageHandler');
const { createRoomListPusher } = require('./publicRooms');
const { clearRooms } = require('./room');
const { toSwingRecord } = require('./swingRecord');

/**
 * 同一個程序只能有一個：房間存在 room.js 的模組變數裡。
 * @param {object} options
 * @param {ReturnType<import('./config').readConfig>} options.config
 * @param {(record: object) => void} [options.onSwing] 每一球判定後的紀錄；丟出例外不影響比賽
 * @param {(ws: object) => void} [options.abort] 見 connections.js
 * @param {(line: string) => void} [options.log]
 */
function createGameServer({ config, onSwing = () => {}, abort, log = createLimitedLog() }) {
  clearRooms(); // 重新建立時，之前留下的房間裡都是已經中斷的連線
  configure({
    maxRooms: config.maxRooms,
    maxSpectators: config.maxSpectators,
    maxSpectatorsPerRoom: config.maxSpectatorsPerRoom,
    onPitchResolved: (room, swing, result) => {
      try {
        onSwing(toSwingRecord(room, swing, result));
      } catch (err) {
        log(`揮棒紀錄失敗：${err.message}`);
      }
    },
  });

  const connections = createConnections({
    config,
    onMessage(ws, msg) {
      handleMessage(ws, msg);
      roomList.sync(); // 每則訊息後都比對，會影響列表的動作才不必逐一記得通知
    },
    onLeave(ws) {
      handleDisconnect(ws);
      roomList.sync();
    },
    abort,
    log,
  });
  const roomList = createRoomListPusher({
    getSockets: connections.sockets,
    maxListed: config.maxListedRooms,
    pushMs: config.roomListPushMs,
  });
  let heartbeat = null;

  return {
    accept(ws) {
      connections.accept(ws);
      roomList.sync();
      heartbeat ??= setInterval(() => {
        connections.checkAll();
        if (connections.size > 0) return;
        // 沒有人連線時停下來：在 Cloudflare 上，計時器會讓物件一直佔用免費額度
        clearInterval(heartbeat);
        heartbeat = null;
      }, config.heartbeatMs);
    },
    receive: connections.receive,
    fail: connections.fail,
    leave: connections.leave,
    /** 停止服務：通知並關閉所有連線 */
    close() {
      clearInterval(heartbeat);
      heartbeat = null;
      roomList.stop();
      connections.closeAll();
    },
  };
}

module.exports = { createGameServer };
