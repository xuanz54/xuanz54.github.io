const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../source/nasdaq/core.js');
const { readFileSync } = require('node:fs');
const path = require('node:path');

test('missing financial values remain missing; zero is a valid quote', () => {
  for (const value of [null, undefined, '', ' ', false, {}, 'N/A', Infinity]) {
    assert.equal(C.number(value), null);
    assert.equal(C.percent(value), '—');
  }
  assert.equal(C.percent(0), '0.00%');
  assert.equal(C.percent(-1.23), '-1.23%');
  assert.equal(C.percent(1), '+1.00%');
  assert.equal(C.tone(null), 'flat');
});
test('ETF display names identify the fund by code and retain names of new listings', () => {
  assert.equal(C.etfName('159509', '纳指科技'), '景顺长城纳斯达克科技ETF');
  assert.equal(C.etfName(159696, '纳100ETF'), '易方达纳斯达克100ETF');
  assert.equal(C.etfName('159659', '纳指'), '招商纳斯达克100ETF');
  assert.equal(C.etfName('999999', ' 新上市ETF '), '新上市ETF');
  assert.equal(C.etfName('999999'), '—');
});
test('premium chooses plausible IOPV, falls back to dated NAV and rejects missing references', () => {
  let result = C.premium({ price: 2.2, iopv: 2, nav: 1.9 });
  assert.equal(result.basis, 'IOPV'); assert.ok(Math.abs(result.premium - 10) < 1e-10);
  result = C.premium({ price: 2.2, iopv: 200, nav: 2, navDate: '2026-12-02' });
  assert.equal(result.basis, '净值'); assert.equal(result.navDate, '2026-12-02');
  assert.equal(C.premium({ price: 2, iopv: null, nav: null }).premium, null);
  assert.equal(C.premium({ price: null, iopv: 2 }).premium, null);
  assert.equal(C.premium({ price: 2.8, nav: 2 }).premium, null);
});
test('premium summary uses one basis, excludes Nasdaq Technology and keeps the table minimum', () => {
  const funds = [
    { code: '159501', price: 2.2, iopv: 2, nav: 1.9 },
    { code: '159696', price: 2.02, nav: 2 },
    { code: '159509', price: 2, iopv: 2, nav: 2 }
  ];
  const stats = C.premiumStats(funds.map(C.premium));
  assert.equal(stats.basis, 'IOPV');
  assert.equal(stats.min.code, '159501');
  assert.equal(stats.max.code, '159501');
  assert.equal(stats.lowest.code, '159696');
  assert.ok(Math.abs(stats.average - 10) < 1e-10);
  const navStats = C.premiumStats(funds.map(row => C.premium({ ...row, iopv: null })));
  assert.equal(navStats.basis, 'T-1');
  assert.equal(navStats.min.code, '159696');
  assert.equal(navStats.max.code, '159501');
});
test('quota distinguishes paused, unlimited, unknown, zero and independently available channels', () => {
  assert.equal(C.quota({ limitText: '不限购' }).value, Infinity);
  assert.equal(C.quota({ limitAmount: 100, buyStatus: '暂停申购' }).buyable, false);
  assert.equal(C.quota({ directText: '暂停', directAmount: -1 }, true).buyable, false);
  assert.equal(C.quota({}).text, '—');
  assert.equal(C.quota({ limitAmount: 0 }).text, '0元');
  const row = { channelOnSale: false, limitAmount: 0, directAmount: 50, directText: '50元' };
  assert.equal(C.quota(row).buyable, false); assert.equal(C.quota(row, true).buyable, true);
});
test('sorting keeps missing data last in both directions, including unlimited quota', () => {
  const rows = [{ v: null }, { v: 0 }, { v: 3 }, { v: Infinity }];
  assert.deepEqual(C.sortRows(rows, 'v', true).map(r => r.v), [0, 3, Infinity, null]);
  assert.deepEqual(C.sortRows(rows, 'v', false).map(r => r.v), [Infinity, 3, 0, null]);
});
test('default quota sort uses both channels, then lower expense fee and fund code', () => {
  const rows = [
    { code: '000004', limitAmount: 100, expenseFee: .3 },
    { code: '000003', limitAmount: 60, directAmount: 60, expenseFee: .4 },
    { code: '000002', limitAmount: 120, expenseFee: .4 },
    { code: '000001', directText: '不限购', expenseFee: .5 },
    { code: '000005', directAmount: 120, expenseFee: .2 }
  ];
  assert.deepEqual(C.sortQuota(rows, false).map(r => r.code), ['000001', '000005', '000002', '000003', '000004']);
});
test('selected interval returns and drawdown respect selection and ignore absent prices', () => {
  const dates = ['a', 'b', 'c', 'd', 'e'];
  const values = [100, 120, null, 90, 110];
  const result = C.intervalStats(dates, values);
  assert.ok(Math.abs(result.change - 10) < 1e-10); assert.equal(result.maxDrawdown, -25);
  assert.equal(result.count, 4);
  assert.deepEqual(C.intervalStats(dates, values, 4, 1), { from: 'b', to: 'e', change: (110 / 120 - 1) * 100, maxDrawdown: -25, count: 3 });
  assert.equal(C.intervalStats(dates, values, 2, 2), null);
});
test('date selection rejects inverted, invalid and future dates', () => {
  assert.equal(C.validDates('2020-01-01', '2026-12-04', '2026-12-04'), '');
  for (const [from, to] of [['2026-12-04', '2020-01-01'], ['2026-02-30', '2026-12-04'], ['2026-12-04', '2027-01-01'], ['1980-01-01', '2026-12-04']]) {
    assert.notEqual(C.validDates(from, to, '2026-12-04'), '');
  }
});
const memoryStorage = () => {
  const values = new Map();
  return { getItem: k => values.get(k) || null, setItem: (k, v) => values.set(k, v) };
};
test('live fetches deduplicate, respect TTL, cache results and retain data on HTTP/payload failures', async () => {
  let count = 0, time = 1000, failure = false;
  const storage = memoryStorage();
  const fetcher = async () => { count++; return { ok: !failure, json: async () => ({ ok: true, price: 123 }) }; };
  const client = C.makeClient({ fetch: fetcher, storage, now: () => time });
  await Promise.all([client.load('ndx', '/test'), client.load('ndx', '/test')]);
  assert.equal(count, 1); assert.equal(client.state('ndx').data.price, 123);
  await client.load('ndx', '/test', () => true, false, 60000); assert.equal(count, 1);
  failure = true; time += 1000;
  await client.load('ndx', '/test', () => true, true);
  assert.equal(client.state('ndx').data.price, 123); assert.equal(client.state('ndx').stale, true); assert.equal(client.state('ndx').failed, true);
  failure = false;
  await client.load('ndx', '/test', () => false, true); assert.equal(client.state('ndx').data.price, 123); assert.equal(client.state('ndx').failed, true);
  await client.load('ndx', '/test', () => true, true); assert.equal(client.state('ndx').failed, false);
  const restored = C.makeClient({ fetch: fetcher, storage, now: () => time });
  assert.equal(restored.state('ndx').data.price, 123); assert.equal(restored.state('ndx').stale, true);
  const expired = C.makeClient({ fetch: fetcher, storage, now: () => time + 7 * 3600000 });
  assert.equal(expired.state('ndx').data, null);
});
test('the last successful weight data survives a later visit and a failed refresh', async () => {
  const storage = memoryStorage();
  const payload = { ok: true, data: [{ symbol: 'AAPL', weight: 10 }] };
  const original = C.makeClient({ fetch: async () => ({ ok: true, json: async () => payload }), storage, now: () => 1000 });
  await original.load('leaders', '/weights');

  const fetcher = async () => ({ ok: false, status: 502 });
  const restored = C.makeClient({ fetch: fetcher, storage, now: () => 86401000, cacheRetention: { leaders: Infinity } });
  assert.deepEqual(restored.state('leaders').data, payload);
  assert.equal(restored.state('leaders').stale, true);
  await restored.load('leaders', '/weights');
  assert.equal(restored.state('leaders').failed, true);
  assert.deepEqual(restored.state('leaders').data, payload);
  assert.equal(restored.state('leaders').savedAt, 1000);
});
test('timeout, corrupt cache and unavailable storage fail safely and remain retryable', async () => {
  const fetcher = (_, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  const client = C.makeClient({ fetch: fetcher, timeoutMs: 10, storage: { getItem: () => '{bad json' } });
  await client.load('ndx', '/test'); assert.equal(client.state('ndx').failed, true); assert.equal(client.state('ndx').data, null);
  await client.load('ndx', '/test'); assert.equal(client.state('ndx').loading, false);
  const noStorage = C.makeClient({ fetch: async () => ({ ok: true, json: async () => ({ ok: true }) }), storage: { getItem() { throw Error(); }, setItem() { throw Error(); } } });
  await noStorage.load('x', '/test'); assert.equal(noStorage.state('x').failed, false);
  const syncFailure = C.makeClient({ fetch() { throw Error(); } });
  await syncFailure.load('x', '/test'); await syncFailure.load('x', '/test'); assert.equal(syncFailure.state('x').loading, false);
});
test('board assets do not load excluded integrations or expose source branding in markup', () => {
  const root = path.join(__dirname, '../source/nasdaq');
  const html = readFileSync(path.join(root, 'index.html'), 'utf8');
  const js = readFileSync(path.join(root, 'board.js'), 'utf8');
  assert.ok(!/nasboard|纳指手记|订阅|留言|iframe|twikoo|analytics/i.test(html));
  assert.ok(!/api\/(subscribe|visit|twikoo)|serviceWorker|sendBeacon/.test(js));
  assert.equal((html.match(/data-tab="/g) || []).length, 5);
  assert.ok(html.includes('<title>纳指看板</title>'));
  assert.ok(html.includes('/nasdaq/reference.css'));
  assert.ok(!html.includes('/quotes/'));
  assert.ok(html.includes('class="home-metrics"'));
  assert.ok(html.includes('class="macro-chart-wrap"'));
  assert.ok(!js.includes('panel.hidden = panel.id'));
});
