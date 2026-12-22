/* global QuotesCore, Chart */
(() => {
  'use strict';
  const C = QuotesCore, $ = id => document.getElementById(id);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const API = 'https://nasboard.cn/api/';
  const endpoints = {
    ndx: 'ndx-quote', hero: 'ndx-hero', futures: 'nq-futures', leaders: 'constituents', macro: 'vxn-pe',
    etf: 'etf-quotes', premiumHistory: 'review-prem', quota: 'list', trend: 'ndx-drawdown?range=3m'
  };
  const age = { ndx: 60000, hero: 600000, futures: 60000, leaders: 60000, macro: 600000, etf: 60000, premiumHistory: 600000, quota: 120000, trend: 600000 };
  const hasWeight = row => C.number(row?.weight) > 0;
  const definitions = {
    ndx: d => C.number(d.price) > 0,
    hero: d => d.fromHigh && d.returns,
    futures: d => Array.isArray(d.chart?.close) && d.chart.close.length > 0,
    leaders: d => Array.isArray(d.data) && d.data.some(hasWeight),
    macro: d => d.pe && d.vxn,
    etf: d => Array.isArray(d.quotes), premiumHistory: d => Array.isArray(d.dates) && Array.isArray(d.average?.values), quota: d => Array.isArray(d.data), trend: d => Array.isArray(d.chart?.dates) && Array.isArray(d.chart?.close)
  };
  const charts = new Map(), signatures = new Map();
  let tab = 'market', marketView = 'overview', range = '3y', historyKey = 'history:range=3y', scale = 'linear', roll = '1y', premRange = '3y';
  let premiumSort = { key: 'premium', ascending: false }, quotaSort = { key: 'combined', ascending: false };
  let refreshing = false, toastTimer, drag = null, selected = null;
  let storage;
  try { storage = localStorage; } catch (_) { /* A private browser can disable storage. */ }
  const client = C.makeClient({ fetch: (...args) => fetch(...args), storage, cacheRetention: { leaders: Infinity }, onChange: (key) => { if (key.startsWith('history:') && key !== historyKey) return; render(); } });
  const data = key => client.state(key).data;
  const text = (id, value) => { $(id).textContent = value; };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const pct = value => `<span class="${C.tone(value)}">${C.percent(value)}</span>`;
  function setNumber(id, value, isPercent = false, digits = 2) { text(id, isPercent ? C.percent(value, digits) : C.format(value, digits)); $(id).classList.remove('up', 'down', 'flat'); $(id).classList.add(C.tone(value)); }
  function time(value) { return value ? new Date(value).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—'; }
  function shortDate(value) { if (!value) return '—'; const d = new Date(value); return Number.isFinite(d.getTime()) ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}` : '—'; }
  function date(value, withTime = false) {
    if (!value) return '—';
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', ...(withTime ? { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false } : {}) }) : '—';
  }
  function request(key, force = false) {
    return client.load(key, API + endpoints[key], definitions[key], force, age[key]);
  }
  function requestHistory(force = false) {
    const key = historyKey;
    return client.load(key, API + 'ndx-drawdown?' + key.slice(8), d => Array.isArray(d.chart?.dates) && Array.isArray(d.chart?.close) && d.chart.dates.length === d.chart.close.length, force, 600000);
  }
  function stateHTML(key, hasData) {
    const s = client.state(key);
    hasData ??= Boolean(s.data);
    if (s.loading && !hasData) return '正在加载…';
    const sourceTime = key === 'leaders' && Date.parse(s.data?.updatedAt);
    const timestamp = sourceTime ? `数据时间 ${date(sourceTime, true)}` : `上次获取 ${date(s.savedAt, true)}`;
    if (s.failed && !s.loading) return `${hasData ? `更新失败，显示上次数据 · ${timestamp}` : '数据暂不可用'} <button type="button" data-retry="${escape(key)}">重试</button>`;
    if (s.stale && hasData) return `当前显示缓存数据 · ${timestamp}`;
    return '';
  }
  function renderStatus(top) {
    all('[data-status]').forEach(el => {
      const key = el.dataset.status === 'history' ? historyKey : el.dataset.status;
      el.innerHTML = stateHTML(key, key === 'leaders' ? top.length > 0 : undefined);
    });
    const keys = ['ndx', 'hero', 'macro', 'trend'];
    const errors = keys.filter(key => client.state(key).failed);
    const pending = keys.some(key => client.state(key).loading);
    $('overview-status').innerHTML = errors.length ? `部分数据未能更新。<button data-retry="overview">重试</button>` : pending && !data('ndx') ? '正在加载…' : '';
    const timestamps = [...client.states.values()].filter(s => s.data).map(s => Date.parse(s.data.updatedAt) || s.savedAt);
    text('updated', timestamps.length ? time(Math.max(...timestamps)) : '—');
  }
  function stat(label, value, note = '') { return `<span>${escape(label)} <strong>${value}</strong>${note ? ` · ${escape(note)}` : ''}</span>`; }
  function scaleYi(value) {
    const n = C.number(value);
    return n > 0 ? n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2) + '亿' : '—';
  }
  function series(id, labels, values, { percent = false, spark = false, area = false, color, type = 'linear', signed = false, spanGaps = false, width = 1.5, timeLabel = value => value, tooltipLabel = '', xTicks = 6 } = {}) {
    const canvas = $(id);
    if (!canvas || !canvas.getClientRects().length) return;
    if (typeof Chart === 'undefined') { canvas.parentElement.dataset.chartError = '图表资源加载失败，请刷新页面。'; return; }
    delete canvas.parentElement.dataset.chartError;
    let xs = Array.isArray(labels) ? labels : [], ys = Array.isArray(values) ? values.map(C.number) : [];
    const count = Math.min(xs.length, ys.length); xs = xs.slice(0, count); ys = ys.slice(0, count);
    const css = getComputedStyle(document.documentElement), accent = color || css.getPropertyValue('--accent').trim();
    const signature = JSON.stringify([xs, ys, percent, spark, area, accent, type, document.documentElement.dataset.theme]);
    if (signatures.get(id) === signature) return;
    charts.get(id)?.destroy(); signatures.set(id, signature);
    const chart = new Chart(canvas, {
      type: 'line', data: { labels: xs, datasets: [{ data: ys, borderColor: accent, backgroundColor: /^#[0-9a-f]{6}$/i.test(accent) ? accent + '12' : 'rgba(69,165,232,.09)', borderWidth: spark ? 2.5 : width, pointRadius: 0, pointHitRadius: 14, fill: spark || area, spanGaps, tension: .12 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: true, interaction: { intersect: false, mode: 'index' },
        plugins: { legend: { display: false }, tooltip: { enabled: !spark, callbacks: { label: ctx => tooltipLabel + (percent ? C.percent(ctx.parsed.y) : C.format(ctx.parsed.y)) } } },
        scales: { x: { display: !spark, grid: { display: false }, ticks: { maxTicksLimit: xTicks, maxRotation: 0, color: css.getPropertyValue('--muted').trim(), font: { size: 11 }, callback: value => timeLabel(xs[value]) } }, y: { display: !spark, type, afterBuildTicks: axis => { if (axis.ticks.length > 7) { const step = Math.ceil((axis.ticks.length - 1) / 5); axis.ticks = axis.ticks.filter((_, i, ticks) => i % step === 0 || i === ticks.length - 1); } }, grid: { color: css.getPropertyValue('--grid').trim() || css.getPropertyValue('--border').trim() }, ticks: { maxTicksLimit: 7, color: css.getPropertyValue('--muted').trim(), font: { size: 11 }, callback: value => percent ? `${signed && value >= 0 ? '+' : ''}${C.format(value, 0)}%` : C.format(value, 0) } } } }
    });
    charts.set(id, chart);
  }
  function overview(top) {
    const ndx = data('ndx'), hero = data('hero'), macro = data('macro'), fut = data('futures');
    setNumber('ndx-price', ndx?.price); $('ndx-price').classList.remove('up'); $('ndx-price').classList.add(C.tone(ndx?.changePct)); setNumber('ndx-change', ndx?.changePct, true);
    text('ndx-date', ndx ? `${shortDate(ndx.asOf || ndx.updatedAt)} 收盘` : '正在加载');
    $('returns').innerHTML = [['w1', '近一周'], ['m1', '近一月'], ['m3', '近三月'], ['y1', '近一年']].map(([key, label]) => `<div class="home-hero-stat"><span>${label}</span><strong class="${C.tone(hero?.returns?.[key])}">${C.percent(hero?.returns?.[key])}</strong></div>`).join('');
    setNumber('ath-pct', hero?.fromHigh?.ath?.pct, true);
    text('ath-note', '前高 ' + C.format(hero?.fromHigh?.ath?.close) + ' · ' + shortDate(hero?.fromHigh?.ath?.date));
    const distance = C.number(hero?.fromHigh?.ath?.pct);
    $('ath-progress').value = distance === null ? 0 : Math.max(0, Math.min(100, 100 + distance));
    text('pe-value', C.format(macro?.pe?.forward?.value, 1));
    text('pe-note', macro ? `历史分位 ${C.format(macro.pe?.forward?.percentile, 1)}% · ${macro.pe?.forward?.label?.label || '—'} · ${macro.pe?.forward?.asOf || '—'}` : '正在加载估值');
    text('vxn-value', C.format(macro?.vxn?.value, 1));
    text('vxn-note', macro ? `${macro.vxn?.status?.label || '—'} · 较前一日 ${C.percent(macro.vxn?.changePct)}` : '正在加载');
    setNumber('fut-change', fut?.changePct, true);
    text('fut-note', fut ? `报价 ${C.format(fut.price)} · 盘中` : '正在加载');
    text('breadth', top.length ? `${top.filter(r => C.number(r.change) > 0).length} 涨 / ${top.filter(r => C.number(r.change) !== null && C.number(r.change) < 0).length} 跌` : '—');
    const unknown = top.filter(r => C.number(r.change) === null).length;
    const leadersState = client.state('leaders');
    text('breadth-note', top.length ? `${leadersState.stale ? '缓存数据 · ' : ''}权重前十里 ${top.length - unknown} 只有涨跌` : leadersState.failed && !leadersState.loading ? '数据暂不可用' : '正在加载');
    const history = data('trend');
    if (history) series('hero-chart', history.chart.dates, history.chart.close, { spark: true, color: '#399ee6' });
  }
  function market(top) {
    const fut = data('futures');
    if (fut) { series('futures-chart', fut.chart.labels || fut.chart.times, fut.chart.close, { area: true, color: getComputedStyle(document.documentElement).getPropertyValue(fut.changePct < 0 ? '--down' : '--up').trim() }); text('futures-time', '刷新 ' + time(fut.updatedAt)); }
    $('leaders').innerHTML = top.map((r, i) => `<div class="leader-row"><span class="leader-rank">${i + 1}</span><span class="leader-name">${escape(r.cnName || r.name || r.symbol)}<span class="share">${escape(r.symbol)}</span></span><span class="leader-weight">${C.format(r.weight)}%</span><strong class="leader-chg ${C.tone(r.change)}">${C.percent(r.change)}</strong></div>`).join('');
    text('leaders-note', top.length ? `前十合计权重 ${C.format(top.reduce((a, r) => a + Number(r.weight), 0), 1)}% · 当日涨跌` : '权重前十 · 当日涨跌');
    text('quote-fut-price', C.format(fut?.price)); $('quote-fut-price').className = 'q-v ' + C.tone(fut?.changePct);
    $('quote-fut-change').innerHTML = '今天 ' + pct(fut?.changePct);
    text('quote-ndx-price', C.format(data('ndx')?.price)); $('quote-ndx-change').innerHTML = '上次 ' + pct(data('ndx')?.changePct);
    setNumber('quote-ath-pct', data('hero')?.fromHigh?.ath?.pct, true);
    text('quote-ath-note', '前高 ' + C.format(data('hero')?.fromHigh?.ath?.close) + ' · ' + (data('hero')?.fromHigh?.ath?.date || '—'));
    if (marketView === 'history') renderHistory();
  }
  function renderHistory() {
    const years = roll[0] + ' 年';
    text('rolling-note', `每个点是从那天收盘买进，持有满 ${years} 后的涨跌。近 ${years} 还没满，右边留空。`);
    const d = data(historyKey);
    if (!d) {
      ['history-chart', 'rolling-chart'].forEach(id => { charts.get(id)?.destroy(); charts.delete(id); signatures.delete(id); });
      $('rolling-stats').innerHTML = '';
      $('rolling-empty').hidden = !client.state(historyKey).loading;
      text('rolling-empty', '正在计算滚动收益…');
      $('history-stats').innerHTML = ''; text('history-time', ''); return;
    }
    const chart = d.chart, summary = C.intervalStats(chart.dates, chart.close);
    $('history-stats').innerHTML = summary ? stat('区间收益', pct(summary.change)) + stat('最大回撤', pct(summary.maxDrawdown)) + stat('交易数据点', C.format(summary.count, 0), `${summary.from} — ${summary.to}`) : '<p class="hint">所选区间的数据不足。</p>';
    text('history-time', '收盘截至 ' + (d.dataAsOf || d.to || '—'));
    series('history-chart', chart.dates, chart.close, { type: scale });
    const rolling = chart['roll' + roll];
    const dates = rolling?.dates || [], values = rolling?.values || [];
    const last = values.findLastIndex(v => C.number(v) !== null);
    series('rolling-chart', dates, values, { percent: true, signed: true });
    $('rolling-stats').innerHTML = stat(`最近满 ${years}`, last < 0 ? '暂无' : pct(values[last]), dates[last] ? `自 ${dates[last]}` : '');
    $('rolling-empty').hidden = last >= 0;
    text('rolling-empty', '所选区间暂无滚动收益数据。');
    if (selected) showSelection(selected.from, selected.to);
  }
  const premiumColumns = [
    ['code', '代码'], ['name', '名称'], ['price', '现价'], ['scaleYi', '规模', true], ['premium', '溢价'], ['change', '今日'], ['ret3m', '近3月', true], ['ret1y', '近1年', true], ['ret3y', '近3年', true]
  ];
  const quotaColumns = [
    ['rank', '#', true], ['code', '代码'], ['name', '名称'], ['channel', '代销额度'], ['direct', '直销额度'], ['purchaseFee', '申购费'], ['expenseFee', '运行费率'], ['scaleYi', '规模', true], ['nav', '净值', true], ['dayChange', '日涨跌', true], ['navDate', '净值日期', true], ['detail', '详情']
  ];
  function headings(table, columns, sort) {
    table.querySelector('thead').innerHTML = '<tr>' + columns.map(([key, label, extra]) => `<th scope="col"${extra ? ' class="extra"' : ''}${sort.key === key ? ` aria-sort="${sort.ascending ? 'ascending' : 'descending'}"` : ''}>${['rank', 'detail'].includes(key) ? label : `<button data-sort="${key}" type="button">${label}${sort.key === key ? sort.ascending ? ' ↑' : ' ↓' : ''}</button>`}</th>`).join('') + '</tr>';
  }
  function premiumTable() {
    const table = $('premium-table'), d = data('etf'); headings(table, premiumColumns, premiumSort);
    const quotes = (d?.quotes || []).map(row => C.premium({ ...row, name: C.etfName(row.code, row.name) }));
    const rows = C.sortRows(quotes, premiumSort.key, premiumSort.ascending);
    const stats = C.premiumStats(quotes);
    const bound = (label, fund) => `${label} ${pct(fund?.[stats.key])}${fund ? ` · ${escape(fund.name.replace(/纳斯达克(?:100|科技)ETF|纳指100|ETF/g, '').trim() || fund.code)}` : ''}`;
    const navDate = quotes.map(r => r.navDate).filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value)).sort().at(-1);
    $('premium-note').innerHTML = rows.length ? [
      `${stats.basis} 均值 ${pct(stats.average)}`, bound('最低', stats.min), bound('最高', stats.max),
      stats.basis === 'T-1' && navDate ? `净值 ${escape(navDate)}` : ''
    ].filter(Boolean).join('<span class="sep">·</span>') : d ? '暂无溢价数据' : '正在统计溢价…';
    table.querySelector('tbody').innerHTML = rows.length ? rows.map(r => `<tr${r === stats.lowest ? ' class="best-row"' : ''}>` + premiumColumns.map(([key, , extra]) => {
      let value;
      if (key === 'code') value = `<button class="code" data-copy="${escape(r.code)}" aria-label="复制代码 ${escape(r.code)}">${escape(r.code)}</button>`;
      else if (key === 'name') value = escape(r.name) + (r === stats.lowest ? '<span class="best-tag">最低溢价</span>' : '');
      else if (key === 'price') value = C.number(r.price) > 0 && /^\d{6}$/.test(r.code) ? `<a class="link" href="https://finance.sina.com.cn/fund/quotes/${r.code}/bc.shtml" target="_blank" rel="noopener noreferrer">${C.format(r.price, 3)}</a>` : '—';
      else if (key === 'scaleYi') value = scaleYi(r.scaleYi);
      else if (key === 'premium') value = `<span class="${C.tone(r.premium)}">${r.premium === null ? '—' : C.format(r.premium) + '%'}</span>`;
      else if (['change', 'ret3m', 'ret1y', 'ret3y'].includes(key)) value = pct(r[key]);
      return `<td class="${extra ? 'extra ' : ''}${key === 'premium' ? 'prem-col' : key}">${value}</td>`;
    }).join('') + '</tr>').join('') : `<tr><td colspan="9">${d ? '暂无溢价数据' : '正在加载…'}</td></tr>`;
    const h = data('premiumHistory');
    if (h) {
      const count = { '3m': 63, '1y': 250, '3y': 750 }[premRange];
      const start = Math.max(0, h.dates.length - count);
      const dates = h.dates.slice(start), values = h.average.values.slice(start, start + dates.length);
      const valid = values.map(C.number).filter(value => value !== null);
      const funds = h.summary?.count ?? h.sampleFunds?.length;
      const interval = dates.length ? `${String(dates[0]).slice(5)} → ${String(dates.at(-1)).slice(5)}` : '—';
      $('reviewPremStats').innerHTML = [
        stat('区间', escape(interval)), stat('最新均值', pct(valid.at(-1))),
        stat('期间最低', pct(valid.length ? Math.min(...valid) : null)),
        stat('期间最高', pct(valid.length ? Math.max(...valid) : null)),
        `<span>样本 <strong>${C.format(funds, 0)}</strong> 只</span>`
      ].join('');
      text('premium-history-note', `口径：${h.metricLabel || '纳指100 ETF 收盘价 vs 单位净值（不含纳指科技）'} · ${dates.length} 个交易日`);
      series('premium-chart', dates, values, {
        percent: true, signed: true, area: true, spanGaps: true, width: 2.2, xTicks: 8,
        color: document.documentElement.dataset.theme === 'dark' ? '#38bdf8' : '#2563eb',
        timeLabel: value => String(value ?? '').slice(2), tooltipLabel: '平均溢价 '
      });
    }
  }
  function quotaTable() {
    const table = $('quota-table'), d = data('quota'); headings(table, quotaColumns, quotaSort);
    let rows = d?.data || [];
    const buyable = $('buyable').checked;
    if (buyable) rows = rows.filter(r => C.quota(r).buyable || C.quota(r, true).buyable);
    const getter = (r, key) => {
      if (key === 'channel' || key === 'direct') {
        const quota = C.quota(r, key === 'direct');
        return /^(暂停|不销售)$/.test(quota.text) ? null : quota.value;
      }
      return ['code', 'name', 'navDate'].includes(key) ? r[key] : C.number(r[key]);
    };
    rows = quotaSort.key === 'combined' ? C.sortQuota(rows, quotaSort.ascending) : C.sortRows(rows, quotaSort.key, quotaSort.ascending, getter);
    const best = rows.reduce((previous, row) => {
      const amount = Math.max(C.quota(row).value ?? 0, C.quota(row, true).value ?? 0);
      return amount > previous.amount ? { code: row.code, amount } : previous;
    }, { code: null, amount: 0 });
    text('quota-count', `${buyable ? '代销或直销任一可买' : '全部基金'} · 共 ${d ? rows.length : '—'} 只`);
    table.querySelector('tbody').innerHTML = rows.length ? rows.map((r, index) => `<tr${r.code === best.code ? ' class="high-limit"' : ''}>` + quotaColumns.map(([key, , extra]) => {
      let value, tip;
      if (key === 'rank') value = index + 1;
      else if (key === 'code') value = `<button class="code" data-copy="${escape(r.code)}" aria-label="复制代码 ${escape(r.code)}">${escape(r.code)}</button>`;
      else if (key === 'name') value = escape(String(r.name || '').replace(/ETF(?:发起式)?联接|发起式联接|发起(?:\(QDII\))?|联接|\(QDII\)|QDII|人民币|指数/g, '').replace(/纳斯达克100/g, '纳指100').replace(/纳斯达克科技/g, '纳指科技').replace(/([ACDEFYI])类$/g, '$1').replace(/\s+/g, ' ').trim() || '—');
      else if (key === 'channel' || key === 'direct') value = escape(C.quota(r, key === 'direct').text);
      else if (key === 'navDate') value = escape(r.navDate && r.navDate !== '-' ? r.navDate : '—');
      else if (key === 'detail') value = /^\d{6}$/.test(r.code) ? `<a href="https://fund.eastmoney.com/${r.code}.html" target="_blank" rel="noopener noreferrer">详情</a>` : '—';
      else if (key === 'dayChange') value = pct(r.dayChange);
      else if (key === 'scaleYi') value = scaleYi(r.scaleYi);
      else if (key === 'purchaseFee') {
        value = r.purchaseFeeText && r.purchaseFeeText !== '-' ? escape(r.purchaseFeeText) : C.number(r.purchaseFee) === null ? '—' : `${C.format(r.purchaseFee)}%`;
        if (value !== '—') tip = r.purchaseDiscounted ? '天天基金优惠费率' : '最高申购费率';
      } else if (key === 'expenseFee') {
        value = C.number(r.expenseFee) === null ? '—' : `${C.format(r.expenseFee)}%`;
        if (value !== '—') tip = [['manageFee', '管理'], ['custodyFee', '托管'], ['salesFee', '销售服务']]
          .filter(([fee]) => C.number(r[fee]) !== null)
          .map(([fee, label]) => `${label} ${C.format(r[fee])}%`).join(' + ') || '管理费 + 托管费 + 销售服务费';
      } else value = C.number(r.nav) > 0 ? C.format(r.nav, 4) : '—';
      const column = ['channel', 'direct'].includes(key) ? 'limit-col' : key;
      return `<td class="${extra ? 'extra ' : ''}${column}"${tip ? ` title="${escape(tip)}"` : ''}>${value}</td>`;
    }).join('') + '</tr>').join('') : `<tr><td colspan="${quotaColumns.length}">${d && buyable ? '当前筛选下暂无可买基金，可关闭“只看可买”查看全部。' : '暂无额度数据。'}</td></tr>`;
  }
  function macroView() {
    const d = data('macro'); if (!d) return;
    const pe = d.pe?.forward, vxn = d.vxn;
    const peCard = (label, item) => `<div class="val-card"><div class="val-card-label">${label}</div><div class="val-card-main"><strong class="val-card-val">${C.format(item?.value, 1)}</strong><span class="val-badge">${escape(item?.label?.label || '—')}</span></div><div class="val-card-rows"><div><span>历史分位</span><strong>${C.number(item?.percentile) === null ? '—' : C.format(item.percentile, 1) + '%'}</strong></div><div><span>数据日期</span><strong>${escape(item?.asOf || '—')}</strong></div></div></div>`;
    $('value-stats').innerHTML = peCard('Forward PE', pe) + peCard('PE（TTM）', d.pe?.trailing);
    $('mood-stats').innerHTML = `<div class="val-card"><div class="val-card-label">市场波动 · VXN</div><div class="val-card-main"><strong class="val-card-val">${C.format(vxn?.value, 1)}</strong><span>${escape(vxn?.status?.label || '—')}</span></div><div class="val-card-rows"><div><span>较前一日</span><strong>${pct(vxn?.changePct)}</strong></div><div><span>数据日期</span><strong>${escape(vxn?.date || '—')}</strong></div></div></div>`;
    text('pe-date', '纳指100 PE · 历史分位走势'); text('vxn-date', '纳指100 期权隐含波动率');
    series('pe-chart', d.pe?.chart?.dates, d.pe?.chart?.values);
    series('vxn-chart', vxn?.chart?.dates, vxn?.chart?.values);
  }
  function render() {
    const top = (data('leaders')?.data || []).filter(hasWeight).sort((a, b) => b.weight - a.weight).slice(0, 10);
    overview(top); renderStatus(top);
    market(top);
    if (data('etf') || tab === 'premium') premiumTable();
    if (data('quota') || tab === 'quota') quotaTable();
    macroView();
  }
  function loadActive(force = false) {
    if (tab === 'market') return marketView === 'history' ? requestHistory(force) : Promise.all([request('futures', force), request('leaders', force)]);
    if (tab === 'premium') return Promise.all([request('etf', force), request('premiumHistory', force)]);
    if (tab === 'quota') return request('quota', force);
    return request('macro', force);
  }
  async function refresh(force = false) {
    if (refreshing) return; refreshing = true; $('refresh').disabled = true;
    try { await Promise.all([request('ndx', force), request('hero', force), request('futures', force), request('leaders', force), request('macro', force), request('trend', force), loadActive(force)]); }
    finally { refreshing = false; $('refresh').disabled = false; }
  }
  function setTab(next, updateHash = true) {
    if (!['market', 'premium', 'quota', 'value', 'mood'].includes(next)) next = 'market';
    tab = next;
    all('[data-tab]').forEach(button => { const active = button.dataset.tab === tab; button.setAttribute('aria-selected', String(active)); button.classList.toggle('active', active); button.tabIndex = active ? 0 : -1; });
    if (updateHash) history.replaceState(null, '', '#' + tab);
    render(); loadActive();
    if (updateHash) $('panel-' + tab).scrollIntoView({ behavior: 'instant', block: 'start' });
  }
  function selectMarket(view) {
    marketView = view;
    all('[data-market-view]').forEach(button => { const active = button.dataset.marketView === view; button.setAttribute('aria-selected', String(active)); button.classList.toggle('active', active); button.tabIndex = active ? 0 : -1; });
    $('market-overview').hidden = view !== 'overview'; $('market-history').hidden = view !== 'history'; render(); loadActive();
  }
  function chooseHistory(nextRange, query) {
    range = nextRange; historyKey = 'history:' + (query || 'range=' + range); selected = null; drag = null;
    $('brush').hidden = true; $('clear-selection').hidden = true; text('selection-info', '在图上横向拖选，查看区间收益和最大回撤。');
    all('[data-range]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.range === range)));
    $('custom-toggle').setAttribute('aria-pressed', String(range === 'custom'));
    render(); requestHistory();
  }
  function showSelection(from, to) {
    const d = data(historyKey); if (!d) return;
    const result = C.intervalStats(d.chart.dates, d.chart.close, from, to);
    if (!result) { text('selection-info', '请至少选择两个有效交易数据点。'); return; }
    $('selection-info').innerHTML = `${escape(result.from)} — ${escape(result.to)} · 区间收益 ${pct(result.change)} · 最大回撤 ${pct(result.maxDrawdown)}`;
    $('clear-selection').hidden = false;
  }
  function bindBrush() {
    const canvas = $('history-chart');
    const xAt = event => { const chart = charts.get('history-chart'); if (!chart) return null; const rect = canvas.getBoundingClientRect(); return Math.max(chart.chartArea.left, Math.min(chart.chartArea.right, (event.clientX - rect.left) * chart.width / rect.width)); };
    canvas.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !data(historyKey)) return;
      const x = xAt(event); if (x === null) return;
      drag = { start: x, end: x, key: historyKey }; canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (!drag || drag.key !== historyKey) return;
      drag.end = xAt(event); const rect = canvas.getBoundingClientRect(), chart = charts.get('history-chart');
      $('brush').hidden = false; $('brush').style.left = Math.min(drag.start, drag.end) * rect.width / chart.width + 'px'; $('brush').style.width = Math.abs(drag.start - drag.end) * rect.width / chart.width + 'px';
    });
    canvas.addEventListener('pointerup', event => {
      if (!drag) return;
      const chart = charts.get('history-chart'); drag.end = xAt(event);
      if (chart && drag.end !== null && Math.abs(drag.start - drag.end) > 5) {
        selected = { from: Math.round(chart.scales.x.getValueForPixel(Math.min(drag.start, drag.end))), to: Math.round(chart.scales.x.getValueForPixel(Math.max(drag.start, drag.end))) }; showSelection(selected.from, selected.to);
      } else $('brush').hidden = true;
      drag = null;
    });
    canvas.addEventListener('pointercancel', () => { drag = null; $('brush').hidden = true; });
  }
  function toast(message) { text('toast', message); $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2400); }
  document.addEventListener('click', async event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.dataset.tab) setTab(button.dataset.tab);
    if (button.dataset.goto) { if (button.dataset.goto === 'market') selectMarket('overview'); setTab(button.dataset.goto); }
    if (button.dataset.jump) { if (button.dataset.jump === 'reviewQuotePanel') selectMarket('history'); $(button.dataset.jump === 'reviewQuotePanel' ? 'history-wrap' : button.dataset.jump).scrollIntoView({ behavior: 'instant', block: 'start' }); }
    if (button.dataset.marketView) selectMarket(button.dataset.marketView);
    if (button.dataset.retry) { const key = button.dataset.retry; if (key === 'overview') refresh(true); else if (key.startsWith('history:')) requestHistory(true); else request(key, true); }
    if (button.dataset.range) chooseHistory(button.dataset.range);
    if (button.dataset.scale) { scale = button.dataset.scale; all('[data-scale]').forEach(b => b.setAttribute('aria-pressed', String(b === button))); renderHistory(); }
    if (button.dataset.roll) { roll = button.dataset.roll; all('[data-roll]').forEach(b => b.setAttribute('aria-pressed', String(b === button))); renderHistory(); }
    if (button.dataset.premRange) { premRange = button.dataset.premRange; all('[data-prem-range]').forEach(b => b.setAttribute('aria-pressed', String(b === button))); premiumTable(); }
    if (button.dataset.full) { const shell = $(button.dataset.full + '-shell'); const full = shell.classList.toggle('full'); button.setAttribute('aria-pressed', String(full)); button.textContent = full ? '简洁表格' : '完整表格'; }
    if (button.dataset.sort) {
      const isPremium = button.closest('table').id === 'premium-table';
      const sort = isPremium ? premiumSort : quotaSort;
      if (sort.key === button.dataset.sort) sort.ascending = !sort.ascending;
      else { sort.key = button.dataset.sort; sort.ascending = ['name', 'code'].includes(sort.key); }
      isPremium ? premiumTable() : quotaTable();
    }
    if (button.dataset.copy) { try { await navigator.clipboard.writeText(button.dataset.copy); toast('已复制 ' + button.dataset.copy); } catch (_) { toast('复制失败，代码为 ' + button.dataset.copy); } }
  });
  all('[role=tablist]').forEach(list => list.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const buttons = [...list.querySelectorAll('[role=tab]')], current = buttons.indexOf(document.activeElement); if (current < 0) return;
    event.preventDefault(); const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[index].focus(); buttons[index].click();
  }));
  $('refresh').addEventListener('click', () => refresh(true));
  $('theme').addEventListener('click', () => { document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; try { storage?.setItem('quotes-theme', document.documentElement.dataset.theme); } catch (_) { /* Optional preference. */ } render(); });
  $('buyable').addEventListener('change', quotaTable);
  $('custom-toggle').addEventListener('click', () => { $('custom-range').hidden = !$('custom-range').hidden; $('custom-toggle').setAttribute('aria-expanded', String(!$('custom-range').hidden)); });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  $('date-from').max = today; $('date-to').max = today; $('date-to').value = today;
  const prior = new Date(); prior.setFullYear(prior.getFullYear() - 3); $('date-from').value = prior.toISOString().slice(0, 10);
  $('custom-range').addEventListener('submit', event => { event.preventDefault(); const from = $('date-from').value, to = $('date-to').value; const error = C.validDates(from, to, today); text('date-error', error); if (!error) chooseHistory('custom', new URLSearchParams({ range: 'custom', from, to }).toString()); });
  $('clear-selection').addEventListener('click', () => { selected = null; $('brush').hidden = true; $('clear-selection').hidden = true; text('selection-info', '在图上横向拖选，查看区间收益和最大回撤。'); });
  window.addEventListener('hashchange', () => { const target = location.hash.slice(1); if (target === 'overview') { setTab('market', false); window.scrollTo({ top: 0 }); } else setTab(target); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (document.hidden) return; request('ndx'); request('futures'); request('leaders'); if (tab === 'premium') request('etf'); }, 60000);
  setInterval(() => { if (!document.hidden && tab === 'quota') request('quota'); }, 120000);
  setInterval(() => { if (document.hidden) return; request('hero'); request('macro'); request('trend'); if (tab === 'premium') request('premiumHistory'); if (tab === 'market' && marketView === 'history') requestHistory(); }, 600000);
  const syncHeader = () => document.documentElement.style.setProperty('--sticky-h', document.querySelector('.topbar').getBoundingClientRect().height + 'px');
  syncHeader(); new ResizeObserver(syncHeader).observe(document.querySelector('.topbar'));
  const lazy = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const key = entry.target.id.replace('panel-', '');
      if (key === 'premium') { request('etf'); request('premiumHistory'); }
      if (key === 'quota') request('quota');
      if (key === 'value' || key === 'mood') request('macro');
    }
  }, { rootMargin: '150px 0px', threshold: 0 });
  all('main > [role=tabpanel]').forEach(panel => lazy.observe(panel));
  let scrolling = false;
  window.addEventListener('scroll', () => {
    if (scrolling) return;
    scrolling = true;
    requestAnimationFrame(() => {
      scrolling = false;
      const offset = document.querySelector('.topbar').getBoundingClientRect().height + 60;
      const reached = all('main > [role=tabpanel]').filter(panel => panel.getBoundingClientRect().top <= offset);
      const current = reached.length ? reached[reached.length - 1].id.replace('panel-', '') : 'market';
      if (current !== tab) {
        tab = current;
        all('[data-tab]').forEach(button => { const active = button.dataset.tab === tab; button.setAttribute('aria-selected', String(active)); button.classList.toggle('active', active); button.tabIndex = active ? 0 : -1; });
      }
    });
  }, { passive: true });
  bindBrush(); setTab(location.hash.slice(1) || 'market', false); refresh();
  if (location.hash && location.hash !== '#overview') setTab(location.hash.slice(1));
})();
