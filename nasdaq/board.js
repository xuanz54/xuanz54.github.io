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
  const definitions = {
    ndx: d => C.number(d.price) > 0,
    hero: d => d.fromHigh && d.returns,
    futures: d => Array.isArray(d.chart?.close) && d.chart.close.length > 0,
    leaders: d => Array.isArray(d.data), macro: d => d.pe && d.vxn,
    etf: d => Array.isArray(d.quotes), premiumHistory: d => Array.isArray(d.dates) && Array.isArray(d.average?.values), quota: d => Array.isArray(d.data), trend: d => Array.isArray(d.chart?.dates) && Array.isArray(d.chart?.close)
  };
  const charts = new Map(), signatures = new Map();
  let tab = 'market', marketView = 'overview', range = '3y', historyKey = 'history:range=3y', scale = 'linear', roll = '1y', premRange = '3y';
  let premiumSort = { key: 'premium', ascending: false }, quotaSort = { key: 'combined', ascending: false };
  let refreshing = false, toastTimer, drag = null, selected = null;
  let storage;
  try { storage = localStorage; } catch (_) { /* A private browser can disable storage. */ }
  const client = C.makeClient({ fetch: (...args) => fetch(...args), storage, onChange: (key) => { if (key.startsWith('history:') && key !== historyKey) return; render(); } });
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
  function stateHTML(key) {
    const s = client.state(key);
    if (s.loading) return s.data ? '' : '正在加载…';
    if (s.failed) return `${s.data ? '更新失败，保留已有数据' : '数据加载失败'} <button type="button" data-retry="${escape(key)}">重试</button>` + (s.data ? ` <span>上次获取：${date(s.savedAt, true)}</span>` : '');
    if (s.stale) return `当前显示缓存数据 · 上次获取：${date(s.savedAt, true)}`;
    return '';
  }
  function renderStatus() {
    all('[data-status]').forEach(el => { const key = el.dataset.status === 'history' ? historyKey : el.dataset.status; el.innerHTML = stateHTML(key); });
    const keys = ['ndx', 'hero', 'futures', 'leaders', 'macro', 'trend'];
    const errors = keys.filter(key => client.state(key).failed);
    const pending = keys.some(key => client.state(key).loading);
    $('overview-status').innerHTML = errors.length ? `部分数据未能更新。<button data-retry="overview">重试</button>` : pending && !data('ndx') ? '正在加载…' : keys.some(key => client.state(key).stale) && !pending ? '当前显示缓存数据' : '';
    const timestamps = [...client.states.values()].filter(s => s.data).map(s => Date.parse(s.data.updatedAt) || s.savedAt);
    text('updated', timestamps.length ? time(Math.max(...timestamps)) : '—');
  }
  function stat(label, value, note = '') { return `<span>${escape(label)} <strong>${value}</strong>${note ? ` · ${escape(note)}` : ''}</span>`; }
  function series(id, labels, values, { percent = false, spark = false, area = false, color, type = 'linear', signed = false } = {}) {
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
      type: 'line', data: { labels: xs, datasets: [{ data: ys, borderColor: accent, backgroundColor: /^#[0-9a-f]{6}$/i.test(accent) ? accent + '12' : 'rgba(69,165,232,.09)', borderWidth: spark ? 2.5 : 1.5, pointRadius: 0, pointHitRadius: 14, fill: spark || area, spanGaps: false, tension: .12 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: true, interaction: { intersect: false, mode: 'index' },
        plugins: { legend: { display: false }, tooltip: { enabled: !spark, callbacks: { label: ctx => percent ? C.percent(ctx.parsed.y) : C.format(ctx.parsed.y) } } },
        scales: { x: { display: !spark, grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0, color: css.getPropertyValue('--muted').trim(), font: { size: 11 } } }, y: { display: !spark, type, afterBuildTicks: axis => { if (axis.ticks.length > 7) { const step = Math.ceil((axis.ticks.length - 1) / 5); axis.ticks = axis.ticks.filter((_, i, ticks) => i % step === 0 || i === ticks.length - 1); } }, grid: { color: css.getPropertyValue('--grid').trim() || css.getPropertyValue('--border').trim() }, ticks: { maxTicksLimit: 7, color: css.getPropertyValue('--muted').trim(), font: { size: 11 }, callback: value => percent ? `${signed && value > 0 ? '+' : ''}${C.format(value, 0)}%` : C.format(value, 0) } } } }
    });
    charts.set(id, chart);
  }
  function overview() {
    const ndx = data('ndx'), hero = data('hero'), macro = data('macro'), fut = data('futures'), leaders = data('leaders');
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
    const top = (leaders?.data || []).filter(r => C.number(r.weight) !== null).sort((a, b) => b.weight - a.weight).slice(0, 10);
    text('breadth', leaders && top.length ? `${top.filter(r => C.number(r.change) > 0).length} 涨 / ${top.filter(r => C.number(r.change) !== null && C.number(r.change) < 0).length} 跌` : '—');
    const unknown = top.filter(r => C.number(r.change) === null).length;
    text('breadth-note', top.length ? `权重前十里 ${top.length - unknown} 只有涨跌` : '正在加载');
    const history = data('trend');
    if (history) series('hero-chart', history.chart.dates, history.chart.close, { spark: true, color: '#399ee6' });
  }
  function market() {
    const fut = data('futures'), leaders = data('leaders');
    if (fut) { series('futures-chart', fut.chart.labels || fut.chart.times, fut.chart.close, { area: true, color: getComputedStyle(document.documentElement).getPropertyValue(fut.changePct < 0 ? '--down' : '--up').trim() }); text('futures-time', '刷新 ' + time(fut.updatedAt)); }
    const top = (leaders?.data || []).filter(r => C.number(r.weight) !== null).sort((a, b) => b.weight - a.weight).slice(0, 10);
    $('leaders').innerHTML = top.length ? top.map((r, i) => `<div class="leader-row"><span class="leader-rank">${i + 1}</span><span class="leader-name">${escape(r.cnName || r.name || r.symbol)}<span class="share">${escape(r.symbol)}</span></span><span class="leader-weight">${C.format(r.weight)}%</span><strong class="leader-chg ${C.tone(r.change)}">${C.percent(r.change)}</strong></div>`).join('') : '<p class="review-empty">正在加载…</p>';
    text('leaders-note', top.length ? `前十合计权重 ${C.format(top.reduce((a, r) => a + Number(r.weight), 0), 1)}% · 当日涨跌` : '权重前十 · 当日涨跌');
    text('quote-fut-price', C.format(fut?.price)); $('quote-fut-price').className = 'q-v ' + C.tone(fut?.changePct);
    $('quote-fut-change').innerHTML = '今天 ' + pct(fut?.changePct);
    text('quote-ndx-price', C.format(data('ndx')?.price)); $('quote-ndx-change').innerHTML = '上次 ' + pct(data('ndx')?.changePct);
    setNumber('quote-ath-pct', data('hero')?.fromHigh?.ath?.pct, true);
    text('quote-ath-note', '前高 ' + C.format(data('hero')?.fromHigh?.ath?.close) + ' · ' + (data('hero')?.fromHigh?.ath?.date || '—'));
    if (marketView === 'history') renderHistory();
  }
  function renderHistory() {
    const d = data(historyKey);
    if (!d) {
      ['history-chart', 'rolling-chart'].forEach(id => { charts.get(id)?.destroy(); charts.delete(id); signatures.delete(id); });
      $('history-stats').innerHTML = ''; text('history-time', ''); return;
    }
    const chart = d.chart, summary = C.intervalStats(chart.dates, chart.close);
    $('history-stats').innerHTML = summary ? stat('区间收益', pct(summary.change)) + stat('最大回撤', pct(summary.maxDrawdown)) + stat('交易数据点', C.format(summary.count, 0), `${summary.from} — ${summary.to}`) : '<p class="hint">所选区间的数据不足。</p>';
    text('history-time', '收盘截至 ' + (d.dataAsOf || d.to || '—'));
    series('history-chart', chart.dates, chart.close, { type: scale });
    const rolling = chart['roll' + roll];
    series('rolling-chart', rolling?.dates || [], rolling?.values || [], { percent: true });
    text('rolling-note', (rolling?.values || []).some(v => C.number(v) !== null) ? `持有满 ${roll[0]} 年后的涨跌` : '暂无可用数据');
    if (selected) showSelection(selected.from, selected.to);
  }
  const premiumColumns = [
    ['code', '代码'], ['name', '名称'], ['price', '现价'], ['scaleYi', '规模', true], ['premium', '溢价'], ['change', '今日'], ['ret3m', '近3月', true], ['ret1y', '近1年', true], ['ret3y', '近3年', true]
  ];
  const quotaColumns = [
    ['code', '代码'], ['name', '名称'], ['channel', '代销额度'], ['direct', '直销额度'], ['purchaseFee', '申购费'], ['expenseFee', '运行费率'], ['scaleYi', '规模(亿)', true], ['nav', '净值', true], ['dayChange', '日涨跌', true], ['navDate', '净值日期', true], ['detail', '详情']
  ];
  function headings(table, columns, sort) {
    table.querySelector('thead').innerHTML = '<tr>' + columns.map(([key, label, extra]) => `<th scope="col"${extra ? ' class="extra"' : ''}${sort.key === key ? ` aria-sort="${sort.ascending ? 'ascending' : 'descending'}"` : ''}>${key === 'detail' ? label : `<button data-sort="${key}" type="button">${label}${sort.key === key ? sort.ascending ? ' ↑' : ' ↓' : ''}</button>`}</th>`).join('') + '</tr>';
  }
  function premiumTable() {
    const table = $('premium-table'), d = data('etf'); headings(table, premiumColumns, premiumSort);
    const quotes = (d?.quotes || []).map(row => C.premium({ ...row, name: C.etfName(row.code, row.name) }));
    const rows = C.sortRows(quotes, premiumSort.key, premiumSort.ascending);
    const values = rows.filter(r => r.code !== '159509' && C.number(r.premium) !== null).map(r => r.premium);
    $('premium-note').innerHTML = values.length ? `IOPV / 净值 · 均值 ${pct(values.reduce((a, b) => a + b, 0) / values.length)} · 最低 ${pct(Math.min(...values))} · 最高 ${pct(Math.max(...values))}` : '';
    table.querySelector('tbody').innerHTML = rows.length ? rows.map(r => '<tr>' + premiumColumns.map(([key, , extra]) => {
      let value;
      if (key === 'code') value = `<button class="code" data-copy="${escape(r.code)}" aria-label="复制代码 ${escape(r.code)}">${escape(r.code)}</button>`;
      else if (key === 'name') value = escape(r.name);
      else if (key === 'premium') value = `${pct(r.premium)}<small>${r.basis}${r.basis === '净值' ? ' · ' + escape(r.navDate || '—') : ''}</small>`;
      else if (['change', 'ret3m', 'ret1y', 'ret3y'].includes(key)) value = pct(r[key]);
      else value = C.format(r[key], key === 'price' ? 3 : 2);
      return `<td class="${extra ? 'extra ' : ''}${key === 'name' ? 'name' : ''}">${value}</td>`;
    }).join('') + '</tr>').join('') : `<tr><td colspan="9">正在加载…</td></tr>`;
    const h = data('premiumHistory');
    if (h) {
      const count = { '3m': 63, '1y': 250, '3y': 750 }[premRange];
      series('premium-chart', h.dates.slice(-count), h.average.values.slice(-count), { percent: true });
      text('premium-history-note', '口径：纳指100 ETF 收盘价 vs 单位净值（不含纳指科技）');
    }
  }
  function quotaTable() {
    const table = $('quota-table'), d = data('quota'); headings(table, quotaColumns, quotaSort);
    let rows = d?.data || [];
    if ($('buyable').checked) rows = rows.filter(r => C.quota(r).buyable || C.quota(r, true).buyable);
    const getter = (r, key) => key === 'channel' ? C.quota(r).value : key === 'direct' ? C.quota(r, true).value : key === 'combined' ? Math.max(C.quota(r).value ?? 0, C.quota(r, true).value ?? 0) : ['code', 'name', 'navDate'].includes(key) ? r[key] : C.number(r[key]);
    rows = C.sortRows(rows, quotaSort.key, quotaSort.ascending, getter);
    text('quota-count', `代销或直销任一可买 · 共 ${rows.length} 只`);
    table.querySelector('tbody').innerHTML = rows.length ? rows.map(r => '<tr>' + quotaColumns.map(([key, , extra]) => {
      let value;
      if (key === 'code') value = `<button class="code" data-copy="${escape(r.code)}" aria-label="复制代码 ${escape(r.code)}">${escape(r.code)}</button>`;
      else if (key === 'name') value = escape(String(r.name || '').replace(/纳斯达克100(?:指数)?(?:型)?(?:发起式)?(?:证券投资基金)?(?:\(QDII\))?/g, '纳指100').replace(/交易型开放式指数证券投资基金|发起式联接基金|指数型证券投资基金|指数证券投资基金/g, '').replace(/指数(?=[ACDI]$)/g, ''));
      else if (key === 'channel' || key === 'direct') value = escape(C.quota(r, key === 'direct').text);
      else if (key === 'navDate') value = escape(r.navDate || '—');
      else if (key === 'detail') value = /^\d{6}$/.test(r.code) ? `<a href="https://fund.eastmoney.com/${r.code}.html" target="_blank" rel="noopener noreferrer">详情</a>` : '—';
      else if (key === 'dayChange') value = pct(r.dayChange);
      else if (key === 'expenseFee' || key === 'purchaseFee') value = C.number(r[key]) === null ? '—' : `${C.format(r[key])}%`;
      else value = C.format(r[key], key === 'nav' ? 4 : 2);
      return `<td class="${extra ? 'extra ' : ''}${key === 'name' ? 'name' : ''}">${value}</td>`;
    }).join('') + '</tr>').join('') : `<tr><td colspan="11">${d ? '当前筛选下暂无可买基金，可关闭“只看可买”查看全部。' : '暂无额度数据。'}</td></tr>`;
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
    overview(); renderStatus();
    market();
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
      else { sort.key = button.dataset.sort; sort.ascending = ['name', 'code', 'expenseFee', 'purchaseFee', 'premium'].includes(sort.key); }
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
