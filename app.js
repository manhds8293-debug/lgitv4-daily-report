(function () {
  'use strict';

  var STORAGE_DATA = 'lgitv4_reports_v1';
  var STORAGE_GIT = 'lgitv4_git_cfg_v1';
  var STORAGE_THEME = 'lgitv4_theme_v1';

  var state = {
    project: 'LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)',
    updatedAt: '',
    reports: [],
    selectedDate: '',
    showAllDates: false,
    viewMode: 'cards',
    previewReports: []
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      el.classList.remove('show');
    }, 2600);
  }

  function setStatus(elId, msg, kind) {
    var el = $(elId);
    if (!el) return;
    el.innerHTML = msg ? '<div class="status-banner ' + (kind || '') + '">' + escapeHtml(msg) + '</div>' : '';
  }

  function formatDateVN(iso) {
    if (!iso || iso.length !== 10) return iso || '—';
    var p = iso.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  function getUniqueDates() {
    var map = {};
    state.reports.forEach(function (r) { map[r.date] = true; });
    return Object.keys(map).sort();
  }

  function getUniqueContractors() {
    var map = {};
    state.reports.forEach(function (r) { map[r.contractor] = true; });
    return Object.keys(map).sort(function (a, b) {
      return a.localeCompare(b, 'vi', { sensitivity: 'base' });
    });
  }

  function loadDataFromLocal() {
    try {
      var raw = localStorage.getItem(STORAGE_DATA);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveDataToLocal() {
    state.updatedAt = new Date().toISOString();
    var payload = {
      project: state.project,
      updatedAt: state.updatedAt,
      reports: state.reports
    };
    localStorage.setItem(STORAGE_DATA, JSON.stringify(payload));
    return payload;
  }

  function loadGitConfig() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_GIT) || '{}');
    } catch (e) {
      return {};
    }
  }

  function saveGitConfig() {
    var cfg = {
      repo: $('ghRepo').value.trim(),
      branch: $('ghBranch').value.trim() || 'main',
      path: $('ghPath').value.trim() || 'data/reports.json',
      token: $('ghToken').value.trim()
    };
    localStorage.setItem(STORAGE_GIT, JSON.stringify(cfg));
    return cfg;
  }

  function applyPayload(payload) {
    if (!payload || !Array.isArray(payload.reports)) return;
    state.project = payload.project || state.project;
    state.updatedAt = payload.updatedAt || '';
    state.reports = payload.reports;
    var dates = getUniqueDates();
    if (!state.selectedDate && dates.length) {
      state.selectedDate = dates[dates.length - 1];
    }
    renderAll();
  }

  async function initData() {
    var fetched = null;
    try {
      var res = await fetch('data/reports.json?t=' + Date.now());
      if (res.ok) fetched = await res.json();
    } catch (e) {
      // ignore (e.g. file:// mode)
    }
    var local = loadDataFromLocal();
    if (local && (!fetched || (local.updatedAt && local.updatedAt > (fetched.updatedAt || '')))) {
      applyPayload(local);
    } else if (fetched) {
      applyPayload(fetched);
    } else {
      renderAll();
    }
  }

  function getFilteredReports() {
    var contractor = $('filterContractor').value;
    var q = $('filterSearch').value.trim().toLowerCase();
    return state.reports.filter(function (r) {
      if (!state.showAllDates && state.selectedDate && r.date !== state.selectedDate) return false;
      if (contractor && r.contractor !== contractor) return false;
      if (q) {
        var hay = [
          r.contractor,
          r.date,
          (r.zones || []).join(' '),
          (r.tasks || []).join(' '),
          r.raw || ''
        ].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.manpower.total || 0) - (a.manpower.total || 0);
    });
  }

  function renderHeader() {
    var ts = state.updatedAt ? new Date(state.updatedAt).toLocaleString('vi-VN') : '—';
    $('projectSubtitle').textContent = state.project + ' · Cập nhật: ' + ts;
    $('filterDate').value = state.showAllDates ? '' : (state.selectedDate || '');
    $('btnAllDates').classList.toggle('btn-primary', state.showAllDates);
    $('chartDateLabel').textContent = state.showAllDates ? 'Tất cả ngày' : formatDateVN(state.selectedDate);

    var sel = $('filterContractor');
    var prev = sel.value;
    var list = getUniqueContractors();
    sel.innerHTML = '<option value="">Tất cả nhà thầu (' + list.length + ')</option>' +
      list.map(function (c) {
        return '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>';
      }).join('');
    sel.value = list.indexOf(prev) !== -1 ? prev : '';
  }

  function renderKPIs(items) {
    var sums = { total: 0, korean: 0, manager: 0, safety: 0, worker: 0, signal: 0 };
    var contractors = {};
    items.forEach(function (r) {
      contractors[r.contractor] = true;
      var mp = r.manpower || {};
      sums.total += Number(mp.total || 0);
      sums.korean += Number(mp.korean || 0);
      sums.manager += Number(mp.manager || 0);
      sums.safety += Number(mp.safety || 0);
      sums.worker += Number(mp.worker || 0);
      sums.signal += Number(mp.signal || 0);
    });

    var cards = [
      { label: 'Tổng nhân lực', val: sums.total, cls: 'accent' },
      { label: 'Nhà thầu báo cáo', val: Object.keys(contractors).length, cls: 'purple' },
      { label: 'Công nhân (Worker)', val: sums.worker, cls: 'green' },
      { label: 'Quản lý (Manager)', val: sums.manager, cls: '' },
      { label: 'Hàn Quốc (Korean)', val: sums.korean, cls: '' },
      { label: 'An toàn / Signal', val: sums.safety + sums.signal, cls: 'amber' }
    ];

    $('kpiGrid').innerHTML = cards.map(function (c) {
      return '<div class="kpi-card ' + c.cls + '">' +
        '<div class="kpi-label">' + escapeHtml(c.label) + '</div>' +
        '<div class="kpi-value">' + c.val + '</div>' +
        '</div>';
    }).join('');
  }

  function renderContractorChart(items) {
    var box = $('chartByContractor');
    if (!items.length) {
      box.innerHTML = '<div class="empty-state" style="padding:28px">Chưa có dữ liệu.</div>';
      return;
    }

    var agg = {};
    items.forEach(function (r) {
      agg[r.contractor] = (agg[r.contractor] || 0) + Number((r.manpower && r.manpower.total) || 0);
    });
    var rows = Object.keys(agg).map(function (k) { return { name: k, val: agg[k] }; })
      .sort(function (a, b) { return b.val - a.val; });

    var max = Math.max.apply(null, rows.map(function (r) { return r.val; }).concat([1]));
    var rowH = 38;
    var h = Math.max(160, rows.length * rowH + 24);
    var labelW = 120;
    var barMaxW = 300;
    var w = 490;

    var bars = rows.map(function (r, idx) {
      var y = 14 + idx * rowH;
      var bw = Math.max(4, Math.round((r.val / max) * barMaxW));
      return '<g>' +
        '<text x="' + (labelW - 8) + '" y="' + (y + 18) + '" text-anchor="end" fill="var(--text)" font-size="12" font-weight="600">' + escapeHtml(r.name.slice(0, 16)) + '</text>' +
        '<rect x="' + labelW + '" y="' + (y + 4) + '" width="' + barMaxW + '" height="20" rx="5" fill="var(--surface-2)"/>' +
        '<rect x="' + labelW + '" y="' + (y + 4) + '" width="' + bw + '" height="20" rx="5" fill="var(--accent)"/>' +
        '<text x="' + (labelW + bw + 8) + '" y="' + (y + 18) + '" fill="var(--text)" font-size="12" font-weight="700">' + r.val + '</text>' +
        '</g>';
    }).join('');

    box.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + Math.min(h, 280) + '" role="img" aria-label="Biểu đồ nhân lực theo nhà thầu">' + bars + '</svg>';
  }

  function renderTrendChart() {
    var box = $('chartTrend');
    var byDate = {};
    state.reports.forEach(function (r) {
      byDate[r.date] = (byDate[r.date] || 0) + Number((r.manpower && r.manpower.total) || 0);
    });
    var dates = Object.keys(byDate).sort().slice(-14);
    if (!dates.length) {
      box.innerHTML = '<div class="empty-state" style="padding:28px">Chưa có dữ liệu.</div>';
      return;
    }

    var w = 490;
    var h = 210;
    var padL = 36, padR = 20, padT = 22, padB = 34;
    var max = Math.max.apply(null, dates.map(function (d) { return byDate[d]; }).concat([10]));
    var innerW = w - padL - padR;
    var innerH = h - padT - padB;
    var colW = Math.min(44, innerW / dates.length * 0.6);

    var svg = '';
    dates.forEach(function (d, i) {
      var val = byDate[d];
      var cx = padL + (i + 0.5) * (innerW / dates.length);
      var bh = Math.max(4, (val / max) * innerH);
      var y = padT + innerH - bh;
      var active = !state.showAllDates && d === state.selectedDate;
      svg += '<rect x="' + (cx - colW / 2) + '" y="' + y + '" width="' + colW + '" height="' + bh + '" rx="5" fill="' + (active ? 'var(--accent)' : 'var(--green)') + '" opacity="' + (active ? '1' : '0.72') + '"/>';
      svg += '<text x="' + cx + '" y="' + (y - 6) + '" text-anchor="middle" fill="var(--text)" font-size="11" font-weight="700">' + val + '</text>';
      svg += '<text x="' + cx + '" y="' + (h - 12) + '" text-anchor="middle" fill="var(--muted)" font-size="11">' + d.slice(5).split('-').reverse().join('/') + '</text>';
    });
    svg += '<line x1="' + padL + '" y1="' + (padT + innerH) + '" x2="' + (w - padR) + '" y2="' + (padT + innerH) + '" stroke="var(--border)"/>';

    box.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="210" role="img" aria-label="Xu hướng tổng nhân lực theo ngày">' + svg + '</svg>';
  }

  function renderReports(items) {
    var box = $('reportsContainer');
    if (!items.length) {
      box.innerHTML = '<div class="empty-state">Không có báo cáo nào phù hợp bộ lọc. Bấm <strong>+ Nhập từ Zalo</strong> để thêm mới.</div>';
      return;
    }

    if (state.viewMode === 'table') {
      var rows = items.map(function (r) {
        var mp = r.manpower || {};
        return '<tr>' +
          '<td>' + escapeHtml(formatDateVN(r.date)) + '</td>' +
          '<td><strong>' + escapeHtml(r.contractor) + '</strong>' + (r.reportedAt ? '<div class="muted">' + escapeHtml(r.reportedAt) + '</div>' : '') + '</td>' +
          '<td class="num"><strong>' + (mp.total || 0) + '</strong></td>' +
          '<td class="num">' + (mp.korean || 0) + '</td>' +
          '<td class="num">' + (mp.manager || 0) + '</td>' +
          '<td class="num">' + (mp.safety || 0) + '</td>' +
          '<td class="num">' + (mp.worker || 0) + '</td>' +
          '<td class="num">' + (mp.signal || 0) + '</td>' +
          '<td>' + (r.zones || []).map(escapeHtml).join('<br>') + '</td>' +
          '<td>' + (r.tasks || []).map(function (t) { return '• ' + escapeHtml(t); }).join('<br>') + '</td>' +
          '<td><button class="btn btn-sm btn-danger" data-del="' + escapeHtml(r.id) + '">Xóa</button></td>' +
          '</tr>';
      }).join('');

      box.innerHTML = '<div class="table-wrap"><table><thead><tr>' +
        '<th>Ngày</th><th>Nhà thầu</th><th class="num">Tổng</th><th class="num">KR</th><th class="num">QL</th><th class="num">AT</th><th class="num">CN</th><th class="num">Signal</th><th>Khu vực</th><th>Công việc</th><th></th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>';
    } else {
      box.innerHTML = '<div class="contractor-grid">' + items.map(function (r) {
        var mp = r.manpower || {};
        var pills = [];
        if (mp.korean) pills.push('<span class="pill"><span>KR</span>' + mp.korean + '</span>');
        if (mp.manager) pills.push('<span class="pill"><span>Manager</span>' + mp.manager + '</span>');
        if (mp.safety) pills.push('<span class="pill"><span>Safety</span>' + mp.safety + '</span>');
        if (mp.worker) pills.push('<span class="pill"><span>Worker</span>' + mp.worker + '</span>');
        if (mp.signal) pills.push('<span class="pill"><span>Signal</span>' + mp.signal + '</span>');
        if (mp.other) pills.push('<span class="pill"><span>Khác</span>' + mp.other + '</span>');

        var zonesHtml = (r.zones && r.zones.length)
          ? '<div><div class="section-label">Khu vực</div><div class="zone-list">' +
            r.zones.map(function (z) { return '<span class="zone-tag">' + escapeHtml(z) + '</span>'; }).join('') +
            '</div></div>'
          : '';

        var tasksHtml = (r.tasks && r.tasks.length)
          ? '<div><div class="section-label">Công việc</div><ul class="task-list">' +
            r.tasks.map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('') +
            '</ul></div>'
          : '';

        return '<article class="c-card">' +
          '<div class="c-head">' +
            '<div><h3 class="c-name">' + escapeHtml(r.contractor) + '</h3>' +
            '<div class="c-meta">' + formatDateVN(r.date) + (r.reportedAt ? ' · ' + escapeHtml(r.reportedAt) : '') + ' · ' + escapeHtml(r.source || 'Zalo') + '</div></div>' +
            '<span class="total-pill">' + (mp.total || 0) + ' người</span>' +
          '</div>' +
          '<div class="role-pills">' + pills.join('') + '</div>' +
          zonesHtml +
          tasksHtml +
          '<div class="c-footer">' +
            '<button class="btn btn-sm" data-raw="' + escapeHtml(r.id) + '">Xem tin gốc</button>' +
            '<button class="btn btn-sm btn-danger" data-del="' + escapeHtml(r.id) + '">Xóa</button>' +
          '</div>' +
          '<div class="raw-box" id="raw-' + escapeHtml(r.id) + '" style="display:none">' + escapeHtml(r.raw || '') + '</div>' +
          '</article>';
      }).join('') + '</div>';
    }

    box.querySelectorAll('[data-raw]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var raw = $('raw-' + btn.getAttribute('data-raw'));
        if (!raw) return;
        var open = raw.style.display !== 'none';
        raw.style.display = open ? 'none' : 'block';
        btn.textContent = open ? 'Xem tin gốc' : 'Ẩn tin gốc';
      });
    });

    box.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-del');
        if (!confirm('Xóa báo cáo này?')) return;
        state.reports = state.reports.filter(function (r) { return r.id !== id; });
        saveDataToLocal();
        renderAll();
        toast('Đã xóa báo cáo');
      });
    });
  }

  function renderAll() {
    renderHeader();
    var items = getFilteredReports();
    renderKPIs(items);
    renderContractorChart(items);
    renderTrendChart();
    renderReports(items);
  }

  function switchTab(name) {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === name);
    });
    document.querySelectorAll('.panel').forEach(function (p) {
      p.classList.toggle('active', p.id === 'panel-' + name);
    });
  }

  function renderPreview() {
    var box = $('previewContainer');
    var list = state.previewReports;
    $('previewCount').textContent = list.length + ' báo cáo';
    $('btnSaveLocal').disabled = list.length === 0;
    $('btnSaveAndPush').disabled = list.length === 0;

    if (!list.length) {
      box.innerHTML = '<div class="empty-state">Không tách được báo cáo hợp lệ. Kiểm tra lại định dạng tin nhắn.</div>';
      return;
    }

    box.innerHTML = list.map(function (r, idx) {
      var mp = r.manpower;
      return '<div class="preview-card" data-idx="' + idx + '">' +
        '<div class="form-grid">' +
          '<div class="field"><label>Nhà thầu</label><input type="text" data-k="contractor" value="' + escapeHtml(r.contractor) + '"></div>' +
          '<div class="field"><label>Ngày</label><input type="date" data-k="date" value="' + escapeHtml(r.date) + '"></div>' +
          '<div class="field"><label>Giờ báo</label><input type="text" data-k="reportedAt" value="' + escapeHtml(r.reportedAt) + '"></div>' +
        '</div>' +
        '<div class="form-grid">' +
          '<div class="field"><label>Tổng</label><input type="text" data-mp="total" value="' + (mp.total || 0) + '"></div>' +
          '<div class="field"><label>KR</label><input type="text" data-mp="korean" value="' + (mp.korean || 0) + '"></div>' +
          '<div class="field"><label>Manager</label><input type="text" data-mp="manager" value="' + (mp.manager || 0) + '"></div>' +
          '<div class="field"><label>Safety</label><input type="text" data-mp="safety" value="' + (mp.safety || 0) + '"></div>' +
          '<div class="field"><label>Worker</label><input type="text" data-mp="worker" value="' + (mp.worker || 0) + '"></div>' +
          '<div class="field"><label>Signal</label><input type="text" data-mp="signal" value="' + (mp.signal || 0) + '"></div>' +
        '</div>' +
        '<div class="field" style="margin-bottom:6px"><label>Khu vực (mỗi dòng 1 khu vực)</label><textarea rows="2" data-arr="zones">' + escapeHtml((r.zones || []).join('\n')) + '</textarea></div>' +
        '<div class="field"><label>Công việc (mỗi dòng 1 đầu việc)</label><textarea rows="3" data-arr="tasks">' + escapeHtml((r.tasks || []).join('\n')) + '</textarea></div>' +
        '</div>';
    }).join('');
  }

  function collectPreviewEdits() {
    var out = [];
    document.querySelectorAll('#previewContainer .preview-card').forEach(function (card) {
      var idx = parseInt(card.getAttribute('data-idx'), 10);
      var orig = state.previewReports[idx];
      var r = {
        date: card.querySelector('[data-k="date"]').value || orig.date,
        contractor: card.querySelector('[data-k="contractor"]').value.trim() || orig.contractor,
        reportedAt: card.querySelector('[data-k="reportedAt"]').value.trim(),
        source: 'Zalo',
        manpower: {
          total: parseInt(card.querySelector('[data-mp="total"]').value, 10) || 0,
          korean: parseInt(card.querySelector('[data-mp="korean"]').value, 10) || 0,
          manager: parseInt(card.querySelector('[data-mp="manager"]').value, 10) || 0,
          safety: parseInt(card.querySelector('[data-mp="safety"]').value, 10) || 0,
          worker: parseInt(card.querySelector('[data-mp="worker"]').value, 10) || 0,
          signal: parseInt(card.querySelector('[data-mp="signal"]').value, 10) || 0,
          other: (orig.manpower && orig.manpower.other) || 0
        },
        zones: card.querySelector('[data-arr="zones"]').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
        tasks: card.querySelector('[data-arr="tasks"]').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
        raw: orig.raw
      };
      r.id = window.ZaloParser.makeId(r.date, r.contractor);
      out.push(r);
    });
    return out;
  }

  function mergeReports(incoming) {
    var map = {};
    state.reports.forEach(function (r) { map[r.id] = r; });
    incoming.forEach(function (r) { map[r.id] = r; });
    state.reports = Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return a.contractor.localeCompare(b.contractor);
      });
    if (incoming.length) {
      state.selectedDate = incoming[incoming.length - 1].date;
      state.showAllDates = false;
    }
    return saveDataToLocal();
  }

  async function githubGetFile(cfg) {
    var url = 'https://api.github.com/repos/' + cfg.repo + '/contents/' + cfg.path + '?ref=' + encodeURIComponent(cfg.branch);
    var res = await fetch(url, {
      headers: {
        'Authorization': 'Bearer ' + cfg.token,
        'Accept': 'application/vnd.github+json'
      }
    });
    if (!res.ok) throw new Error('GitHub GET lỗi ' + res.status);
    return res.json();
  }

  function toBase64Utf8(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }

  function fromBase64Utf8(b64) {
    return decodeURIComponent(escape(atob(b64.replace(/\s/g, ''))));
  }

  async function pushToGitHub(payload, statusId) {
    var cfg = loadGitConfig();
    if (!cfg.repo || !cfg.token) {
      setStatus(statusId, 'Chưa cấu hình GitHub repo/token. Mở tab "Đồng bộ Git & Tự động".', 'err');
      return false;
    }
    setStatus(statusId, 'Đang push ' + cfg.path + ' lên ' + cfg.repo + ' (' + cfg.branch + ')...');
    try {
      var sha = null;
      try {
        var existing = await githubGetFile(cfg);
        sha = existing.sha;
      } catch (e) {
        // file may not exist yet
      }
      var content = JSON.stringify(payload, null, 2) + '\n';
      var url = 'https://api.github.com/repos/' + cfg.repo + '/contents/' + cfg.path;
      var body = {
        message: 'chore: update daily report ' + (state.selectedDate || new Date().toISOString().slice(0, 10)),
        content: toBase64Utf8(content),
        branch: cfg.branch
      };
      if (sha) body.sha = sha;
      var res = await fetch(url, {
        method: 'PUT',
        headers: {
          'Authorization': 'Bearer ' + cfg.token,
          'Accept': 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        var errTxt = await res.text();
        throw new Error('HTTP ' + res.status + ': ' + errTxt.slice(0, 180));
      }
      setStatus(statusId, 'Đã push thành công lên GitHub. GitHub Pages sẽ tự cập nhật sau ~30 giây.', 'ok');
      toast('Đã push lên GitHub!');
      return true;
    } catch (err) {
      setStatus(statusId, 'Lỗi push GitHub: ' + err.message, 'err');
      return false;
    }
  }

  function exportCsv() {
    var items = getFilteredReports();
    var header = ['Ngay', 'NhaThau', 'GioBao', 'Total', 'Korean', 'Manager', 'Safety', 'Worker', 'Signal', 'KhuVuc', 'CongViec'];
    var esc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [header.join(',')];
    items.forEach(function (r) {
      var mp = r.manpower || {};
      lines.push([
        r.date,
        r.contractor,
        r.reportedAt || '',
        mp.total || 0,
        mp.korean || 0,
        mp.manager || 0,
        mp.safety || 0,
        mp.worker || 0,
        mp.signal || 0,
        (r.zones || []).join(' | '),
        (r.tasks || []).join(' | ')
      ].map(esc).join(','));
    });
    var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'LGITV4_DailyReport_' + (state.showAllDates ? 'ALL' : state.selectedDate) + '.csv';
    a.click();
    toast('Đã xuất CSV');
  }

  function copyZaloSummary() {
    var items = getFilteredReports();
    if (!items.length) {
      toast('Không có dữ liệu để copy');
      return;
    }
    var grandTotal = items.reduce(function (s, r) { return s + Number((r.manpower && r.manpower.total) || 0); }, 0);
    var label = state.showAllDates ? 'TẤT CẢ NGÀY' : formatDateVN(state.selectedDate);
    var lines = ['TỔNG HỢP QUÂN SỐ LGIT-V4 (' + label + ')', 'Tổng: ' + grandTotal + ' người | ' + items.length + ' báo cáo', ''];
    items.forEach(function (r, idx) {
      var mp = r.manpower || {};
      lines.push((idx + 1) + '. ' + r.contractor + ': ' + (mp.total || 0) + ' (KR:' + (mp.korean || 0) + ', QL:' + (mp.manager || 0) + ', AT:' + (mp.safety || 0) + ', CN:' + (mp.worker || 0) + ', SG:' + (mp.signal || 0) + ')');
      if (r.tasks && r.tasks.length) {
        r.tasks.forEach(function (t) { lines.push('   - ' + t); });
      }
    });
    navigator.clipboard.writeText(lines.join('\n')).then(function () {
      toast('Đã copy tóm tắt gửi Zalo!');
    });
  }

  function bindEvents() {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchTab(t.getAttribute('data-tab')); });
    });

    $('btnQuickImport').addEventListener('click', function () { switchTab('import'); });

    $('btnTheme').addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem(STORAGE_THEME, next);
    });

    $('filterDate').addEventListener('change', function () {
      state.selectedDate = this.value;
      state.showAllDates = !this.value;
      renderAll();
    });

    $('btnAllDates').addEventListener('click', function () {
      state.showAllDates = !state.showAllDates;
      renderAll();
    });

    $('btnPrevDay').addEventListener('click', function () {
      var dates = getUniqueDates();
      if (!dates.length) return;
      state.showAllDates = false;
      var i = dates.indexOf(state.selectedDate);
      state.selectedDate = dates[i > 0 ? i - 1 : 0];
      renderAll();
    });

    $('btnNextDay').addEventListener('click', function () {
      var dates = getUniqueDates();
      if (!dates.length) return;
      state.showAllDates = false;
      var i = dates.indexOf(state.selectedDate);
      state.selectedDate = dates[i >= 0 && i < dates.length - 1 ? i + 1 : dates.length - 1];
      renderAll();
    });

    $('filterContractor').addEventListener('change', renderAll);
    $('filterSearch').addEventListener('input', renderAll);

    $('btnToggleView').addEventListener('click', function () {
      state.viewMode = state.viewMode === 'cards' ? 'table' : 'cards';
      this.textContent = state.viewMode === 'cards' ? 'Dạng bảng' : 'Dạng thẻ';
      renderReports(getFilteredReports());
    });

    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnCopySummary').addEventListener('click', copyZaloSummary);

    $('fallbackDate').value = new Date().toISOString().slice(0, 10);

    $('btnLoadSample').addEventListener('click', function () {
      $('zaloInput').value =
        'Báo cáo quân số DOOWON\n29/12/2026\n* Total: 25\n* Korean: 4\n* Manager:5\n* Safety :2\n*Worker: 12\n*Signal: 2\n' +
        'Khu vực làm việc Toà sản xuất 1F.2F.RF\n2F: X16-X22/Y14-Y17\nRF: X13-X24/Y12-Y17\n' +
        'Công việc\nLắp ống CD âm sàn cho chiếu sáng,lắp đặt tiếp địa chống sét. Lắp đặt hệ thống lỗ mở phòng điện.\n07:26\n---\n' +
        '2026년 12월 29\nCông ty : Daemyoung\n\nManagers : 6\nWorkers : 11\nJob\n' +
        '+ 1F tòa 201 hoàn thiện làm ống CD + box cho ổ cắm, đèn cầu thang bộ số 2 trục Y3/X6.\n' +
        '+ 2F/201 đục ống CD cột Y4-Y6.\n+ WWT làm tiếp địa thông tầng Y11/X1';
      $('btnParse').click();
    });

    $('btnClearInput').addEventListener('click', function () {
      $('zaloInput').value = '';
      state.previewReports = [];
      renderPreview();
      setStatus('importStatus', '');
    });

    $('btnParse').addEventListener('click', function () {
      var raw = $('zaloInput').value;
      var fb = $('fallbackDate').value;
      state.previewReports = window.ZaloParser.parseZaloBatch(raw, fb);
      renderPreview();
      setStatus('importStatus', state.previewReports.length
        ? 'Đã tách ' + state.previewReports.length + ' báo cáo. Kiểm tra rồi bấm Lưu.'
        : 'Không nhận diện được báo cáo.', state.previewReports.length ? 'ok' : 'err');
    });

    $('btnSaveLocal').addEventListener('click', function () {
      var items = collectPreviewEdits();
      if (!items.length) return;
      mergeReports(items);
      renderAll();
      setStatus('importStatus', 'Đã lưu ' + items.length + ' báo cáo vào trình duyệt.', 'ok');
      toast('Đã lưu báo cáo!');
      switchTab('dashboard');
    });

    $('btnSaveAndPush').addEventListener('click', async function () {
      var items = collectPreviewEdits();
      if (!items.length) return;
      var payload = mergeReports(items);
      renderAll();
      await pushToGitHub(payload, 'importStatus');
    });

    $('btnDownloadJson').addEventListener('click', function () {
      var payload = {
        project: state.project,
        updatedAt: new Date().toISOString(),
        reports: state.reports
      };
      var blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'reports.json';
      a.click();
      toast('Đã tải reports.json');
    });

    var cfg = loadGitConfig();
    if (cfg.repo) $('ghRepo').value = cfg.repo;
    if (cfg.branch) $('ghBranch').value = cfg.branch;
    if (cfg.path) $('ghPath').value = cfg.path;
    if (cfg.token) $('ghToken').value = cfg.token;

    $('btnSaveGitCfg').addEventListener('click', function () {
      saveGitConfig();
      setStatus('gitStatus', 'Đã lưu cấu hình GitHub vào localStorage.', 'ok');
    });

    $('btnClearGitCfg').addEventListener('click', function () {
      localStorage.removeItem(STORAGE_GIT);
      $('ghToken').value = '';
      setStatus('gitStatus', 'Đã xóa token khỏi trình duyệt.');
    });

    $('btnPullGit').addEventListener('click', async function () {
      var c = saveGitConfig();
      if (!c.repo || !c.token) {
        setStatus('gitStatus', 'Nhập repo và token trước.', 'err');
        return;
      }
      try {
        setStatus('gitStatus', 'Đang kéo dữ liệu từ GitHub...');
        var f = await githubGetFile(c);
        var parsed = JSON.parse(fromBase64Utf8(f.content));
        localStorage.setItem(STORAGE_DATA, JSON.stringify(parsed));
        applyPayload(parsed);
        setStatus('gitStatus', 'Đã đồng bộ ' + parsed.reports.length + ' báo cáo mới nhất từ GitHub.', 'ok');
      } catch (e) {
        setStatus('gitStatus', 'Lỗi kéo dữ liệu: ' + e.message, 'err');
      }
    });

    $('btnPushGit').addEventListener('click', async function () {
      saveGitConfig();
      await pushToGitHub(saveDataToLocal(), 'gitStatus');
    });

    $('btnResetSeed').addEventListener('click', async function () {
      if (!confirm('Xóa cache local và tải lại dữ liệu gốc từ data/reports.json?')) return;
      localStorage.removeItem(STORAGE_DATA);
      state.selectedDate = '';
      await initData();
      toast('Đã khôi phục dữ liệu gốc');
    });
  }

  var savedTheme = localStorage.getItem(STORAGE_THEME);
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
  bindEvents();
  initData();
})();
