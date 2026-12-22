(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QuotesCore = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const number = value => value === null || value === undefined || typeof value === 'boolean' || String(value).trim() === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null;
  function format(value, digits = 2) {
    const n = number(value);
    return n === null ? '—' : n.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  function percent(value, digits = 2) {
    const n = number(value);
    return n === null ? '—' : `${n > 0 ? '+' : ''}${format(n, digits)}%`;
  }
  function tone(value) { const n = number(value); return n === null || n === 0 ? 'flat' : n > 0 ? 'up' : 'down'; }
  // Quote providers can return shortened labels that omit the fund manager.
  const etfNames = new Map([
    ['159501', '嘉实纳斯达克100ETF'],
    ['159509', '景顺长城纳斯达克科技ETF'],
    ['159513', '大成纳斯达克100ETF'],
    ['159632', '华安纳斯达克100ETF'],
    ['159659', '招商纳斯达克100ETF'],
    ['159660', '汇添富纳斯达克100ETF'],
    ['159696', '易方达纳斯达克100ETF'],
    ['159941', '广发纳斯达克100ETF'],
    ['513100', '国泰纳斯达克100ETF'],
    ['513110', '华泰柏瑞纳斯达克100ETF'],
    ['513300', '华夏纳斯达克100ETF'],
    ['513390', '博时纳斯达克100ETF'],
    ['513870', '富国纳斯达克100ETF']
  ]);
  function etfName(code, name) {
    return etfNames.get(String(code)) ?? (String(name ?? '').trim() || '—');
  }
  function premium(row) {
    const price = number(row.price), nav = number(row.nav), rawIopv = number(row.iopv);
    const iopv = rawIopv > 0 && rawIopv < 100 && !(nav > 0 && Math.abs(rawIopv - nav) > nav * .25) ? rawIopv : null;
    const rate = reference => price > 0 && reference > 0 && Math.abs(price - reference) <= reference * .35 ? (price - reference) / reference * 100 : null;
    const iopvPremium = rate(iopv), navPremium = rate(nav);
    return { ...row, premium: iopvPremium ?? navPremium, iopvPremium, navPremium, basis: iopvPremium !== null ? 'IOPV' : navPremium !== null ? '净值' : '—' };
  }
  function premiumStats(rows) {
    const funds = rows.filter(row => String(row.code) !== '159509');
    const byIopv = funds.filter(row => row.iopvPremium !== null);
    const basis = byIopv.length ? 'IOPV' : 'T-1';
    const key = byIopv.length ? 'iopvPremium' : 'navPremium';
    const samples = byIopv.length ? byIopv : funds.filter(row => row.navPremium !== null);
    const ordered = [...samples].sort((a, b) => a[key] - b[key]);
    return {
      basis, key, min: ordered[0], max: ordered.at(-1),
      average: samples.length ? samples.reduce((sum, row) => sum + row[key], 0) / samples.length : null,
      lowest: funds.filter(row => row.premium !== null).reduce((best, row) => !best || row.premium <= best.premium ? row : best, null)
    };
  }
  function quota(row, direct = false) {
    const text = String((direct ? row.directText : row.limitText) || '');
    const amount = number(direct ? row.directAmount : row.limitAmount);
    const paused = /暂停|停止|不销售/.test(text) || (direct ? amount === -1 || row.directKind === 'pause' : row.channelOnSale === false || /暂停|停止|失败/.test(String(row.buyStatus || '')));
    if (paused) return { text: text.includes('不销售') || (!direct && row.channelOnSale === false) ? '不销售' : '暂停', value: 0, buyable: false };
    if (/不限/.test(text)) return { text: text || '不限购', value: Infinity, buyable: true };
    return { text: text || (amount !== null && amount >= 0 ? `${format(amount, 0)}元` : '—'), value: amount !== null && amount >= 0 ? amount : null, buyable: amount > 0 };
  }
  function sortRows(rows, key, ascending, getter = (row, name) => row[name]) {
    return rows.map((row, index) => ({ row, index })).sort((a, b) => {
      const x = getter(a.row, key), y = getter(b.row, key);
      const missing = v => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
      if (missing(x) || missing(y)) return missing(x) === missing(y) ? a.index - b.index : missing(x) ? 1 : -1;
      const comparison = typeof x === 'number' && typeof y === 'number' ? x === y ? 0 : x < y ? -1 : 1 : String(x).localeCompare(String(y), 'zh-CN', { numeric: true });
      return (ascending ? comparison : -comparison) || a.index - b.index;
    }).map(entry => entry.row);
  }
  function sortQuota(rows, ascending) {
    const amount = row => (quota(row).value ?? 0) + (quota(row, true).value ?? 0);
    return [...rows].sort((a, b) => {
      const totalDifference = amount(a) - amount(b);
      const feeDifference = (number(a.expenseFee) ?? Infinity) - (number(b.expenseFee) ?? Infinity);
      return (ascending ? totalDifference : -totalDifference) || feeDifference || String(a.code).localeCompare(String(b.code));
    });
  }
  function intervalStats(dates, values, from = 0, to = values.length - 1) {
    const points = [];
    for (let i = Math.max(0, Math.min(from, to)); i <= Math.min(values.length - 1, Math.max(from, to)); i++) {
      const value = number(values[i]);
      if (value > 0) points.push({ date: dates[i], value });
    }
    if (points.length < 2) return null;
    let peak = points[0].value, maxDrawdown = 0;
    for (const point of points) { peak = Math.max(peak, point.value); maxDrawdown = Math.min(maxDrawdown, (point.value / peak - 1) * 100); }
    const first = points[0], last = points[points.length - 1];
    return { from: first.date, to: last.date, change: (last.value / first.value - 1) * 100, maxDrawdown, count: points.length };
  }
  function validDates(from, to, today) {
    const valid = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
    if (!valid(from) || !valid(to)) return '请填写有效的开始和结束日期。';
    if (from > to) return '开始日期不能晚于结束日期。';
    if (from < '1985-10-01' || to > today) return '请选择1985年10月1日至今天之间的日期。';
    return '';
  }
  function makeClient({ fetch: fetcher, storage, cacheRetention = {}, timeoutMs = 15000, now = Date.now, onChange = () => {} }) {
    const states = new Map(), pending = new Map();
    const prefix = 'xuanz-quotes-v1:';
    function state(key) {
      if (!states.has(key)) {
        let cached;
        try { cached = JSON.parse(storage?.getItem(prefix + key) || 'null'); } catch (_) { /* Ignore corrupt or unavailable storage. */ }
        const usable = cached && cached.data?.ok === true && Number.isFinite(cached.savedAt) && now() >= cached.savedAt && now() - cached.savedAt < (cacheRetention[key] ?? 6 * 3600000);
        states.set(key, { data: usable ? cached.data : null, savedAt: usable ? cached.savedAt : 0, stale: !!usable, loading: false, failed: false });
      }
      return states.get(key);
    }
    function load(key, url, validate = () => true, force = false, maxAge = 0) {
      if (pending.has(key)) return pending.get(key);
      const s = state(key);
      if (!force && s.data && !s.stale && now() - s.savedAt < maxAge) return Promise.resolve(s.data);
      s.loading = true; onChange(key, s);
      const task = Promise.resolve().then(async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await fetcher(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
          if (!response.ok) throw new Error('response');
          const data = await response.json();
          if (data?.ok !== true || !validate(data)) throw new Error('payload');
          s.data = data; s.savedAt = now(); s.stale = !!data.stale; s.failed = false;
          try { storage?.setItem(prefix + key, JSON.stringify({ data, savedAt: s.savedAt })); } catch (_) { /* A full cache must not prevent displaying live data. */ }
        } catch (_) { s.failed = true; s.stale = !!s.data; }
        finally { clearTimeout(timer); s.loading = false; pending.delete(key); onChange(key, s); }
        return s.data;
      });
      pending.set(key, task);
      return task;
    }
    return { state, load, states };
  }
  return { number, format, percent, tone, etfName, premium, premiumStats, quota, sortRows, sortQuota, intervalStats, validDates, makeClient };
});
