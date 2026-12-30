(function () {
  'use strict';

  var CATEGORIES = ['Ống & box', 'Tiếp địa', 'Lỗ mở phòng điện', 'Khác'];
  var DEFAULT_BUILDINGS = ['Toà sản xuất', 'Tòa 201 / Office', 'WWT', 'UT'];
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
    buildings: DEFAULT_BUILDINGS.slice(),
    updatedAt: '',
    reports: [],
    syncLog: [],
    mode: 'week',         // day | week | month
    chartStyle: 'stacked', // stacked | grouped
    summaryMode: 'category', // category | location
    anchorDate: '2026-12-30',
    monthAnchor: '2026-12',
    selectedDay: '',
    selectedFloor: '',
    selectedCategory: '',
    onlyOverlap: false,
    onlyNoStatus: false,
    selectedRowId: '',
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

  function inferAreas(text, loc) {
    var s = ((text || '') + ' ' + (loc || '')).toLowerCase();
    var out = [];
    if (/201|office|cầu thang/.test(s)) out.push({ building: 'Tòa 201 / Office', floor: /2f/.test(s) ? '2F' : (/1f/.test(s) ? '1F' : 'Khu vực chung'), axes: loc || '' });
    if (/wwt/.test(s)) out.push({ building: 'WWT', floor: /2f|tầng 2/.test(s) ? '2F' : 'Thông tầng', axes: loc || '' });
    if (/\but\b/.test(s)) out.push({ building: 'UT', floor: /mái|rf/.test(s) ? 'RF' : '1F', axes: loc || '' });
    if (/sản xuất|production|\bsx\b|phòng điện/.test(s) || !out.length) out.push({ building: 'Toà sản xuất', floor: /rf|mái/.test(s) ? 'RF' : (/2f/.test(s) ? '2F' : '1F/2F'), axes: loc || '' });
    return out;
  }

  function normalizeData(payload) {
    state.project = payload.project || state.project;
    state.expectedContractors = Array.isArray(payload.expectedContractors) && payload.expectedContractors.length
      ? payload.expectedContractors
      : ['Shinbo', 'DOOWON', 'Daemyoung'];
    state.buildings = Array.isArray(payload.buildings) && payload.buildings.length
      ? payload.buildings
      : DEFAULT_BUILDINGS.slice();
    state.updatedAt = payload.updatedAt || '';
    state.syncLog = Array.isArray(payload.syncLog) ? payload.syncLog : (Array.isArray(payload.history) ? payload.history : []);
    state.reports = (payload.reports || []).map(function (r) {
      var items = Array.isArray(r.workItems) && r.workItems.length
        ? r.workItems
        : (r.tasks || []).map(function (t, i) {
            return { id: r.id + '_' + i, taskKey: r.contractor + '_' + i, taskTitle: t, text: t, category: 'Khác', location: '', status: 'ai_chua_xac_dinh' };
          });
      r.workItems = items.map(function (w, i) {
        var areas = Array.isArray(w.areas) && w.areas.length ? w.areas : inferAreas(w.text, w.location);
        return {
          id: w.id || (r.id + '_' + i),
          taskKey: w.taskKey || (r.contractor + '__' + i),
          taskTitle: w.taskTitle || w.text || '',
          text: w.text || '',
          category: w.category || 'Khác',
          location: w.location || (r.zones || []).join(' · '),
          areas: areas,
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
      $('syncTimeText').textContent = 'Lỗi tải JSON';
      $('btnRefresh').classList.add('stale');
    }
  }

  function getUniqueContractors() {
    var set = {};
    state.expectedContractors.forEach(function (c) { set[c] = true; });
    state.reports.forEach(function (r) { set[r.contractor] = true; });
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'vi'); });
  }

  function getUniqueBuildings() {
    var list = state.buildings.slice();
    state.reports.forEach(function (r) {
      (r.workItems || []).forEach(function (w) {
        (w.areas || []).forEach(function (a) {
          if (a.building && list.indexOf(a.building) === -1) list.push(a.building);
        });
      });
    });
    return list;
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

  function itemMatchesBuilding(w, building) {
    if (!building) return true;
    return (w.areas || []).some(function (a) { return a.building === building; });
  }

  function getScopeReports(dates) {
    var dSet = {};
    dates.forEach(function (d) { dSet[d] = true; });
    var contractor = $('filterContractor').value;
    var building = $('filterBuilding').value;
    return state.reports.filter(function (r) {
      if (!dSet[r.date]) return false;
      if (contractor && r.contractor !== contractor) return false;
      if (building && !(r.workItems || []).some(function (w) { return itemMatchesBuilding(w, building); })) return false;
      return true;
    }).sort(function (a, b) {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.manpower.total || 0) - (a.manpower.total || 0);
    });
  }

  function parseAxisBoxes(axesStr) {
    // Extract pairs of (Xmin..Xmax, Ymin..Ymax) from strings like "X2-X8 / Y1-Y10 & X13-X18 / Y10-Y18"
    var boxes = [];
    var parts = String(axesStr || '').split(/[&,;]+/);
    parts.forEach(function (part) {
      var mx = part.match(/X(\d+)(?:\s*[-–~]\s*X?(\d+))?/i);
      var my = part.match(/Y(\d+)(?:\s*[-–~]\s*Y?(\d+))?/i);
      if (mx && my) {
        var x1 = Number(mx[1]), x2 = mx[2] ? Number(mx[2]) : x1;
        var y1 = Number(my[1]), y2 = my[2] ? Number(my[2]) : y1;
        boxes.push({ x1: Math.min(x1, x2), x2: Math.max(x1, x2), y1: Math.min(y1, y2), y2: Math.max(y1, y2) });
      }
    });
    return boxes;
  }

  function computeAxisOverlap(entries) {
    // Check if any two entries from DIFFERENT contractors intersect in X-Y
    var hits = [];
    for (var i = 0; i < entries.length; i++) {
      var bA = parseAxisBoxes(entries[i].axes);
      for (var j = i + 1; j < entries.length; j++) {
        if (entries[i].contractor === entries[j].contractor) continue;
        var bB = parseAxisBoxes(entries[j].axes);
        bA.forEach(function (a) {
          bB.forEach(function (b) {
            var ix1 = Math.max(a.x1, b.x1), ix2 = Math.min(a.x2, b.x2);
            var iy1 = Math.max(a.y1, b.y1), iy2 = Math.min(a.y2, b.y2);
            if (ix1 <= ix2 && iy1 <= iy2) {
              var lbl = 'X' + ix1 + (ix2 > ix1 ? '–X' + ix2 : '') + ' / Y' + iy1 + (iy2 > iy1 ? '–Y' + iy2 : '');
              if (hits.indexOf(lbl) === -1) hits.push(lbl);
            }
          });
        });
      }
    }
    return hits;
  }

  function detectOverlaps(reports) {
    // Group by date + building + floor, deduplicating identical (contractor, axes)
    var map = {};
    reports.forEach(function (r) {
      (r.workItems || []).forEach(function (w) {
        (w.areas || []).forEach(function (a) {
          var key = r.date + '|' + a.building + '|' + a.floor;
          if (!map[key]) map[key] = { key: key, date: r.date, building: a.building, floor: a.floor, contractors: {}, seenEntry: {}, entries: [] };
          map[key].contractors[r.contractor] = true;
          var eKey = r.contractor + '|' + (a.axes || '');
          if (!map[key].seenEntry[eKey]) {
            map[key].seenEntry[eKey] = true;
            map[key].entries.push({ contractor: r.contractor, axes: a.axes, text: w.text, manpower: (r.manpower && r.manpower.total) || 0 });
          }
        });
      });
    });
    return Object.keys(map).map(function (k) {
      var g = map[k];
      g.contractorList = Object.keys(g.contractors).sort();
      g.axisIntersections = computeAxisOverlap(g.entries);
      g.severe = g.axisIntersections.length > 0;
      return g;
    }).filter(function (g) { return g.contractorList.length >= 2; })
      .sort(function (a, b) {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.severe ? 1 : 0) - (a.severe ? 1 : 0);
      });
  }

  function drillToLocation(date, building, floor) {
    state.selectedDay = date || '';
    $('filterBuilding').value = building || '';
    state.selectedFloor = floor || '';
    state.selectedCategory = '';
    state.onlyNoStatus = false;
    state.selectedRowId = '';
    switchTab('overview');
    renderAll();
    scrollToMaster();
  }

  function renderCmStrip(scopeReports, overlaps) {
    var box = $('cmExceptionStrip');
    var repDates = [];
    scopeReports.forEach(function (r) { if (repDates.indexOf(r.date) === -1) repDates.push(r.date); });
    repDates.sort();
    var latestDate = repDates[repDates.length - 1] || '';
    var prevDate = repDates.length >= 2 ? repDates[repDates.length - 2] : '';

    // Pill 1: Spatial overlap
    var latestOv = overlaps.find(function (o) { return o.date === latestDate; }) || overlaps[0];
    var p1Cls = latestOv ? (latestOv.severe ? 'danger' : 'warn') : 'ok';
    var p1Val = latestOv
      ? (fmtDM(latestOv.date) + ' · ' + latestOv.building + ' ' + latestOv.floor + ' (' + latestOv.contractorList.join(' + ') + ')')
      : 'Không có khu vực trùng tầng/trục';
    var p1Sub = latestOv
      ? (latestOv.severe ? ('Giao trực tiếp trục ' + latestOv.axisIntersections.join(', ') + ' · bấm lọc ngay') : 'Cùng tầng nhưng khác vùng trục · bấm xem')
      : 'Các nhà thầu đang làm tách khu vực';

    // Pill 2: Manpower delta
    var latestReps = scopeReports.filter(function (r) { return r.date === latestDate; });
    var prevReps = scopeReports.filter(function (r) { return r.date === prevDate; });
    var sumNow = latestReps.reduce(function (s, r) { return s + Number((r.manpower && r.manpower.total) || 0); }, 0);
    var sumPrev = prevReps.reduce(function (s, r) { return s + Number((r.manpower && r.manpower.total) || 0); }, 0);
    var delta = sumNow - sumPrev;
    var deltaParts = [];
    if (prevDate) {
      getUniqueContractors().forEach(function (c) {
        var n = latestReps.filter(function (r) { return r.contractor === c; }).reduce(function (s, r) { return s + r.manpower.total; }, 0);
        var p = prevReps.filter(function (r) { return r.contractor === c; }).reduce(function (s, r) { return s + r.manpower.total; }, 0);
        if (n !== p) deltaParts.push(c + ' ' + (n - p > 0 ? '+' : '') + (n - p));
      });
    }
    var p2Cls = prevDate && Math.abs(delta) >= 5 ? 'warn' : '';
    var p2Val = latestDate
      ? (fmtDM(latestDate) + ': ' + sumNow + ' người' + (prevDate ? ' (' + (delta >= 0 ? '+' : '') + delta + ' vs ' + fmtDM(prevDate) + ')' : ''))
      : 'Chưa có dữ liệu';
    var p2Sub = deltaParts.length ? deltaParts.join(' · ') : 'Ổn định so với ngày trước';

    // Pill 3: Latest day coverage
    var expected = $('filterContractor').value ? [$('filterContractor').value] : state.expectedContractors;
    var reportedToday = {};
    latestReps.forEach(function (r) { reportedToday[r.contractor] = true; });
    var missing = expected.filter(function (c) { return !reportedToday[c]; });
    var p3Cls = missing.length ? 'danger' : 'ok';
    var p3Val = latestDate
      ? ((expected.length - missing.length) + '/' + expected.length + ' nhà thầu đã báo cáo (' + fmtDM(latestDate) + ')')
      : 'Chưa nhận báo cáo';
    var p3Sub = missing.length ? ('Thiếu: ' + missing.join(', ') + ' · bấm xem độ phủ') : 'Đủ dữ liệu toàn bộ nhà thầu';

    box.innerHTML =
      '<button class="cm-pill ' + p1Cls + '" id="cmPillOv">' +
        '<div class="cm-pill-k">Trùng mặt bằng cần chú ý</div>' +
        '<div class="cm-pill-v">' + esc(p1Val) + '</div>' +
        '<div class="cm-pill-s">' + esc(p1Sub) + '</div>' +
      '</button>' +
      '<button class="cm-pill ' + p2Cls + '" id="cmPillDelta">' +
        '<div class="cm-pill-k">Biến động quân số gần nhất</div>' +
        '<div class="cm-pill-v">' + esc(p2Val) + '</div>' +
        '<div class="cm-pill-s">' + esc(p2Sub) + '</div>' +
      '</button>' +
      '<button class="cm-pill ' + p3Cls + '" id="cmPillCov">' +
        '<div class="cm-pill-k">Độ phủ báo cáo ngày gần nhất</div>' +
        '<div class="cm-pill-v">' + esc(p3Val) + '</div>' +
        '<div class="cm-pill-s">' + esc(p3Sub) + '</div>' +
      '</button>';

    $('cmPillOv').addEventListener('click', function () {
      if (latestOv) drillToLocation(latestOv.date, latestOv.building, latestOv.floor);
      else switchTab('locations');
    });
    $('cmPillDelta').addEventListener('click', function () {
      if (!latestDate) return;
      state.selectedDay = latestDate;
      state.selectedFloor = '';
      renderAll();
      scrollToMaster();
    });
    $('cmPillCov').addEventListener('click', function () { switchTab('status'); });
  }

  function flattenWorkRows(reports, applyInteractiveFilters, overlaps) {
    var q = $('filterSearch').value.trim().toLowerCase();
    var building = $('filterBuilding').value;
    var ovKeys = {};
    (overlaps || []).forEach(function (o) { ovKeys[o.key] = o; });
    var rows = [];
    reports.forEach(function (r) {
      if (applyInteractiveFilters && state.selectedDay && r.date !== state.selectedDay) return;
      (r.workItems || []).forEach(function (w) {
        if (building && !itemMatchesBuilding(w, building)) return;
        if (applyInteractiveFilters && state.selectedFloor && !(w.areas || []).some(function (a) { return a.floor === state.selectedFloor; })) return;
        if (applyInteractiveFilters && state.selectedCategory && w.category !== state.selectedCategory) return;
        if (applyInteractiveFilters && state.onlyNoStatus && w.status !== 'ai_chua_xac_dinh') return;
        if (applyInteractiveFilters && state.onlyOverlap) {
          var isOv = (w.areas || []).some(function (a) { return !!ovKeys[r.date + '|' + a.building + '|' + a.floor]; });
          if (!isOv) return;
        }
        if (q) {
          var areaTxt = (w.areas || []).map(function (a) { return a.building + ' ' + a.floor + ' ' + a.axes; }).join(' ');
          var hay = [r.contractor, r.date, w.category, w.taskTitle, w.text, w.location, areaTxt].join(' ').toLowerCase();
          if (hay.indexOf(q) === -1) return;
        }
        rows.push({ rowId: r.id + '__' + w.id, report: r, item: w });
      });
    });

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
          map[w.taskKey] = { taskKey: w.taskKey, title: w.taskTitle || w.text, category: w.category, contractor: r.contractor, dates: [], status: w.status };
        }
        if (map[w.taskKey].dates.indexOf(r.date) === -1) map[w.taskKey].dates.push(r.date);
      });
    });
    return Object.keys(map).map(function (k) { map[k].dates.sort(); return map[k]; });
  }

  function renderHeader() {
    $('projectName').textContent = state.project.split('(')[0].trim();

    if (state.updatedAt) {
      var d = new Date(state.updatedAt);
      var hhmm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      var ddmmyyyy = pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
      $('syncTimeText').textContent = hhmm + ' · ' + ddmmyyyy;
      var ageH = (Date.now() - d.getTime()) / 3600000;
      $('btnRefresh').classList.toggle('stale', ageH > 24);
    }

    var selC = $('filterContractor');
    var prevC = selC.value;
    var listC = getUniqueContractors();
    selC.innerHTML = '<option value="">Tất cả nhà thầu</option>' +
      listC.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    selC.value = listC.indexOf(prevC) !== -1 ? prevC : '';

    var selB = $('filterBuilding');
    var prevB = selB.value;
    var listB = getUniqueBuildings();
    selB.innerHTML = '<option value="">Tất cả khu vực</option>' +
      listB.map(function (b) { return '<option value="' + esc(b) + '">' + esc(b) + '</option>'; }).join('');
    selB.value = listB.indexOf(prevB) !== -1 ? prevB : '';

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

  function renderKPIs(dates, scopeReports, overlaps) {
    var byDate = groupDailyTotals(scopeReports);
    var repDates = Object.keys(byDate).sort();
    var vals = repDates.map(function (d) { return byDate[d]; });
    var avg = vals.length ? (Math.round((vals.reduce(function (a, b) { return a + b; }, 0) / vals.length) * 10) / 10) : '—';
    var peak = 0, peakDate = '';
    repDates.forEach(function (d) { if (byDate[d] >= peak) { peak = byDate[d]; peakDate = d; } });

    var activeBuildings = {};
    scopeReports.forEach(function (r) {
      (r.workItems || []).forEach(function (w) {
        (w.areas || []).forEach(function (a) { activeBuildings[a.building] = true; });
      });
    });
    var activeBCount = Object.keys(activeBuildings).length;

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
      '<button class="kpi-card" id="kpiPeak">' +
        '<div class="kpi-label">' + esc(k3Label) + '</div>' +
        '<div class="kpi-row"><span class="kpi-val">' + esc(k3Val) + '</span><span class="kpi-sub">' + esc(k3Sub) + '</span></div>' +
      '</button>' +
      '<button class="kpi-card" id="kpiZones">' +
        '<div class="kpi-label">Khu vực thi công &amp; trùng tầng</div>' +
        '<div class="kpi-row"><span class="kpi-val ' + (overlaps.length ? 'warn' : '') + '">' + activeBCount + ' khu · ' + overlaps.length + ' trùng</span><span class="kpi-sub">bấm xem bản đồ vị trí</span></div>' +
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
    $('kpiZones').addEventListener('click', function () { switchTab('locations'); });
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
    var byDateC = {}, reportedDates = [];
    scopeReports.forEach(function (r) {
      if (!byDateC[r.date]) { byDateC[r.date] = {}; reportedDates.push(r.date); }
      byDateC[r.date][r.contractor] = Number((r.manpower && r.manpower.total) || 0);
    });
    reportedDates.sort();
    if (!reportedDates.length) { box.innerHTML = ''; return; }

    var shownDates = reportedDates.slice(-7);
    var head = '<tr><th>Nhà thầu</th>' + shownDates.map(function (d) { return '<th class="num">' + fmtDM(d) + '</th>'; }).join('') + '<th class="num">TB</th></tr>';
    var body = contractors.map(function (c, idx) {
      var vals = [];
      var tds = shownDates.map(function (d) {
        var v = byDateC[d][c];
        if (v !== undefined) vals.push(v);
        return '<td class="num">' + (v !== undefined ? v : '—') + '</td>';
      }).join('');
      var avg = vals.length ? (Math.round((vals.reduce(function (a, b) { return a + b; }, 0) / vals.length) * 10) / 10) : '—';
      return '<tr><td><span class="c-dot-inline" style="background:' + contractorColor(c, idx) + '"></span><strong>' + esc(c) + '</strong></td>' + tds + '<td class="num"><strong>' + avg + '</strong></td></tr>';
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
    document.querySelectorAll('#chartStyleSeg .mini-seg-btn').forEach(function (b) {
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
      var svgD = '<title>Quân số theo nhà thầu</title>' +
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
      var svgM = '<title>Quân số TB theo tuần</title>';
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
            svgM += '<rect x="' + (cx - bwM / 2) + '" y="' + accY + '" width="' + bwM + '" height="' + ch + '" fill="' + contractorColor(c, ci) + '" stroke="#ffffff" stroke-width="1"/>';
            if (ch >= 14) svgM += '<text x="' + cx + '" y="' + (accY + ch / 2 + 3.5) + '" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="700">' + Math.round(cv) + '</text>';
          });
          svgM += '<text x="' + cx + '" y="' + (accY - 6) + '" text-anchor="middle" fill="#111827" font-size="11" font-weight="800">' + wk.avg + '</text>';
        }
        svgM += '<text x="' + cx + '" y="' + (hM - 8) + '" text-anchor="middle" fill="#6b7280" font-size="10.5">' + wk.label + '</text>';
      });
      box.innerHTML = '<svg viewBox="0 0 ' + wM + ' ' + hM + '" width="100%" height="192" role="img">' + svgM + '</svg>';
      return;
    }

    var isGrouped = state.chartStyle === 'grouped';
    var maxVal = 0;
    dates.forEach(function (d) {
      if (isGrouped) {
        contractors.forEach(function (c) { var v = (byDateC[d] && byDateC[d][c]) || 0; if (v > maxVal) maxVal = v; });
      } else if (byDate[d] !== undefined && byDate[d] > maxVal) {
        maxVal = byDate[d];
      }
    });
    var step = isGrouped ? 10 : 20;
    var yMax = Math.max(step, Math.ceil((maxVal + 4) / step) * step);
    var w = 490, h = 196, padL = 32, padR = 10, padT = 26, padB = 28;
    var iw = w - padL - padR, ih = h - padT - padB;
    var svg = '<title>Quân số theo ngày chia màu theo nhà thầu</title>';

    for (var g = 0; g <= 2; g++) {
      var gv = Math.round((yMax * g) / 2);
      var gy = padT + ih - (gv / yMax) * ih;
      svg += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="#edf1f7"/>';
      svg += '<text x="' + (padL - 7) + '" y="' + (gy + 3) + '" text-anchor="end" fill="#9ca3af" font-size="10">' + gv + '</text>';
    }

    var slot = iw / dates.length, barW = Math.min(44, slot * 0.62);
    dates.forEach(function (d, idxD) {
      var cx = padL + (idxD + 0.5) * slot;
      if (byDate[d] === undefined) {
        svg += '<rect x="' + (cx - barW / 2) + '" y="' + (padT + 4) + '" width="' + barW + '" height="' + (ih - 4) + '" rx="7" fill="none" stroke="#e2e8f0" stroke-dasharray="4 4"/>';
      } else if (isGrouped) {
        var activeCs = contractors.filter(function (c) { return (byDateC[d] && byDateC[d][c]) > 0; });
        var nC = Math.max(1, activeCs.length), subGap = 2, grpW = Math.min(slot * 0.82, 54), subW = (grpW - subGap * (nC - 1)) / nC, startX = cx - grpW / 2;
        var inner = '';
        activeCs.forEach(function (c, ci) {
          var v = byDateC[d][c], bh = Math.max(6, (v / yMax) * ih), bx = startX + ci * (subW + subGap), by = padT + ih - bh;
          inner += '<rect x="' + bx + '" y="' + by + '" width="' + subW + '" height="' + bh + '" rx="3" fill="' + contractorColor(c, contractors.indexOf(c)) + '"/>';
          inner += '<text x="' + (bx + subW / 2) + '" y="' + (by - 4) + '" text-anchor="middle" fill="#111827" font-size="9.5" font-weight="800">' + v + '</text>';
        });
        svg += '<g class="chart-bar-btn" data-bar-date="' + d + '" tabindex="0" role="button">' + inner + '</g>';
      } else {
        var accY = padT + ih, total = byDate[d], segs = '';
        var activeOrder = contractors.filter(function (c) { return (byDateC[d] && byDateC[d][c]) > 0; });
        activeOrder.forEach(function (c, si) {
          var v = byDateC[d][c], ch = Math.max(4, (v / yMax) * ih);
          accY -= ch;
          var col = contractorColor(c, contractors.indexOf(c));
          segs += '<rect x="' + (cx - barW / 2) + '" y="' + accY + '" width="' + barW + '" height="' + ch + '" rx="' + (si === activeOrder.length - 1 ? 5 : 1) + '" fill="' + col + '" stroke="#ffffff" stroke-width="1"/>';
          if (ch >= 15) segs += '<text x="' + cx + '" y="' + (accY + ch / 2 + 3.5) + '" text-anchor="middle" fill="#ffffff" font-size="10" font-weight="800">' + v + '</text>';
        });
        if (state.selectedDay === d) {
          segs += '<rect x="' + (cx - barW / 2 - 2) + '" y="' + (accY - 2) + '" width="' + (barW + 4) + '" height="' + (padT + ih - accY + 4) + '" rx="7" fill="none" stroke="#111827" stroke-width="1.6"/>';
        }
        segs += '<text x="' + cx + '" y="' + (accY - 7) + '" text-anchor="middle" fill="#111827" font-size="11.5" font-weight="800">' + total + '</text>';
        svg += '<g class="chart-bar-btn" data-bar-date="' + d + '" tabindex="0" role="button">' + segs + '</g>';
      }
      svg += '<text x="' + cx + '" y="' + (h - 8) + '" text-anchor="middle" fill="' + (state.selectedDay === d ? '#1472f4' : '#6b7280') + '" font-size="10.5" font-weight="' + (state.selectedDay === d ? '800' : '500') + '">' + fmtDM(d) + '</text>';
    });

    box.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="196" role="img">' + svg + '</svg>';
    box.querySelectorAll('[data-bar-date]').forEach(function (g) {
      var toggle = function () { state.selectedDay = state.selectedDay === g.getAttribute('data-bar-date') ? '' : g.getAttribute('data-bar-date'); renderAll(); };
      g.addEventListener('click', toggle);
      g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    });
  }

  function renderCategoryOrLocationSummary(scopeReports, overlaps) {
    var box = $('categorySummary');
    var clearCatBtn = $('btnClearCatFilter');
    document.querySelectorAll('#summaryModeSeg .mini-seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-smode') === state.summaryMode);
    });

    if (state.summaryMode === 'location') {
      $('rightCardTitle').textContent = 'Tóm tắt công việc theo vị trí';
      $('rightCardSub').textContent = 'Bấm khu vực để lọc bảng công việc bên dưới';
      clearCatBtn.style.display = 'none';

      var bCounts = {}, bContractors = {};
      var buildings = getUniqueBuildings();
      var contractors = getUniqueContractors();
      scopeReports.forEach(function (r) {
        (r.workItems || []).forEach(function (w) {
          var seen = {};
          (w.areas || []).forEach(function (a) {
            if (seen[a.building]) return;
            seen[a.building] = true;
            bCounts[a.building] = (bCounts[a.building] || 0) + 1;
            if (!bContractors[a.building]) bContractors[a.building] = {};
            bContractors[a.building][r.contractor] = true;
          });
        });
      });

      var activeB = $('filterBuilding').value;
      var rowsB = buildings.filter(function (b) { return bCounts[b] > 0; });
      box.innerHTML = rowsB.length
        ? '<div class="cat-list">' + rowsB.map(function (b) {
            var dots = Object.keys(bContractors[b] || {}).sort().map(function (c) {
              return '<span class="c-dot-inline" style="background:' + contractorColor(c, contractors.indexOf(c)) + ';margin-right:3px" title="' + esc(c) + '"></span>';
            }).join('');
            return '<button class="cat-row' + (activeB === b ? ' active' : '') + '" data-bfilter="' + esc(b) + '">' +
              '<span>' + esc(b) + ' <span style="margin-left:6px">' + dots + '</span></span>' +
              '<span class="cat-right"><span>' + bCounts[b] + ' lượt</span><span class="cat-chevron">&rsaquo;</span></span>' +
            '</button>';
          }).join('') + '</div>'
        : '<div class="empty-state">Chưa có dữ liệu vị trí.</div>';

      box.querySelectorAll('[data-bfilter]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var b = btn.getAttribute('data-bfilter');
          $('filterBuilding').value = $('filterBuilding').value === b ? '' : b;
          state.selectedRowId = '';
          renderAll();
        });
      });
    } else {
      $('rightCardTitle').textContent = 'Tóm tắt công việc theo hạng mục';
      $('rightCardSub').textContent = 'Bấm một nhóm để mở danh sách process, vị trí, nhà thầu';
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

      box.innerHTML = rows.length
        ? '<div class="cat-list">' + rows.map(function (c) {
            return '<button class="cat-row' + (state.selectedCategory === c ? ' active' : '') + '" data-cat="' + esc(c) + '">' +
              '<span>' + esc(c) + '</span>' +
              '<span class="cat-right"><span>' + counts[c] + ' lượt</span><span class="cat-chevron">&rsaquo;</span></span>' +
            '</button>';
          }).join('') + '</div>' +
          '<div class="cat-footnote">' + allItems.length + ' lượt trong báo cáo · ' + uniqueTasks.length + ' công việc duy nhất</div>'
        : '<div class="empty-state">Chưa có đầu việc.</div>';

      box.querySelectorAll('[data-cat]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var c = btn.getAttribute('data-cat');
          state.selectedCategory = state.selectedCategory === c ? '' : c;
          renderAll();
        });
      });
    }

    // Compact overlap notice
    var ovBox = $('overlapMiniAlert');
    if (overlaps.length) {
      var latestOv = overlaps[0];
      ovBox.innerHTML = '<div class="overlap-alert">' +
        '<strong>Trùng khu vực thi công (' + overlaps.length + ' lượt cùng tầng/ngày)</strong>' +
        'Gần nhất ' + fmtDM(latestOv.date) + ': <b>' + esc(latestOv.building) + ' · ' + esc(latestOv.floor) + '</b> (' + esc(latestOv.contractorList.join(' + ')) + '). ' +
        '<button class="link-btn" id="btnGoLocations" style="font-size:12px">Xem chi tiết vị trí &rarr;</button>' +
      '</div>';
      $('btnGoLocations').addEventListener('click', function () { switchTab('locations'); });
    } else {
      ovBox.innerHTML = '';
    }
  }

  function renderMasterDetail(scopeReports, overlaps) {
    var rows = flattenWorkRows(scopeReports, true, overlaps);
    var chips = [];
    if (state.selectedDay) chips.push('<button class="chip-clear" data-clear="day">Ngày ' + fmtDM(state.selectedDay) + ' ×</button>');
    if ($('filterBuilding').value) chips.push('<button class="chip-clear" data-clear="bld">' + esc($('filterBuilding').value) + ' ×</button>');
    if (state.selectedFloor) chips.push('<button class="chip-clear" data-clear="fl">Tầng ' + esc(state.selectedFloor) + ' ×</button>');
    if (state.selectedCategory) chips.push('<button class="chip-clear" data-clear="cat">' + esc(state.selectedCategory) + ' ×</button>');
    if (state.onlyOverlap) chips.push('<button class="chip-clear" data-clear="ov">Chỉ xem trùng ×</button>');
    if (state.onlyNoStatus) chips.push('<button class="chip-clear" data-clear="nostatus">Chưa có trạng thái ×</button>');
    $('activeChips').innerHTML = chips.join('');
    $('activeChips').querySelectorAll('[data-clear]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-clear');
        if (k === 'day') state.selectedDay = '';
        if (k === 'bld') { $('filterBuilding').value = ''; state.selectedFloor = ''; }
        if (k === 'fl') state.selectedFloor = '';
        if (k === 'cat') state.selectedCategory = '';
        if (k === 'ov') state.onlyOverlap = false;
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

    var selRow = rows.find(function (r) { return r.rowId === state.selectedRowId; }) || rows[0];
    state.selectedRowId = selRow.rowId;
    var shown = rows.slice(0, 8);
    $('masterCountLabel').textContent = 'Hiển thị ' + shown.length + ' / ' + rows.length + ' lượt công việc';

    var contractors = getUniqueContractors();
    var bodyHtml = shown.map(function (row) {
      var r = row.report, w = row.item;
      var selected = row.rowId === state.selectedRowId;
      var titleParts = splitShortTitle(w.text);
      var col = contractorColor(r.contractor, contractors.indexOf(r.contractor));
      var areaSummary = (w.areas || []).map(function (a) { return a.building + ' · ' + a.floor; }).join(', ');
      return '<tr class="master-row' + (selected ? ' selected' : '') + '" data-row-id="' + esc(row.rowId) + '" tabindex="0">' +
        '<td><span class="badge ' + catBadgeClass(w.category) + '">' + esc(w.category) + '</span></td>' +
        '<td><div class="proc-title">' + esc(titleParts.head) + '</div>' + (titleParts.tail ? '<div class="proc-sub">' + esc(titleParts.tail) + '</div>' : '') + '</td>' +
        '<td class="loc-cell"><strong style="color:var(--text-2)">' + esc(areaSummary) + '</strong><div>' + esc(w.location || '—') + '</div></td>' +
        '<td><span class="c-dot-inline" style="background:' + col + '"></span><strong>' + esc(r.contractor) + '</strong><div class="proc-sub">' + fmtDM(r.date) + '</div></td>' +
        '<td style="text-align:right;white-space:nowrap"><strong>' + (r.manpower && r.manpower.total ? r.manpower.total : 0) + '</strong> <span class="proc-sub" style="display:inline">người</span></td>' +
        '<td><span class="badge badge-' + esc(w.status) + '">' + esc(STATUS_LABEL[w.status] || w.status) + '</span></td>' +
        '</tr>';
    }).join('');

    $('masterTableBox').innerHTML =
      '<table class="master-table-compact"><thead><tr><th>Hạng mục</th><th>Process / Công việc</th><th>Vị trí &amp; trục</th><th>Nhà thầu</th><th style="text-align:right">Quân số</th><th>Trạng thái</th></tr></thead><tbody>' +
      bodyHtml + '</tbody></table>';

    $('masterTableBox').querySelectorAll('[data-row-id]').forEach(function (tr) {
      var pick = function () {
        state.selectedRowId = tr.getAttribute('data-row-id');
        state.showRawInInspector = false;
        renderMasterDetail(scopeReports, overlaps);
      };
      tr.addEventListener('click', pick);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });

    renderInspector(selRow, scopeReports, overlaps);
  }

  function splitShortTitle(text) {
    var s = String(text || '').trim();
    if (s.length <= 42) return { head: s, tail: '' };
    var idx = s.indexOf(' ', 28);
    if (idx === -1 || idx > 52) idx = 36;
    return { head: s.slice(0, idx), tail: s.slice(idx).trim() };
  }

  function renderInspector(row, scopeReports, overlaps) {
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

    var areaTags = (w.areas || []).map(function (a) {
      return '<span class="area-tag"><strong>' + esc(a.building) + ' · ' + esc(a.floor) + '</strong>' + (a.axes ? ' — ' + esc(a.axes) : '') + '</span>';
    }).join('');

    var matchingOverlaps = overlaps.filter(function (ov) {
      return ov.date === r.date && (w.areas || []).some(function (a) { return a.building === ov.building && a.floor === ov.floor; });
    });
    var ovHtml = matchingOverlaps.length
      ? '<div class="overlap-alert" style="margin:10px 0"><strong>Lưu ý phối hợp mặt bằng</strong>Cùng ngày ' + fmtDM(r.date) + ' tại <b>' + esc(matchingOverlaps[0].building) + ' · ' + esc(matchingOverlaps[0].floor) + '</b> có: ' + esc(matchingOverlaps[0].contractorList.join(', ')) + '.</div>'
      : '';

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
      '<div class="insp-block"><div class="insp-k">Khu vực · Tầng · Trục</div><div>' + areaTags + '</div></div>' +
      ovHtml +
      '<div class="insp-block"><div class="insp-k">Process / Công việc theo nguồn</div><div class="insp-val">' + esc(w.text) + '</div></div>' +
      statusNotice +
      '<button class="zalo-source-btn" id="btnToggleInspRaw"><span>' + (state.showRawInInspector ? 'Ẩn tin gốc Zalo' : 'Xem tin gốc Zalo') + '</span><span>&rsaquo;</span></button>' +
      (state.showRawInInspector ? '<div class="raw-box">' + esc(r.raw || '') + '</div>' : '');

    $('btnToggleInspRaw').addEventListener('click', function () {
      state.showRawInInspector = !state.showRawInInspector;
      renderInspector(row, scopeReports, overlaps);
    });
  }

  function renderLocationsTab(dates, scopeReports, overlaps) {
    var contractors = getUniqueContractors();
    var buildings = getUniqueBuildings();
    var ovByKey = {};
    overlaps.forEach(function (o) { ovByKey[o.key] = o; });

    // Top clickable overlap banner with axis-intersection distinction
    if (overlaps.length) {
      $('overlapBanner').innerHTML = '<div class="overlap-alert" style="margin-top:0">' +
        '<strong>Cảnh báo phối hợp mặt bằng (' + overlaps.length + ' lượt cùng tầng/ngày) — bấm từng dòng để mở danh sách công việc</strong>' +
        overlaps.map(function (ov, idx) {
          var detail = ov.entries.map(function (e) { return e.contractor + ' (' + (e.axes || '—') + ')'; }).join(' · ');
          var badge = ov.severe
            ? '<span class="b-overlap-pill severe">Giao trục ' + esc(ov.axisIntersections.join(', ')) + '</span>'
            : '<span class="b-overlap-pill">Cùng tầng (khác vùng trục)</span>';
          return '<button class="ov-click-row" data-ov-idx="' + idx + '">' +
            '<span><b>' + fmtDM(ov.date) + ' — ' + esc(ov.building) + ' · ' + esc(ov.floor) + '</b>: ' + esc(detail) + '</span>' +
            badge +
          '</button>';
        }).join('') +
      '</div>';
      $('overlapBanner').querySelectorAll('[data-ov-idx]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var ov = overlaps[Number(btn.getAttribute('data-ov-idx'))];
          if (ov) drillToLocation(ov.date, ov.building, ov.floor);
        });
      });
    } else {
      $('overlapBanner').innerHTML = '';
    }

    // Building cards
    var bMap = {};
    buildings.forEach(function (b) { bMap[b] = { floors: {}, contractors: {}, count: 0 }; });
    scopeReports.forEach(function (r) {
      (r.workItems || []).forEach(function (w) {
        (w.areas || []).forEach(function (a) {
          if (state.onlyOverlap && !ovByKey[r.date + '|' + a.building + '|' + a.floor]) return;
          if (!bMap[a.building]) bMap[a.building] = { floors: {}, contractors: {}, count: 0 };
          var bm = bMap[a.building];
          bm.count += 1;
          bm.contractors[r.contractor] = true;
          if (!bm.floors[a.floor]) bm.floors[a.floor] = [];
          var dup = bm.floors[a.floor].some(function (x) { return x.date === r.date && x.contractor === r.contractor && x.axes === a.axes; });
          if (!dup) bm.floors[a.floor].push({ date: r.date, contractor: r.contractor, axes: a.axes, category: w.category, text: w.text });
        });
      });
    });

    $('buildingCards').innerHTML = buildings.filter(function (b) { return !state.onlyOverlap || (bMap[b] && bMap[b].count > 0); }).map(function (b) {
      var bm = bMap[b] || { floors: {}, contractors: {}, count: 0 };
      var bOverlaps = overlaps.filter(function (o) { return o.building === b; });
      var hasSevere = bOverlaps.some(function (o) { return o.severe; });
      var floorNames = Object.keys(bm.floors);
      var cPills = Object.keys(bm.contractors).sort().map(function (c) {
        return '<span class="pill"><span class="c-dot-inline" style="background:' + contractorColor(c, contractors.indexOf(c)) + '"></span>' + esc(c) + '</span>';
      }).join('');

      var floorHtml = floorNames.length ? floorNames.map(function (fl) {
        var entries = bm.floors[fl].slice().sort(function (a, b2) { return b2.date.localeCompare(a.date); });
        var flOvs = bOverlaps.filter(function (o) { return o.floor === fl; });
        var flSevere = flOvs.some(function (o) { return o.severe; });
        var pill = flOvs.length
          ? '<span class="b-overlap-pill' + (flSevere ? ' severe' : '') + '">' + (flSevere ? 'Giao trục' : 'Cùng tầng') + '</span>'
          : '<span class="muted-small">' + entries.length + ' lượt</span>';
        return '<div class="floor-row">' +
          '<div class="floor-top"><span class="floor-name">' + esc(fl) + '</span>' + pill + '</div>' +
          entries.slice(0, 4).map(function (e) {
            return '<div class="floor-entry"><span class="c-dot-inline" style="background:' + contractorColor(e.contractor, contractors.indexOf(e.contractor)) + '"></span><b>' + esc(e.contractor) + '</b> (' + fmtDM(e.date) + '): ' + esc(e.axes || e.text.slice(0, 48)) + '</div>';
          }).join('') +
        '</div>';
      }).join('') : '<div class="empty-state" style="padding:14px">Chưa có ghi nhận trong khoảng này.</div>';

      return '<article class="b-card' + (bOverlaps.length ? ' has-overlap' : '') + '">' +
        '<div class="b-head"><h3 class="b-title">' + esc(b) + '</h3>' +
        (bOverlaps.length ? '<span class="b-overlap-pill' + (hasSevere ? ' severe' : '') + '">' + bOverlaps.length + ' lượt trùng</span>' : '<span class="muted-small">' + bm.count + ' lượt</span>') + '</div>' +
        '<div class="role-row">' + (cPills || '<span class="muted-small">—</span>') + '</div>' +
        floorHtml +
        '<button class="link-btn" data-drill-bld="' + esc(b) + '" style="margin-top:auto;text-align:left">Lọc "' + esc(b) + '" trên Tổng quan &rarr;</button>' +
      '</article>';
    }).join('');

    $('buildingCards').querySelectorAll('[data-drill-bld]').forEach(function (btn) {
      btn.addEventListener('click', function () { drillToLocation('', btn.getAttribute('data-drill-bld'), ''); });
    });

    // Location x Date matrix with sticky first column + clickable drill-down cells
    var repDates = [];
    scopeReports.forEach(function (r) { if (repDates.indexOf(r.date) === -1) repDates.push(r.date); });
    repDates.sort();
    var zoneKeys = [], zMap = {}, zMeta = {};
    scopeReports.forEach(function (r) {
      (r.workItems || []).forEach(function (w) {
        (w.areas || []).forEach(function (a) {
          var zk = a.building + ' · ' + a.floor;
          if (!zMap[zk]) { zMap[zk] = {}; zMeta[zk] = { building: a.building, floor: a.floor }; zoneKeys.push(zk); }
          if (!zMap[zk][r.date]) zMap[zk][r.date] = [];
          var label = r.contractor + (a.axes ? ' (' + a.axes + ')' : '');
          if (zMap[zk][r.date].every(function (x) { return x.label !== label; })) {
            zMap[zk][r.date].push({ contractor: r.contractor, label: label });
          }
        });
      });
    });
    zoneKeys.sort();
    if (state.onlyOverlap) {
      zoneKeys = zoneKeys.filter(function (zk) {
        return repDates.some(function (d) { return !!ovByKey[d + '|' + zMeta[zk].building + '|' + zMeta[zk].floor]; });
      });
    }

    $('locationMatrixBox').innerHTML = zoneKeys.length && repDates.length
      ? '<div class="table-wrap"><table class="matrix-table"><thead><tr><th>Khu vực · Tầng</th>' +
        repDates.map(function (d) { return '<th>' + fmtDM(d) + '</th>'; }).join('') +
        '</tr></thead><tbody>' +
        zoneKeys.map(function (zk) {
          var zm = zMeta[zk];
          return '<tr><td><strong>' + esc(zk) + '</strong></td>' + repDates.map(function (d) {
            var arr = zMap[zk][d] || [];
            if (!arr.length) return '<td class="muted-small">—</td>';
            var ov = ovByKey[d + '|' + zm.building + '|' + zm.floor];
            var cellCls = ov ? (ov.severe ? 'has-severe' : 'has-ov') : '';
            var ovBadge = ov
              ? '<div style="margin-bottom:4px"><span class="b-overlap-pill' + (ov.severe ? ' severe' : '') + '">' + (ov.severe ? 'Giao trục ' + esc(ov.axisIntersections.join(', ')) : 'Cùng tầng') + '</span></div>'
              : '';
            return '<td><button class="matrix-cell-btn ' + cellCls + '" data-mcell="' + esc(d + '|' + zm.building + '|' + zm.floor) + '" title="Bấm để mở báo cáo chi tiết đúng ngày & tầng này">' +
              ovBadge + arr.map(function (x) {
                return '<div style="margin-bottom:2px;font-size:11.5px"><span class="c-dot-inline" style="background:' + contractorColor(x.contractor, contractors.indexOf(x.contractor)) + '"></span>' + esc(x.label) + '</div>';
              }).join('') + '</button></td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty-state">Chưa có dữ liệu vị trí khớp bộ lọc hiện tại.</div>';

    $('locationMatrixBox').querySelectorAll('[data-mcell]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = btn.getAttribute('data-mcell').split('|');
        drillToLocation(p[0], p[1], p[2]);
      });
    });
  }

  function renderFullDetails(scopeReports) {
    var box = $('fullDetailsContainer');
    var q = $('filterSearch').value.trim().toLowerCase();
    var building = $('filterBuilding').value;
    var contractors = getUniqueContractors();
    var items = scopeReports.filter(function (r) {
      if (!q) return true;
      var hay = [r.contractor, r.date, (r.zones || []).join(' '), (r.workItems || []).map(function (w) { return w.text + ' ' + w.category + ' ' + w.location; }).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    if (!items.length) { box.innerHTML = '<div class="empty-state">Không có báo cáo trong khoảng thời gian này.</div>'; return; }

    box.innerHTML = '<div class="contractor-grid">' + items.map(function (r) {
      var mp = r.manpower || {};
      var col = contractorColor(r.contractor, contractors.indexOf(r.contractor));
      var pills = [
        mp.manager ? '<span class="pill">Manager<strong>' + mp.manager + '</strong></span>' : '',
        mp.worker ? '<span class="pill">Worker<strong>' + mp.worker + '</strong></span>' : '',
        mp.safety ? '<span class="pill">Safety<strong>' + mp.safety + '</strong></span>' : '',
        mp.signal ? '<span class="pill">Signal<strong>' + mp.signal + '</strong></span>' : '',
        mp.korean ? '<span class="pill pill-kr">KR<strong>' + mp.korean + '</strong></span>' : ''
      ].filter(Boolean).join('');

      var wi = (r.workItems || []).filter(function (w) { return itemMatchesBuilding(w, building); }).map(function (w) {
        var areasHtml = (w.areas || []).map(function (a) {
          return '<span class="area-tag"><strong>' + esc(a.building) + ' · ' + esc(a.floor) + '</strong>' + (a.axes ? ' ' + esc(a.axes) : '') + '</span>';
        }).join('');
        return '<div style="padding:8px 10px;border:1px solid var(--border);border-radius:9px;background:#fafcff">' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:5px"><span class="badge ' + catBadgeClass(w.category) + '">' + esc(w.category) + '</span><span class="badge badge-' + esc(w.status) + '">' + esc(STATUS_LABEL[w.status] || w.status) + '</span></div>' +
          '<div style="font-size:12.5px;margin-bottom:5px">' + esc(w.text) + '</div>' +
          '<div>' + areasHtml + '</div>' +
        '</div>';
      }).join('');

      return '<article class="r-card">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">' +
          '<div><span class="c-dot-inline" style="background:' + col + '"></span><strong style="font-size:15.5px">' + esc(r.contractor) + '</strong><div class="muted-small">' + fmtVN(r.date) + (r.reportedAt ? ' · ' + esc(r.reportedAt) : '') + '</div></div>' +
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
    var ovBtn = $('btnOnlyOverlap');
    if (ovBtn) {
      ovBtn.classList.toggle('active', state.onlyOverlap);
      ovBtn.setAttribute('aria-pressed', state.onlyOverlap ? 'true' : 'false');
    }
    var dates = getPeriodDates();
    var scopeReports = getScopeReports(dates);
    var overlaps = detectOverlaps(scopeReports);
    renderCmStrip(scopeReports, overlaps);
    renderKPIs(dates, scopeReports, overlaps);
    renderChart(dates, scopeReports);
    renderCategoryOrLocationSummary(scopeReports, overlaps);
    renderMasterDetail(scopeReports, overlaps);
    renderLocationsTab(dates, scopeReports, overlaps);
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
    var hdr = ['Ngay', 'NhaThau', 'GioBao', 'Total', 'KR', 'Manager', 'Safety', 'Worker', 'Signal', 'HangMuc', 'KhuVuc', 'Tang', 'Truc', 'TrangThai', 'CongViec'];
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [hdr.join(',')];
    items.forEach(function (r) {
      var mp = r.manpower || {};
      (r.workItems || [{}]).forEach(function (w) {
        var areas = w.areas && w.areas.length ? w.areas : [{ building: '', floor: '', axes: w.location || '' }];
        areas.forEach(function (a) {
          lines.push([r.date, r.contractor, r.reportedAt || '', mp.total || 0, mp.korean || 0, mp.manager || 0, mp.safety || 0, mp.worker || 0, mp.signal || 0, w.category || '', a.building || '', a.floor || '', a.axes || '', STATUS_LABEL[w.status] || '', w.text || ''].map(q).join(','));
        });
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
      (r.workItems || []).forEach(function (w) {
        var loc = (w.areas || []).map(function (a) { return a.building + ' ' + a.floor; }).join(', ');
        lines.push('   - [' + w.category + ' | ' + loc + '] ' + w.text);
      });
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
      b.addEventListener('click', function () { state.mode = b.getAttribute('data-mode'); state.selectedDay = ''; renderAll(); });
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
    $('filterBuilding').addEventListener('change', function () { state.selectedFloor = ''; state.selectedRowId = ''; renderAll(); });
    $('filterSearch').addEventListener('input', function () { renderAll(); });
    $('btnOnlyOverlap').addEventListener('click', function () { state.onlyOverlap = !state.onlyOverlap; state.selectedRowId = ''; renderAll(); });

    document.querySelectorAll('#chartStyleSeg .mini-seg-btn').forEach(function (b) {
      b.addEventListener('click', function () { state.chartStyle = b.getAttribute('data-cstyle'); renderAll(); });
    });

    document.querySelectorAll('#summaryModeSeg .mini-seg-btn').forEach(function (b) {
      b.addEventListener('click', function () { state.summaryMode = b.getAttribute('data-smode'); renderAll(); });
    });

    $('btnClearDayFilter').addEventListener('click', function () { state.selectedDay = ''; renderAll(); });
    $('btnClearCatFilter').addEventListener('click', function () { state.selectedCategory = ''; renderAll(); });

    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnCopySummary').addEventListener('click', copySummary);
  }

  bindEvents();
  loadFreshData(false);
})();
