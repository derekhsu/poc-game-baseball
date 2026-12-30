// 連線來源的計數鍵（規格第 7 節）。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addressKey } from '../src/address.js';

describe('addressKey', () => {
  it('IPv4 用原值', () => {
    assert.equal(addressKey('203.0.113.7'), '203.0.113.7');
  });

  it('IPv6 同一個 /64 得到同一個鍵', () => {
    const keys = ['2001:db8:1:2::1', '2001:0DB8:0001:0002:ffff:ffff:ffff:ffff', '2001:db8:1:2:3:4:5:6'].map(addressKey);
    assert.equal(new Set(keys).size, 1);
    assert.notEqual(addressKey('2001:db8:1:3::1'), keys[0]);
    assert.equal(addressKey('2001:db8::1'), addressKey('2001:db8:0:0:9::1'));
    assert.equal(addressKey('::1'), addressKey('::2'));
  });

  it('IPv4 對應的 IPv6 依 IPv4 計', () => {
    assert.equal(addressKey('::ffff:203.0.113.7'), '203.0.113.7');
  });

  it('沒有位址是 null', () => {
    assert.equal(addressKey(null), null);
    assert.equal(addressKey(''), null);
  });
});
