(function () {
  'use strict';

  var CATEGORIES = ['Ống & box', 'Tiếp địa', 'Lỗ mở phòng điện', 'Khác'];
  var STATUS_META = {
    'cho_ho_tro': { label: 'Chờ hỗ trợ', priority: 0, fill: 'red' },
    'ai_chua_xac_dinh': { label: 'AI chưa xác định', priority: 1, fill: 'amber' },
    'chua_cap_nhat': { label: 'AI chưa xác định', priority: 1, fill: 'amber' },
    'dang_lam': { label: 'Đang làm', priority: 2, fill: '' },
    'chua_bat_dau': { label: 'Chưa bắt đầu', priority: 3, fill: 'muted' },
    'hoan_thanh': { label: 'Hoàn thành', priority: 4, fill: 'green' }
  };

  var CONTRACTOR_COLORS = {
    'Shinbo': '#2585f6',
    'DOOWON': '#10b981',
    'Daemyoung': '#f59e0b'
  };
  var FALLBACK_COLORS = ['#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];

  var state = {
    project: 'LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)',
    expectedContractors: ['Shinbo', 'DOOWON', 'Daemyoung'],
    updatedAt: '',
    updatedBy: 'AI Auto-Sync',
    reports: [],
    syncLog: [],
    mode: 'week', // day | week | month
    anchorDate: '2026-12-30',
    monthAnchor: '2026-12',
    viewMode: 'cards',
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
  function statusKey(s) { return s === 'chua_cap_nhat' || !s ? 'ai_chua_xac_dinh' : s; }
  function statusLabel(s) { var m = STATUS_META[statusKey(s)]; return m ? m.label : s; }
  function contractorColor(name, idx) { return CONTRACTOR_COLORS[name] || FALLBACK_COLORS[idx % FALLBACK_COLORS.length]; }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }

  function normalizeData(payload) {
    state.project = payload.project || state.project;
    state.expectedContractors = Array.isArray(payload.expectedContractors) && payload.expectedContractors.length
      ? payload.expectedContractors
      : ['Shinbo', 'DOOWON', 'Daemyoung'];
    state.updatedAt = payload.updatedAt || '';
    state.updatedBy = payload.updatedBy || 'AI Auto-Sync';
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
          taskKey: w.taskKey || (r.contractor + '__' + (w.text || '').slice(0, 28)),
          taskTitle: w.taskTitle || w.text || '',
          text: w.text || '',
          category: w.category || 'Khác',
          location: w.location || '',
          status: statusKey(w.status),
          quantity: w.quantity || '',
          unit: w.unit || '',
          owner: w.owner || r.contractor,
          blocker: w.blocker || '',
          dueDate: w.dueDate || ''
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
      var json = await res.json();
      normalizeData(json);
      renderAll();
      if (showFeedback) toast('Đã tải dữ liệu mới nhất');
    } catch (e) {
      $('freshnessText').textContent = 'Không đọc được data/reports.json (' + e.message + ')';
      $('freshnessPill').classList.add('stale');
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

  function getPeriodReports(dates, applyDetailFilters) {
    var dSet = {};
    dates.forEach(function (d) { dSet[d] = true; });
    var contractor = $('filterContractor').value;
    var q = applyDetailFilters ? $('filterSearch').value.trim().toLowerCase() : '';
    var stFilter = applyDetailFilters ? $('filterStatus').value : '';

    return state.reports.filter(function (r) {
      if (!dSet[r.date]) return false;
      if (contractor && r.contractor !== contractor) return false;
      if (stFilter && !(r.workItems || []).some(function (w) { return w.status === stFilter; })) return false;
      if (q) {
        var hay = [r.contractor, r.date, (r.zones || []).join(' '), (r.workItems || []).map(function (w) { return w.taskTitle + ' ' + w.text + ' ' + w.category + ' ' + w.location + ' ' + w.blocker; }).join(' ')].join(' ').toLowerCase();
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

  function groupLinkedTasks(reports) {
    var map = {};
    reports.forEach(function (r) {
      (r.workItems || []).forEach(function (w) {
        var k = w.taskKey;
        if (!map[k]) {
          map[k] = {
            taskKey: k,
            title: w.taskTitle || w.text,
            category: w.category,
            contractor: r.contractor,
            status: w.status,
            blocker: w.blocker || '',
            dates: [],
            locations: [],
            latestText: w.text,
            latestDate: r.date,
            mentions: 0
          };
        }
        var g = map[k];
        g.mentions += 1;
        if (g.dates.indexOf(r.date) === -1) g.dates.push(r.date);
        if (w.location && g.locations.indexOf(w.location) === -1) g.locations.push(w.location);
        if (r.date >= g.latestDate) {
          g.latestDate = r.date;
          g.latestText = w.text;
          g.status = w.status;
          if (w.blocker) g.blocker = w.blocker;
        }
      });
    });

    return Object.keys(map).map(function (k) {
      map[k].dates.sort();
      return map[k];
    }).sort(function (a, b) {
      var pa = (STATUS_META[a.status] || { priority: 9 }).priority;
      var pb = (STATUS_META[b.status] || { priority: 9 }).priority;
      if (pa !== pb) return pa - pb;
      if (b.dates.length !== a.dates.length) return b.dates.length - a.dates.length;
      return a.contractor.localeCompare(b.contractor);
    });
  }

  function renderHeader() {
    var allDates = state.reports.map(function (r) { return r.date; }).sort();
    var latestDate = allDates.length ? allDates[allDates.length - 1] : '';
    var latestCount = state.reports.filter(function (r) { return r.date === latestDate; }).length;
    var ts = state.updatedAt ? new Date(state.updatedAt).toLocaleString('vi-VN') : '—';

    $('projectName').textContent = state.project.split('(')[0].trim();
    $('sidebarSync').textContent = ts;

    var stale = false;
    if (state.updatedAt) {
      var ageHours = (Date.now() - new Date(state.updatedAt).getTime()) / 3600000;
      stale = ageHours > 24;
    }
    $('freshnessPill').classList.toggle('stale', stale);
    $('freshnessText').textContent = 'AI cập nhật: ' + ts + (latestDate ? ' · Dữ liệu mới nhất ' + fmtDM(latestDate) + ' (' + latestCount + '/' + state.expectedContractors.length + ' nhà thầu)' : '');

    var sel = $('filterContractor');
    var prev = sel.value;
    var list = getUniqueContractors();
    sel.innerHTML = '<option value="">Tất cả nhà thầu (' + list.length + ')</option>' +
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

  function renderAlerts(dates, reports, linked) {
    var alerts = [];
    var blocked = linked.filter(function (t) { return t.status === 'cho_ho_tro'; });
    if (blocked.length) {
      alerts.push({
        cls: 'danger',
        title: 'Có ' + blocked.length + ' công việc đang Chờ hỗ trợ',
        body: blocked.map(function (t) { return t.contractor + ' — ' + t.title + (t.blocker ? ' (' + t.blocker + ')' : ''); }).join(' · ')
      });
    }

    // Missing contractor check on reported days (only when viewing all contractors)
    if (!$('filterContractor').value) {
      var byDateContractors = {};
      reports.forEach(function (r) {
        if (!byDateContractors[r.date]) byDateContractors[r.date] = {};
        byDateContractors[r.date][r.contractor] = true;
      });
      var missingNotes = [];
      Object.keys(byDateContractors).sort().forEach(function (d) {
        var miss = state.expectedContractors.filter(function (c) { return !byDateContractors[d][c]; });
        if (miss.length) missingNotes.push(fmtDM(d) + ' thiếu ' + miss.join(', '));
      });
      if (missingNotes.length) {
        alerts.push({ cls: 'danger', title: 'Thiếu báo cáo nhà thầu', body: missingNotes.join(' · ') });
      }
    }

    // Unknown progress status alert
    var unknownTasks = linked.filter(function (t) { return t.status === 'ai_chua_xac_dinh'; });
    if (unknownTasks.length) {
      alerts.push({
        cls: '',
        title: unknownTasks.length + '/' + linked.length + ' công việc duy nhất chưa có trạng thái tiến độ',
        body: 'Tin nhắn Zalo hiện chỉ nêu đầu việc thực hiện trong ngày, chưa nêu % hay hoàn thành — AI giữ nhãn "AI chưa xác định" để tránh tự suy đoán.'
      });
    }

    // Manpower mismatch check
    var mismatches = [];
    reports.forEach(function (r) {
      var mp = r.manpower || {};
      var sum = Number(mp.korean || 0) + Number(mp.manager || 0) + Number(mp.safety || 0) + Number(mp.worker || 0) + Number(mp.signal || 0) + Number(mp.other || 0);
      if (sum !== Number(mp.total || 0)) {
        mismatches.push(r.contractor + ' ' + fmtDM(r.date) + ' (Total ' + mp.total + ' ≠ cộng nhóm ' + sum + ')');
      }
    });
    if (mismatches.length) {
      alerts.push({ cls: '', title: 'Cần lưu ý lệch tổng quân số', body: mismatches.join(' · ') });
    }

    $('alertsStrip').innerHTML = alerts.map(function (a) {
      return '<div class="alert-card ' + a.cls + '"><div><strong>' + esc(a.title) + ':</strong> ' + esc(a.body) + '</div></div>';
    }).join('');
  }

  function renderKPIs(dates, reports, linked) {
    var byDate = groupDailyTotals(reports);
    var repDates = Object.keys(byDate).sort();
    var vals = repDates.map(function (d) { return byDate[d].total; });
    var avg = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : 0;
    var peak = vals.length ? Math.max.apply(null, vals) : 0;
    var mentions = reports.reduce(function (s, r) { return s + (r.workItems || []).length; }, 0);

    var cards;
    if (state.mode === 'day') {
      var dayTotal = vals.length ? vals[0] : '—';
      var prevDate = addDays(state.anchorDate, -1);
      var prevTotal = state.reports.filter(function (r) {
        var c = $('filterContractor').value;
        return r.date === prevDate && (!c || r.contractor === c);
      }).reduce(function (s, r) { return s + Number(r.manpower.total || 0); }, 0);
      var deltaTxt = vals.length && prevTotal ? ((vals[0] - prevTotal >= 0 ? '+' : '') + (vals[0] - prevTotal) + ' so với ' + fmtDM(prevDate)) : 'Ngày ' + fmtVN(state.anchorDate);

      cards = [
        { label: 'Tổng nhân lực ngày', value: dayTotal, unit: vals.length ? 'người' : 'chưa có BC', note: deltaTxt },
        { label: 'Độ phủ nhà thầu', value: reports.length + '/' + ($('filterContractor').value ? 1 : state.expectedContractors.length), unit: 'nhà thầu', note: 'Báo cáo nhận từ Zalo' },
        { label: 'Công việc duy nhất', value: linked.length, unit: 'hạng mục', note: mentions + ' lượt đầu việc trong ngày' },
        { label: 'Chờ hỗ trợ / Chưa rõ', value: linked.filter(function (x) { return x.status === 'cho_ho_tro'; }).length + ' / ' + linked.filter(function (x) { return x.status === 'ai_chua_xac_dinh'; }).length, unit: 'việc', note: 'Chờ hỗ trợ · AI chưa xác định' }
      ];
    } else {
      var pName = state.mode === 'week' ? 'tuần' : 'tháng';
      cards = [
        { label: 'Nhân lực TB/ngày có báo cáo', value: vals.length ? (Math.round(avg * 10) / 10) : '—', unit: 'người', note: 'Không cộng dồn ngày tránh trùng người' },
        { label: 'Đỉnh nhân lực trong ' + pName, value: vals.length ? peak : '—', unit: 'người', note: vals.length ? 'Cao nhất các ngày có báo cáo' : 'Chưa có dữ liệu' },
        { label: 'Độ phủ báo cáo', value: repDates.length, unit: '/ ' + dates.length + ' ngày', note: 'Phân biệt với ngày quân số = 0' },
        { label: 'Công việc duy nhất', value: linked.length, unit: 'hạng mục', note: mentions + ' lượt đầu việc trong báo cáo ' + pName }
      ];
    }

    $('kpiGrid').innerHTML = cards.map(function (c) {
      return '<div class="kpi-card">' +
        '<div class="kpi-label">' + esc(c.label) + '</div>' +
        '<div class="kpi-value-row"><span class="kpi-value">' + esc(c.value) + '</span><span class="kpi-unit">' + esc(c.unit) + '</span></div>' +
        '<div class="kpi-note">' + esc(c.note) + '</div></div>';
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
      var desc = rows.map(function (r) { return r.contractor + ': ' + r.manpower.total + ' người'; }).join(', ');
      var hD = Math.max(185, rows.length * 46 + 26);
      var svgD = '<title>Quân số theo nhà thầu ngày ' + fmtVN(state.anchorDate) + '</title><desc>' + esc(desc) + '</desc>' +
        rows.map(function (r, i) {
          var y = 14 + i * 46;
          var bw = Math.max(6, Math.round((r.manpower.total / maxD) * 330));
          return '<text x="114" y="' + (y + 20) + '" text-anchor="end" fill="#334155" font-size="13" font-weight="700">' + esc(r.contractor) + '</text>' +
            '<rect x="126" y="' + (y + 5) + '" width="330" height="22" rx="6" fill="#f1f5f9"/>' +
            '<rect x="126" y="' + (y + 5) + '" width="' + bw + '" height="22" rx="6" fill="' + contractorColor(r.contractor, i) + '"/>' +
            '<text x="' + (126 + bw + 8) + '" y="' + (y + 21) + '" fill="#0f172a" font-size="13" font-weight="800">' + r.manpower.total + '</text>';
        }).join('');
      box.innerHTML = '<svg viewBox="0 0 540 ' + hD + '" width="100%" height="' + hD + '" role="img">' + svgD + '</svg>';
      foot.textContent = desc;
      return;
    }

    if (state.mode === 'month') {
      box.innerHTML = renderWeeksSvg(state.monthAnchor);
      foot.textContent = 'Trung bình & đỉnh chỉ tính trên những ngày có báo cáo trong từng tuần.';
      return;
    }

    var dayNames = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    var presentVals = dates.filter(function (d) { return byDate[d]; }).map(function (d) { return byDate[d].total; });
    var maxVal = presentVals.length ? Math.max.apply(null, presentVals) : 85;
    var yMax = Math.max(20, Math.ceil((maxVal + 5) / 10) * 10);
    var yMin = presentVals.length && Math.min.apply(null, presentVals) > 50 ? Math.floor((Math.min.apply(null, presentVals) - 8) / 10) * 10 : 0;
    if (yMax <= yMin) yMin = 0;

    var w = 540, h = 230, padL = 38, padR = 16, padT = 26, padB = 34;
    var iw = w - padL - padR, ih = h - padT - padB;
    var descW = dates.map(function (d, i) { return dayNames[i] + ' ' + fmtDM(d) + ': ' + (byDate[d] ? byDate[d].total + ' người' : 'chưa có báo cáo'); }).join('; ');
    var svg = '<title>Biểu đồ nhân lực theo tuần</title><desc>' + esc(descW) + '</desc>';

    for (var g = 0; g <= 3; g++) {
      var gv = Math.round(yMin + ((yMax - yMin) * g) / 3);
      var gy = padT + ih - ((gv - yMin) / (yMax - yMin)) * ih;
      svg += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="#e8eef5"/>';
      svg += '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" fill="#94a3b8" font-size="10.5">' + gv + '</text>';
    }

    var slot = iw / 7, barW = Math.min(44, slot * 0.62);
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
          var isLatest = d === state.anchorDate;
          svg += '<rect x="' + (cx - barW / 2) + '" y="' + topY + '" width="' + barW + '" height="' + bh + '" rx="7" fill="' + (isLatest ? '#2585f6' : '#93c5fd') + '"/>';
        }
        svg += '<text x="' + cx + '" y="' + (topY - 7) + '" text-anchor="middle" fill="#0f172a" font-size="11.5" font-weight="800">' + total + '</text>';
      }
      svg += '<text x="' + cx + '" y="' + (h - 10) + '" text-anchor="middle" fill="#64748b" font-size="10.5">' + label + '</text>';
    });

    box.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="230" role="img">' + svg + '</svg>';
    var bits = dates.filter(function (d) { return byDate[d]; }).map(function (d) { return fmtDM(d) + ' = ' + byDate[d].total; });
    foot.textContent = bits.length
      ? 'Ngày có dữ liệu: ' + bits.join(' · ') + (seriesMode === 'stacked' ? ' · Tách màu: ' + contractors.join(', ') : ' · Ô nét đứt = chưa có báo cáo')
      : 'Chưa có báo cáo trong tuần này.';
  }

  function renderWeeksSvg(monthAnchor) {
    var y = Number(monthAnchor.slice(0, 4));
    var m = Number(monthAnchor.slice(5, 7));
    var dim = new Date(y, m, 0).getDate();
    var prefix = y + '-' + pad2(m) + '-';
    var contractor = $('filterContractor').value;

    var byDate = {};
    state.reports.forEach(function (r) {
      if (r.date.indexOf(prefix) !== 0) return;
      if (contractor && r.contractor !== contractor) return;
      byDate[r.date] = (byDate[r.date] || 0) + Number((r.manpower && r.manpower.total) || 0);
    });

    var weeks = [];
    for (var wi = 0; wi < 5; wi++) {
      var st = wi * 7 + 1;
      if (st > dim) break;
      var en = Math.min(dim, st + 6);
      var vals = [];
      for (var d = st; d <= en; d++) {
        var iso = prefix + pad2(d);
        if (byDate[iso] !== undefined) vals.push(byDate[iso]);
      }
      weeks.push({
        label: 'Tuần ' + (wi + 1) + (vals.length ? ' · ' + vals.length + ' ngày' : ''),
        avg: vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : 0,
        peak: vals.length ? Math.max.apply(null, vals) : 0,
        count: vals.length
      });
    }

    var max = Math.max.apply(null, weeks.map(function (wk) { return wk.avg; }).concat([80]));
    var yMax = Math.ceil(max / 25) * 25;
    var w = 960, h = 215, padL = 44, padR = 20, padT = 28, padB = 34;
    var iw = w - padL - padR, ih = h - padT - padB;
    var descM = weeks.map(function (wk) { return wk.label + ': ' + (wk.count ? ('TB ' + (Math.round(wk.avg * 10) / 10) + ', đỉnh ' + wk.peak) : 'chưa có dữ liệu'); }).join('; ');
    var svg = '<title>Biểu đồ nhân lực theo tháng ' + monthAnchor + '</title><desc>' + esc(descM) + '</desc>';

    for (var g = 0; g <= 3; g++) {
      var gv = Math.round((yMax * g) / 3);
      var gy = padT + ih - (gv / yMax) * ih;
      svg += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="#e8eef5"/>';
      svg += '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" fill="#94a3b8" font-size="11">' + gv + '</text>';
    }

    var slot = iw / weeks.length, barW = Math.min(82, slot * 0.5);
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

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="215" role="img">' + svg + '</svg>';
  }

  function renderWorkSummary(reports, linked) {
    var box = $('workSummaryBox');
    var mode = $('summaryMode').value;
    var allMentions = [];
    reports.forEach(function (r) { (r.workItems || []).forEach(function (w) { allMentions.push(w); }); });

    if (!allMentions.length) {
      box.innerHTML = '<div class="empty-state" style="padding:22px">Chưa có đầu việc trong khoảng thời gian này.</div>';
      return;
    }

    var rows = [];
    if (mode === 'status') {
      var stKeys = ['cho_ho_tro', 'ai_chua_xac_dinh', 'dang_lam', 'chua_bat_dau', 'hoan_thanh'];
      var stCounts = {};
      linked.forEach(function (t) { stCounts[t.status] = (stCounts[t.status] || 0) + 1; });
      stKeys.forEach(function (k) {
        if (stCounts[k]) rows.push({ name: statusLabel(k), val: stCounts[k], unit: 'việc', fill: (STATUS_META[k] || {}).fill || '' });
      });
    } else if (mode === 'mentions') {
      var mCounts = {};
      allMentions.forEach(function (w) { mCounts[w.category] = (mCounts[w.category] || 0) + 1; });
      CATEGORIES.forEach(function (c) {
        if (mCounts[c]) rows.push({ name: c, val: mCounts[c], unit: 'lượt', fill: '' });
      });
    } else {
      var uCounts = {};
      linked.forEach(function (t) { uCounts[t.category] = (uCounts[t.category] || 0) + 1; });
      CATEGORIES.forEach(function (c) {
        if (uCounts[c]) rows.push({ name: c, val: uCounts[c], unit: 'việc', fill: '' });
      });
    }

    var max = Math.max.apply(null, rows.map(function (r) { return r.val; }).concat([1]));
    var html = rows.map(function (r) {
      var pct = Math.round((r.val / max) * 100);
      return '<div class="sum-row">' +
        '<div class="sum-name">' + esc(r.name) + '</div>' +
        '<div class="sum-track"><div class="sum-fill ' + r.fill + '" style="width:' + pct + '%"></div></div>' +
        '<div class="sum-count"><strong>' + r.val + '</strong>' + r.unit + '</div></div>';
    }).join('');

    var footNote = '<div class="notice-amber"><strong>Phân biệt lượt báo cáo &amp; công việc duy nhất</strong>Đang hiển thị <strong>' + linked.length + ' công việc duy nhất</strong> được AI liên kết từ <strong>' + allMentions.length + ' lượt đầu việc</strong> xuất hiện trong các báo cáo Zalo.</div>';
    box.innerHTML = html + footNote;
  }

  function renderLinkedTasks(linked) {
    var box = $('linkedTasksTable');
    if (!linked.length) {
      box.innerHTML = '<div class="empty-state">Chưa có đầu việc liên kết trong khoảng thời gian này.</div>';
      return;
    }
    var rows = linked.map(function (t) {
      var span = t.dates.length > 1 ? (fmtDM(t.dates[0]) + ' → ' + fmtDM(t.dates[t.dates.length - 1])) : fmtDM(t.dates[0]);
      return '<tr>' +
        '<td><span class="badge badge-cat">' + esc(t.category) + '</span></td>' +
        '<td><strong>' + esc(t.contractor) + '</strong></td>' +
        '<td><strong>' + esc(t.title) + '</strong><div class="page-sub">' + esc(t.latestText) + '</div>' +
          (t.blocker ? '<div style="color:var(--red);font-size:11.5px;margin-top:2px">Vướng mắc: ' + esc(t.blocker) + '</div>' : '') + '</td>' +
        '<td><span class="badge badge-days">' + t.dates.length + ' ngày</span><div class="page-sub">' + esc(span) + '</div></td>' +
        '<td><span class="badge badge-' + esc(t.status) + '">' + esc(statusLabel(t.status)) + '</span></td>' +
        '</tr>';
    }).join('');

    box.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Hạng mục</th><th>Nhà thầu</th><th>Công việc &amp; cập nhật gần nhất</th><th>Tiếp diễn</th><th>Trạng thái AI</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderDetailReports(reports) {
    var box = $('reportsContainer');
    if (!reports.length) {
      box.innerHTML = '<div class="empty-state">Không có báo cáo phù hợp bộ lọc hiện tại.</div>';
      return;
    }

    if (state.viewMode === 'table') {
      var rows = reports.map(function (r) {
        var mp = r.manpower || {};
        var wiHtml = (r.workItems || []).map(function (w) {
          return '<div style="margin-bottom:4px"><span class="badge badge-cat">' + esc(w.category) + '</span> <span class="badge badge-' + esc(w.status) + '">' + esc(statusLabel(w.status)) + '</span> ' + esc(w.text) + '</div>';
        }).join('');
        return '<tr>' +
          '<td>' + fmtVN(r.date) + '</td>' +
          '<td><strong>' + esc(r.contractor) + '</strong>' + (r.reportedAt ? '<div class="page-sub">' + esc(r.reportedAt) + '</div>' : '') + '</td>' +
          '<td class="num"><strong>' + (mp.total || 0) + '</strong></td>' +
          '<td class="num">' + (mp.korean || 0) + '</td>' +
          '<td class="num">' + (mp.manager || 0) + '</td>' +
          '<td class="num">' + (mp.safety || 0) + '</td>' +
          '<td class="num">' + (mp.worker || 0) + '</td>' +
          '<td class="num">' + (mp.signal || 0) + '</td>' +
          '<td>' + wiHtml + '</td>' +
          '</tr>';
      }).join('');
      box.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Ngày</th><th>Nhà thầu</th><th class="num">Tổng</th><th class="num">KR*</th><th class="num">QL</th><th class="num">AT</th><th class="num">CN</th><th class="num">SG</th><th>Hạng mục &amp; trạng thái AI</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    } else {
      box.innerHTML = '<div class="contractor-grid">' + reports.map(function (r) {
        var mp = r.manpower || {};
        var rolePills = [
          mp.manager ? '<span class="pill">Manager<strong>' + mp.manager + '</strong></span>' : '',
          mp.worker ? '<span class="pill">Worker<strong>' + mp.worker + '</strong></span>' : '',
          mp.safety ? '<span class="pill">Safety<strong>' + mp.safety + '</strong></span>' : '',
          mp.signal ? '<span class="pill">Signal<strong>' + mp.signal + '</strong></span>' : '',
          mp.korean ? '<span class="pill pill-kr">Hàn Quốc (KR)<strong>' + mp.korean + '</strong></span>' : ''
        ].filter(Boolean).join('');

        var wiHtml = (r.workItems || []).map(function (w) {
          var meta = [];
          if (w.location) meta.push('Vị trí: ' + w.location);
          if (w.quantity) meta.push('KL: ' + w.quantity + (w.unit ? ' ' + w.unit : ''));
          if (w.blocker) meta.push('Vướng mắc: ' + w.blocker);
          return '<div class="wi-item">' +
            '<div class="wi-top"><span class="badge badge-cat">' + esc(w.category) + '</span><span class="badge badge-' + esc(w.status) + '">' + esc(statusLabel(w.status)) + '</span></div>' +
            '<div class="wi-text">' + esc(w.text) + '</div>' +
            (meta.length ? '<div class="wi-meta">' + esc(meta.join(' · ')) + '</div>' : '') +
            '</div>';
        }).join('');

        return '<article class="r-card">' +
          '<div class="r-head"><div><h3 class="r-name">' + esc(r.contractor) + '</h3>' +
          '<div class="r-meta">' + fmtVN(r.date) + (r.reportedAt ? ' · ' + esc(r.reportedAt) : '') + ' · ' + esc(r.source || 'Zalo') + '</div></div>' +
          '<span class="total-pill">' + (mp.total || 0) + ' người</span></div>' +
          '<div class="role-row">' + rolePills + '</div>' +
          (r.krNote ? '<div class="kr-note">' + esc(r.krNote) + '</div>' : '') +
          wiHtml +
          '<div class="r-foot">' +
            '<button class="btn btn-sm" data-raw="' + esc(r.id) + '">Xem tin gốc Zalo</button>' +
            '<span class="page-sub">Chỉ đọc</span>' +
          '</div>' +
          '<div class="raw-box" id="raw-' + esc(r.id) + '" style="display:none">' + esc(r.raw || '') + '</div>' +
          '</article>';
      }).join('') + '</div>';
    }

    box.querySelectorAll('[data-raw]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var el = $('raw-' + btn.getAttribute('data-raw'));
        if (!el) return;
        var open = el.style.display !== 'none';
        el.style.display = open ? 'none' : 'block';
        btn.textContent = open ? 'Xem tin gốc Zalo' : 'Ẩn tin gốc';
      });
    });
  }

  function renderStatusTab() {
    var dates = [];
    var dMap = {};
    state.reports.forEach(function (r) {
      if (!dMap[r.date]) { dMap[r.date] = {}; dates.push(r.date); }
      dMap[r.date][r.contractor] = r;
    });
    dates.sort().reverse();

    var contractors = state.expectedContractors;
    var rows = dates.map(function (d) {
      var cells = contractors.map(function (c) {
        var r = dMap[d][c];
        return r
          ? '<td><span class="badge badge-hoan_thanh">✓ ' + r.manpower.total + ' người</span> <span class="page-sub">' + esc(r.reportedAt || '') + '</span></td>'
          : '<td><span class="badge badge-cho_ho_tro">Thiếu BC</span></td>';
      }).join('');
      var daySum = contractors.reduce(function (s, c) { return s + (dMap[d][c] ? Number(dMap[d][c].manpower.total || 0) : 0); }, 0);
      return '<tr><td><strong>' + fmtVN(d) + '</strong></td>' + cells + '<td class="num"><strong>' + daySum + '</strong></td></tr>';
    }).join('');

    $('coverageMatrix').innerHTML = dates.length
      ? '<div class="table-wrap"><table><thead><tr><th>Ngày</th>' + contractors.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '<th class="num">Tổng ngày</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<div class="empty-state">Chưa có dữ liệu.</div>';

    $('syncLogList').innerHTML = state.syncLog.length
      ? state.syncLog.map(function (l) {
          return '<div class="log-row">' +
            '<div class="log-time">' + esc(new Date(l.at).toLocaleString('vi-VN')) + '</div>' +
            '<span class="log-tag">' + esc(l.status || l.action || 'SYNC') + '</span>' +
            (l.coverage ? '<span class="badge badge-days">' + esc(l.coverage) + '</span>' : '') +
            '<div>' + esc(l.summary) + '</div></div>';
        }).join('')
      : '<div class="empty-state">Chưa có nhật ký đồng bộ.</div>';
  }

  function renderAll() {
    renderHeader();
    var dates = getPeriodDates();
    var scopeReports = getPeriodReports(dates, false);
    var detailReports = getPeriodReports(dates, true);
    var linked = groupLinkedTasks(scopeReports);

    renderAlerts(dates, scopeReports, linked);
    renderKPIs(dates, scopeReports, linked);
    renderMainChart(dates, scopeReports);
    renderWorkSummary(scopeReports, linked);
    $('monthChart').innerHTML = renderWeeksSvg(state.monthAnchor);
    renderLinkedTasks(linked);
    renderDetailReports(detailReports);
    renderStatusTab();
  }

  function exportCsv() {
    var items = getPeriodReports(getPeriodDates(), state.activeTab === 'details');
    var hdr = ['Ngay', 'NhaThau', 'GioBao', 'Total', 'KR', 'Manager', 'Safety', 'Worker', 'Signal', 'MaCongViec', 'HangMuc', 'TrangThaiAI', 'ViTri', 'CongViec', 'VuongMac'];
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [hdr.join(',')];
    items.forEach(function (r) {
      var mp = r.manpower || {};
      (r.workItems || [{}]).forEach(function (w) {
        lines.push([r.date, r.contractor, r.reportedAt || '', mp.total || 0, mp.korean || 0, mp.manager || 0, mp.safety || 0, mp.worker || 0, mp.signal || 0, w.taskKey || '', w.category || '', statusLabel(w.status), w.location || '', w.text || '', w.blocker || ''].map(q).join(','));
      });
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'LGITV4_Monitoring_' + state.mode + '_' + state.anchorDate + '.csv';
    a.click();
    toast('Đã xuất báo cáo CSV');
  }

  function copySummary() {
    var dates = getPeriodDates();
    var items = getPeriodReports(dates, false);
    if (!items.length) return toast('Không có dữ liệu để copy');
    var linked = groupLinkedTasks(items);
    var lines = ['TỔNG HỢP GIÁM SÁT LGIT-V4 (' + $('periodLabel').textContent + ')', 'Công việc duy nhất: ' + linked.length + ' · Báo cáo nhà thầu: ' + items.length, ''];
    items.forEach(function (r) {
      lines.push('• ' + fmtDM(r.date) + ' | ' + r.contractor + ': ' + r.manpower.total + ' người');
      (r.workItems || []).forEach(function (w) {
        lines.push('   - [' + w.category + '] ' + w.text);
      });
    });
    navigator.clipboard.writeText(lines.join('\n')).then(function () { toast('Đã copy tóm tắt!'); });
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

  function bindEvents() {
    $('btnMobileMenu').addEventListener('click', function () { $('sidebar').classList.toggle('open'); });
    document.querySelectorAll('.nav-item').forEach(function (n) {
      n.addEventListener('click', function () { switchTab(n.getAttribute('data-tab')); });
    });
    $('btnGoDetails').addEventListener('click', function () { switchTab('details'); });

    document.querySelectorAll('.seg-btn').forEach(function (b) {
      b.addEventListener('click', function () { state.mode = b.getAttribute('data-mode'); renderAll(); });
    });

    $('btnPrevPeriod').addEventListener('click', function () {
      if (state.mode === 'day') state.anchorDate = addDays(state.anchorDate, -1);
      else if (state.mode === 'week') state.anchorDate = addDays(state.anchorDate, -7);
      else { var d = parseIso(state.monthAnchor + '-01'); d.setMonth(d.getMonth() - 1); state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
      renderAll();
    });

    $('btnNextPeriod').addEventListener('click', function () {
      if (state.mode === 'day') state.anchorDate = addDays(state.anchorDate, 1);
      else if (state.mode === 'week') state.anchorDate = addDays(state.anchorDate, 7);
      else { var d = parseIso(state.monthAnchor + '-01'); d.setMonth(d.getMonth() + 1); state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
      renderAll();
    });

    $('btnPrevMonth').addEventListener('click', function () {
      var d = parseIso(state.monthAnchor + '-01'); d.setMonth(d.getMonth() - 1);
      state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1); renderAll();
    });

    $('btnNextMonth').addEventListener('click', function () {
      var d = parseIso(state.monthAnchor + '-01'); d.setMonth(d.getMonth() + 1);
      state.monthAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1); renderAll();
    });

    $('filterContractor').addEventListener('change', renderAll);
    $('filterSearch').addEventListener('input', renderAll);
    $('filterStatus').addEventListener('change', renderAll);
    $('chartSeriesMode').addEventListener('change', renderAll);
    $('summaryMode').addEventListener('change', renderAll);

    $('btnToggleView').addEventListener('click', function () {
      state.viewMode = state.viewMode === 'cards' ? 'table' : 'cards';
      this.textContent = state.viewMode === 'cards' ? 'Dạng bảng' : 'Dạng thẻ';
      renderDetailReports(getPeriodReports(getPeriodDates(), true));
    });

    $('btnRefresh').addEventListener('click', function () { loadFreshData(true); });
    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnCopySummary').addEventListener('click', copySummary);
  }

  bindEvents();
  loadFreshData(false);
})();
