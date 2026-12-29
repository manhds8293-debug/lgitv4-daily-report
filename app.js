(function () {
  'use strict';

  var STORAGE_DATA = 'lgitv4_reports_v2';
  var STORAGE_GIT = 'lgitv4_git_cfg_v2';
  var P = window.ZaloParser;

  var CONTRACTOR_COLORS = {
    'Shinbo': '#2585f6',
    'DOOWON': '#10b981',
    'Daemyoung': '#f59e0b'
  };
  var FALLBACK_COLORS = ['#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];

  var STATUS_LABEL = {};
  P.STATUSES.forEach(function (s) { STATUS_LABEL[s.key] = s.label; });

  var state = {
    project: 'LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)',
    updatedAt: '',
    reports: [],
    history: [],
    mode: 'week', // day | week | month
    anchorDate: '2026-12-29',
    monthAnchor: '2026-12',
    viewMode: 'cards',
    previewReports: [],
    editingId: null,
    lastDeleted: null,
    lastRemoteSha: '',
    lastSyncMsg: ''
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function parseIso(iso) {
    var p = iso.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }

  function toIso(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function addDays(iso, n) {
    var d = parseIso(iso);
    d.setDate(d.getDate() + n);
    return toIso(d);
  }

  function getMonday(iso) {
    var d = parseIso(iso);
    var day = d.getDay();
    var diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return toIso(d);
  }

  function fmtDM(iso) {
    return iso.slice(8, 10) + '/' + iso.slice(5, 7);
  }

  function fmtVN(iso) {
    if (!iso || iso.length !== 10) return iso || '—';
    return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
  }

  function contractorColor(name, idx) {
    return CONTRACTOR_COLORS[name] || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
  }

  function toast(msg, onUndo) {
    var el = $('toast');
    $('toastMsg').textContent = msg;
    var btn = $('toastUndo');
    if (onUndo) {
      btn.style.display = 'inline-block';
      btn.onclick = function () {
        el.classList.remove('show');
        onUndo();
      };
    } else {
      btn.style.display = 'none';
      btn.onclick = null;
    }
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, onUndo ? 6000 : 2800);
  }

  function setStatus(id, msg, kind) {
    var el = $(id);
    if (!el) return;
    el.innerHTML = msg ? '<div class="status-banner ' + (kind || '') + '">' + esc(msg) + '</div>' : '';
  }

  function addHistory(action, summary) {
    state.history.unshift({
      at: new Date().toISOString(),
      action: action,
      summary: summary
    });
    if (state.history.length > 200) state.history.length = 200;
  }

  function buildPayload() {
    return {
      project: state.project,
      updatedAt: new Date().toISOString(),
      reports: state.reports,
      history: state.history
    };
  }

  function saveLocal() {
    var payload = buildPayload();
    state.updatedAt = payload.updatedAt;
    localStorage.setItem(STORAGE_DATA, JSON.stringify(payload));
    return payload;
  }

  function loadLocal() {
    try {
      var raw = localStorage.getItem(STORAGE_DATA);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function loadGitCfg() {
    try { return JSON.parse(localStorage.getItem(STORAGE_GIT) || '{}'); }
    catch (e) { return {}; }
  }

  function saveGitCfg() {
    var prev = loadGitCfg();
    var cfg = {
      repo: $('ghRepo').value.trim(),
      branch: $('ghBranch').value.trim() || 'main',
      path: $('ghPath').value.trim() || 'data/reports.json',
      token: $('ghToken').value.trim(),
      lastSha: prev.lastSha || '',
      lastSync: prev.lastSync || ''
    };
    localStorage.setItem(STORAGE_GIT, JSON.stringify(cfg));
    return cfg;
  }

  function applyPayload(payload) {
    if (!payload || !Array.isArray(payload.reports)) return;
    state.project = payload.project || state.project;
    state.updatedAt = payload.updatedAt || '';
    state.reports = payload.reports.map(P.normalizeReport);
    state.history = Array.isArray(payload.history) ? payload.history : [];
    var dates = state.reports.map(function (r) { return r.date; }).sort();
    if (dates.length && !dates.includes(state.anchorDate)) {
      state.anchorDate = dates[dates.length - 1];
      state.monthAnchor = state.anchorDate.slice(0, 7);
    }
    renderAll();
  }

  async function initData() {
    var fetched = null;
    try {
      var res = await fetch('data/reports.json?t=' + Date.now());
      if (res.ok) fetched = await res.json();
    } catch (e) { /* offline file:// fallback */ }

    var local = loadLocal();
    if (local && (!fetched || (local.updatedAt && local.updatedAt > (fetched.updatedAt || '')))) {
      applyPayload(local);
    } else if (fetched) {
      applyPayload(fetched);
    } else {
      renderAll();
    }
  }

  function getUniqueContractors() {
    var set = {};
    state.reports.forEach(function (r) { set[r.contractor] = true; });
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'vi'); });
  }

  function getPeriodDates() {
    if (state.mode === 'day') {
      return [state.anchorDate];
    }
    if (state.mode === 'week') {
      var mon = getMonday(state.anchorDate);
      var out = [];
      for (var i = 0; i < 7; i++) out.push(addDays(mon, i));
      return out;
    }
    // month
    var y = Number(state.monthAnchor.slice(0, 4));
    var m = Number(state.monthAnchor.slice(5, 7));
    var daysInMonth = new Date(y, m, 0).getDate();
    var mOut = [];
    for (var d = 1; d <= daysInMonth; d++) mOut.push(y + '-' + pad2(m) + '-' + pad2(d));
    return mOut;
  }

  function getPeriodReports(dates, ignoreSearch) {
    var dateSet = {};
    dates.forEach(function (d) { dateSet[d] = true; });
    var contractor = $('filterContractor').value;
    var q = ignoreSearch ? '' : $('filterSearch').value.trim().toLowerCase();

    return state.reports.filter(function (r) {
      if (!dateSet[r.date]) return false;
      if (contractor && r.contractor !== contractor) return false;
      if (q) {
        var hay = [r.contractor, r.date, (r.zones || []).join(' '), (r.workItems || []).map(function (w) { return w.text + ' ' + w.category + ' ' + w.location + ' ' + w.blocker; }).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.manpower.total || 0) - (a.manpower.total || 0);
    });
  }

  function groupDailyTotals(reports) {
    var byDate = {};
    reports.forEach(function (r) {
      if (!byDate[r.date]) byDate[r.date] = { total: 0, byContractor: {} };
      var t = Number((r.manpower && r.manpower.total) || 0);
      byDate[r.date].total += t;
      byDate[r.date].byContractor[r.contractor] = (byDate[r.date].byContractor[r.contractor] || 0) + t;
    });
    return byDate;
  }

  function renderHeader() {
    var ts = state.updatedAt ? new Date(state.updatedAt).toLocaleString('vi-VN') : '—';
    $('sidebarSync').textContent = 'Cập nhật: ' + ts;
    $('projectName').textContent = state.project.split('(')[0].trim();

    var sel = $('filterContractor');
    var prev = sel.value;
    var list = getUniqueContractors();
    sel.innerHTML = '<option value="">Tất cả nhà thầu</option>' +
      list.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    sel.value = list.indexOf(prev) !== -1 ? prev : '';

    document.querySelectorAll('.seg-btn').forEach(function (b) {
      var active = b.getAttribute('data-mode') === state.mode;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (state.mode === 'day') {
      $('periodLabel').textContent = fmtVN(state.anchorDate);
      $('modeHintText').textContent = 'Chế độ Ngày: xem quân số & đầu việc chi tiết trong ngày';
      $('mainChartTitle').textContent = 'Quân số theo nhà thầu (' + fmtDM(state.anchorDate) + ')';
      $('mainChartSub').textContent = 'Phân bổ theo từng nhà thầu báo cáo';
      $('summaryTitle').textContent = 'Hạng mục công việc ngày ' + fmtDM(state.anchorDate);
    } else if (state.mode === 'week') {
      var ds = getPeriodDates();
      $('periodLabel').textContent = fmtDM(ds[0]) + ' – ' + fmtDM(ds[6]);
      $('modeHintText').textContent = 'Chế độ Tuần: xem từng ngày · Chọn Tháng để gom theo tuần';
      $('mainChartTitle').textContent = 'Biểu đồ nhân lực theo tuần';
      $('mainChartSub').textContent = 'Tổng người theo từng ngày · chỉ tính ngày có báo cáo';
      $('summaryTitle').textContent = 'Tóm tắt hạng mục công việc trong tuần';
    } else {
      var ym = state.monthAnchor.split('-');
      $('periodLabel').textContent = 'Tháng ' + ym[1] + '/' + ym[0];
      $('modeHintText').textContent = 'Chế độ Tháng: gom theo tuần · hiển thị TB & đỉnh ngày có báo cáo';
      $('mainChartTitle').textContent = 'Biểu đồ nhân lực theo tháng';
      $('mainChartSub').textContent = 'TB và đỉnh quân số theo từng tuần trong tháng';
      $('summaryTitle').textContent = 'Tóm tắt hạng mục công việc trong tháng';
    }

    var mym = state.monthAnchor.split('-');
    $('monthLabel').textContent = 'Tháng ' + mym[1] + '/' + mym[0];
    $('monthlyCard').style.display = state.mode === 'month' ? 'none' : 'block';
  }

  function renderKPIs(dates, reports) {
    var byDate = groupDailyTotals(reports);
    var reportedDates = Object.keys(byDate).sort();
    var dailyValues = reportedDates.map(function (d) { return byDate[d].total; });
    var avg = dailyValues.length ? (dailyValues.reduce(function (a, b) { return a + b; }, 0) / dailyValues.length) : 0;
    var peak = dailyValues.length ? Math.max.apply(null, dailyValues) : 0;

    var allWorkItems = [];
    reports.forEach(function (r) { (r.workItems || []).forEach(function (w) { allWorkItems.push(w); }); });
    var unknownStatusCount = allWorkItems.filter(function (w) { return w.status === 'chua_cap_nhat'; }).length;

    var cards;
    if (state.mode === 'day') {
      var daySum = dailyValues.length ? dailyValues[0] : 0;
      var cCount = {};
      reports.forEach(function (r) { cCount[r.contractor] = true; });
      cards = [
        { label: 'Tổng nhân lực ngày', value: reportedDates.length ? daySum : '—', unit: reportedDates.length ? 'người' : 'chưa có BC', note: 'Ngày ' + fmtVN(state.anchorDate) },
        { label: 'Nhà thầu báo cáo', value: Object.keys(cCount).length, unit: 'nhà thầu', note: 'Theo bộ lọc hiện tại' },
        { label: 'Đầu việc đã ghi nhận', value: allWorkItems.length, unit: 'đầu việc', note: 'Tách từ nội dung Zalo' },
        { label: 'Chưa cập nhật tiến độ', value: unknownStatusCount, unit: '/ ' + allWorkItems.length, note: 'Cần xác nhận trạng thái' }
      ];
    } else {
      var periodName = state.mode === 'week' ? 'tuần' : 'tháng';
      cards = [
        { label: 'Nhân lực TB/ngày có báo cáo', value: dailyValues.length ? (Math.round(avg * 10) / 10) : '—', unit: 'người', note: 'Không cộng dồn ngày tránh trùng người' },
        { label: 'Đỉnh nhân lực trong ' + periodName, value: dailyValues.length ? peak : '—', unit: 'người', note: dailyValues.length ? 'Ngày cao nhất có báo cáo' : 'Chưa có dữ liệu' },
        { label: 'Ngày có báo cáo', value: reportedDates.length, unit: '/ ' + dates.length + ' ngày', note: 'Khác với ngày quân số = 0' },
        { label: 'Đầu việc đã ghi nhận', value: allWorkItems.length, unit: 'trong dữ liệu ' + periodName, note: unknownStatusCount + ' việc chưa có trạng thái' }
      ];
    }

    $('kpiGrid').innerHTML = cards.map(function (c) {
      return '<div class="kpi-card">' +
        '<div class="kpi-label">' + esc(c.label) + '</div>' +
        '<div class="kpi-value-row"><span class="kpi-value">' + esc(c.value) + '</span><span class="kpi-unit">' + esc(c.unit) + '</span></div>' +
        '<div class="kpi-note">' + esc(c.note) + '</div>' +
        '</div>';
    }).join('');
  }

  function renderMainChart(dates, reports) {
    var box = $('mainChart');
    var foot = $('mainChartFoot');
    var seriesMode = $('chartSeriesMode').value;
    var byDate = groupDailyTotals(reports);
    var contractors = getUniqueContractors();

    if (state.mode === 'day') {
      if (!reports.length) {
        box.innerHTML = '<div class="empty-state">Chưa có báo cáo cho ngày ' + fmtVN(state.anchorDate) + '.</div>';
        foot.textContent = '';
        return;
      }
      var rows = reports.slice().sort(function (a, b) { return b.manpower.total - a.manpower.total; });
      var maxD = Math.max.apply(null, rows.map(function (r) { return r.manpower.total; }).concat([10]));
      var wD = 540, hD = Math.max(190, rows.length * 46 + 30);
      var svgD = rows.map(function (r, i) {
        var y = 16 + i * 46;
        var bw = Math.max(6, Math.round((r.manpower.total / maxD) * 330));
        var col = contractorColor(r.contractor, i);
        return '<text x="116" y="' + (y + 20) + '" text-anchor="end" fill="#334155" font-size="13" font-weight="700">' + esc(r.contractor) + '</text>' +
          '<rect x="128" y="' + (y + 5) + '" width="330" height="22" rx="6" fill="#f1f5f9"/>' +
          '<rect x="128" y="' + (y + 5) + '" width="' + bw + '" height="22" rx="6" fill="' + col + '"/>' +
          '<text x="' + (128 + bw + 8) + '" y="' + (y + 21) + '" fill="#0f172a" font-size="13" font-weight="800">' + r.manpower.total + '</text>';
      }).join('');
      box.innerHTML = '<svg viewBox="0 0 ' + wD + ' ' + hD + '" width="100%" height="' + hD + '" role="img" aria-label="Quân số theo nhà thầu">' + svgD + '</svg>';
      foot.textContent = 'Tổng ngày ' + fmtVN(state.anchorDate) + ': ' + rows.reduce(function (s, r) { return s + r.manpower.total; }, 0) + ' người.';
      return;
    }

    if (state.mode === 'month') {
      box.innerHTML = renderWeeksSvg(state.monthAnchor, reports);
      foot.textContent = 'Trung bình & đỉnh chỉ tính trên những ngày có báo cáo trong từng tuần.';
      return;
    }

    // WEEK MODE: 7 vertical columns with dashed placeholders for missing days
    var dayNames = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    var vals = dates.map(function (d) { return byDate[d] ? byDate[d].total : null; });
    var presentVals = vals.filter(function (v) { return v !== null; });
    var maxVal = presentVals.length ? Math.max.apply(null, presentVals) : 80;
    var yMax = Math.max(20, Math.ceil((maxVal + 5) / 10) * 10);
    var yMin = presentVals.length && Math.min.apply(null, presentVals) > 50 ? Math.floor((Math.min.apply(null, presentVals) - 8) / 10) * 10 : 0;
    if (yMax <= yMin) yMin = 0;

    var w = 540, h = 230, padL = 38, padR = 16, padT = 26, padB = 34;
    var iw = w - padL - padR, ih = h - padT - padB;
    var svg = '';

    // Grid lines
    for (var g = 0; g <= 3; g++) {
      var gv = Math.round(yMin + ((yMax - yMin) * g) / 3);
      var gy = padT + ih - ((gv - yMin) / (yMax - yMin)) * ih;
      svg += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="#e8eef5" stroke-width="1"/>';
      svg += '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" fill="#94a3b8" font-size="10.5">' + gv + '</text>';
    }

    var slot = iw / 7;
    var barW = Math.min(44, slot * 0.62);
    dates.forEach(function (d, i) {
      var cx = padL + (i + 0.5) * slot;
      var label = dayNames[i] + ' · ' + d.slice(8, 10);
      if (!byDate[d]) {
        svg += '<rect x="' + (cx - barW / 2) + '" y="' + (padT + 8) + '" width="' + barW + '" height="' + (ih - 8) + '" rx="8" fill="none" stroke="#dbe3ee" stroke-dasharray="4 4"/>';
      } else {
        var total = byDate[d].total;
        var bh = Math.max(8, ((total - yMin) / (yMax - yMin)) * ih);
        var topY = padT + ih - bh;
        if (seriesMode === 'stacked') {
          var accY = padT + ih;
          contractors.forEach(function (c, ci) {
            var cv = byDate[d].byContractor[c] || 0;
            if (!cv) return;
            var ch = (cv / total) * bh;
            accY -= ch;
            svg += '<rect x="' + (cx - barW / 2) + '" y="' + accY + '" width="' + barW + '" height="' + ch + '" fill="' + contractorColor(c, ci) + '"/>';
          });
        } else {
          var isSel = d === state.anchorDate;
          svg += '<rect x="' + (cx - barW / 2) + '" y="' + topY + '" width="' + barW + '" height="' + bh + '" rx="7" fill="' + (isSel ? '#2585f6' : '#93c5fd') + '"/>';
        }
        svg += '<text x="' + cx + '" y="' + (topY - 7) + '" text-anchor="middle" fill="#0f172a" font-size="11.5" font-weight="800">' + total + '</text>';
      }
      svg += '<text x="' + cx + '" y="' + (h - 10) + '" text-anchor="middle" fill="#64748b" font-size="10.5">' + label + '</text>';
    });

    box.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="230" role="img" aria-label="Biểu đồ nhân lực theo tuần">' + svg + '</svg>';
    var summaryBits = dates.filter(function (d) { return byDate[d]; }).map(function (d) { return fmtDM(d) + ' = ' + byDate[d].total; });
    foot.textContent = summaryBits.length
      ? 'Các ngày có dữ liệu: ' + summaryBits.join(' · ') + (seriesMode === 'stacked' ? ' · Màu: ' + contractors.join(', ') : '')
      : 'Chưa có báo cáo nào trong tuần này.';
  }

  function renderWeeksSvg(monthAnchor, reportsForScope) {
    var y = Number(monthAnchor.slice(0, 4));
    var m = Number(monthAnchor.slice(5, 7));
    var daysInMonth = new Date(y, m, 0).getDate();
    var monthPrefix = y + '-' + pad2(m) + '-';
    var contractor = $('filterContractor').value;

    var byDate = {};
    state.reports.forEach(function (r) {
      if (r.date.indexOf(monthPrefix) !== 0) return;
      if (contractor && r.contractor !== contractor) return;
      byDate[r.date] = (byDate[r.date] || 0) + Number((r.manpower && r.manpower.total) || 0);
    });

    var weeks = [];
    for (var wIdx = 0; wIdx < 5; wIdx++) {
      var start = wIdx * 7 + 1;
      if (start > daysInMonth) break;
      var end = Math.min(daysInMonth, start + 6);
      var vals = [];
      for (var d = start; d <= end; d++) {
        var iso = monthPrefix + pad2(d);
        if (byDate[iso] !== undefined) vals.push(byDate[iso]);
      }
      weeks.push({
        label: 'Tuần ' + (wIdx + 1) + (vals.length ? ' · ' + vals.length + ' ngày' : ''),
        avg: vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : 0,
        peak: vals.length ? Math.max.apply(null, vals) : 0,
        count: vals.length
      });
    }

    var max = Math.max.apply(null, weeks.map(function (wk) { return wk.avg; }).concat([75]));
    var yMax = Math.ceil(max / 25) * 25;
    var w = 960, h = 220, padL = 44, padR = 20, padT = 28, padB = 34;
    var iw = w - padL - padR, ih = h - padT - padB;
    var svg = '';

    for (var g = 0; g <= 3; g++) {
      var gv = Math.round((yMax * g) / 3);
      var gy = padT + ih - (gv / yMax) * ih;
      svg += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="#e8eef5" stroke-width="1"/>';
      svg += '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" fill="#94a3b8" font-size="11">' + gv + '</text>';
    }

    var slot = iw / weeks.length;
    var barW = Math.min(82, slot * 0.5);
    weeks.forEach(function (wk, i) {
      var cx = padL + (i + 0.5) * slot;
      if (!wk.count) {
        svg += '<line x1="' + (cx - barW / 2) + '" y1="' + (padT + ih) + '" x2="' + (cx + barW / 2) + '" y2="' + (padT + ih) + '" stroke="#cbd5e1" stroke-width="3" stroke-linecap="round"/>';
      } else {
        var bh = Math.max(8, (wk.avg / yMax) * ih);
        var topY = padT + ih - bh;
        svg += '<rect x="' + (cx - barW / 2) + '" y="' + topY + '" width="' + barW + '" height="' + bh + '" rx="8" fill="#3b9eff"/>';
        svg += '<text x="' + cx + '" y="' + (topY - 8) + '" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="800">' + (Math.round(wk.avg * 10) / 10) + ' TB (đỉnh ' + wk.peak + ')</text>';
      }
      svg += '<text x="' + cx + '" y="' + (h - 10) + '" text-anchor="middle" fill="#64748b" font-size="11.5">' + esc(wk.label) + '</text>';
    });

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="220" role="img" aria-label="Biểu đồ nhân lực theo tháng">' + svg + '</svg>';
  }

  function renderWorkSummary(reports) {
    var box = $('workSummaryBox');
    var mode = $('summaryMode').value;
    var items = [];
    reports.forEach(function (r) { (r.workItems || []).forEach(function (w) { items.push(w); }); });

    if (!items.length) {
      box.innerHTML = '<div class="empty-state" style="padding:24px">Chưa có đầu việc trong khoảng thời gian này.</div>';
      return;
    }

    var counts = {};
    var keys;
    var colorMap = {
      'chua_cap_nhat': 'muted',
      'chua_bat_dau': 'muted',
      'dang_lam': '',
      'hoan_thanh': 'green',
      'cho_ho_tro': 'red'
    };

    if (mode === 'status') {
      keys = P.STATUSES.map(function (s) { return s.key; });
      items.forEach(function (w) { counts[w.status] = (counts[w.status] || 0) + 1; });
    } else {
      keys = P.CATEGORIES.slice();
      items.forEach(function (w) { counts[w.category] = (counts[w.category] || 0) + 1; });
    }

    var max = Math.max.apply(null, keys.map(function (k) { return counts[k] || 0; }).concat([1]));
    var rowsHtml = keys.filter(function (k) { return (counts[k] || 0) > 0; }).map(function (k) {
      var val = counts[k] || 0;
      var pct = Math.round((val / max) * 100);
      var name = mode === 'status' ? (STATUS_LABEL[k] || k) : k;
      var fillCls = mode === 'status' ? (colorMap[k] || '') : '';
      return '<div class="sum-row">' +
        '<div class="sum-name">' + esc(name) + '</div>' +
        '<div class="sum-track"><div class="sum-fill ' + fillCls + '" style="width:' + pct + '%"></div></div>' +
        '<div class="sum-count"><strong>' + val + '</strong>đầu việc</div>' +
        '</div>';
    }).join('');

    var unknownCount = items.filter(function (w) { return w.status === 'chua_cap_nhat'; }).length;
    var notice = unknownCount > 0
      ? '<div class="notice-amber"><span style="font-size:15px">●</span><div><strong>Cần cập nhật trạng thái (' + unknownCount + '/' + items.length + ' việc)</strong>Báo cáo Zalo hiện có nội dung công việc, chưa có tiến độ hoàn thành. Bấm <em>Sửa</em> trên từng báo cáo hoặc đổi nhanh trạng thái bên dưới: chưa bắt đầu / đang làm / hoàn thành / chờ hỗ trợ.</div></div>'
      : '';

    box.innerHTML = rowsHtml + notice;
  }

  function renderReports(reports) {
    var box = $('reportsContainer');
    if (!reports.length) {
      box.innerHTML = '<div class="empty-state">Không có báo cáo phù hợp bộ lọc. Bấm <strong>+ Nhập Zalo</strong> để thêm mới.</div>';
      return;
    }

    if (state.viewMode === 'table') {
      var rows = reports.map(function (r) {
        var mp = r.manpower || {};
        var v = P.validateManpower(mp);
        var wiHtml = (r.workItems || []).map(function (w) {
          return '<div style="margin-bottom:4px"><span class="badge badge-cat">' + esc(w.category) + '</span> <span class="badge badge-' + esc(w.status) + '">' + esc(STATUS_LABEL[w.status] || w.status) + '</span> ' + esc(w.text) + '</div>';
        }).join('');
        return '<tr>' +
          '<td>' + fmtVN(r.date) + '</td>' +
          '<td><strong>' + esc(r.contractor) + '</strong>' + (r.reportedAt ? '<div class="page-sub">' + esc(r.reportedAt) + '</div>' : '') + '</td>' +
          '<td class="num"><strong>' + (mp.total || 0) + '</strong>' + (!v.ok ? '<div style="color:var(--amber);font-size:10px">⚠ lệch</div>' : '') + '</td>' +
          '<td class="num">' + (mp.korean || 0) + '</td>' +
          '<td class="num">' + (mp.manager || 0) + '</td>' +
          '<td class="num">' + (mp.safety || 0) + '</td>' +
          '<td class="num">' + (mp.worker || 0) + '</td>' +
          '<td class="num">' + (mp.signal || 0) + '</td>' +
          '<td>' + wiHtml + '</td>' +
          '<td style="white-space:nowrap"><button class="btn btn-sm" data-edit="' + esc(r.id) + '">Sửa</button> <button class="btn btn-sm btn-danger" data-del="' + esc(r.id) + '">Xóa</button></td>' +
          '</tr>';
      }).join('');
      box.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Ngày</th><th>Nhà thầu</th><th class="num">Tổng</th><th class="num">KR*</th><th class="num">QL</th><th class="num">AT</th><th class="num">CN</th><th class="num">SG</th><th>Hạng mục &amp; trạng thái</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    } else {
      box.innerHTML = '<div class="contractor-grid">' + reports.map(function (r) {
        var mp = r.manpower || {};
        var v = P.validateManpower(mp);
        var roles = [
          mp.korean ? '<span class="pill">KR*<strong>' + mp.korean + '</strong></span>' : '',
          mp.manager ? '<span class="pill">Manager<strong>' + mp.manager + '</strong></span>' : '',
          mp.safety ? '<span class="pill">Safety<strong>' + mp.safety + '</strong></span>' : '',
          mp.worker ? '<span class="pill">Worker<strong>' + mp.worker + '</strong></span>' : '',
          mp.signal ? '<span class="pill">Signal<strong>' + mp.signal + '</strong></span>' : ''
        ].filter(Boolean).join('');

        var wiList = (r.workItems || []).map(function (w, idx) {
          var statusOpts = P.STATUSES.map(function (s) {
            return '<option value="' + s.key + '"' + (w.status === s.key ? ' selected' : '') + '>' + esc(s.label) + '</option>';
          }).join('');
          var extras = [];
          if (w.location) extras.push('Vị trí: ' + w.location);
          if (w.quantity) extras.push('KL: ' + w.quantity + (w.unit ? ' ' + w.unit : ''));
          if (w.owner) extras.push('Phụ trách: ' + w.owner);
          if (w.blocker) extras.push('Vướng mắc: ' + w.blocker);
          return '<div class="wi-item">' +
            '<div class="wi-top"><span class="badge badge-cat">' + esc(w.category) + '</span>' +
            '<select data-wi-status="' + esc(r.id) + '|' + idx + '" aria-label="Trạng thái">' + statusOpts + '</select></div>' +
            '<div class="wi-text">' + esc(w.text) + '</div>' +
            (extras.length ? '<div class="wi-meta">' + esc(extras.join(' · ')) + '</div>' : '') +
            '</div>';
        }).join('');

        return '<article class="r-card">' +
          '<div class="r-head"><div><h3 class="r-name">' + esc(r.contractor) + '</h3>' +
          '<div class="r-meta">' + fmtVN(r.date) + (r.reportedAt ? ' · ' + esc(r.reportedAt) : '') + ' · ' + esc(r.source || 'Zalo') + '</div></div>' +
          '<span class="total-pill">' + (mp.total || 0) + ' người</span></div>' +
          '<div class="role-row">' + roles + '</div>' +
          (v.level !== 'ok' ? '<div class="status-banner ' + v.level + '" style="margin-top:0;padding:6px 10px;font-size:11.5px">' + esc(v.message) + '</div>' : '') +
          wiList +
          '<div class="r-foot">' +
            '<button class="btn btn-sm" data-raw="' + esc(r.id) + '">Tin gốc Zalo</button>' +
            '<div class="stack-row"><button class="btn btn-sm" data-edit="' + esc(r.id) + '">Sửa &amp; tiến độ</button><button class="btn btn-sm btn-danger" data-del="' + esc(r.id) + '">Xóa</button></div>' +
          '</div>' +
          '<div class="raw-box" id="raw-' + esc(r.id) + '" style="display:none">' + esc(r.raw || '') + '</div>' +
          '</article>';
      }).join('') + '</div>';
    }

    box.querySelectorAll('[data-wi-status]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var parts = sel.getAttribute('data-wi-status').split('|');
        var r = state.reports.find(function (x) { return x.id === parts[0]; });
        if (!r || !r.workItems[Number(parts[1])]) return;
        var wi = r.workItems[Number(parts[1])];
        wi.status = sel.value;
        addHistory('UPDATE_STATUS', r.contractor + ' (' + fmtDM(r.date) + '): "' + wi.text.slice(0, 40) + '" → ' + STATUS_LABEL[wi.status]);
        saveLocal();
        renderAll();
        toast('Đã cập nhật trạng thái: ' + STATUS_LABEL[wi.status]);
      });
    });

    box.querySelectorAll('[data-raw]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var el = $('raw-' + btn.getAttribute('data-raw'));
        if (!el) return;
        var open = el.style.display !== 'none';
        el.style.display = open ? 'none' : 'block';
        btn.textContent = open ? 'Tin gốc Zalo' : 'Ẩn tin gốc';
      });
    });

    box.querySelectorAll('[data-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () { openEditModal(btn.getAttribute('data-edit')); });
    });

    box.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del');
        var target = state.reports.find(function (x) { return x.id === id; });
        if (!target) return;
        if (!confirm('Xóa báo cáo ' + target.contractor + ' ngày ' + fmtVN(target.date) + '? (Có thể bấm Hoàn tác ngay sau đó)')) return;
        state.lastDeleted = JSON.parse(JSON.stringify(target));
        state.reports = state.reports.filter(function (x) { return x.id !== id; });
        addHistory('DELETE', 'Xóa báo cáo ' + target.contractor + ' (' + fmtVN(target.date) + ')');
        saveLocal();
        renderAll();
        toast('Đã xóa ' + target.contractor, function () {
          if (!state.lastDeleted) return;
          state.reports.push(state.lastDeleted);
          addHistory('UNDO_DELETE', 'Hoàn tác xóa ' + state.lastDeleted.contractor + ' (' + fmtVN(state.lastDeleted.date) + ')');
          state.lastDeleted = null;
          saveLocal();
          renderAll();
          toast('Đã khôi phục báo cáo!');
        });
      });
    });
  }

  function renderHistory() {
    var box = $('historyList');
    if (!state.history.length) {
      box.innerHTML = '<div class="empty-state">Chưa có lịch sử thay đổi.</div>';
      return;
    }
    box.innerHTML = state.history.map(function (h) {
      return '<div class="history-row">' +
        '<div class="history-time">' + esc(new Date(h.at).toLocaleString('vi-VN')) + '</div>' +
        '<span class="history-tag">' + esc(h.action) + '</span>' +
        '<div>' + esc(h.summary) + '</div>' +
        '</div>';
    }).join('');
  }

  function renderSyncMeta() {
    var cfg = loadGitCfg();
    $('syncMeta').textContent = cfg.lastSync
      ? 'Lần đồng bộ gần nhất: ' + new Date(cfg.lastSync).toLocaleString('vi-VN') + (cfg.lastSha ? ' · SHA ' + cfg.lastSha.slice(0, 7) : '')
      : 'Chưa đồng bộ qua API trên trình duyệt này.';
  }

  function renderAll() {
    renderHeader();
    var dates = getPeriodDates();
    var reportsForPeriod = getPeriodReports(dates, true);
    var reportsFiltered = getPeriodReports(dates, false);
    renderKPIs(dates, reportsForPeriod);
    renderMainChart(dates, reportsForPeriod);
    renderWorkSummary(reportsForPeriod);
    $('monthChart').innerHTML = renderWeeksSvg(state.monthAnchor, reportsForPeriod);
    renderReports(reportsFiltered);
    renderHistory();
    renderSyncMeta();
  }

  function openEditModal(id) {
    var r = state.reports.find(function (x) { return x.id === id; });
    if (!r) return;
    state.editingId = id;
    $('editModalTitle').textContent = 'Sửa: ' + r.contractor + ' — ' + fmtVN(r.date);
    var mp = r.manpower || {};
    var wiHtml = (r.workItems || []).map(function (w, i) {
      var catOpts = P.CATEGORIES.map(function (c) { return '<option' + (w.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
      var stOpts = P.STATUSES.map(function (s) { return '<option value="' + s.key + '"' + (w.status === s.key ? ' selected' : '') + '>' + esc(s.label) + '</option>'; }).join('');
      return '<div class="preview-card" data-ewi="' + i + '">' +
        '<div class="field"><label>Nội dung đầu việc</label><input type="text" data-ef="text" value="' + esc(w.text) + '"></div>' +
        '<div class="form-grid">' +
          '<div class="field"><label>Nhóm hạng mục</label><select data-ef="category">' + catOpts + '</select></div>' +
          '<div class="field"><label>Trạng thái</label><select data-ef="status">' + stOpts + '</select></div>' +
          '<div class="field"><label>Vị trí</label><input type="text" data-ef="location" value="' + esc(w.location) + '"></div>' +
        '</div>' +
        '<div class="form-grid">' +
          '<div class="field"><label>Khối lượng</label><input type="text" data-ef="quantity" value="' + esc(w.quantity) + '"></div>' +
          '<div class="field"><label>Đơn vị</label><input type="text" data-ef="unit" value="' + esc(w.unit) + '" placeholder="m, bộ..."></div>' +
          '<div class="field"><label>Phụ trách</label><input type="text" data-ef="owner" value="' + esc(w.owner) + '"></div>' +
          '<div class="field"><label>Hạn xử lý</label><input type="date" data-ef="dueDate" value="' + esc(w.dueDate) + '"></div>' +
        '</div>' +
        '<div class="field" style="margin-bottom:0"><label>Vướng mắc</label><input type="text" data-ef="blocker" value="' + esc(w.blocker) + '" placeholder="Ghi rõ nếu chờ hỗ trợ..."></div>' +
        '</div>';
    }).join('');

    $('editModalBody').innerHTML =
      '<div class="form-grid">' +
        '<div class="field"><label>Tổng</label><input type="number" id="edTotal" value="' + (mp.total || 0) + '"></div>' +
        '<div class="field"><label>KR*</label><input type="number" id="edKr" value="' + (mp.korean || 0) + '"></div>' +
        '<div class="field"><label>Manager</label><input type="number" id="edMg" value="' + (mp.manager || 0) + '"></div>' +
        '<div class="field"><label>Safety</label><input type="number" id="edSf" value="' + (mp.safety || 0) + '"></div>' +
        '<div class="field"><label>Worker</label><input type="number" id="edWk" value="' + (mp.worker || 0) + '"></div>' +
        '<div class="field"><label>Signal</label><input type="number" id="edSg" value="' + (mp.signal || 0) + '"></div>' +
      '</div>' +
      '<div style="font-size:12px;font-weight:700;margin:10px 0 6px;color:var(--text-2)">Hạng mục công việc (' + (r.workItems || []).length + ')</div>' +
      wiHtml +
      '<div class="field"><label>Tin gốc Zalo (chỉ đọc để đối chiếu)</label><div class="raw-box">' + esc(r.raw || '') + '</div></div>';

    $('editModal').classList.add('open');
  }

  function saveEditModal() {
    var r = state.reports.find(function (x) { return x.id === state.editingId; });
    if (!r) return;
    r.manpower = {
      total: Number($('edTotal').value) || 0,
      korean: Number($('edKr').value) || 0,
      manager: Number($('edMg').value) || 0,
      safety: Number($('edSf').value) || 0,
      worker: Number($('edWk').value) || 0,
      signal: Number($('edSg').value) || 0,
      other: (r.manpower && r.manpower.other) || 0
    };
    var newItems = [];
    $('editModalBody').querySelectorAll('[data-ewi]').forEach(function (card, i) {
      var orig = r.workItems[i] || {};
      newItems.push({
        id: orig.id || ('wi_' + i),
        text: card.querySelector('[data-ef="text"]').value.trim(),
        category: card.querySelector('[data-ef="category"]').value,
        status: card.querySelector('[data-ef="status"]').value,
        location: card.querySelector('[data-ef="location"]').value.trim(),
        quantity: card.querySelector('[data-ef="quantity"]').value.trim(),
        unit: card.querySelector('[data-ef="unit"]').value.trim(),
        owner: card.querySelector('[data-ef="owner"]').value.trim(),
        dueDate: card.querySelector('[data-ef="dueDate"]').value,
        blocker: card.querySelector('[data-ef="blocker"]').value.trim()
      });
    });
    r.workItems = newItems;
    r.tasks = newItems.map(function (w) { return w.text; }).filter(Boolean);
    addHistory('EDIT', 'Cập nhật báo cáo ' + r.contractor + ' (' + fmtVN(r.date) + ') · Tổng ' + r.manpower.total);
    saveLocal();
    $('editModal').classList.remove('open');
    renderAll();
    toast('Đã lưu thay đổi');
  }

  function renderPreview() {
    var box = $('previewContainer');
    var list = state.previewReports;
    $('previewCount').textContent = list.length + ' báo cáo';
    $('btnSaveLocal').disabled = list.length === 0;
    $('btnSaveAndPush').disabled = list.length === 0;

    if (!list.length) {
      box.innerHTML = '<div class="empty-state">Không tách được báo cáo hợp lệ.</div>';
      return;
    }

    box.innerHTML = list.map(function (r, idx) {
      var mp = r.manpower;
      var v = P.validateManpower(mp);
      var existing = state.reports.find(function (x) { return x.id === P.makeId(r.date, r.contractor); });
      var dupBanner = existing
        ? '<div class="status-banner warn" style="margin:6px 0">Trùng báo cáo đã có (' + esc(existing.contractor) + ' ' + fmtVN(existing.date) + ', cũ: ' + existing.manpower.total + ' → mới: ' + mp.total + '). Lưu sẽ cập nhật bản cũ.</div>'
        : '';
      var valBanner = v.level !== 'ok'
        ? '<div class="status-banner ' + v.level + '" style="margin:6px 0">' + esc(v.message) + '</div>'
        : '<div class="status-banner ok" style="margin:6px 0">' + esc(v.message) + '</div>';

      return '<div class="preview-card" data-idx="' + idx + '">' +
        '<div class="form-grid">' +
          '<div class="field"><label>Nhà thầu</label><input type="text" data-k="contractor" value="' + esc(r.contractor) + '"></div>' +
          '<div class="field"><label>Ngày</label><input type="date" data-k="date" value="' + esc(r.date) + '"></div>' +
          '<div class="field"><label>Giờ báo</label><input type="text" data-k="reportedAt" value="' + esc(r.reportedAt) + '"></div>' +
        '</div>' +
        '<div class="form-grid">' +
          '<div class="field"><label>Tổng</label><input type="number" data-mp="total" value="' + (mp.total || 0) + '"></div>' +
          '<div class="field"><label>KR*</label><input type="number" data-mp="korean" value="' + (mp.korean || 0) + '"></div>' +
          '<div class="field"><label>Manager</label><input type="number" data-mp="manager" value="' + (mp.manager || 0) + '"></div>' +
          '<div class="field"><label>Safety</label><input type="number" data-mp="safety" value="' + (mp.safety || 0) + '"></div>' +
          '<div class="field"><label>Worker</label><input type="number" data-mp="worker" value="' + (mp.worker || 0) + '"></div>' +
          '<div class="field"><label>Signal</label><input type="number" data-mp="signal" value="' + (mp.signal || 0) + '"></div>' +
        '</div>' +
        dupBanner + valBanner +
        '<div class="field" style="margin-bottom:0"><label>Đầu việc (tự phân nhóm — mỗi dòng 1 việc)</label><textarea rows="3" data-arr="tasks">' + esc((r.tasks || []).join('\n')) + '</textarea></div>' +
        '</div>';
    }).join('');
  }

  function collectPreviewEdits() {
    var out = [];
    document.querySelectorAll('#previewContainer .preview-card').forEach(function (card) {
      var idx = Number(card.getAttribute('data-idx'));
      var orig = state.previewReports[idx];
      var date = card.querySelector('[data-k="date"]').value || orig.date;
      var contractor = card.querySelector('[data-k="contractor"]').value.trim() || orig.contractor;
      var taskLines = card.querySelector('[data-arr="tasks"]').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
      var defLoc = (orig.zones && orig.zones[0]) || '';
      out.push({
        id: P.makeId(date, contractor),
        date: date,
        contractor: contractor,
        reportedAt: card.querySelector('[data-k="reportedAt"]').value.trim(),
        source: 'Zalo (LGITV4-TT CHUNG)',
        manpower: {
          total: Number(card.querySelector('[data-mp="total"]').value) || 0,
          korean: Number(card.querySelector('[data-mp="korean"]').value) || 0,
          manager: Number(card.querySelector('[data-mp="manager"]').value) || 0,
          safety: Number(card.querySelector('[data-mp="safety"]').value) || 0,
          worker: Number(card.querySelector('[data-mp="worker"]').value) || 0,
          signal: Number(card.querySelector('[data-mp="signal"]').value) || 0,
          other: (orig.manpower && orig.manpower.other) || 0
        },
        zones: orig.zones || [],
        tasks: taskLines,
        workItems: taskLines.map(function (t, i) { return P.makeWorkItem(t, i, defLoc); }),
        raw: orig.raw
      });
    });
    return out;
  }

  function mergeIncoming(items) {
    var map = {};
    state.reports.forEach(function (r) { map[r.id] = r; });
    items.forEach(function (r) { map[r.id] = r; });
    state.reports = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.contractor.localeCompare(b.contractor);
    });
    if (items.length) {
      state.anchorDate = items[items.length - 1].date;
      state.monthAnchor = state.anchorDate.slice(0, 7);
    }
    addHistory('IMPORT_ZALO', 'Nhập/cập nhật ' + items.length + ' báo cáo: ' + items.map(function (x) { return x.contractor + '(' + x.manpower.total + ')'; }).join(', '));
    return saveLocal();
  }

  async function ghGetFile(cfg) {
    var url = 'https://api.github.com/repos/' + cfg.repo + '/contents/' + cfg.path + '?ref=' + encodeURIComponent(cfg.branch);
    var res = await fetch(url, {
      headers: { 'Authorization': 'Bearer ' + cfg.token, 'Accept': 'application/vnd.github+json' }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  function toB64(str) { return btoa(unescape(encodeURIComponent(str))); }
  function fromB64(b64) { return decodeURIComponent(escape(atob(b64.replace(/\s/g, '')))); }

  async function pushToGitHub(payload, statusId) {
    var cfg = loadGitCfg();
    if (!cfg.repo || !cfg.token) {
      setStatus(statusId, 'Chưa cấu hình GitHub repo/token. Mở mục "Đồng bộ & cấu hình".', 'err');
      return false;
    }
    setStatus(statusId, 'Đang kiểm tra xung đột & push lên GitHub...');
    try {
      var remoteSha = '';
      try {
        var existing = await ghGetFile(cfg);
        remoteSha = existing.sha || '';
      } catch (e) { /* file chưa tồn tại */ }

      if (cfg.lastSha && remoteSha && cfg.lastSha !== remoteSha) {
        setStatus(statusId, 'Cảnh báo xung đột: dữ liệu trên GitHub đã thay đổi (SHA ' + remoteSha.slice(0, 7) + '). Bấm "Kéo mới nhất" trước khi push!', 'warn');
        return false;
      }

      var body = {
        message: 'chore: update daily reports (' + state.anchorDate + ')',
        content: toB64(JSON.stringify(payload, null, 2) + '\n'),
        branch: cfg.branch
      };
      if (remoteSha) body.sha = remoteSha;

      var res = await fetch('https://api.github.com/repos/' + cfg.repo + '/contents/' + cfg.path, {
        method: 'PUT',
        headers: {
          'Authorization': 'Bearer ' + cfg.token,
          'Accept': 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + (await res.text()).slice(0, 160));
      var out = await res.json();
      cfg.lastSha = (out.content && out.content.sha) || remoteSha;
      cfg.lastSync = new Date().toISOString();
      localStorage.setItem(STORAGE_GIT, JSON.stringify(cfg));
      addHistory('GIT_PUSH', 'Push thành công lên ' + cfg.repo + ' (' + cfg.branch + ')');
      saveLocal();
      renderAll();
      setStatus(statusId, 'Push thành công! GitHub Pages tự rebuild sau ~30 giây.', 'ok');
      toast('Đã push lên GitHub!');
      return true;
    } catch (e) {
      setStatus(statusId, 'Lỗi push: ' + e.message, 'err');
      return false;
    }
  }

  function exportCsv() {
    var items = getPeriodReports(getPeriodDates(), false);
    var hdr = ['Ngay', 'NhaThau', 'GioBao', 'Total', 'KR', 'Manager', 'Safety', 'Worker', 'Signal', 'HangMuc', 'TrangThai', 'ViTri', 'CongViec', 'VuongMac'];
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [hdr.join(',')];
    items.forEach(function (r) {
      var mp = r.manpower || {};
      (r.workItems || [{}]).forEach(function (w) {
        lines.push([r.date, r.contractor, r.reportedAt || '', mp.total || 0, mp.korean || 0, mp.manager || 0, mp.safety || 0, mp.worker || 0, mp.signal || 0, w.category || '', STATUS_LABEL[w.status] || '', w.location || '', w.text || '', w.blocker || ''].map(q).join(','));
      });
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'LGITV4_DailyReport_' + state.mode + '_' + state.anchorDate + '.csv';
    a.click();
    toast('Đã xuất báo cáo CSV');
  }

  function copyZaloSummary() {
    var items = getPeriodReports(getPeriodDates(), false);
    if (!items.length) return toast('Không có dữ liệu để copy');
    var lines = ['TỔNG HỢP LGIT-V4 (' + $('periodLabel').textContent + ')', ''];
    items.forEach(function (r) {
      var mp = r.manpower || {};
      lines.push('• ' + fmtDM(r.date) + ' | ' + r.contractor + ': ' + (mp.total || 0) + ' người');
      (r.workItems || []).forEach(function (w) {
        lines.push('   - [' + w.category + ' | ' + (STATUS_LABEL[w.status] || '') + '] ' + w.text);
      });
    });
    navigator.clipboard.writeText(lines.join('\n')).then(function () { toast('Đã copy tóm tắt Zalo!'); });
  }

  function switchTab(name) {
    document.querySelectorAll('.nav-item').forEach(function (n) {
      n.classList.toggle('active', n.getAttribute('data-tab') === name);
    });
    document.querySelectorAll('.panel').forEach(function (p) {
      p.classList.toggle('active', p.id === 'panel-' + name);
    });
    $('sidebar').classList.remove('open');
  }

  function bindEvents() {
    $('btnMobileMenu').addEventListener('click', function () { $('sidebar').classList.toggle('open'); });
    document.querySelectorAll('.nav-item').forEach(function (n) {
      n.addEventListener('click', function () { switchTab(n.getAttribute('data-tab')); });
    });
    $('btnQuickImport').addEventListener('click', function () { switchTab('import'); });

    document.querySelectorAll('.seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        state.mode = b.getAttribute('data-mode');
        renderAll();
      });
    });

    $('btnPrevPeriod').addEventListener('click', function () {
      if (state.mode === 'day') state.anchorDate = addDays(state.anchorDate, -1);
      else if (state.mode === 'week') state.anchorDate = addDays(state.anchorDate, -7);
      else {
        var d = parseIso(state.monthAnchor + '-01');
        d.setMonth(d.getMonth() - 1);
        state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
      }
      renderAll();
    });

    $('btnNextPeriod').addEventListener('click', function () {
      if (state.mode === 'day') state.anchorDate = addDays(state.anchorDate, 1);
      else if (state.mode === 'week') state.anchorDate = addDays(state.anchorDate, 7);
      else {
        var d = parseIso(state.monthAnchor + '-01');
        d.setMonth(d.getMonth() + 1);
        state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
      }
      renderAll();
    });

    $('btnPrevMonth').addEventListener('click', function () {
      var d = parseIso(state.monthAnchor + '-01');
      d.setMonth(d.getMonth() - 1);
      state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
      renderAll();
    });

    $('btnNextMonth').addEventListener('click', function () {
      var d = parseIso(state.monthAnchor + '-01');
      d.setMonth(d.getMonth() + 1);
      state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
      renderAll();
    });

    $('filterContractor').addEventListener('change', renderAll);
    $('filterSearch').addEventListener('input', renderAll);
    $('chartSeriesMode').addEventListener('change', renderAll);
    $('summaryMode').addEventListener('change', renderAll);

    $('btnToggleView').addEventListener('click', function () {
      state.viewMode = state.viewMode === 'cards' ? 'table' : 'cards';
      this.textContent = state.viewMode === 'cards' ? 'Dạng bảng' : 'Dạng thẻ';
      renderReports(getPeriodReports(getPeriodDates(), false));
    });

    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnCopySummary').addEventListener('click', copyZaloSummary);

    $('fallbackDate').value = new Date().toISOString().slice(0, 10);
    $('btnLoadSample').addEventListener('click', function () {
      $('zaloInput').value =
        'Báo cáo quân số DOOWON\n29/12/2026\n* Total: 25\n* Korean: 4\n* Manager:5\n* Safety :2\n*Worker: 12\n*Signal: 2\n' +
        'Khu vực làm việc Toà sản xuất 1F.2F.RF\n2F: X16-X22/Y14-Y17\nRF: X13-X24/Y12-Y17\n' +
        'Công việc\nLắp ống CD âm sàn cho chiếu sáng,lắp đặt tiếp địa chống sét. Lắp đặt hệ thống lỗ mở phòng điện.';
      $('btnParse').click();
    });
    $('btnClearInput').addEventListener('click', function () {
      $('zaloInput').value = '';
      state.previewReports = [];
      renderPreview();
      setStatus('importStatus', '');
    });
    $('btnParse').addEventListener('click', function () {
      state.previewReports = P.parseZaloBatch($('zaloInput').value, $('fallbackDate').value);
      renderPreview();
    });
    $('btnSaveLocal').addEventListener('click', function () {
      var items = collectPreviewEdits();
      if (!items.length) return;
      mergeIncoming(items);
      renderAll();
      toast('Đã lưu ' + items.length + ' báo cáo');
      switchTab('dashboard');
    });
    $('btnSaveAndPush').addEventListener('click', async function () {
      var items = collectPreviewEdits();
      if (!items.length) return;
      var payload = mergeIncoming(items);
      renderAll();
      await pushToGitHub(payload, 'importStatus');
    });
    $('btnDownloadJson').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(buildPayload(), null, 2) + '\n'], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'reports.json';
      a.click();
    });

    $('btnCloseModal').addEventListener('click', function () { $('editModal').classList.remove('open'); });
    $('btnCancelEdit').addEventListener('click', function () { $('editModal').classList.remove('open'); });
    $('btnSaveEdit').addEventListener('click', saveEditModal);
    $('editModal').addEventListener('click', function (e) { if (e.target === this) this.classList.remove('open'); });

    $('btnClearHistory').addEventListener('click', function () {
      if (!confirm('Xóa lịch sử log cục bộ?')) return;
      state.history = [];
      saveLocal();
      renderHistory();
    });

    var cfg = loadGitCfg();
    if (cfg.repo) $('ghRepo').value = cfg.repo;
    if (cfg.branch) $('ghBranch').value = cfg.branch;
    if (cfg.path) $('ghPath').value = cfg.path;
    if (cfg.token) $('ghToken').value = cfg.token;

    $('btnSaveGitCfg').addEventListener('click', function () {
      saveGitCfg();
      setStatus('gitStatus', 'Đã lưu cấu hình GitHub vào localStorage.', 'ok');
    });
    $('btnClearGitCfg').addEventListener('click', function () {
      localStorage.removeItem(STORAGE_GIT);
      $('ghToken').value = '';
      setStatus('gitStatus', 'Đã xóa token khỏi trình duyệt.');
      renderSyncMeta();
    });
    $('btnPullGit').addEventListener('click', async function () {
      var c = saveGitCfg();
      if (!c.repo || !c.token) return setStatus('gitStatus', 'Nhập repo & token trước.', 'err');
      try {
        setStatus('gitStatus', 'Đang kéo dữ liệu mới nhất...');
        var f = await ghGetFile(c);
        var parsed = JSON.parse(fromB64(f.content));
        c.lastSha = f.sha || '';
        c.lastSync = new Date().toISOString();
        localStorage.setItem(STORAGE_GIT, JSON.stringify(c));
        localStorage.setItem(STORAGE_DATA, JSON.stringify(parsed));
        applyPayload(parsed);
        setStatus('gitStatus', 'Đã kéo ' + parsed.reports.length + ' báo cáo mới nhất (SHA ' + c.lastSha.slice(0, 7) + ').', 'ok');
      } catch (e) {
        setStatus('gitStatus', 'Lỗi kéo dữ liệu: ' + e.message, 'err');
      }
    });
    $('btnPushGit').addEventListener('click', async function () {
      saveGitCfg();
      await pushToGitHub(saveLocal(), 'gitStatus');
    });
    $('btnResetSeed').addEventListener('click', async function () {
      if (!confirm('Xóa cache cục bộ và tải lại dữ liệu gốc từ Git?')) return;
      localStorage.removeItem(STORAGE_DATA);
      await initData();
      toast('Đã tải lại dữ liệu gốc');
    });
  }

  bindEvents();
  initData();
})();
