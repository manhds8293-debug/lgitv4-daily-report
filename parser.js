(function (root) {
  'use strict';

  var CATEGORIES = ['Ống & box', 'Tiếp địa', 'Lỗ mở phòng điện', 'Khác'];
  var STATUSES = [
    { key: 'chua_cap_nhat', label: 'Chưa cập nhật' },
    { key: 'chua_bat_dau', label: 'Chưa bắt đầu' },
    { key: 'dang_lam', label: 'Đang làm' },
    { key: 'hoan_thanh', label: 'Hoàn thành' },
    { key: 'cho_ho_tro', label: 'Chờ hỗ trợ' }
  ];

  function normalizeWhitespace(text) {
    return (text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\u00a0/g, ' ');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function parseDate(text) {
    var kr = text.match(/(20\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?/);
    if (kr) return kr[1] + '-' + pad2(kr[2]) + '-' + pad2(kr[3]);

    var iso = text.match(/\b(20\d{2})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})\b/);
    if (iso) return iso[1] + '-' + pad2(iso[2]) + '-' + pad2(iso[3]);

    var dmy = text.match(/\b(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](20\d{2})\b/);
    if (dmy) return dmy[3] + '-' + pad2(dmy[2]) + '-' + pad2(dmy[1]);

    return null;
  }

  function parseTime(text) {
    var m = text.match(/(?:^|\n)\s*([01]?\d|2[0-3]):([0-5]\d)\s*(?:$|\n)/);
    return m ? pad2(m[1]) + ':' + m[2] : '';
  }

  function parseContractor(lines) {
    var headerPatterns = [
      /(?:công\s*ty|cong\s*ty|company|nhà\s*thầu|nha\s*thau|contractor|sub(?:con)?|업체)\s*[:\-]\s*(.+)/i,
      /(?:báo\s*cáo\s*(?:quân\s*số|nhân\s*lực|công\s*việc)(?:\s*buổi\s*(?:sáng|chiều))?|daily\s*report|manpower\s*report)\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\s&._\-]{1,40})/i
    ];

    for (var i = 0; i < Math.min(lines.length, 8); i++) {
      var line = lines[i].replace(/^\*+\s*/, '').trim();
      for (var p = 0; p < headerPatterns.length; p++) {
        var m = line.match(headerPatterns[p]);
        if (m && m[1]) {
          var name = m[1]
            .replace(/\bngày\b.*$/i, '')
            .replace(/\b\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]20\d{2}\b.*$/, '')
            .replace(/[\(\[\{].*$/, '')
            .trim();
          if (name && name.length >= 2 && !/^(quân số|nhân lực|công việc|job|total|worker)/i.test(name)) {
            return name;
          }
        }
      }
    }
    return 'UNKNOWN';
  }

  function extractInt(line) {
    var m = line.match(/:\s*(\d+)/) || line.match(/(\d+)\s*(?:người|person|pax|명)?\s*$/i);
    return m ? parseInt(m[1], 10) : null;
  }

  function parseManpower(lines) {
    var mp = { total: 0, korean: 0, manager: 0, safety: 0, worker: 0, signal: 0, other: 0 };
    var hasExplicitTotal = false;

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].replace(/^[\*\-\+•]\s*/, '').trim();
      if (!raw || raw.length > 60) continue;

      var val = null;
      if (/^(?:total|tổng|tong|sum|총\s*인원|합계)\b/i.test(raw)) {
        val = extractInt(raw);
        if (val !== null) { mp.total = val; hasExplicitTotal = true; }
      } else if (/^(?:korean|kr|hàn\s*quốc|han\s*quoc|한국|한국인)\b/i.test(raw)) {
        val = extractInt(raw);
        if (val !== null) mp.korean = val;
      } else if (/^(?:managers?|quản\s*lý|quan\s*ly|kỹ\s*sư|ky\s*su|engineer|staff|관리|관리자|엔지니어)\b/i.test(raw)) {
        val = extractInt(raw);
        if (val !== null) mp.manager = val;
      } else if (/^(?:safety|an\s*toàn|an\s*toan|hse|안전)\b/i.test(raw)) {
        val = extractInt(raw);
        if (val !== null) mp.safety = val;
      } else if (/^(?:workers?|công\s*nhân|cong\s*nhan|nhân\s*công|nhan\s*cong|labor|작업자|근로자)\b/i.test(raw)) {
        val = extractInt(raw);
        if (val !== null) mp.worker = val;
      } else if (/^(?:signals?|xi\s*nhan|cảnh\s*giới|canh\s*gioi|flagman|신호수)\b/i.test(raw)) {
        val = extractInt(raw);
        if (val !== null) mp.signal = val;
      } else if (/^(?:others?|khác|khac|driver|lái\s*xe|operator|vận\s*hành)\b/i.test(raw)) {
        val = extractInt(raw);
        if (val !== null) mp.other += val;
      }
    }

    var sumParts = mp.korean + mp.manager + mp.safety + mp.worker + mp.signal + mp.other;
    if (!hasExplicitTotal || mp.total === 0) {
      mp.total = sumParts;
    }
    return mp;
  }

  function validateManpower(mp) {
    mp = mp || {};
    var total = Number(mp.total || 0);
    var korean = Number(mp.korean || 0);
    var manager = Number(mp.manager || 0);
    var safety = Number(mp.safety || 0);
    var worker = Number(mp.worker || 0);
    var signal = Number(mp.signal || 0);
    var other = Number(mp.other || 0);

    var sumAll = korean + manager + safety + worker + signal + other;
    var sumRolesNoKr = manager + safety + worker + signal + other;

    if (total === 0 && sumAll === 0) {
      return { ok: false, level: 'err', message: 'Thiếu số liệu quân số (Total = 0).' };
    }
    if (sumAll === total) {
      return { ok: true, level: 'ok', message: 'Khớp tổng (' + sumAll + ' = ' + total + ').' };
    }
    if (korean > 0 && sumRolesNoKr === total) {
      return {
        ok: true,
        level: 'warn',
        message: 'KR (' + korean + ') đang là thuộc tính lồng trong các nhóm khác (tổng không cộng KR = ' + total + ').'
      };
    }
    var diff = total - sumAll;
    return {
      ok: false,
      level: 'warn',
      message: 'Lệch tổng: Total=' + total + ' nhưng cộng các nhóm=' + sumAll + ' (lệch ' + (diff > 0 ? '+' : '') + diff + '). Kiểm tra KR có trùng với Manager/Worker hay thiếu dòng.'
    };
  }

  function classifyCategory(text) {
    var t = String(text || '').toLowerCase();
    if (/tiếp\s*địa|chống\s*sét|접지|피뢰|grounding/.test(t)) return 'Tiếp địa';
    if (/lỗ\s*mở|phòng\s*điện|sleeve|opening/.test(t)) return 'Lỗ mở phòng điện';
    if (/ống\s*cd|ống\s*mềm|ruột\s*gà|box|ổ\s*cắm|chiếu\s*sáng|đèn|đục\s*ống|conduit|전선관|조명/.test(t)) return 'Ống & box';
    return 'Khác';
  }

  function extractInlineAxes(line) {
    var axis = line.match(/\b[XY]\d+(?:\s*[-–~]\s*[XY]?\d+)?(?:\s*\/\s*[XY]\d+(?:\s*[-–~]\s*[XY]?\d+)?)+/i);
    var prefix = line.match(/^(?:[\+\-\*•]\s*)?((?:[1-9]F|RF|B[1-9]|WWT|UT|CUB|FAB)(?:\s*(?:tòa|toa|\/)\s*[A-Za-z0-9]+)?)/i);
    if (prefix && axis) return prefix[1].trim() + ' (' + axis[0].replace(/\s+/g, '') + ')';
    if (prefix) return prefix[1].trim();
    if (axis) return axis[0].replace(/\s+/g, '');
    return '';
  }

  function makeWorkItem(text, idx, defaultLocation) {
    return {
      id: 'wi_' + idx + '_' + Math.random().toString(36).slice(2, 7),
      text: String(text || '').trim(),
      category: classifyCategory(text),
      location: extractInlineAxes(text) || defaultLocation || '',
      status: 'chua_cap_nhat',
      quantity: '',
      unit: '',
      owner: '',
      blocker: '',
      dueDate: ''
    };
  }

  function parseZonesAndTasks(lines) {
    var zones = [];
    var tasks = [];
    var mode = 'none';

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(line)) continue;
      if (/^(?:hôm nay|today|yesterday|hôm qua)$/i.test(line)) continue;
      if (/^_+$/.test(line) || /^total\s*:/i.test(line)) continue;

      var zoneHeader = line.match(/^(?:khu\s*vực(?:\s*làm\s*việc)?|khu\s*vuc|vị\s*trí|vi\s*tri|area|location|zone|작업\s*구역|위치)\s*[:\-]?\s*(.*)$/i);
      if (zoneHeader) {
        mode = 'zone';
        if (zoneHeader[1] && zoneHeader[1].trim()) zones.push(zoneHeader[1].trim());
        continue;
      }

      var taskHeader = line.match(/^(?:công\s*việc(?:\s*chi\s*tiết)?|cong\s*viec|nội\s*dung(?:\s*công\s*việc)?|noi\s*dung|jobs?|work\s*(?:scope|content|list)?|tasks?|scope|작업\s*내용|금일\s*작업)\b\s*[:\-]?\s*(.*)$/i);
      if (taskHeader) {
        mode = 'task';
        if (taskHeader[1] && taskHeader[1].trim()) tasks.push(taskHeader[1].trim());
        continue;
      }

      if (mode === 'zone') {
        zones.push(line.replace(/^[\*\-\+•]\s*/, '').trim());
      } else if (mode === 'task') {
        var cleaned = line.replace(/^[\*\-\+•]\s*/, '').trim();
        if (!/^[\*\-\+•]/.test(line) && cleaned.indexOf('.') !== -1 && tasks.length === 0) {
          var parts = cleaned.split(/\s*(?:,\s*(?=lắp|thi công|đục|kéo|hàn|đổ|xây|sơn|kiểm|vệ sinh)|\.+)\s*/i);
          for (var j = 0; j < parts.length; j++) {
            var part = parts[j].replace(/\.+$/, '').trim();
            if (part) tasks.push(part.charAt(0).toUpperCase() + part.slice(1));
          }
        } else {
          tasks.push(cleaned);
        }
        var z = extractInlineAxes(cleaned);
        if (z && zones.indexOf(z) === -1) zones.push(z);
      }
    }

    return { zones: zones, tasks: tasks };
  }

  function makeId(date, contractor) {
    var slug = (contractor || 'UNKNOWN')
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return date + '__' + (slug || 'UNKNOWN');
  }

  function parseSingleMessage(raw, fallbackDate) {
    var text = normalizeWhitespace(raw).trim();
    if (!text) return null;

    var lines = text.split('\n').map(function (l) { return l.trim(); });
    var date = parseDate(text) || fallbackDate || new Date().toISOString().slice(0, 10);
    var reportedAt = parseTime(text);
    var contractor = parseContractor(lines);
    var manpower = parseManpower(lines);
    var zt = parseZonesAndTasks(lines);
    var defaultLoc = zt.zones[0] || '';
    var workItems = zt.tasks.map(function (t, i) { return makeWorkItem(t, i, defaultLoc); });

    return {
      id: makeId(date, contractor),
      date: date,
      contractor: contractor,
      reportedAt: reportedAt,
      source: 'Zalo',
      manpower: manpower,
      zones: zt.zones,
      tasks: zt.tasks,
      workItems: workItems,
      raw: text
    };
  }

  function splitMessages(blob) {
    var text = normalizeWhitespace(blob).trim();
    if (!text) return [];
    if (/\n\s*[\-=]{3,}\s*\n/.test(text)) {
      return text.split(/\n\s*[\-=]{3,}\s*\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    }

    var lines = text.split('\n');
    var chunks = [];
    var current = [];

    function isNewHeader(line, nextLine) {
      var t = line.trim();
      if (!t) return false;
      if (/^(?:báo\s*cáo\s*(?:quân\s*số|nhân\s*lực|công\s*việc)|daily\s*report)/i.test(t)) return true;
      if (/^20\d{2}\s*년\s*\d{1,2}\s*월\s*\d{1,2}/.test(t)) return true;
      if (/^(?:công\s*ty|cong\s*ty|company|nhà\s*thầu|contractor)\s*[:\-]/i.test(t)) {
        var prev = current.length ? current[current.length - 1].trim() : '';
        if (prev && parseDate(prev) && current.length <= 2) return false;
        return true;
      }
      if (parseDate(t) && nextLine && /^(?:công\s*ty|company|nhà\s*thầu|contractor|\*?\s*total)/i.test(nextLine.trim())) {
        return true;
      }
      return false;
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var next = i + 1 < lines.length ? lines[i + 1] : '';
      if (current.length >= 4 && isNewHeader(line, next)) {
        var joined = current.join('\n').trim();
        if (joined) chunks.push(joined);
        current = [line];
      } else {
        current.push(line);
      }
    }
    if (current.length) {
      var last = current.join('\n').trim();
      if (last) chunks.push(last);
    }
    return chunks;
  }

  function parseZaloBatch(blob, fallbackDate) {
    var chunks = splitMessages(blob);
    var results = [];
    for (var i = 0; i < chunks.length; i++) {
      var parsed = parseSingleMessage(chunks[i], fallbackDate);
      if (parsed && (parsed.contractor !== 'UNKNOWN' || parsed.manpower.total > 0 || parsed.tasks.length > 0)) {
        results.push(parsed);
      }
    }
    return results;
  }

  function normalizeReport(r) {
    if (!r) return r;
    if (!Array.isArray(r.workItems) || !r.workItems.length) {
      var defLoc = (r.zones && r.zones[0]) || '';
      r.workItems = (r.tasks || []).map(function (t, i) {
        return makeWorkItem(t, i, defLoc);
      });
    } else {
      r.workItems = r.workItems.map(function (w, i) {
        return {
          id: w.id || ('wi_' + i),
          text: w.text || '',
          category: w.category || classifyCategory(w.text || ''),
          location: w.location || '',
          status: w.status || 'chua_cap_nhat',
          quantity: w.quantity || '',
          unit: w.unit || '',
          owner: w.owner || '',
          blocker: w.blocker || '',
          dueDate: w.dueDate || ''
        };
      });
    }
    r.tasks = r.workItems.map(function (w) { return w.text; }).filter(Boolean);
    return r;
  }

  var api = {
    CATEGORIES: CATEGORIES,
    STATUSES: STATUSES,
    parseDate: parseDate,
    parseContractor: parseContractor,
    parseManpower: parseManpower,
    validateManpower: validateManpower,
    classifyCategory: classifyCategory,
    makeWorkItem: makeWorkItem,
    parseSingleMessage: parseSingleMessage,
    splitMessages: splitMessages,
    parseZaloBatch: parseZaloBatch,
    normalizeReport: normalizeReport,
    makeId: makeId
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ZaloParser = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
