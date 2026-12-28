// 房主不在分頁時的標題提醒：何時改、何時恢復。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { JOINED_TITLE, createTitleNotice } from '../src/titleNotice.js';

const TITLE = 'Baseball 1v1';
function setup({ hidden = true } = {}) {
  const page = { title: TITLE, hidden };
  return { page, notice: createTitleNotice(page) };
}

describe('標題提醒', () => {
  it('等待對手而分頁在背景時，room:loading 與 game:ready 先到的那一個就提醒', () => {
    for (const type of ['room:loading', 'game:ready']) {
      const { page, notice } = setup();
      notice.received(type, 'waiting');
      assert.equal(page.title, JOINED_TITLE, type);
    }
  });

  it('先載入中再開賽，提醒保留到回到前景', () => {
    const { page, notice } = setup();
    notice.received('room:loading', 'waiting');
    notice.received('room:loading', 'loading');
    notice.received('game:ready', 'loading');
    notice.visibilityChanged();
    assert.equal(page.title, JOINED_TITLE); // 仍在背景
    page.hidden = false;
    notice.visibilityChanged();
    assert.equal(page.title, TITLE);
  });

  it('分頁在前景時不改', () => {
    const { page, notice } = setup({ hidden: false });
    notice.received('room:loading', 'waiting');
    assert.equal(page.title, TITLE);
    page.hidden = true; // 看過之後才切走，也不補提醒
    notice.visibilityChanged();
    notice.received('game:ready', 'loading');
    assert.equal(page.title, TITLE);
  });

  it('加入者（在大廳）與觀戰者不改；其他訊息也不改', () => {
    const { page, notice } = setup();
    for (const phase of ['lobby', 'watching', 'playing', 'game_over']) {
      for (const type of ['room:loading', 'game:ready']) notice.received(type, phase);
    }
    for (const type of ['room:public', 'room:spectating', 'room:list', 'opponent:disconnected']) notice.received(type, 'waiting');
    assert.equal(page.title, TITLE);
  });

  it('clear 恢復標題，重複提醒後也恢復成原本的', () => {
    const { page, notice } = setup();
    for (let i = 0; i < 2; i += 1) {
      notice.received('room:loading', 'waiting');
      notice.received('game:ready', 'waiting');
      notice.clear();
      assert.equal(page.title, TITLE);
    }
  });
});
