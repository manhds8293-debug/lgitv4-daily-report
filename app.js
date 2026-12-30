(function () {
  'use strict';

  var CATEGORIES = ['Ống & box', 'Tiếp địa', 'Lỗ mở phòng điện', 'Khác'];
  var STATUS_LABEL = {
    'ai_chua_xac_dinh': 'Chưa có trạng thái',
    'chua_cap_nhat': 'Chưa có trạng thái',
    'cho_ho_tro': 'Chờ hỗ trợ',
    'dang_lam': 'Đang làm',
    'hoan_thanh': 'Hoàn thành',
    'chua_bat_dau': 'Chưa bắt đầu'
  };

  var CONTRACTOR_COLORS = {
    'Shinbo': '#1472f4',
    'DOOWON': '#10b981',
    'Daemyoung': '#f59e0b'
  };
  var FALLBACK_COLORS = ['#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];

  function contractorColor(name, idx) {
    return CONTRACTOR_COLORS[name] || FALLBACK_COLORS[(idx || 0) % FALLBACK_COLORS.length];
  }

  var state = {
    project: 'LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)',
    expectedContractors: ['Shinbo', 'DOOWON', 'Daemyoung'],
    updatedAt: '',
    reports: [],
    syncLog: [],
    mode: 'week', // day | week | month
    chartStyle: 'stacked', // stacked | grouped
    anchorDate: '2026-12-30',
    monthAnchor: '2026-12',
    selectedDay: '',       // click bar to drill down
    selectedCategory: '',  // click category pill to drill down
    onlyNoStatus: false,   // click red KPI to drill down
    selectedRowId: '',     // selected workItem row in master-detail
    showRawInInspector: false,
    activeTab: 'overview'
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
  function parseIso(iso) { var p = iso.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function toIso(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function addDays(iso, n) { var d = parseIso(iso); d.setDate(d.getDate() + n); return toIso(d); }
  function getMonday(iso) { var d = parseIso(iso); var day = d.getDay(); d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day)); return toIso(d); }
  function fmtDM(iso) { return iso.slice(8, 10) + '/' + iso.slice(5, 7); }
  function fmtVN(iso) { return iso && iso.length === 10 ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—'; }
  function statusKey(s) { return !s || s === 'chua_cap_nhat' ? 'ai_chua_xac_dinh' : s; }

  function catBadgeClass(cat) {
    if (cat === 'Ống & box') return 'badge-ong';
    if (cat === 'Tiếp địa') return 'badge-td';
    if (cat === 'Lỗ mở phòng điện') return 'badge-lm';
    return 'badge-khac';
  }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  function normalizeData(payload) {
    state.project = payload.project || state.project;
    state.expectedContractors = Array.isArray(payload.expectedContractors) && payload.expectedContractors.length
      ? payload.expectedContractors
      : ['Shinbo', 'DOOWON', 'Daemyoung'];
    state.updatedAt = payload.updatedAt || '';
    state.syncLog = Array.isArray(payload.syncLog) ? payload.syncLog : (Array.isArray(payload.history) ? payload.history : []);
    state.reports = (payload.reports || []).map(function (r) {
      var items = Array.isArray(r.workItems) && r.workItems.length
        ? r.workItems
        : (r.tasks || []).map(function (t, i) {
            return { id: r.id + '_' + i, taskKey: r.contractor + '_' + i, taskTitle: t, text: t, category: 'Khác', location: '', status: 'ai_chua_xac_dinh' };
          });
      r.workItems = items.map(function (w, i) {
        return {
          id: w.id || (r.id + '_' + i),
          taskKey: w.taskKey || (r.contractor + '__' + i),
          taskTitle: w.taskTitle || w.text || '',
          text: w.text || '',
          category: w.category || 'Khác',
          location: w.location || (r.zones || []).join(' · '),
          status: statusKey(w.status),
          blocker: w.blocker || ''
        };
      });
      return r;
    });

    var dates = state.reports.map(function (r) { return r.date; }).sort();
    if (dates.length) {
      state.anchorDate = dates[dates.length - 1];
      state.monthAnchor = state.anchorDate.slice(0, 7);
    }
  }

  async function loadFreshData(showFeedback) {
    try {
      var res = await fetch('data/reports.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      normalizeData(await res.json());
      renderAll();
      if (showFeedback) toast('Đã tải dữ liệu mới nhất');
    } catch (e) {
      $('aiSyncTime').textContent = 'Lỗi tải JSON';
      $('btnRefresh').classList.add('stale');
    }
  }

  function getUniqueContractors() {
    var set = {};
    state.expectedContractors.forEach(function (c) { set[c] = true; });
    state.reports.forEach(function (r) { set[r.contractor] = true; });
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'vi'); });
  }

  function getPeriodDates() {
    if (state.mode === 'day') return [state.anchorDate];
    if (state.mode === 'week') {
      var mon = getMonday(state.anchorDate);
      var out = [];
      for (var i = 0; i < 7; i++) out.push(addDays(mon, i));
      return out;
    }
    var y = Number(state.monthAnchor.slice(0, 4));
    var m = Number(state.monthAnchor.slice(5, 7));
    var dim = new Date(y, m, 0).getDate();
    var mOut = [];
    for (var d = 1; d <= dim; d++) mOut.push(y + '-' + pad2(m) + '-' + pad2(d));
    return mOut;
  }

  function getScopeReports(dates) {
    var dSet = {};
    dates.forEach(function (d) { dSet[d] = true; });
    var contractor = $('filterContractor').value;
    return state.reports.filter(function (r) {
      if (!dSet[r.date]) return false;
      if (contractor && r.contractor !== contractor) return false;
      return true;
    }).sort(function (a, b) {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.manpower.total || 0) - (a.manpower.total || 0);
    });
  }

  function flattenWorkRows(reports, applyInteractiveFilters) {
    var q = $('filterSearch').value.trim().toLowerCase();
    var rows = [];
    reports.forEach(function (r) {
      if (applyInteractiveFilters && state.selectedDay && r.date !== state.selectedDay) return;
      (r.workItems || []).forEach(function (w) {
        if (applyInteractiveFilters && state.selectedCategory && w.category !== state.selectedCategory) return;
        if (applyInteractiveFilters && state.onlyNoStatus && w.status !== 'ai_chua_xac_dinh') return;
        if (q) {
          var hay = [r.contractor, r.date, w.category, w.taskTitle, w.text, w.location, (r.zones || []).join(' ')].join(' ').toLowerCase();
          if (hay.indexOf(q) === -1) return;
        }
        rows.push({
          rowId: r.id + '__' + w.id,
          report: r,
          item: w
        });
      });
    });

    // Sort: latest date first, Chờ hỗ trợ first within same date, then contractor manpower desc
    rows.sort(function (a, b) {
      if (a.item.status === 'cho_ho_tro' && b.item.status !== 'cho_ho_tro') return -1;
      if (b.item.status === 'cho_ho_tro' && a.item.status !== 'cho_ho_tro') return 1;
      if (a.report.date !== b.report.date) return b.report.date.localeCompare(a.report.date);
      return (b.report.manpower.total || 0) - (a.report.manpower.total || 0);
    });
    return rows;
  }

  function groupDailyTotals(reports) {
    var byDate = {};
    reports.forEach(function (r) {
      byDate[r.date] = (byDate[r.date] || 0) + Number((r.manpower && r.manpower.total) || 0);
    });
    return byDate;
  }

  function countUniqueTaskKeys(reports) {
    var map = {};
    reports.forEach(function (r) {
      (r.workItems || []).forEach(function (w) {
        if (!map[w.taskKey]) {
          map[w.taskKey] = {
            taskKey: w.taskKey,
            title: w.taskTitle || w.text,
            category: w.category,
            contractor: r.contractor,
            dates: [],
            status: w.status,
            latestText: w.text,
            latestDate: r.date
          };
        }
        var g = map[w.taskKey];
        if (g.dates.indexOf(r.date) === -1) g.dates.push(r.date);
        if (r.date >= g.latestDate) {
          g.latestDate = r.date;
          g.latestText = w.text;
          g.status = w.status;
        }
      });
    });
    return Object.keys(map).map(function (k) {
      map[k].dates.sort();
      return map[k];
    });
  }

  function renderHeader() {
    $('projectName').textContent = state.project.split('(')[0].trim();

    if (state.updatedAt) {
      var d = new Date(state.updatedAt);
      var hhmm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      var ddmmyyyy = pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
      $('aiSyncTime').textContent = hhmm + ' · ' + ddmmyyyy;
      var ageH = (Date.now() - d.getTime()) / 3600000;
      $('btnRefresh').classList.toggle('stale', ageH > 24);
    }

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
      $('chartTitle').textContent = 'Quân số theo nhà thầu (' + fmtDM(state.anchorDate) + ')';
      $('chartSub').textContent = 'Bấm cột để lọc nhà thầu trong danh sách bên dưới';
    } else if (state.mode === 'week') {
      var ds = getPeriodDates();
      $('periodLabel').textContent = fmtDM(ds[0]) + ' – ' + fmtDM(ds[6]);
      $('chartTitle').textContent = 'Quân số theo ngày';
      $('chartSub').textContent = 'Bấm cột để mở báo cáo theo ngày và nhà thầu';
    } else {
      var ym = state.monthAnchor.split('-');
      $('periodLabel').textContent = 'Tháng ' + ym[1] + '/' + ym[0];
      $('chartTitle').textContent = 'Quân số trung bình theo tuần';
      $('chartSub').textContent = 'Chỉ tính những ngày có báo cáo · không cộng dồn quân số ngày';
    }
  }

  function renderKPIs(dates, scopeReports) {
    var byDate = groupDailyTotals(scopeReports);
    var repDates = Object.keys(byDate).sort();
    var vals = repDates.map(function (d) { return byDate[d]; });
    var avg = vals.length ? (Math.round((vals.reduce(function (a, b) { return a + b; }, 0) / vals.length) * 10) / 10) : '—';
    var peak = 0, peakDate = '';
    repDates.forEach(function (d) {
      if (byDate[d] >= peak) { peak = byDate[d]; peakDate = d; }
    });

    var allItems = [];
    scopeReports.forEach(function (r) { (r.workItems || []).forEach(function (w) { allItems.push(w); }); });
    var noStatusCount = allItems.filter(function (w) { return w.status === 'ai_chua_xac_dinh'; }).length;

    var k1Label = state.mode === 'day' ? 'Nhà thầu báo cáo' : 'Ngày có báo cáo';
    var k1Val = state.mode === 'day'
      ? (scopeReports.length + ' / ' + ($('filterContractor').value ? 1 : state.expectedContractors.length))
      : (repDates.length + ' / ' + dates.length);
    var k1Sub = state.mode === 'day' ? 'bấm xem độ phủ' : 'bấm xem ngày thiếu';

    var k2Label = state.mode === 'day' ? 'Tổng quân số ngày' : 'Quân số bình quân';
    var k2Val = state.mode === 'day' ? (vals.length ? vals[0] : '—') : avg;

    var k3Label = state.mode === 'month' ? 'Cao nhất trong tháng' : (state.mode === 'day' ? 'Nhà thầu đông nhất' : 'Cao nhất trong tuần');
    var k3Val = vals.length ? peak : '—';
    var k3Sub = peakDate ? (fmtDM(peakDate) + ' · bấm xem nguồn') : 'chưa có dữ liệu';
    if (state.mode === 'day' && scopeReports.length) {
      k3Val = scopeReports[0].manpower.total;
      k3Sub = scopeReports[0].contractor + ' · bấm xem nguồn';
    }

    $('kpiGrid').innerHTML =
      '<button class="kpi-card" id="kpiCoverage">' +
        '<div class="kpi-label">' + esc(k1Label) + '</div>' +
        '<div class="kpi-row"><span class="kpi-val">' + esc(k1Val) + '</span><span class="kpi-sub">' + esc(k1Sub) + '</span></div>' +
      '</button>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">' + esc(k2Label) + '</div>' +
        '<div class="kpi-row"><span class="kpi-val">' + esc(k2Val) + '</span><span class="kpi-sub">người</span></div>' +
      '</div>' +
      '<button class="kpi-card" id="kpiPeak" data-peak-date="' + esc(peakDate) + '">' +
        '<div class="kpi-label">' + esc(k3Label) + '</div>' +
        '<div class="kpi-row"><span class="kpi-val">' + esc(k3Val) + '</span><span class="kpi-sub">' + esc(k3Sub) + '</span></div>' +
      '</button>' +
      '<button class="kpi-card" id="kpiNoStatus">' +
        '<div class="kpi-label">Đầu việc chưa có trạng thái</div>' +
        '<div class="kpi-row"><span class="kpi-val ' + (noStatusCount > 0 ? 'warn' : '') + '">' + noStatusCount + ' / ' + allItems.length + '</span><span class="kpi-sub">bấm xem chi tiết</span></div>' +
      '</button>';

    $('kpiCoverage').addEventListener('click', function () { switchTab('status'); });
    $('kpiPeak').addEventListener('click', function () {
      if (!peakDate) return;
      state.selectedDay = peakDate;
      state.selectedCategory = '';
      state.onlyNoStatus = false;
      renderAll();
      scrollToMaster();
    });
    $('kpiNoStatus').addEventListener('click', function () {
      state.onlyNoStatus = !state.onlyNoStatus;
      renderAll();
      scrollToMaster();
    });
  }

  function renderLegend(contractors) {
    var box = $('chartLegend');
    var activeFilter = $('filterContractor').value;
    box.innerHTML = contractors.map(function (c, idx) {
      var col = contractorColor(c, idx);
      var active = activeFilter === c;
      return '<button class="legend-item' + (active ? ' active' : '') + '" data-leg="' + esc(c) + '" title="Bấm để lọc riêng ' + esc(c) + '">' +
        '<span class="legend-dot" style="background:' + col + '"></span>' + esc(c) + '</button>';
    }).join('');
    box.querySelectorAll('[data-leg]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var c = btn.getAttribute('data-leg');
        $('filterContractor').value = $('filterContractor').value === c ? '' : c;
        state.selectedRowId = '';
        renderAll();
      });
    });
  }

  function renderContractorDailyTable(dates, scopeReports, contractors) {
    var box = $('contractorDailyTable');
    var byDateC = {};
    var reportedDates = [];
    scopeReports.forEach(function (r) {
      if (!byDateC[r.date]) { byDateC[r.date] = {}; reportedDates.push(r.date); }
      byDateC[r.date][r.contractor] = Number((r.manpower && r.manpower.total) || 0);
    });
    reportedDates.sort();

    if (!reportedDates.length) {
      box.innerHTML = '';
      return;
    }

    var shownDates = reportedDates.slice(-7);
    var head = '<tr><th>Nhà thầu</th>' +
      shownDates.map(function (d) { return '<th class="num">' + fmtDM(d) + '</th>'; }).join('') +
      '<th class="num">TB</th></tr>';

    var body = contractors.map(function (c, idx) {
      var vals = [];
      var tds = shownDates.map(function (d) {
        var v = byDateC[d][c];
        if (v !== undefined) vals.push(v);
        return '<td class="num">' + (v !== undefined ? v : '—') + '</td>';
      }).join('');
      var avg = vals.length ? (Math.round((vals.reduce(function (a, b) { return a + b; }, 0) / vals.length) * 10) / 10) : '—';
      return '<tr><td><span class="c-dot-inline" style="background:' + contractorColor(c, idx) + '"></span><strong>' + esc(c) + '</strong></td>' +
        tds + '<td class="num"><strong>' + avg + '</strong></td></tr>';
    }).join('');

    var totVals = [];
    var totTds = shownDates.map(function (d) {
      var s = contractors.reduce(function (acc, c) { return acc + (byDateC[d][c] || 0); }, 0);
      totVals.push(s);
      return '<td class="num">' + s + '</td>';
    }).join('');
    var totAvg = totVals.length ? (Math.round((totVals.reduce(function (a, b) { return a + b; }, 0) / totVals.length) * 10) / 10) : '—';

    box.innerHTML = '<table><thead>' + head + '</thead><tbody>' + body +
      '<tr class="sum-total"><td>Tổng ngày</td>' + totTds + '<td class="num">' + totAvg + '</td></tr></tbody></table>';
  }

  function renderChart(dates, scopeReports) {
    var box = $('mainChart');
    var byDate = groupDailyTotals(scopeReports);
    var contractors = getUniqueContractors();
    var byDateC = {};
    scopeReports.forEach(function (r) {
      if (!byDateC[r.date]) byDateC[r.date] = {};
      byDateC[r.date][r.contractor] = (byDateC[r.date][r.contractor] || 0) + Number((r.manpower && r.manpower.total) || 0);
    });

    renderLegend(contractors);
    renderContractorDailyTable(dates, scopeReports, contractors);

    $('chartStyleSeg').style.display = state.mode === 'week' ? 'inline-flex' : 'none';
    document.querySelectorAll('.mini-seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-cstyle') === state.chartStyle);
    });

    var clearDayBtn = $('btnClearDayFilter');
    if (state.selectedDay) {
      clearDayBtn.style.display = 'inline-block';
      clearDayBtn.textContent = 'Ngày ' + fmtDM(state.selectedDay) + ' ×';
    } else {
      clearDayBtn.style.display = 'none';
    }

    if (state.mode === 'day') {
      if (!scopeReports.length) {
        box.innerHTML = '<div class="empty-state">Chưa có báo cáo cho ngày ' + fmtVN(state.anchorDate) + '.</div>';
        return;
      }
      var maxD = Math.max.apply(null, scopeReports.map(function (r) { return r.manpower.total; }).concat([10]));
      var descD = scopeReports.map(function (r) { return r.contractor + ': ' + r.manpower.total; }).join(', ');
      var svgD = '<title>Quân số theo nhà thầu</title><desc>' + esc(descD) + '</desc>' +
        scopeReports.map(function (r, i) {
          var y = 12 + i * 44;
          var bw = Math.max(8, Math.round((r.manpower.total / maxD) * 320));
          var col = contractorColor(r.contractor, contractors.indexOf(r.contractor));
          return '<g class="chart-bar-btn" data-bar-contractor="' + esc(r.contractor) + '">' +
            '<text x="106" y="' + (y + 19) + '" text-anchor="end" fill="#374151" font-size="12.5" font-weight="700">' + esc(r.contractor) + '</text>' +
            '<rect x="116" y="' + (y + 4) + '" width="320" height="22" rx="6" fill="#f2f5f9"/>' +
            '<rect x="116" y="' + (y + 4) + '" width="' + bw + '" height="22" rx="6" fill="' + col + '"/>' +
            '<text x="' + (116 + bw + 8) + '" y="' + (y + 20) + '" fill="#111827" font-size="12.5" font-weight="800">' + r.manpower.total + '</text></g>';
        }).join('');
      box.innerHTML = '<svg viewBox="0 0 490 ' + (scopeReports.length * 44 + 22) + '" width="100%" height="180" role="img">' + svgD + '</svg>';
      box.querySelectorAll('[data-bar-contractor]').forEach(function (g) {
        g.addEventListener('click', function () {
          var c = g.getAttribute('data-bar-contractor');
          $('filterContractor').value = $('filterContractor').value === c ? '' : c;
          renderAll();
        });
      });
      return;
    }

    if (state.mode === 'month') {
      var y = Number(state.monthAnchor.slice(0, 4));
      var m = Number(state.monthAnchor.slice(5, 7));
      var dim = new Date(y, m, 0).getDate();
      var prefix = y + '-' + pad2(m) + '-';
      var weeks = [];
      for (var wi = 0; wi < 5; wi++) {
        var st = wi * 7 + 1;
        if (st > dim) break;
        var en = Math.min(dim, st + 6);
        var repInWeek = [];
        for (var d = st; d <= en; d++) {
          var iso = prefix + pad2(d);
          if (byDate[iso] !== undefined) repInWeek.push(iso);
        }
        var perC = {};
        contractors.forEach(function (c) {
          var sumC = repInWeek.reduce(function (s, isoD) { return s + ((byDateC[isoD] && byDateC[isoD][c]) || 0); }, 0);
          perC[c] = repInWeek.length ? (sumC / repInWeek.length) : 0;
        });
        var totalAvg = repInWeek.length ? repInWeek.reduce(function (s, isoD) { return s + byDate[isoD]; }, 0) / repInWeek.length : 0;
        weeks.push({ label: 'Tuần ' + (wi + 1), avg: Math.round(totalAvg * 10) / 10, perC: perC, count: repInWeek.length });
      }
      var yMaxM = Math.ceil(Math.max.apply(null, weeks.map(function (wk) { return wk.avg; }).concat([80])) / 20) * 20;
      var wM = 480, hM = 192, pL = 32, pR = 12, pT = 26, pB = 28;
      var iwM = wM - pL - pR, ihM = hM - pT - pB;
      var svgM = '<title>Quân số TB theo tuần (chia màu từng nhà thầu)</title>';
      for (var gm = 0; gm <= 2; gm++) {
        var gvM = Math.round((yMaxM * gm) / 2);
        var gyM = pT + ihM - (gvM / yMaxM) * ihM;
        svgM += '<line x1="' + pL + '" y1="' + gyM + '" x2="' + (wM - pR) + '" y2="' + gyM + '" stroke="#edf1f7"/>';
        svgM += '<text x="' + (pL - 6) + '" y="' + (gyM + 3) + '" text-anchor="end" fill="#9ca3af" font-size="10">' + gvM + '</text>';
      }
      var slotM = iwM / weeks.length, bwM = Math.min(48, slotM * 0.56);
      weeks.forEach(function (wk, i) {
        var cx = pL + (i + 0.5) * slotM;
        if (!wk.count) {
          svgM += '<rect x="' + (cx - bwM / 2) + '" y="' + (pT + 6) + '" width="' + bwM + '" height="' + (ihM - 6) + '" rx="7" fill="none" stroke="#e2e8f0" stroke-dasharray="4 4"/>';
        } else {
          var accY = pT + ihM;
          contractors.forEach(function (c, ci) {
            var cv = wk.perC[c] || 0;
            if (!cv) return;
            var ch = (cv / yMaxM) * ihM;
            accY -= ch;
            svgM += '<rect x="' + (cx - bwM / 2) + '" y="' + accY + '" width="' + bwM + '" height="' + ch + '" fill="' + contractorColor(c, ci) + '"/>';
            if (ch >= 14) {
              svgM += '<text x="' + cx + '" y="' + (accY + ch / 2 + 3.5) + '" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="700">' + Math.round(cv) + '</text>';
            }
          });
          svgM += '<text x="' + cx + '" y="' + (accY - 6) + '" text-anchor="middle" fill="#111827" font-size="11" font-weight="800">' + wk.avg + '</text>';
        }
        svgM += '<text x="' + cx + '" y="' + (hM - 8) + '" text-anchor="middle" fill="#6b7280" font-size="10.5">' + wk.label + '</text>';
      });
      box.innerHTML = '<svg viewBox="0 0 ' + wM + ' ' + hM + '" width="100%" height="192" role="img">' + svgM + '</svg>';
      return;
    }

    // WEEK MODE: Stacked (0-based accurate proportions + in-bar labels) OR Grouped (side-by-side columns per contractor)
    var isGrouped = state.chartStyle === 'grouped';
    var maxVal = 0;
    dates.forEach(function (d) {
      if (isGrouped) {
        contractors.forEach(function (c) {
          var v = (byDateC[d] && byDateC[d][c]) || 0;
          if (v > maxVal) maxVal = v;
        });
      } else if (byDate[d] !== undefined && byDate[d] > maxVal) {
        maxVal = byDate[d];
      }
    });
    var step = isGrouped ? 10 : 20;
    var yMax = Math.max(step, Math.ceil((maxVal + 4) / step) * step);

    var w = 490, h = 196, padL = 32, padR = 10, padT = 26, padB = 28;
    var iw = w - padL - padR, ih = h - padT - padB;
    var descW = dates.map(function (d) {
      if (byDate[d] === undefined) return fmtDM(d) + ': chưa có báo cáo';
      var parts = contractors.map(function (c) { return c + ' ' + ((byDateC[d] && byDateC[d][c]) || 0); }).join(', ');
      return fmtDM(d) + ': tổng ' + byDate[d] + ' (' + parts + ')';
    }).join('; ');
    var svg = '<title>Quân số theo ngày chia màu theo nhà thầu</title><desc>' + esc(descW) + '</desc>';

    for (var g = 0; g <= 2; g++) {
      var gv = Math.round((yMax * g) / 2);
      var gy = padT + ih - (gv / yMax) * ih;
      svg += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="#edf1f7"/>';
      svg += '<text x="' + (padL - 7) + '" y="' + (gy + 3) + '" text-anchor="end" fill="#9ca3af" font-size="10">' + gv + '</text>';
    }

    var slot = iw / dates.length;
    var barW = Math.min(44, slot * 0.62);

    dates.forEach(function (d) {
      var idxD = dates.indexOf(d);
      var cx = padL + (idxD + 0.5) * slot;
      if (byDate[d] === undefined) {
        svg += '<rect x="' + (cx - barW / 2) + '" y="' + (padT + 4) + '" width="' + barW + '" height="' + (ih - 4) + '" rx="7" fill="none" stroke="#e2e8f0" stroke-dasharray="4 4"/>';
      } else if (isGrouped) {
        var activeCs = contractors.filter(function (c) { return (byDateC[d] && byDateC[d][c]) > 0; });
        var nC = Math.max(1, activeCs.length);
        var subGap = 2;
        var grpW = Math.min(slot * 0.82, 54);
        var subW = (grpW - subGap * (nC - 1)) / nC;
        var startX = cx - grpW / 2;
        var inner = '';
        activeCs.forEach(function (c, ci) {
          var v = byDateC[d][c];
          var bh = Math.max(6, (v / yMax) * ih);
          var bx = startX + ci * (subW + subGap);
          var by = padT + ih - bh;
          var col = contractorColor(c, contractors.indexOf(c));
          inner += '<rect x="' + bx + '" y="' + by + '" width="' + subW + '" height="' + bh + '" rx="3" fill="' + col + '"/>';
          inner += '<text x="' + (bx + subW / 2) + '" y="' + (by - 4) + '" text-anchor="middle" fill="#111827" font-size="9.5" font-weight="800">' + v + '</text>';
        });
        svg += '<g class="chart-bar-btn" data-bar-date="' + d + '" tabindex="0" role="button" aria-label="Lọc ngày ' + fmtDM(d) + '">' + inner + '</g>';
      } else {
        var accY = padT + ih;
        var total = byDate[d];
        var segs = '';
        var activeOrder = contractors.filter(function (c) { return (byDateC[d] && byDateC[d][c]) > 0; });
        activeOrder.forEach(function (c, si) {
          var v = byDateC[d][c];
          var ch = Math.max(4, (v / yMax) * ih);
          accY -= ch;
          var col = contractorColor(c, contractors.indexOf(c));
          var isTop = si === activeOrder.length - 1;
          segs += '<rect x="' + (cx - barW / 2) + '" y="' + accY + '" width="' + barW + '" height="' + ch + '" rx="' + (isTop ? 5 : 1) + '" fill="' + col + '" stroke="#ffffff" stroke-width="1"/>';
          if (ch >= 15) {
            segs += '<text x="' + cx + '" y="' + (accY + ch / 2 + 3.5) + '" text-anchor="middle" fill="#ffffff" font-size="10" font-weight="800">' + v + '</text>';
          }
        });
        if (state.selectedDay === d) {
          segs += '<rect x="' + (cx - barW / 2 - 2) + '" y="' + (accY - 2) + '" width="' + (barW + 4) + '" height="' + (padT + ih - accY + 4) + '" rx="7" fill="none" stroke="#111827" stroke-width="1.6"/>';
        }
        segs += '<text x="' + cx + '" y="' + (accY - 7) + '" text-anchor="middle" fill="#111827" font-size="11.5" font-weight="800">' + total + '</text>';
        svg += '<g class="chart-bar-btn" data-bar-date="' + d + '" tabindex="0" role="button" aria-label="Lọc ngày ' + fmtDM(d) + ': ' + total + ' người">' + segs + '</g>';
      }
      svg += '<text x="' + cx + '" y="' + (h - 8) + '" text-anchor="middle" fill="' + (state.selectedDay === d ? '#1472f4' : '#6b7280') + '" font-size="10.5" font-weight="' + (state.selectedDay === d ? '800' : '500') + '">' + fmtDM(d) + '</text>';
    });

    box.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="196" role="img">' + svg + '</svg>';
    box.querySelectorAll('[data-bar-date]').forEach(function (g) {
      var toggle = function () {
        var d = g.getAttribute('data-bar-date');
        state.selectedDay = state.selectedDay === d ? '' : d;
        renderAll();
      };
      g.addEventListener('click', toggle);
      g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    });
  }

  function renderCategorySummary(scopeReports) {
    var box = $('categorySummary');
    var clearCatBtn = $('btnClearCatFilter');
    if (state.selectedCategory) {
      clearCatBtn.style.display = 'inline-block';
      clearCatBtn.textContent = state.selectedCategory + ' ×';
    } else {
      clearCatBtn.style.display = 'none';
    }

    var allItems = [];
    scopeReports.forEach(function (r) { (r.workItems || []).forEach(function (w) { allItems.push(w); }); });
    var counts = {};
    allItems.forEach(function (w) { counts[w.category] = (counts[w.category] || 0) + 1; });

    var uniqueTasks = countUniqueTaskKeys(scopeReports);
    var rows = CATEGORIES.filter(function (c) { return counts[c] > 0; });

    if (!rows.length) {
      box.innerHTML = '<div class="empty-state">Chưa có đầu việc trong khoảng thời gian này.</div>';
      return;
    }

    box.innerHTML = '<div class="cat-list">' + rows.map(function (c) {
      var active = state.selectedCategory === c;
      return '<button class="cat-row' + (active ? ' active' : '') + '" data-cat="' + esc(c) + '">' +
        '<span>' + esc(c) + '</span>' +
        '<span class="cat-right"><span>' + counts[c] + ' lượt</span><span class="cat-chevron">&rsaquo;</span></span>' +
        '</button>';
    }).join('') + '</div>' +
    '<div class="cat-footnote">' + allItems.length + ' lượt trong báo cáo · ' + uniqueTasks.length + ' công việc duy nhất (chưa đồng nghĩa ' + allItems.length + ' công việc duy nhất)</div>';

    box.querySelectorAll('[data-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var c = btn.getAttribute('data-cat');
        state.selectedCategory = state.selectedCategory === c ? '' : c;
        renderAll();
      });
    });
  }

  function renderMasterDetail(scopeReports) {
    var rows = flattenWorkRows(scopeReports, true);
    var chips = [];
    if (state.selectedDay) chips.push('<button class="chip-clear" data-clear="day">Ngày ' + fmtDM(state.selectedDay) + ' ×</button>');
    if (state.selectedCategory) chips.push('<button class="chip-clear" data-clear="cat">' + esc(state.selectedCategory) + ' ×</button>');
    if (state.onlyNoStatus) chips.push('<button class="chip-clear" data-clear="nostatus">Chưa có trạng thái ×</button>');
    $('activeChips').innerHTML = chips.join('');
    $('activeChips').querySelectorAll('[data-clear]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-clear');
        if (k === 'day') state.selectedDay = '';
        if (k === 'cat') state.selectedCategory = '';
        if (k === 'nostatus') state.onlyNoStatus = false;
        renderAll();
      });
    });

    if (!rows.length) {
      $('masterTableBox').innerHTML = '<div class="empty-state">Không có dòng công việc nào khớp bộ lọc hiện tại.</div>';
      $('masterCountLabel').textContent = '0 dòng';
      $('inspectorBody').innerHTML = '<div class="empty-state">Chọn một dòng bên trái để xem chi tiết.</div>';
      return;
    }

    // Keep selection valid
    var selRow = rows.find(function (r) { return r.rowId === state.selectedRowId; }) || rows[0];
    state.selectedRowId = selRow.rowId;

    var previewLimit = 8;
    var shown = rows.slice(0, previewLimit);
    $('masterCountLabel').textContent = 'Hiển thị ' + shown.length + ' / ' + rows.length + ' lượt công việc';

    var contractors = getUniqueContractors();
    var bodyHtml = shown.map(function (row) {
      var r = row.report, w = row.item;
      var selected = row.rowId === state.selectedRowId;
      var titleParts = splitShortTitle(w.text);
      var col = contractorColor(r.contractor, contractors.indexOf(r.contractor));
      return '<tr class="master-row' + (selected ? ' selected' : '') + '" data-row-id="' + esc(row.rowId) + '" tabindex="0">' +
        '<td><span class="badge ' + catBadgeClass(w.category) + '">' + esc(w.category) + '</span></td>' +
        '<td><div class="proc-title">' + esc(titleParts.head) + '</div>' + (titleParts.tail ? '<div class="proc-sub">' + esc(titleParts.tail) + '</div>' : '') + '</td>' +
        '<td class="loc-cell">' + esc(w.location || '—') + '</td>' +
        '<td><span class="c-dot-inline" style="background:' + col + '"></span><strong>' + esc(r.contractor) + '</strong><div class="proc-sub">' + fmtDM(r.date) + '</div></td>' +
        '<td style="text-align:right;white-space:nowrap"><strong>' + (r.manpower && r.manpower.total ? r.manpower.total : 0) + '</strong> <span class="proc-sub" style="display:inline">người</span></td>' +
        '<td><span class="badge badge-' + esc(w.status) + '">' + esc(STATUS_LABEL[w.status] || w.status) + '</span></td>' +
        '</tr>';
    }).join('');

    $('masterTableBox').innerHTML =
      '<table><thead><tr><th>Hạng mục</th><th>Process / Công việc</th><th>Vị trí</th><th>Nhà thầu</th><th style="text-align:right">Quân số</th><th>Trạng thái</th></tr></thead><tbody>' +
      bodyHtml + '</tbody></table>';

    $('masterTableBox').querySelectorAll('[data-row-id]').forEach(function (tr) {
      var pick = function () {
        state.selectedRowId = tr.getAttribute('data-row-id');
        state.showRawInInspector = false;
        renderMasterDetail(scopeReports);
      };
      tr.addEventListener('click', pick);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });

    renderInspector(selRow, scopeReports);
  }

  function splitShortTitle(text) {
    var s = String(text || '').trim();
    if (s.length <= 42) return { head: s, tail: '' };
    var idx = s.indexOf(' ', 28);
    if (idx === -1 || idx > 52) idx = 36;
    return { head: s.slice(0, idx), tail: s.slice(idx).trim() };
  }

  function renderInspector(row, scopeReports) {
    var r = row.report, w = row.item, mp = r.manpower || {};
    var sameTaskDates = [];
    scopeReports.forEach(function (rep) {
      (rep.workItems || []).forEach(function (wi) {
        if (wi.taskKey === w.taskKey && sameTaskDates.indexOf(rep.date) === -1) sameTaskDates.push(rep.date);
      });
    });
    sameTaskDates.sort();
    var continuity = sameTaskDates.length > 1
      ? ('Tiếp diễn ' + sameTaskDates.length + ' ngày (' + fmtDM(sameTaskDates[0]) + ' → ' + fmtDM(sameTaskDates[sameTaskDates.length - 1]) + ')')
      : ('Ghi nhận ngày ' + fmtDM(r.date));

    var statusNotice = w.status === 'ai_chua_xac_dinh'
      ? '<div class="insp-notice"><span class="insp-notice-dot"></span><div><strong>Trạng thái chưa có trong nguồn</strong>Hiển thị để giám sát; không cho sửa trên web.</div></div>'
      : '<div class="insp-block"><div class="insp-k">Trạng thái</div><span class="badge badge-' + esc(w.status) + '">' + esc(STATUS_LABEL[w.status] || w.status) + '</span></div>';

    $('inspectorBody').innerHTML =
      '<div class="insp-meta-box">' +
        '<div class="insp-k">Nhà thầu · Ngày · Giờ</div>' +
        '<div class="insp-meta-val">' + esc(r.contractor) + ' · ' + fmtVN(r.date) + (r.reportedAt ? ' · ' + esc(r.reportedAt) : '') + '</div>' +
        '<div class="insp-meta-sub">Tổng quân số ngày: <strong>' + (mp.total || 0) + ' người</strong>' + (r.krNote ? ' · ' + esc(r.krNote) : '') + '</div>' +
      '</div>' +
      '<div class="insp-block"><div class="insp-k">Hạng mục</div><div class="insp-val"><strong>' + esc(w.category) + '</strong> · <span class="muted-small">' + esc(continuity) + '</span></div></div>' +
      '<div class="insp-block"><div class="insp-k">Process / Công việc theo nguồn</div><div class="insp-val">' + esc(w.text) + '</div></div>' +
      '<div class="insp-block"><div class="insp-k">Vị trí</div><div class="insp-val">' + esc(w.location || (r.zones || []).join(' · ') || '—') + '</div></div>' +
      statusNotice +
      '<button class="zalo-source-btn" id="btnToggleInspRaw"><span>' + (state.showRawInInspector ? 'Ẩn tin gốc Zalo' : 'Xem tin gốc Zalo') + '</span><span>&rsaquo;</span></button>' +
      (state.showRawInInspector ? '<div class="raw-box">' + esc(r.raw || '') + '</div>' : '');

    $('btnToggleInspRaw').addEventListener('click', function () {
      state.showRawInInspector = !state.showRawInInspector;
      renderInspector(row, scopeReports);
    });
  }

  function renderFullDetails(scopeReports) {
    var box = $('fullDetailsContainer');
    var q = $('filterSearch').value.trim().toLowerCase();
    var items = scopeReports.filter(function (r) {
      if (!q) return true;
      var hay = [r.contractor, r.date, (r.zones || []).join(' '), (r.workItems || []).map(function (w) { return w.text + ' ' + w.category + ' ' + w.location; }).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    if (!items.length) {
      box.innerHTML = '<div class="empty-state">Không có báo cáo trong khoảng thời gian này.</div>';
      return;
    }

    box.innerHTML = '<div class="contractor-grid">' + items.map(function (r) {
      var mp = r.manpower || {};
      var pills = [
        mp.manager ? '<span class="pill">Manager<strong>' + mp.manager + '</strong></span>' : '',
        mp.worker ? '<span class="pill">Worker<strong>' + mp.worker + '</strong></span>' : '',
        mp.safety ? '<span class="pill">Safety<strong>' + mp.safety + '</strong></span>' : '',
        mp.signal ? '<span class="pill">Signal<strong>' + mp.signal + '</strong></span>' : '',
        mp.korean ? '<span class="pill pill-kr">KR<strong>' + mp.korean + '</strong></span>' : ''
      ].filter(Boolean).join('');

      var wi = (r.workItems || []).map(function (w) {
        return '<div style="padding:8px 10px;border:1px solid var(--border);border-radius:9px;background:#fafcff">' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:4px"><span class="badge ' + catBadgeClass(w.category) + '">' + esc(w.category) + '</span><span class="badge badge-' + esc(w.status) + '">' + esc(STATUS_LABEL[w.status] || w.status) + '</span></div>' +
          '<div style="font-size:12.5px">' + esc(w.text) + '</div>' +
          (w.location ? '<div class="muted-small" style="margin-top:2px">' + esc(w.location) + '</div>' : '') +
        '</div>';
      }).join('');

      return '<article class="r-card">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">' +
          '<div><strong style="font-size:15.5px">' + esc(r.contractor) + '</strong><div class="muted-small">' + fmtVN(r.date) + (r.reportedAt ? ' · ' + esc(r.reportedAt) : '') + '</div></div>' +
          '<span class="badge badge-ong" style="font-size:12.5px">' + (mp.total || 0) + ' người</span>' +
        '</div>' +
        '<div class="role-row">' + pills + '</div>' +
        (r.krNote ? '<div class="muted-small">' + esc(r.krNote) + '</div>' : '') +
        wi +
        '<button class="btn btn-sm" data-full-raw="' + esc(r.id) + '" style="align-self:flex-start">Xem tin gốc Zalo</button>' +
        '<div class="raw-box" id="fraw-' + esc(r.id) + '" style="display:none;margin-top:0">' + esc(r.raw || '') + '</div>' +
      '</article>';
    }).join('') + '</div>';

    box.querySelectorAll('[data-full-raw]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var el = $('fraw-' + btn.getAttribute('data-full-raw'));
        if (!el) return;
        var open = el.style.display !== 'none';
        el.style.display = open ? 'none' : 'block';
        btn.textContent = open ? 'Xem tin gốc Zalo' : 'Ẩn tin gốc';
      });
    });
  }

  function renderStatusTab() {
    var dMap = {}, dates = [];
    state.reports.forEach(function (r) {
      if (!dMap[r.date]) { dMap[r.date] = {}; dates.push(r.date); }
      dMap[r.date][r.contractor] = r;
    });
    dates.sort().reverse();
    var cList = state.expectedContractors;

    $('coverageMatrix').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Ngày</th>' +
      cList.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') +
      '<th>Tổng</th></tr></thead><tbody>' +
      dates.map(function (d) {
        var sum = 0;
        var tds = cList.map(function (c) {
          var r = dMap[d][c];
          if (r) { sum += Number(r.manpower.total || 0); return '<td><span class="badge badge-hoan_thanh">' + r.manpower.total + ' người</span> <span class="muted-small">' + esc(r.reportedAt || '') + '</span></td>'; }
          return '<td><span class="badge badge-cho_ho_tro">Thiếu BC</span></td>';
        }).join('');
        return '<tr><td><strong>' + fmtVN(d) + '</strong></td>' + tds + '<td><strong>' + sum + '</strong></td></tr>';
      }).join('') + '</tbody></table></div>';

    var unique = countUniqueTaskKeys(state.reports);
    $('uniqueTasksBox').innerHTML = '<div class="table-wrap"><table><thead><tr><th>Hạng mục</th><th>Nhà thầu</th><th>Công việc duy nhất</th><th>Số ngày</th></tr></thead><tbody>' +
      unique.map(function (u) {
        return '<tr><td><span class="badge ' + catBadgeClass(u.category) + '">' + esc(u.category) + '</span></td>' +
          '<td><strong>' + esc(u.contractor) + '</strong></td>' +
          '<td>' + esc(u.title) + '</td>' +
          '<td><strong>' + u.dates.length + '</strong> ngày</td></tr>';
      }).join('') + '</tbody></table></div>';

    $('syncLogList').innerHTML = state.syncLog.map(function (l) {
      return '<div class="log-row"><div class="log-time">' + esc(new Date(l.at).toLocaleString('vi-VN')) + '</div>' +
        '<span class="badge badge-hoan_thanh">' + esc(l.status || 'OK') + '</span>' +
        '<div>' + esc(l.summary) + '</div></div>';
    }).join('');
  }

  function renderAll() {
    renderHeader();
    var dates = getPeriodDates();
    var scopeReports = getScopeReports(dates);
    renderKPIs(dates, scopeReports);
    renderChart(dates, scopeReports);
    renderCategorySummary(scopeReports);
    renderMasterDetail(scopeReports);
    renderFullDetails(scopeReports);
    renderStatusTab();
  }

  function scrollToMaster() {
    var el = $('masterTableBox');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function switchTab(name) {
    state.activeTab = name;
    document.querySelectorAll('.nav-item').forEach(function (n) {
      n.classList.toggle('active', n.getAttribute('data-tab') === name);
    });
    document.querySelectorAll('.panel').forEach(function (p) {
      p.classList.toggle('active', p.id === 'panel-' + name);
    });
    $('globalFilterBar').style.display = name === 'status' ? 'none' : 'flex';
    $('sidebar').classList.remove('open');
  }

  function exportCsv() {
    var items = getScopeReports(getPeriodDates());
    var hdr = ['Ngay', 'NhaThau', 'GioBao', 'Total', 'KR', 'Manager', 'Safety', 'Worker', 'Signal', 'HangMuc', 'TrangThai', 'ViTri', 'CongViec'];
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [hdr.join(',')];
    items.forEach(function (r) {
      var mp = r.manpower || {};
      (r.workItems || [{}]).forEach(function (w) {
        lines.push([r.date, r.contractor, r.reportedAt || '', mp.total || 0, mp.korean || 0, mp.manager || 0, mp.safety || 0, mp.worker || 0, mp.signal || 0, w.category || '', STATUS_LABEL[w.status] || '', w.location || '', w.text || ''].map(q).join(','));
      });
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'LGITV4_DailyReport_' + state.mode + '_' + state.anchorDate + '.csv';
    a.click();
    toast('Đã xuất CSV');
  }

  function copySummary() {
    var items = getScopeReports(getPeriodDates());
    if (!items.length) return toast('Không có dữ liệu');
    var lines = ['TỔNG HỢP LGIT-V4 (' + $('periodLabel').textContent + ')', ''];
    items.forEach(function (r) {
      lines.push('• ' + fmtDM(r.date) + ' | ' + r.contractor + ': ' + r.manpower.total + ' người');
      (r.workItems || []).forEach(function (w) { lines.push('   - [' + w.category + '] ' + w.text); });
    });
    navigator.clipboard.writeText(lines.join('\n')).then(function () { toast('Đã copy tóm tắt Zalo'); });
  }

  function bindEvents() {
    $('btnMobileMenu').addEventListener('click', function () { $('sidebar').classList.toggle('open'); });
    document.querySelectorAll('.nav-item').forEach(function (n) {
      n.addEventListener('click', function () { switchTab(n.getAttribute('data-tab')); });
    });
    $('btnOpenAllDetails').addEventListener('click', function () { switchTab('details'); });
    $('btnRefresh').addEventListener('click', function () { loadFreshData(true); });

    document.querySelectorAll('.seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        state.mode = b.getAttribute('data-mode');
        state.selectedDay = '';
        renderAll();
      });
    });

    $('btnPrevPeriod').addEventListener('click', function () {
      state.selectedDay = '';
      if (state.mode === 'day') state.anchorDate = addDays(state.anchorDate, -1);
      else if (state.mode === 'week') state.anchorDate = addDays(state.anchorDate, -7);
      else { var d = parseIso(state.monthAnchor + '-01'); d.setMonth(d.getMonth() - 1); state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
      renderAll();
    });

    $('btnNextPeriod').addEventListener('click', function () {
      state.selectedDay = '';
      if (state.mode === 'day') state.anchorDate = addDays(state.anchorDate, 1);
      else if (state.mode === 'week') state.anchorDate = addDays(state.anchorDate, 7);
      else { var d = parseIso(state.monthAnchor + '-01'); d.setMonth(d.getMonth() + 1); state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
      renderAll();
    });

    $('filterContractor').addEventListener('change', function () { state.selectedRowId = ''; renderAll(); });
    $('filterSearch').addEventListener('input', function () { renderAll(); });

    document.querySelectorAll('.mini-seg-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        state.chartStyle = b.getAttribute('data-cstyle');
        renderAll();
      });
    });

    $('btnClearDayFilter').addEventListener('click', function () { state.selectedDay = ''; renderAll(); });
    $('btnClearCatFilter').addEventListener('click', function () { state.selectedCategory = ''; renderAll(); });

    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnCopySummary').addEventListener('click', copySummary);
  }

  bindEvents();
  loadFreshData(false);
})();
