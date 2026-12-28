// fne-kpi-escalation.js — FNE KPI module (KPI 1–3 + Additional KPI 5)
// Version: v20261228n
// Upload: /sites/FGKA/SiteAssets/fne-kpi-escalation.js (binary overwrite)
// Load AFTER fnetracker.js

(function () {
  var TRACKER = 'FNE Tracker GKLA 23-24';
  var REG_LIST = 'FNE_Stakeholder_Register';
  var TAB = 'score';
  var W_KPI1 = 0.70;
  var W_KPI2 = 0.15;
  var W_KPI3 = 0.15;
  var SELECT_MGR = '';
  var PERIOD_MODE = 'year';
  var PERIOD_YEAR = new Date().getFullYear();
  var PERIOD_QUARTER = Math.floor(new Date().getMonth() / 3) + 1;
  var PERIOD_MONTH = new Date().getMonth() + 1;
  var PERIOD_WEEK = '';
  var DATA_NOTE = '';
  var TRACKER_ITEMS = [];
  var REG_ROWS = [];
  var REG_OK = false;
  var REG_ITEM_TYPE = '';
  var META = {};
  var VERSION_CACHE = {};
  var KPI2_STATE = { loading: false, ready: false, done: 0, total: 0 };
  var VERSIONS_ARMED = false;
  var DRILL = null;
  var KPI_GRID_API = null;
  var KPI_VISIBLE = false;
  var ITEM_FROM_KPI = false;
  var KPI5_ADJ_WEIGHT = 5;

  var TF = {
    REQ_TYPE: 'Sub_x0020_Request_x0020_',
    REQ_STATUS: 'Request_x0020_Status',
    EXP_RFS: 'Expected_x0020_RSF_x0020_Date',
    IMPL_START: 'Implementation_Start_Date',
    COMMENTS: 'Comments_New'
  };

  var ACTIVITY_POINTS = {
    Meeting: 1,
    Training: 2,
    Good_Sales_Approval: 3,
    Good_Customer_Review: 4,
    Bad_Sales_Approval: -3,
    Bad_Customer_Review: -4,
    Escalation: -6
  };

  var RF = {
    Activity_Type: 'Activity_Type',
    FNE_Manager: 'FNE_Manager',
    Project_Item_Id: 'Project_Item_Id',
    FES: 'FES',
    Customer_Name: 'Customer_Name',
    Opened_Date: 'Opened_Date',
    Notes: 'Notes'
  };

  var UAE_HOLIDAYS = {
    '2026-01-01': 1, '2026-05-27': 1, '2026-05-28': 1, '2026-05-29': 1, '2026-06-05': 1,
    '2026-06-06': 1, '2026-06-07': 1, '2026-11-30': 1, '2026-12-01': 1, '2026-12-02': 1,
    '2026-12-03': 1, '2027-01-01': 1
  };

  function $(id) { return document.getElementById(id); }
  function h(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  }
  function syncProjectsFromPage() {
    if (typeof window.fneGetDashboardItems === 'function') {
      var d = window.fneGetDashboardItems();
      if (Array.isArray(d) && d.length) window.ALL_ITEMS = d;
    }
  }
  function projects() {
    syncProjectsFromPage();
    var dash = Array.isArray(window.ALL_ITEMS) ? window.ALL_ITEMS : [];
    if (TRACKER_ITEMS.length >= dash.length && TRACKER_ITEMS.length) return TRACKER_ITEMS;
    return dash.length ? dash : TRACKER_ITEMS;
  }
  function periodBounds() {
    if (PERIOD_MODE === 'all') return null;
    var y = PERIOD_YEAR;
    if (PERIOD_MODE === 'year') return { from: y + '-01-01', to: y + '-12-31' };
    if (PERIOD_MODE === 'quarter') {
      var qm = (PERIOD_QUARTER - 1) * 3;
      var from = y + '-' + pad(qm + 1) + '-01';
      var last = new Date(y, qm + 3, 0);
      return { from: from, to: fmtD(last) };
    }
    if (PERIOD_MODE === 'month') {
      var fromM = y + '-' + pad(PERIOD_MONTH) + '-01';
      var lastM = new Date(y, PERIOD_MONTH, 0);
      return { from: fromM, to: fmtD(lastM) };
    }
    if (PERIOD_MODE === 'week' && PERIOD_WEEK) {
      var mw = PERIOD_WEEK.match(/^(\d{4})-W(\d{1,2})$/);
      if (mw) {
        var yr = parseInt(mw[1], 10);
        var wk = parseInt(mw[2], 10);
        var jan4 = new Date(yr, 0, 4);
        var mon = new Date(jan4);
        mon.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7) + (wk - 1) * 7);
        var sun = new Date(mon);
        sun.setDate(mon.getDate() + 6);
        return { from: fmtD(mon), to: fmtD(sun) };
      }
    }
    return null;
  }
  function expectedRfsOf(item) {
    if (!item) return null;
    return item.expectedRFS || item.Expected_x0020_RSF_x0020_Date || null;
  }
  function itemMatchesPeriod(item) {
    var b = periodBounds();
    if (!b) return true;
    var exp = day(expectedRfsOf(item));
    return !!(exp && exp >= b.from && exp <= b.to);
  }
  function regMatchesPeriod(r) {
    var b = periodBounds();
    if (!b) return true;
    var d = day(r.opened);
    return d && d >= b.from && d <= b.to;
  }
  function scopedProjects() {
    return filterMgr(projects()).filter(itemMatchesPeriod);
  }
  function site() { return window.SP_SITE || 'http://sharedspaces:8081/sites/FGKA'; }
  function pad(x) { return String(x).length < 2 ? '0' + x : String(x); }
  function day(iso) {
    if (iso == null || iso === '' || iso === '—') return null;
    if (typeof window.fneParseSpDate === 'function') {
      var parsed = window.fneParseSpDate(iso);
      if (parsed && /^\d{4}-\d{2}-\d{2}$/.test(parsed)) return parsed;
    }
    if (iso instanceof Date) {
      if (isNaN(iso)) return null;
      return iso.getFullYear() + '-' + pad(iso.getMonth() + 1) + '-' + pad(iso.getDate());
    }
    if (typeof iso === 'object') return day(iso.Value || iso.value || iso.Title || null);
    var s = String(iso).trim();
    if (!s) return null;
    var m = s.match(/\/Date\((-?\d+)/);
    if (m) {
      var dt = new Date(parseInt(m[1], 10));
      if (!isNaN(dt)) return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
    }
    m = s.match(/datetime;#(\d{4}-\d{2}-\d{2})/i);
    if (m) return m[1];
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
    if (m) return m[3] + '-' + pad(m[2]) + '-' + pad(m[1]);
    var d2 = new Date(s);
    if (isNaN(d2)) return null;
    return d2.getFullYear() + '-' + pad(d2.getMonth() + 1) + '-' + pad(d2.getDate());
  }
  function fmt(iso) { return typeof fmtDate === 'function' ? fmtDate(iso) : (day(iso) || '—'); }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseD(ds) {
    if (!ds) return null;
    var p = ds.split('-');
    return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  }
  function fmtD(dt) {
    return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
  }
  function isWorkingDay(ds) {
    var dt = parseD(ds);
    if (!dt) return false;
    var wd = dt.getDay();
    if (wd === 0 || wd === 6) return false;
    if (UAE_HOLIDAYS[ds]) return false;
    return true;
  }
  function addWorkingDays(anchor, n) {
    var dt = parseD(anchor);
    if (!dt || n < 1) return anchor;
    var counted = 0;
    while (counted < n) {
      dt.setDate(dt.getDate() + 1);
      var s = fmtD(dt);
      if (isWorkingDay(s)) counted++;
    }
    return fmtD(dt);
  }
  function choice(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'object' && v.Value != null) return String(v.Value);
    return String(v);
  }
  function statusLo(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function isCompleted(s) { return statusLo(s) === 'completed'; }
  function isInProgress(s) { var x = statusLo(s); return x === 'in progress' || x === 'inprogress'; }
  function isExcludedStatus(s) {
    var x = statusLo(s);
    return x === 'cancelled' || x === 'on hold' || x === 'onhold';
  }
  function isCritical(item) { return String(item.criticalProjects || '').toLowerCase() === 'yes'; }
  function weight(item) { return isCritical(item) ? 1.5 : 1; }
  function canEdit() {
    return window.USER && window.USER.kpiView && String(window.USER.role || '').toLowerCase() !== 'viewer';
  }
  function meta(id) { return META[id] || {}; }

  function overrides() {
    try {
      var o = JSON.parse(localStorage.getItem('fke_kpi_overrides') || '{}');
      return { kpi1: o.kpi1 || {}, kpi2: o.kpi2 || {}, kpi3: o.kpi3 || {} };
    } catch (e) { return { kpi1: {}, kpi2: {}, kpi3: {} }; }
  }
  function setOverride(kpi, itemId, action) {
    var o = overrides();
    if (!o[kpi]) o[kpi] = {};
    if (action === 'clear') delete o[kpi][String(itemId)];
    else o[kpi][String(itemId)] = action;
    localStorage.setItem('fke_kpi_overrides', JSON.stringify(o));
    render();
  }

  function injectCss() {
    var old = $('fkeCss');
    if (old && old.getAttribute('data-v') === '20261228n') return;
    if (old) old.parentNode.removeChild(old);
    var st = document.createElement('style');
    st.id = 'fkeCss';
    st.setAttribute('data-v', '20261228n');
    st.textContent =
      '#fkeRoot{color:var(--t1);padding:.25rem 0 1.5rem}' +
      '#fkeRoot .fke-head h2{margin:0 0 .25rem;font-size:1.2rem;font-weight:800;color:var(--acc)}' +
      '#fkeRoot .fke-head p{margin:0 0 .5rem;font-size:.84rem;color:var(--t2)}' +
      '#fkeRoot .fke-tabs{display:flex;flex-wrap:wrap;gap:.4rem;margin:0 0 1rem}' +
      '#fkeRoot .fke-tabs button{border:0;background:var(--bg-input);color:var(--t1);border-radius:8px;padding:.5rem .95rem;font-weight:600;cursor:pointer;font-size:.82rem}' +
      '#fkeRoot .fke-tabs button.active{background:var(--acc);color:#fff}' +
      '#fkeRoot .fke-score{font-size:1.75rem;font-weight:800;color:var(--acc);margin:.25rem 0}' +
      '#fkeRoot .fke-panel{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:1rem 1.1rem;margin-bottom:1rem;box-shadow:var(--cs)}' +
      '#fkeRoot .fke-panel h3{margin:0 0 .55rem;font-size:.95rem;font-weight:800}' +
      '#fkeRoot .fke-note{font-size:.82rem;color:var(--t2);margin:.35rem 0;line-height:1.45}' +
      '#fkeRoot table.fke{width:100%;border-collapse:collapse;font-size:.78rem}' +
      '#fkeRoot table.fke th,#fkeRoot table.fke td{padding:.45rem .4rem;border-bottom:1px solid var(--border);text-align:left;vertical-align:top}' +
      '#fkeRoot table.fke th{background:var(--bg-secondary);font-weight:700;color:var(--t2)}' +
      '#fkeRoot .ibtn{border:0;background:transparent;color:var(--acc);cursor:pointer;font-weight:700;padding:0 .25rem}' +
      '#fkeRoot .mini{font-size:.7rem;padding:.15rem .4rem;border-radius:6px;border:1px solid var(--border);background:var(--bg-input);cursor:pointer;margin-left:.2rem}' +
      '#fkeRoot label{display:block;font-weight:600;font-size:.78rem;margin:.4rem 0 .15rem}' +
      '#fkeRoot input,#fkeRoot select,#fkeRoot textarea{width:100%;box-sizing:border-box;padding:.45rem .6rem;border:1px solid var(--border);border-radius:7px;background:var(--bg-input);color:var(--t1);font-size:.82rem}' +
      '#fkeRoot .fke-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:.65rem}' +
      '#fkeRoot .badge{display:inline-block;border-radius:8px;padding:.1rem .4rem;font-size:.68rem;font-weight:700}' +
      '#fkeRoot .b-green{background:rgba(34,197,94,.15);color:#16a34a}' +
      '#fkeRoot .b-red{background:rgba(239,68,68,.15);color:#dc2626}' +
      '#fkeRoot .b-amber{background:rgba(245,158,11,.15);color:#d97706}' +
      '#fkeRoot .fke-bar{display:flex;flex-wrap:wrap;gap:.75rem;align-items:flex-end;margin-bottom:.75rem}' +
      '#fkeRoot .export-btn{padding:.45rem .85rem;border-radius:8px;border:0;background:var(--acc);color:#fff;font-weight:600;cursor:pointer;font-size:.8rem}' +
      '#fkeRoot .fke-tiles{display:grid;grid-template-columns:1.3fr repeat(4,minmax(120px,1fr));gap:.7rem;margin:0 0 1rem}' +
      '#fkeRoot .fke-tile{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:.85rem 1rem;box-shadow:var(--cs);cursor:pointer}' +
      '#fkeRoot .fke-tile .lbl{font-size:.68rem;text-transform:uppercase;letter-spacing:.04em;color:var(--t3);font-weight:700}' +
      '#fkeRoot .fke-tile .val{font-size:1.55rem;font-weight:800;color:var(--acc);margin-top:.15rem;line-height:1.1}' +
      '#fkeRoot .fke-tile .sub{font-size:.74rem;color:var(--t2);margin-top:.25rem}' +
      '#fkeRoot .fke-tile.hero .val{font-size:2rem}' +
      '#fkeRoot .fke-formula{background:var(--bg-secondary);border:1px solid var(--border);border-radius:10px;padding:.7rem .9rem;margin:0 0 1rem;font-size:.8rem;color:var(--t2)}' +
      '#fkeRoot .fke-break{scroll-margin-top:1rem}' +
      '#fkeRoot .fke-mgrlink{color:var(--acc);cursor:pointer;font-weight:700;background:none;border:0;padding:0}' +
      '#fkeRoot .fke-chips{display:flex;flex-wrap:wrap;gap:.4rem;margin:.55rem 0 0}' +
      '#fkeRoot .fke-chip{border:1px solid var(--border);background:var(--bg-input);color:var(--t1);border-radius:999px;padding:.28rem .7rem;font-size:.76rem;cursor:pointer}' +
      '#fkeRoot .fke-chip strong{color:var(--acc)}' +
      '#fkeRoot .fke-chip:hover{border-color:var(--border-s)}' +
      '#fkeKpiGrid{height:560px;width:100%;margin-top:.7rem}' +
      '#fkeKpiGrid .ag-cell[col-id="fke_actions"],#fkeKpiGrid .ag-cell[col-id="fke_actions"] .ag-cell-wrapper,#fkeKpiGrid .ag-cell[col-id="fke_actions"] .ag-cell-value{overflow:visible!important;max-width:none!important;text-overflow:clip!important;white-space:nowrap!important}' +
      '#fkeKpiGrid .fke-actions{display:flex;align-items:center;gap:.2rem;white-space:nowrap}' +
      '#fkeKpiGrid .ag-header-cell.fke-rfs-head{background:rgba(37,99,235,.16)!important}' +
      '#fkeKpiGrid .ag-cell.fke-rfs-exp{background:rgba(37,99,235,.12)!important;font-weight:700}' +
      '#fkeKpiGrid .ag-cell.fke-rfs-act{background:rgba(13,148,136,.12)!important;font-weight:700}' +
      '#fkeKpiGrid .ag-cell.fke-rfs-ok{background:rgba(34,197,94,.18)!important;color:#15803d!important;font-weight:700}' +
      '#fkeKpiGrid .ag-cell.fke-rfs-late{background:rgba(239,68,68,.16)!important;color:#dc2626!important;font-weight:700}' +
      '#fkeKpiGrid .ag-cell.fke-rfs-miss{background:rgba(245,158,11,.16)!important;color:#b45309!important;font-weight:700}' +
      '.fne-ag-set-filter{padding:.5rem;min-width:200px;max-width:260px}' +
      '.fne-ag-set-search{width:100%;box-sizing:border-box;margin-bottom:.45rem;padding:.35rem .5rem;border:1px solid var(--border);border-radius:8px;font-size:.75rem;background:var(--bg-card);color:var(--t1)}' +
      '.fne-ag-set-list{max-height:180px;overflow-y:auto;display:flex;flex-direction:column;gap:.2rem}' +
      '.fne-ag-set-option{display:flex;align-items:center;gap:.35rem;font-size:.75rem;cursor:pointer;padding:.15rem 0}' +
      '.fne-ag-set-actions{display:flex;gap:.35rem;margin-top:.45rem}' +
      '.fne-ag-set-actions button{flex:1;padding:.25rem .4rem;font-size:.68rem;font-weight:700;border:1px solid var(--border);border-radius:6px;background:var(--nab);color:var(--acc);cursor:pointer}' +
      '@media(max-width:980px){#fkeRoot .fke-tiles{grid-template-columns:repeat(2,minmax(140px,1fr))}}';
    document.head.appendChild(st);
  }

  function ensureView() {
    var content = document.querySelector('.content');
    var view = $('viewKpiEscalation');
    if (!view && content) {
      view = document.createElement('div');
      view.id = 'viewKpiEscalation';
      view.className = 'dashboard-section';
      content.appendChild(view);
    }
    if (view && !$('fkeRoot')) view.innerHTML = '<div id="fkeRoot"></div>';
    if (view && KPI_VISIBLE) view.style.display = 'block';
    return $('fkeRoot');
  }
  function hideOthers() {
    ['viewDashboard', 'viewAnalytics', 'viewFneForm', 'viewFneList', 'viewFneBulkUpload'].forEach(function (id) {
      var e = $(id);
      if (e) e.style.display = 'none';
    });
    ensureView();
  }

  function mgrFilter() {
    var mgrs = [];
    var seen = {};
    projects().forEach(function (p) {
      if (p.fneManager && p.fneManager !== '—' && !seen[p.fneManager]) {
        seen[p.fneManager] = 1;
        mgrs.push(p.fneManager);
      }
    });
    mgrs.sort();
    var years = [];
    var yNow = new Date().getFullYear();
    for (var y = yNow + 1; y >= yNow - 5; y--) years.push(y);
    var html = '<div class="fke-bar"><div><label>FNE Manager</label><select onchange="fkeSetMgr(this.value)">' +
      '<option value="">Team (all)</option>';
    mgrs.forEach(function (m) {
      html += '<option value="' + h(m) + '"' + (SELECT_MGR === m ? ' selected' : '') + '>' + h(m) + '</option>';
    });
    html += '</select></div><div><label>Period</label><select onchange="fkeSetPeriodMode(this.value)">' +
      ['all:All time', 'year:Year', 'quarter:Quarter', 'month:Month', 'week:Week'].map(function (x) {
        var p = x.split(':');
        return '<option value="' + p[0] + '"' + (PERIOD_MODE === p[0] ? ' selected' : '') + '>' + p[1] + '</option>';
      }).join('') + '</select></div>';
    html += '<div><label>Year</label><select onchange="fkeSetPeriodYear(parseInt(this.value,10))">';
    years.forEach(function (yr) {
      html += '<option value="' + yr + '"' + (PERIOD_YEAR === yr ? ' selected' : '') + '>' + yr + '</option>';
    });
    html += '</select></div>';
    if (PERIOD_MODE === 'quarter') {
      html += '<div><label>Quarter</label><select onchange="fkeSetPeriodQuarter(parseInt(this.value,10))">';
      for (var q = 1; q <= 4; q++) {
        html += '<option value="' + q + '"' + (PERIOD_QUARTER === q ? ' selected' : '') + '>Q' + q + '</option>';
      }
      html += '</select></div>';
    }
    if (PERIOD_MODE === 'month') {
      html += '<div><label>Month</label><select onchange="fkeSetPeriodMonth(parseInt(this.value,10))">';
      for (var mo = 1; mo <= 12; mo++) {
        html += '<option value="' + mo + '"' + (PERIOD_MONTH === mo ? ' selected' : '') + '>' + mo + '</option>';
      }
      html += '</select></div>';
    }
    if (PERIOD_MODE === 'week') {
      html += '<div><label>Week</label><input type="week" value="' + h(PERIOD_WEEK) + '" onchange="fkeSetPeriodWeek(this.value)"></div>';
    }
    var b = periodBounds();
    var btxt = b ? (b.from + ' → ' + b.to) : 'All dates';
    html += '<div><label>Expected RFS Date</label><div class="fke-note" style="margin:0;padding:.4rem 0">' + h(btxt) + '</div></div>';
    html += '<div><button type="button" class="export-btn" onclick="fkeReloadTracker()">Reload tracker data</button></div></div>';
    return html;
  }

  function filterMgr(list) {
    if (!SELECT_MGR) return list;
    return list.filter(function (p) { return p.fneManager === SELECT_MGR; });
  }

  function ovAction(kpi, id, defaultIn) {
    var o = overrides()[kpi][String(id)];
    if (o === 'exclude') return false;
    if (o === 'include') return true;
    return defaultIn;
  }

  function kpi1Row(item) {
    if (isExcludedStatus(item.requestStatus)) return { bucket: 'ignored', inKpi: false };
    var exp = day(expectedRfsOf(item));
    var act = day(item.rfsBaseline);
    var t = today();
    if (isCompleted(item.requestStatus)) {
      if (!exp || !act) return { bucket: 'excluded', inKpi: false };
      if (act <= exp) return { bucket: 'onTime', inKpi: true };
      return { bucket: 'compBreached', inKpi: true };
    }
    if (isInProgress(item.requestStatus)) {
      if (!exp) return { bucket: 'excluded', inKpi: false };
      if (t > exp) return { bucket: 'ipBreached', inKpi: true };
      return { bucket: 'ipOnTime', inKpi: false };
    }
    return { bucket: 'other', inKpi: false };
  }

  function calcKpi1() {
    var o = overrides().kpi1;
    var counts = { onTime: 0, compBreached: 0, ipBreached: 0, ipOnTime: 0, excluded: 0 };
    var wNum = 0, wDen = 0;
    var rows = [];
    scopedProjects().forEach(function (item) {
      var r = kpi1Row(item);
      var defIn = r.inKpi;
      var inKpi = ovAction('kpi1', item.id, defIn);
      if (o[String(item.id)] === 'include' && !defIn && (r.bucket === 'excluded' || r.bucket === 'ipOnTime')) {
        if (r.bucket === 'ipOnTime' && day(expectedRfsOf(item)) && today() > day(expectedRfsOf(item))) {
          r = { bucket: 'ipBreached', inKpi: true };
          inKpi = true;
        } else if (r.bucket === 'excluded' && isCompleted(item.requestStatus)) inKpi = false;
      }
      if (inKpi) {
        var w = weight(item);
        if (r.bucket === 'onTime') { counts.onTime++; wNum += w; wDen += w; }
        else if (r.bucket === 'compBreached') { counts.compBreached++; wDen += w; }
        else if (r.bucket === 'ipBreached') { counts.ipBreached++; wDen += w; }
      } else {
        if (r.bucket === 'excluded') counts.excluded++;
        else if (r.bucket === 'ipOnTime') counts.ipOnTime++;
      }
      rows.push({ item: item, r: r, inKpi: inKpi });
    });
    var den = counts.onTime + counts.compBreached + counts.ipBreached;
    var pct = den ? Math.round((counts.onTime / den) * 1000) / 10 : null;
    var wPct = wDen ? Math.round((wNum / wDen) * 1000) / 10 : null;
    return { counts: counts, pct: pct, wPct: wPct, den: den, num: counts.onTime, rows: rows };
  }

  function fieldVal(v) {
    if (v == null) return '';
    if (typeof v === 'object' && v.results) return '';
    return String(v).trim();
  }

  function versionFieldChanged(a, b, keys) {
    for (var i = 0; i < keys.length; i++) {
      if (fieldVal(a[keys[i]]) !== fieldVal(b[keys[i]])) return true;
    }
    return false;
  }

  function parseVersionDate(created) {
    return day(created);
  }

  function findFirstResponse(versions, anchorDay, mgr) {
    var keys = [TF.REQ_TYPE, TF.REQ_STATUS, TF.EXP_RFS, TF.IMPL_START];
  if (!versions || versions.length < 2) return { date: null, note: 'No version history (need 2+ versions).' };
    var sorted = versions.slice().sort(function (a, b) {
      return new Date(a.Created) - new Date(b.Created);
    });
    for (var i = 1; i < sorted.length; i++) {
      if (!versionFieldChanged(sorted[i - 1], sorted[i], keys)) continue;
      var d = parseVersionDate(sorted[i].Created);
      if (!d || d < anchorDay) continue;
      var ed = sorted[i].Editor;
      var who = ed && ed.Title ? ed.Title : '';
      if (mgr && who) {
        var ml = String(mgr).toLowerCase();
        var wl = who.toLowerCase();
        if (wl.indexOf(ml) < 0 && ml.indexOf(wl.split(' ')[0]) < 0) continue;
      }
      return { date: d, who: who, ver: i };
    }
    return { date: null, note: 'No change to Request Type / Status / Expected RFS / Impl. Start after received date.' };
  }

  function findFirstComment(versions, anchorDay) {
    var keys = [TF.COMMENTS];
    if (!versions || versions.length < 2) return { date: null, note: 'No comment history.' };
    var sorted = versions.slice().sort(function (a, b) { return new Date(a.Created) - new Date(b.Created); });
    for (var i = 1; i < sorted.length; i++) {
      if (!versionFieldChanged(sorted[i - 1], sorted[i], keys)) continue;
      var d = parseVersionDate(sorted[i].Created);
      if (d && d >= anchorDay) return { date: d, ver: i };
    }
    var last = day(sorted[sorted.length - 1][TF.COMMENTS] ? sorted[sorted.length - 1].Created : null);
    return { date: last, note: 'Using latest version only.' };
  }

  function calcKpi2Row(item, versions) {
    if (!item.fneManager || item.fneManager === '—' || !item.startDate) {
      return { inScope: false, reason: 'Missing FNE Manager or Received date.' };
    }
    if (isExcludedStatus(item.requestStatus)) return { inScope: false, reason: 'Cancelled / On Hold.' };
    var anchor = day(item.startDate);
    var due = addWorkingDays(anchor, 1);
    var resp = findFirstResponse(versions, anchor, item.fneManager);
    var met = resp.date && resp.date <= due;
    return {
      inScope: true, anchor: anchor, due: due, response: resp.date, met: met,
      detail: 'Received ' + fmt(item.startDate) + '. Due (1 working day): ' + due + '. ' +
        (resp.date ? ('First field change: ' + resp.date + (resp.who ? ' by ' + resp.who : '')) : resp.note)
    };
  }

  function commentChangeDays(versions) {
    var days = [];
    var seen = {};
    if (!versions || !versions.length) return days;
    var sorted = versions.slice().sort(function (a, b) { return new Date(a.Created) - new Date(b.Created); });
    var firstComment = fieldVal(sorted[0][TF.COMMENTS]);
    if (firstComment) {
      var firstDay = parseVersionDate(sorted[0].Created);
      if (firstDay) { days.push(firstDay); seen[firstDay] = 1; }
    }
    for (var i = 1; i < sorted.length; i++) {
      if (!versionFieldChanged(sorted[i - 1], sorted[i], [TF.COMMENTS])) continue;
      var d = parseVersionDate(sorted[i].Created);
      if (d && !seen[d]) { days.push(d); seen[d] = 1; }
    }
    return days;
  }
  function kpi3EndDay(item, versions) {
    if (isCompleted(item.requestStatus)) {
      var act = day(item.rfsBaseline);
      if (act) return act;
      var mod = day(meta(item.id).modified);
      if (mod) return mod;
      if (versions && versions.length) {
        var last = versions.slice().sort(function (a, b) { return new Date(a.Created) - new Date(b.Created); });
        var vd = parseVersionDate(last[last.length - 1].Created);
        if (vd) return vd;
      }
    }
    return today();
  }
  function calcKpi3Row(item, versions) {
    if (isExcludedStatus(item.requestStatus)) return { inScope: false, reason: 'Cancelled / On Hold.' };
    if (!item.fneManager || item.fneManager === '—') return { inScope: false, reason: 'No FNE Manager.' };
    var start = day(item.startDate) || day(meta(item.id).created);
    if (!start) return { inScope: false, reason: 'Missing Received date.' };
    var end = kpi3EndDay(item, versions);
    if (end < start) end = start;
    var comments = commentChangeDays(versions).filter(function (d) { return d >= start && d <= end; });
    var lastComment = comments.length ? comments[comments.length - 1] : null;
    var points = [start].concat(comments);
    if (points[points.length - 1] !== end) points.push(end);
    var met = true;
    var missFrom = start;
    var due = addWorkingDays(start, 3);
    for (var i = 1; i < points.length; i++) {
      var fromDay = points[i - 1];
      var nextDue = addWorkingDays(fromDay, 3);
      if (points[i] > nextDue) {
        met = false;
        missFrom = fromDay;
        due = nextDue;
        break;
      }
      missFrom = fromDay;
      due = nextDue;
    }
    return {
      inScope: true,
      lastComment: lastComment,
      anchor: missFrom,
      due: due,
      end: end,
      met: met,
      detail: (lastComment ? ('Last comment ' + lastComment + '. ') : 'No comment in version history. ') +
        'Checked ' + start + ' to ' + end + '. Next comment due by ' + due + ' (3 working days).'
    };
  }

  function loadVersions(itemId, cb) {
    if (VERSION_CACHE[itemId]) { cb(null, VERSION_CACHE[itemId]); return; }
    if (typeof spGet !== 'function') { cb('no spGet'); return; }
    var url = site() + "/_api/web/lists/getbytitle('" + encodeURIComponent(TRACKER) + "')/items(" + itemId +
      ")/versions?$select=Created," + TF.REQ_TYPE + ',' + TF.REQ_STATUS + ',' + TF.EXP_RFS + ',' + TF.IMPL_START + ',' +
      TF.COMMENTS + '&$expand=Editor&$top=200&$orderby=Created asc';
    spGet(url, function (err, data) {
      var list = (!err && data && data.d && data.d.results) ? data.d.results : [];
      VERSION_CACHE[itemId] = list;
      cb(err, list);
    });
  }

  function preloadVersions(ids, done) {
    var i = 0;
    var active = 0;
    var limit = 8;
    KPI2_STATE.total = ids.length;
    KPI2_STATE.done = 0;
    function pump() {
      if (i >= ids.length && active === 0) { done(); return; }
      while (active < limit && i < ids.length) {
        (function (id) {
          active++;
          loadVersions(id, function () {
            active--;
            KPI2_STATE.done++;
            if (KPI2_STATE.done % 25 === 0 || KPI2_STATE.done === ids.length) {
              var note = document.getElementById('fkeVerNote');
              if (note) note.textContent = 'Checking version history ' + KPI2_STATE.done + ' / ' + ids.length + '…';
              else if (KPI_VISIBLE && !DRILL) render();
            }
            pump();
          });
        })(ids[i++]);
      }
    }
    if (!ids.length) { done(); return; }
    pump();
  }

  function calcKpi2() {
    var met = 0, total = 0, rows = [];
    var ids = [];
    scopedProjects().forEach(function (item) {
      var def = item.fneManager && item.fneManager !== '—' && item.startDate && !isExcludedStatus(item.requestStatus);
      if (!ovAction('kpi2', item.id, def)) return;
      var v = VERSION_CACHE[item.id];
      var row = calcKpi2Row(item, v);
      if (!row.inScope) {
        if (overrides().kpi2[String(item.id)] === 'include') row.inScope = true;
        else return;
      }
      if (!v) {
        ids.push(item.id);
        rows.push({ item: item, row: row, pending: true });
        return;
      }
      total++;
      if (row.met) met++;
      rows.push({ item: item, row: row });
    });
    return { met: met, total: total, pct: total ? Math.round((met / total) * 1000) / 10 : null, rows: rows, pending: ids };
  }

  function calcKpi3() {
    var met = 0, total = 0, rows = [];
    var ids = [];
    scopedProjects().forEach(function (item) {
      var def = !isExcludedStatus(item.requestStatus) && item.fneManager && item.fneManager !== '—' && (item.startDate || meta(item.id).created);
      if (!ovAction('kpi3', item.id, def)) return;
      var v = VERSION_CACHE[item.id];
      var row = calcKpi3Row(item, v);
      if (!row.inScope) return;
      if (!v) {
        ids.push(item.id);
        rows.push({ item: item, row: row, pending: true });
        return;
      }
      total++;
      if (row.met) met++;
      rows.push({ item: item, row: row });
    });
    return { met: met, total: total, pct: total ? Math.round((met / total) * 1000) / 10 : null, rows: rows, pending: ids };
  }

  function mapReg(it) {
    var t = choice(it[RF.Activity_Type]);
    return {
      id: it.Id,
      type: t,
      mgr: it[RF.FNE_Manager] || '',
      projectId: parseInt(it[RF.Project_Item_Id], 10) || 0,
      fes: it[RF.FES] || '',
      customer: it[RF.Customer_Name] || '',
      opened: it[RF.Opened_Date],
      notes: it[RF.Notes] || '',
      points: ACTIVITY_POINTS[t] != null ? ACTIVITY_POINTS[t] : 0
    };
  }

  function calcKpi5(mgr) {
    var rows = REG_ROWS.filter(function (r) {
      if (mgr && r.mgr !== mgr) return false;
      return regMatchesPeriod(r);
    });
    if (!REG_OK) return { adjustment: 0, score: null, raw: 0, rows: [], skipped: true, note: 'Stakeholder list not present — not counted.' };
    if (!rows.length) return { adjustment: 0, score: null, raw: 0, rows: [], note: 'No activities logged — no bonus or penalty.' };
    var onlyEsc = rows.every(function (r) { return r.type === 'Escalation'; });
    if (onlyEsc) return { adjustment: -KPI5_ADJ_WEIGHT, score: 0, raw: 0, rows: rows, note: 'Only escalations — full −' + KPI5_ADJ_WEIGHT + ' on overall.' };
    var raw = 0;
    rows.forEach(function (r) { raw += r.points; });
    var score = Math.max(0, Math.min(100, 50 + raw));
    var adj = Math.round((score / 100) * KPI5_ADJ_WEIGHT * 100) / 100;
    return { adjustment: adj, score: score, raw: raw, rows: rows, note: 'Score ' + score + '/100 → +' + adj + ' (max +' + KPI5_ADJ_WEIGHT + ').' };
  }

  function pctStr(v) { return v == null ? '—' : v + '%'; }
  function frac(m, t) { return t ? (m + ' / ' + t) : '—'; }
  function withMgr(mgr, fn) {
    var prev = SELECT_MGR;
    SELECT_MGR = mgr || '';
    var out = fn();
    SELECT_MGR = prev;
    return out;
  }
  function listManagers() {
    var mgrs = [];
    var seen = {};
    projects().forEach(function (p) {
      if (p.fneManager && p.fneManager !== '—' && !seen[p.fneManager]) {
        seen[p.fneManager] = 1;
        mgrs.push(p.fneManager);
      }
    });
    REG_ROWS.forEach(function (r) {
      if (r.mgr && !seen[r.mgr]) { seen[r.mgr] = 1; mgrs.push(r.mgr); }
    });
    mgrs.sort();
    return mgrs;
  }
  function calcOverall() {
    var k1 = calcKpi1();
    var k2 = calcKpi2();
    var k3 = calcKpi3();
    var k5 = calcKpi5(SELECT_MGR || '');
    var p1 = k1.wPct != null ? k1.wPct : k1.pct;
    var parts = [];
    var wSum = 0;
    var acc = 0;
    if (p1 != null) { parts.push({ w: W_KPI1, v: p1 }); wSum += W_KPI1; acc += p1 * W_KPI1; }
    if (k2.pct != null) { parts.push({ w: W_KPI2, v: k2.pct }); wSum += W_KPI2; acc += k2.pct * W_KPI2; }
    if (k3.pct != null) { parts.push({ w: W_KPI3, v: k3.pct }); wSum += W_KPI3; acc += k3.pct * W_KPI3; }
    var core = wSum ? Math.round((acc / wSum) * 10) / 10 : null;
    var overall = core == null ? null : Math.round((core + k5.adjustment) * 10) / 10;
    return { k1: k1, k2: k2, k3: k3, k5: k5, p1: p1, core: core, overall: overall };
  }
  function jumpTo(id) {
    var el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function rowActions(kpi, id) {
    return '<div class="fke-actions">' +
      '<button type="button" class="ibtn" title="Open tracker item" onclick="fkeOpenItem(' + id + ')">(i)</button>' +
      '<button type="button" class="mini" onclick="fkeOv(\'' + kpi + '\',' + id + ',\'exclude\')">Ignore</button>' +
      '<button type="button" class="mini" onclick="fkeOv(\'' + kpi + '\',' + id + ',\'include\')">Include</button>' +
      '</div>';
  }

  function chip(label, count, kpi, key) {
    return '<button type="button" class="fke-chip" onclick="fkeDrill(\'' + kpi + '\',\'' + key + '\')">' +
      h(label) + ' <strong>' + count + '</strong></button>';
  }

  function renderKpi1() {
    var k = calcKpi1();
    return '<div class="fke-panel fke-break" id="fkeKpi1"><h3>KPI 1 — On-time delivery · 70%</h3>' +
      '<p class="fke-note">On-time completed ÷ (on-time + completed late + in-progress late). Click a count to open only those projects.</p>' +
      '<div class="fke-score">' + pctStr(k.wPct != null ? k.wPct : k.pct) +
      ' <span style="font-size:.9rem;font-weight:600">plain ' + pctStr(k.pct) + ' · ' + frac(k.num, k.den) + '</span></div>' +
      '<div class="fke-chips">' +
      chip('On time', k.counts.onTime, 'kpi1', 'onTime') +
      chip('Completed late', k.counts.compBreached, 'kpi1', 'compBreached') +
      chip('In progress late', k.counts.ipBreached, 'kpi1', 'ipBreached') +
      chip('In progress on time', k.counts.ipOnTime, 'kpi1', 'ipOnTime') +
      chip('Excluded', k.counts.excluded, 'kpi1', 'excluded') +
      '</div></div>';
  }

  function versionScopeReady() {
    return VERSIONS_ARMED || !!SELECT_MGR || PERIOD_MODE !== 'all';
  }

  function renderKpi2() {
    var k = calcKpi2();
    if (!versionScopeReady()) {
      return '<div class="fke-panel fke-break" id="fkeKpi2"><h3>KPI 2 — Feasibility response · 15%</h3>' +
        '<p class="fke-note">This check reads version history. Pick a manager or a period first, or calculate the current team filter.</p>' +
        '<button type="button" class="export-btn" onclick="fkeArmVersions()">Calculate KPI 2 and 3</button></div>';
    }
    var loadNote = k.pending.length
      ? '<p class="fke-note" id="fkeVerNote">Checking version history ' + KPI2_STATE.done + ' / ' + (KPI2_STATE.total || k.pending.length) + '…</p>'
      : '';
    var missed = k.total - k.met;
    return '<div class="fke-panel fke-break" id="fkeKpi2"><h3>KPI 2 — Feasibility response · 15%</h3>' +
      '<p class="fke-note">Respond within 1 UAE working day. Click a count to open only those projects.</p>' +
      loadNote + '<div class="fke-score">' + (k.pending.length && !k.total ? '…' : pctStr(k.pct)) +
      ' <span style="font-size:.9rem;font-weight:600">(' + frac(k.met, k.total) + ')</span></div>' +
      '<div class="fke-chips">' +
      chip('Responded on time', k.met, 'kpi2', 'met') +
      chip('Missed', missed < 0 ? 0 : missed, 'kpi2', 'miss') +
      '</div></div>';
  }

  function renderKpi3() {
    var k = calcKpi3();
    if (!versionScopeReady()) {
      return '<div class="fke-panel fke-break" id="fkeKpi3"><h3>KPI 3 — Comment cadence · 15%</h3>' +
        '<p class="fke-note">Comment history is checked after you pick a manager or period, or after Calculate.</p></div>';
    }
    var missed = k.total - k.met;
    return '<div class="fke-panel fke-break" id="fkeKpi3"><h3>KPI 3 — Comment cadence · 15%</h3>' +
      '<p class="fke-note">Every in-scope project, including completed, needs a comment at least every 3 UAE working days. Click a count to open only those projects.</p>' +
      '<div class="fke-score">' + (k.pending.length && !k.total ? '…' : pctStr(k.pct)) +
      ' <span style="font-size:.9rem;font-weight:600">(' + frac(k.met, k.total) + ')</span></div>' +
      '<div class="fke-chips">' +
      chip('On cadence', k.met, 'kpi3', 'met') +
      chip('Missed cadence', missed < 0 ? 0 : missed, 'kpi3', 'miss') +
      '</div></div>';
  }

  function renderKpi5() {
    var k = calcKpi5(SELECT_MGR || '');
    return '<div class="fke-panel fke-break" id="fkeKpi5"><h3>Additional KPI — stakeholder overlay</h3>' +
      '<p class="fke-note">' + h(k.note) + '</p>' +
      '<div class="fke-score">' + (k.skipped ? '—' : ((k.adjustment > 0 ? '+' : '') + k.adjustment)) + '</div>' +
      (k.skipped ? '' : '<div class="fke-chips">' + chip('Logged rows', k.rows.length, 'kpi5', 'all') + '</div>') +
      '</div>';
  }

  function drillRows() {
    if (!DRILL) return [];
    var out = [];
    if (DRILL.kpi === 'kpi1') {
      calcKpi1().rows.forEach(function (x) {
        if (DRILL.key === 'inKpi' && !x.inKpi) return;
        if (DRILL.key !== 'inKpi' && x.r.bucket !== DRILL.key) return;
        var p = x.item;
        out.push({
          id: p.id,
          fneManager: p.fneManager || '—',
          customerName: p.customerName || '—',
          requestStatus: p.requestStatus || '—',
          bucket: x.r.bucket,
          inKpi: x.inKpi ? 'Yes' : 'No',
          expectedRFS: day(expectedRfsOf(p)) || '',
          rfsBaseline: day(p.rfsBaseline) || '',
          criticalProjects: p.criticalProjects || '—',
          startDate: day(p.startDate) || '',
          kpi: 'kpi1'
        });
      });
    } else if (DRILL.kpi === 'kpi2') {
      calcKpi2().rows.forEach(function (x) {
        if (x.pending) return;
        if (DRILL.key === 'met' && !x.row.met) return;
        if (DRILL.key === 'miss' && x.row.met) return;
        var p = x.item;
        out.push({
          id: p.id,
          fneManager: p.fneManager || '—',
          customerName: p.customerName || '—',
          requestStatus: p.requestStatus || '—',
          startDate: day(p.startDate) || '',
          expectedRFS: day(expectedRfsOf(p)) || '',
          rfsBaseline: day(p.rfsBaseline) || '',
          due: x.row.due || '',
          response: x.row.response || '',
          met: x.row.met ? 'Yes' : 'No',
          inKpi: 'Yes',
          kpi: 'kpi2'
        });
      });
    } else if (DRILL.kpi === 'kpi3') {
      calcKpi3().rows.forEach(function (x) {
        if (x.pending) return;
        if (DRILL.key === 'met' && !x.row.met) return;
        if (DRILL.key === 'miss' && x.row.met) return;
        var p = x.item;
        out.push({
          id: p.id,
          fneManager: p.fneManager || '—',
          customerName: p.customerName || '—',
          requestStatus: p.requestStatus || '—',
          lastComment: x.row.lastComment || '',
          expectedRFS: day(expectedRfsOf(p)) || '',
          rfsBaseline: day(p.rfsBaseline) || '',
          due: x.row.due || '',
          met: x.row.met ? 'Yes' : 'No',
          inKpi: 'Yes',
          kpi: 'kpi3'
        });
      });
    } else if (DRILL.kpi === 'kpi5') {
      calcKpi5(SELECT_MGR || '').rows.forEach(function (r) {
        out.push({
          id: r.projectId || r.id,
          projectId: r.projectId || 0,
          opened: day(r.opened) || '',
          fneManager: r.mgr || '—',
          type: r.type || '—',
          points: r.points,
          customerName: r.customer || r.fes || '—',
          notes: r.notes || '',
          kpi: 'kpi5'
        });
      });
    }
    return out;
  }

  function kpiActionRenderer(params) {
    var row = params.data || {};
    var wrap = document.createElement('div');
    if (row.kpi === 'kpi5') {
      if (row.projectId) wrap.innerHTML = '<button type="button" class="ibtn" onclick="fkeOpenItem(' + row.projectId + ')">(i)</button>';
      return wrap;
    }
    wrap.innerHTML = rowActions(row.kpi, row.id);
    return wrap;
  }

  function rfsTone(row, kind) {
    var exp = day(row && row.expectedRFS);
    var act = day(row && row.rfsBaseline);
    var status = String((row && row.requestStatus) || '').toLowerCase();
    var completed = status.indexOf('complet') >= 0;
    var inProg = status.indexOf('progress') >= 0;
    if (kind === 'expected') {
      if (!exp) return 'fke-rfs-miss';
      if (completed && act && act > exp) return 'fke-rfs-late';
      if (inProg && today() > exp) return 'fke-rfs-late';
      if (completed && act && act <= exp) return 'fke-rfs-ok';
      return 'fke-rfs-exp';
    }
    if (!act) return 'fke-rfs-miss';
    if (exp && act > exp) return 'fke-rfs-late';
    if (exp && act <= exp) return 'fke-rfs-ok';
    return 'fke-rfs-act';
  }

  function kpiSetFilter() {
    return window.FneSetColumnFilter || null;
  }

  function kpiCols() {
    var setF = kpiSetFilter();
    function ms(col) {
      if (setF) col.filter = setF;
      else col.filter = true;
      return col;
    }
    function dt(col) {
      col.filter = 'agDateColumnFilter';
      col.valueFormatter = function (p) { return p.value ? fmt(p.value) : '—'; };
      col.filterParams = {
        comparator: function (filterDate, cellValue) {
          var d = day(cellValue);
          if (!d) return -1;
          var cell = parseD(d);
          if (!cell) return -1;
          if (cell < filterDate) return -1;
          if (cell > filterDate) return 1;
          return 0;
        },
        browserDatePicker: true
      };
      if (col.field === 'expectedRFS' || col.field === 'rfsBaseline') {
        col.headerClass = 'fke-rfs-head';
        col.cellClass = function (p) { return rfsTone(p.data, col.field === 'expectedRFS' ? 'expected' : 'actual'); };
        col.minWidth = col.field === 'expectedRFS' ? 155 : 150;
      }
      return col;
    }
    var action = {
      headerName: 'Actions',
      colId: 'fke_actions',
      width: 230,
      minWidth: 220,
      pinned: 'left',
      lockPinned: true,
      lockPosition: 'left',
      suppressSizeToFit: true,
      sortable: false,
      filter: false,
      cellRenderer: kpiActionRenderer,
      cellStyle: { overflow: 'visible', textOverflow: 'clip', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' }
    };
    if (DRILL.kpi === 'kpi5') {
      return [
        action,
        dt({ field: 'opened', headerName: 'Date', width: 120 }),
        ms({ field: 'fneManager', headerName: 'FNE Manager', width: 160 }),
        ms({ field: 'type', headerName: 'Type', width: 180 }),
        { field: 'points', headerName: 'Points', width: 100, filter: 'agNumberColumnFilter' },
        ms({ field: 'customerName', headerName: 'Customer / FES', width: 200 }),
        { field: 'notes', headerName: 'Notes', width: 260, filter: true }
      ];
    }
    var cols = [
      action,
      { field: 'id', headerName: 'ID', width: 80, pinned: 'left', filter: 'agNumberColumnFilter' },
      ms({ field: 'fneManager', headerName: 'FNE Manager', width: 160 }),
      ms({ field: 'customerName', headerName: 'Customer Name', width: 220 }),
      ms({ field: 'requestStatus', headerName: 'Request Status', width: 140 })
    ];
    if (DRILL.kpi === 'kpi1') {
      cols.push(
        ms({ field: 'bucket', headerName: 'KPI bucket', width: 150 }),
        ms({ field: 'inKpi', headerName: 'In KPI %', width: 110 }),
        dt({ field: 'expectedRFS', headerName: 'Expected RFS Date', width: 160 }),
        dt({ field: 'rfsBaseline', headerName: 'Actual RFS Date', width: 150 }),
        ms({ field: 'criticalProjects', headerName: 'Critical', width: 110 }),
        dt({ field: 'startDate', headerName: 'Received Date', width: 140 })
      );
    } else if (DRILL.kpi === 'kpi2') {
      cols.push(
        dt({ field: 'startDate', headerName: 'Received Date', width: 140 }),
        dt({ field: 'expectedRFS', headerName: 'Expected RFS Date', width: 160 }),
        dt({ field: 'rfsBaseline', headerName: 'Actual RFS Date', width: 150 }),
        dt({ field: 'due', headerName: 'Due', width: 120 }),
        dt({ field: 'response', headerName: 'First response', width: 140 }),
        ms({ field: 'met', headerName: 'Met', width: 90 })
      );
    } else {
      cols.push(
        dt({ field: 'lastComment', headerName: 'Last comment', width: 140 }),
        dt({ field: 'expectedRFS', headerName: 'Expected RFS Date', width: 160 }),
        dt({ field: 'rfsBaseline', headerName: 'Actual RFS Date', width: 150 }),
        dt({ field: 'due', headerName: 'Due by', width: 120 }),
        ms({ field: 'met', headerName: 'Met', width: 90 })
      );
    }
    return cols;
  }

  function mountKpiGrid() {
    var el = document.getElementById('fkeKpiGrid');
    if (!el) return;
    if (typeof agGrid === 'undefined') {
      el.innerHTML = '<p class="fke-note">AG Grid is not loaded on this page.</p>';
      return;
    }
    if (KPI_GRID_API) {
      try { KPI_GRID_API.destroy(); } catch (e) {}
      KPI_GRID_API = null;
    }
    el.innerHTML = '';
    KPI_GRID_API = agGrid.createGrid(el, {
      columnDefs: kpiCols(),
      rowData: drillRows(),
      defaultColDef: {
        sortable: true,
        filter: true,
        resizable: true,
        cellStyle: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
      },
      pagination: true,
      paginationPageSize: 50,
      paginationPageSizeSelector: [25, 50, 100, 250],
      rowHeight: 42,
      headerHeight: 46,
      animateRows: true,
      enableCellTextSelection: true,
      onRowDoubleClicked: function (ev) {
        if (!ev.data) return;
        var id = ev.data.projectId || ev.data.id;
        if (id) window.fkeOpenItem(id);
      }
    });
  }

  function renderDrill() {
    if (!DRILL) return '';
    var n = drillRows().length;
    return '<div class="fke-panel" id="fkeDrill"><h3>Filtered list · ' + h(DRILL.kpi.toUpperCase() + ' · ' + DRILL.key) + '</h3>' +
      '<p class="fke-note">' + n + ' rows. Use the column filter menu to multi-select values, same as Tracker List. (i) or double-click opens the tracker item in a separate window.</p>' +
      '<button type="button" class="export-btn" onclick="fkeClearDrill()">Back to scorecard</button>' +
      '<div id="fkeKpiGrid" class="ag-theme-alpine"></div></div>';
  }

  function renderScoreboard() {
    var html = '<div class="fke-panel"><h3>People scoreboard</h3>' +
      '<p class="fke-note">Same filters. Click a manager to lock the page to that person.</p>' +
      '<div class="scroll"><table class="fke"><thead><tr><th>FNE Manager</th><th>KPI 1</th><th>KPI 2</th><th>KPI 3</th><th>Additional</th><th>Overall</th></tr></thead><tbody>';
    listManagers().forEach(function (m) {
      var o = withMgr(m, calcOverall);
      html += '<tr><td><button type="button" class="fke-mgrlink" onclick="fkeSetMgr(\'' + h(m).replace(/'/g, '&#39;') + '\')">' + h(m) + '</button></td>' +
        '<td>' + pctStr(o.p1) + ' <span class="fke-note">' + frac(o.k1.num, o.k1.den) + '</span></td>' +
        '<td>' + pctStr(o.k2.pct) + ' <span class="fke-note">' + frac(o.k2.met, o.k2.total) + '</span></td>' +
        '<td>' + pctStr(o.k3.pct) + ' <span class="fke-note">' + frac(o.k3.met, o.k3.total) + '</span></td>' +
        '<td>' + (o.k5.skipped ? '—' : ((o.k5.adjustment > 0 ? '+' : '') + o.k5.adjustment)) + '</td>' +
        '<td><strong>' + (o.overall == null ? '—' : o.overall) + '</strong></td></tr>';
    });
    if (!listManagers().length) html += '<tr><td colspan="6">No managers loaded yet.</td></tr>';
    return html + '</tbody></table></div></div>';
  }

  function renderTiles(o) {
    var who = SELECT_MGR || 'Team';
    return '<div class="fke-formula">Overall for <strong>' + h(who) + '</strong> = ' +
      'KPI 1 × 70% + KPI 2 × 15% + KPI 3 × 15%, then Additional KPI overlay. ' +
      'Core ' + (o.core == null ? '—' : o.core) +
      (o.k5.skipped ? ' · Additional KPI not counted' : (' · overlay ' + (o.k5.adjustment > 0 ? '+' : '') + o.k5.adjustment)) +
      ' · overall <strong>' + (o.overall == null ? '—' : o.overall) + '</strong></div>' +
      '<div class="fke-tiles">' +
      '<div class="fke-tile hero" onclick="fkeJump(\'fkeKpi1\')"><div class="lbl">Overall</div><div class="val">' +
      (o.overall == null ? '—' : o.overall) + '</div><div class="sub">' + h(who) + ' · core ' + (o.core == null ? '—' : o.core) + '</div></div>' +
      '<div class="fke-tile" onclick="fkeJump(\'fkeKpi1\')"><div class="lbl">KPI 1 Delivery · 70%</div><div class="val">' + pctStr(o.p1) +
      '</div><div class="sub">' + frac(o.k1.num, o.k1.den) + ' · click a count below</div></div>' +
      '<div class="fke-tile" onclick="fkeJump(\'fkeKpi2\')"><div class="lbl">KPI 2 Feasibility · 15%</div><div class="val">' + pctStr(o.k2.pct) +
      '</div><div class="sub">' + frac(o.k2.met, o.k2.total) + ' in 1 working day</div></div>' +
      '<div class="fke-tile" onclick="fkeJump(\'fkeKpi3\')"><div class="lbl">KPI 3 Comments · 15%</div><div class="val">' + pctStr(o.k3.pct) +
      '</div><div class="sub">' + frac(o.k3.met, o.k3.total) + ' on cadence</div></div>' +
      '<div class="fke-tile" onclick="fkeJump(\'fkeKpi5\')"><div class="lbl">Additional KPI</div><div class="val">' +
      (o.k5.skipped ? '—' : ((o.k5.adjustment > 0 ? '+' : '') + o.k5.adjustment)) +
      '</div><div class="sub">' + (o.k5.skipped ? 'list not created — not counted' : 'overlay on overall') + '</div></div>' +
      '</div>';
  }

  function renderScorecard() {
    var o = calcOverall();
    if (DRILL) return renderDrill();
    var html = renderTiles(o);
    if (!SELECT_MGR) html += renderScoreboard();
    html += renderKpi1() + renderKpi2() + renderKpi3() + renderKpi5();
    return html;
  }

  function renderAdd() {
    var opts = '<option value="">Project (optional)</option>';
    projects().slice(0, 2000).forEach(function (p) {
      opts += '<option value="' + p.id + '">' + p.id + ' — ' + h(p.customerName) + '</option>';
    });
    var types = Object.keys(ACTIVITY_POINTS);
    var typeOpts = types.map(function (t) { return '<option value="' + t + '">' + t.replace(/_/g, ' ') + ' (' + ACTIVITY_POINTS[t] + ')</option>'; }).join('');
    var form = !canEdit()
      ? '<div class="fke-panel"><p class="fke-note">Read-only — cannot add activities.</p></div>'
      : '<div class="fke-panel"><h3>Log activity or escalation</h3>' +
        '<p class="fke-note">One list for meetings, training, sales approval, customer review, and escalations. This feeds the Additional KPI on the scorecard.</p>' +
        '<form onsubmit="return fkeSaveReg(event)"><div class="fke-grid">' +
        '<div><label>Activity type</label><select name="activityType" required>' + typeOpts + '</select></div>' +
        '<div><label>FNE Manager</label><input name="fneManager" required placeholder="FNE Manager name" value="' + h(SELECT_MGR) + '"></div>' +
        '<div><label>Date</label><input type="date" name="openedDate" required></div>' +
        '<div><label>Project</label><select name="projectId" onchange="fkePickProj(this)">' + opts + '</select></div>' +
        '<div><label>FES</label><input name="fes" id="fkeRegFes"></div>' +
        '<div><label>Customer</label><input name="customer" id="fkeRegCust"></div>' +
        '</div><label>Notes</label><textarea name="notes" rows="3"></textarea>' +
        '<button type="submit" class="export-btn" style="margin-top:.75rem">Save to register</button></form></div>';
    var html = form + '<div class="fke-panel"><h3>Logged rows</h3>' +
      '<div class="scroll"><table class="fke"><thead><tr><th>Date</th><th>Manager</th><th>Type</th><th>Points</th><th>Customer / FES</th><th>Notes</th></tr></thead><tbody>';
    var show = REG_ROWS.filter(function (r) { return (!SELECT_MGR || r.mgr === SELECT_MGR) && regMatchesPeriod(r); });
    if (!show.length) html += '<tr><td colspan="6">No rows yet. Create list <strong>FNE_Stakeholder_Register</strong> if save fails.</td></tr>';
    show.forEach(function (r) {
      html += '<tr><td>' + fmt(r.opened) + '</td><td>' + h(r.mgr) + '</td><td>' + h(r.type) + '</td><td>' + r.points +
        '</td><td>' + h(r.customer || r.fes) + '</td><td>' + h(r.notes) + '</td></tr>';
    });
    return html + '</tbody></table></div></div>';
  }

  function tabsHtml() {
    var tabs = [
      ['score', 'Scorecard'],
      ['log', 'Log activity']
    ];
    var out = '<nav class="fke-tabs">';
    tabs.forEach(function (t) {
      out += '<button type="button" class="' + (TAB === t[0] ? 'active' : '') + '" onclick="fkeSetTab(\'' + t[0] + '\')">' + t[1] + '</button>';
    });
    return out + '</nav>';
  }

  function headHtml() {
    var u = window.USER || {};
    var n = projects().length;
    var scoped = scopedProjects().length;
    var warn = '';
    if (!n) {
      warn = '<p class="fke-note" style="color:#d97706"><strong>No tracker projects loaded.</strong> ' +
        h(DATA_NOTE || 'Click <em>Reload tracker data</em> or open Dashboard first, then return here.') + '</p>';
    } else if (scoped === 0 && PERIOD_MODE !== 'all') {
      warn = '<p class="fke-note" style="color:#d97706">No projects in this period filter. Try All time or widen the range.</p>';
    }
    return '<div class="fke-head"><h2>FNE KPI scorecard</h2><p>Scores first. Click a count to open only those projects. (i) opens the tracker item in a separate window.</p>' +
      '<p class="fke-note">' + h(u.name || '') + (u.role ? ' · ' + h(u.role) : '') +
      ' · <strong>' + scoped + '</strong> projects in view (' + n + ' loaded)</p>' + warn + '</div>';
  }

  function render() {
    try {
      injectCss();
      var root = ensureView();
      if (!root) {
        var v = $('viewKpiEscalation');
        if (v) {
          v.style.display = 'block';
          v.innerHTML = '<p class="fke-note" style="padding:1rem">KPI container missing #fkeRoot.</p>';
        }
        return;
      }
      var html = headHtml() + mgrFilter() + tabsHtml();
      if (TAB === 'log') html += renderAdd();
      else html += renderScorecard();
      root.innerHTML = html;
      if (DRILL && TAB !== 'log') mountKpiGrid();
    } catch (err) {
      var rootE = $('fkeRoot');
      if (rootE) rootE.innerHTML = '<div class="fke-panel"><h3>KPI render error</h3><pre>' + h(err.message || err) + '</pre></div>';
      console.error(err);
    }
  }

  function mapTrackerItem(it) {
    function cv(v) {
      if (v == null || v === '') return '—';
      if (typeof v === 'object' && v.Value != null) return String(v.Value);
      return String(v);
    }
    var act = it.RFS_x0020_Baseline || null;
    if (typeof window.fnePickActualRfs === 'function') {
      try { act = window.fnePickActualRfs(it) || act; } catch (e) {}
    }
    return {
      id: it.Id,
      startDate: it.Recived_x0020_Date || null,
      expectedRFS: it.Expected_x0020_RSF_x0020_Date || null,
      rfsBaseline: act,
      requestStatus: cv(it.Request_x0020_Status),
      fneManager: cv(it.FNEManager),
      criticalProjects: cv(it.Critical_x0020_Projects),
      customerName: cv(it.Customer_x0020_Name),
      subRequest: cv(it.Sub_x0020_Request_x0020_),
      implStart: it.Implementation_Start_Date || null,
      fesRef: it.FESShortfalReference || '—',
      bidRef: it.BidRef || '—'
    };
  }

  function loadTrackerDirect(cb) {
    if (typeof spGet !== 'function') {
      DATA_NOTE = 'SharePoint helper spGet is missing on this page.';
      if (cb) cb();
      return;
    }
    var sel = [
      'Id', 'Title', 'Created', 'Modified',
      'Recived_x0020_Date', 'Expected_x0020_RSF_x0020_Date', 'RFS_x0020_Baseline',
      'Request_x0020_Status', 'FNEManager', 'Critical_x0020_Projects',
      'Customer_x0020_Name', 'Sub_x0020_Request_x0020_', 'Implementation_Start_Date',
      'FESShortfalReference', 'BidRef', 'Comments_New'
    ].join(',');
    var url = site() + "/_api/web/lists/getbytitle('" + encodeURIComponent(TRACKER) +
      "')/items?$select=" + encodeURIComponent(sel) + '&$top=5000&$orderby=Id asc';
    var all = [];
    function page(u) {
      spGet(u, function (err, data) {
        if (err || !data || !data.d) {
          DATA_NOTE = 'Could not read list ' + TRACKER + '.';
          TRACKER_ITEMS = [];
          if (cb) cb();
          return;
        }
        all = all.concat(data.d.results || []);
        DATA_NOTE = 'Loaded ' + all.length + ' tracker projects…';
        if (data.d.__next) { page(data.d.__next); return; }
        TRACKER_ITEMS = all.map(mapTrackerItem);
        all.forEach(function (it) {
          META[it.Id] = { title: it.Title || '', created: it.Created, modified: it.Modified };
        });
        DATA_NOTE = TRACKER_ITEMS.length ? '' : 'Tracker list returned 0 rows.';
        if (cb) cb();
      });
    }
    page(url);
  }

  function adoptCachedTracker() {
    var raw = window.FNE_RAW_ITEMS;
    if (Array.isArray(raw) && raw.length) {
      TRACKER_ITEMS = raw.map(mapTrackerItem);
      raw.forEach(function (it) {
        META[it.Id] = { title: it.Title || '', created: it.Created, modified: it.Modified };
      });
      return true;
    }
    syncProjectsFromPage();
    return projects().length > 0;
  }

  function ensureTrackerData(cb) {
    if (adoptCachedTracker()) {
      DATA_NOTE = '';
      cb();
      return;
    }
    DATA_NOTE = 'Loading tracker from SharePoint…';
    render();
    loadTrackerDirect(cb);
  }

  function loadMeta(cb) {
    if (Object.keys(META).length) { if (cb) cb(); return; }
    var url = site() + "/_api/web/lists/getbytitle('" + encodeURIComponent(TRACKER) + "')/items?$select=Id,Title,Created,Modified&$top=5000";
    if (typeof spGet !== 'function') { if (cb) cb(); return; }
    spGet(url, function (err, data) {
      if (!err && data && data.d && data.d.results) {
        data.d.results.forEach(function (it) {
          META[it.Id] = { title: it.Title || '', created: it.Created, modified: it.Modified };
        });
      }
      if (cb) cb();
    });
  }

  function loadReg(cb) {
    var sel = 'Id,' + RF.Activity_Type + ',' + RF.FNE_Manager + ',' + RF.Project_Item_Id + ',' + RF.FES + ',' + RF.Customer_Name + ',' + RF.Opened_Date + ',' + RF.Notes;
    var url = site() + "/_api/web/lists/getbytitle('" + encodeURIComponent(REG_LIST) + "')/items?$select=" + encodeURIComponent(sel) + '&$top=5000&$orderby=Id desc';
    if (typeof spGet !== 'function') { REG_ROWS = []; if (cb) cb(); return; }
    spGet(url, function (err, data) {
      if (err || !data || !data.d) {
        REG_OK = false;
        REG_ROWS = [];
      } else {
        REG_OK = true;
        REG_ROWS = data.d.results.map(mapReg);
      }
      if (cb) cb();
    });
  }

  function refreshVersionsForTab() {
    if (TAB === 'log') return;
    if (!versionScopeReady()) return;
    if (KPI2_STATE.loading) return;
    var k2 = calcKpi2();
    var k3 = calcKpi3();
    var ids = k2.pending.concat(k3.pending);
    var uniq = [];
    var s = {};
    ids.forEach(function (id) { if (!s[id]) { s[id] = 1; uniq.push(id); } });
    if (!uniq.length) { KPI2_STATE.loading = false; KPI2_STATE.ready = true; return; }
    KPI2_STATE.loading = true;
    preloadVersions(uniq, function () {
      KPI2_STATE.loading = false;
      KPI2_STATE.ready = true;
      render();
    });
  }

  function refresh(cb) {
    loadMeta(function () {
      loadReg(function () {
        if (cb) cb();
        refreshVersionsForTab();
      });
    });
  }

  window.fkeSetTab = function (t) { TAB = t; render(); refreshVersionsForTab(); };
  window.fkeSetMgr = function (m) { SELECT_MGR = m; DRILL = null; VERSIONS_ARMED = false; render(); refreshVersionsForTab(); };
  window.fkeArmVersions = function () { VERSIONS_ARMED = true; render(); refreshVersionsForTab(); };
  window.fkeJump = function (id) { jumpTo(id); };
  window.fkeDrill = function (kpi, key) {
    DRILL = { kpi: kpi, key: key };
    render();
    var el = document.getElementById('fkeDrill');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  window.fkeClearDrill = function () {
    if (KPI_GRID_API) { try { KPI_GRID_API.destroy(); } catch (e) {} KPI_GRID_API = null; }
    DRILL = null;
    render();
  };
  function hookCancelBackToKpi() {
    if (window.__fkeCancelHooked || typeof window.fneCancelForm !== 'function') return;
    var orig = window.fneCancelForm;
    window.__fkeCancelHooked = true;
    window.fneCancelForm = function () {
      if (ITEM_FROM_KPI) {
        ITEM_FROM_KPI = false;
        var form = $('viewFneForm');
        if (form) form.style.display = 'none';
        window.fkeShowMain(document.getElementById('navKpiEscalation'));
        return;
      }
      return orig.apply(this, arguments);
    };
  }

  function hashItemId() {
    var m = String(location.hash || '').match(/fneItem=(\d+)/i);
    return m ? parseInt(m[1], 10) : 0;
  }
  function itemWindowUrl(id) {
    return String(location.href || '').replace(/#.*$/, '') + '#fneItem=' + id;
  }
  function openTrackerItemHere(id) {
    hookCancelBackToKpi();
    function showForm() {
      if (typeof window.fneOpenForm === 'function') window.fneOpenForm(id, true);
      if (typeof window.showFneView === 'function') {
        window.showFneView('form', document.getElementById('navFneForm'));
      }
      var form = $('viewFneForm');
      if (form) form.style.display = 'block';
      ['viewDashboard', 'viewAnalytics', 'viewFneList', 'viewFneBulkUpload', 'viewKpiEscalation'].forEach(function (vid) {
        var el = $(vid);
        if (el) el.style.display = 'none';
      });
    }
    if (typeof window.fneLoadList === 'function') {
      var tries = 0;
      function waitList() {
        tries++;
        var done = false;
        window.fneLoadList(false, function () { done = true; showForm(); });
        if (!done && tries < 25) setTimeout(waitList, 200);
        else if (!done) showForm();
      }
      waitList();
    } else {
      showForm();
    }
  }
  function openHashItemWhenReady() {
    var id = hashItemId();
    if (!id) return;
    var tries = 0;
    function tick() {
      tries++;
      if (typeof window.fneOpenForm === 'function' && $('viewFneForm')) {
        openTrackerItemHere(id);
        return;
      }
      if (tries < 50) setTimeout(tick, 200);
    }
    tick();
  }
  window.fkeOpenItem = function (id) {
    id = parseInt(id, 10);
    if (!id) return;
    var url = itemWindowUrl(id);
    var w = window.open(url, 'fneTrackerItem');
    if (!w) {
      alert('Allow pop-ups for this site to open the tracker item in a separate window.');
      return;
    }
    try { w.focus(); } catch (e) {}
  };
  window.fkeSetPeriodMode = function (m) { PERIOD_MODE = m; render(); };
  window.fkeSetPeriodYear = function (y) {
    PERIOD_YEAR = y;
    if (PERIOD_MODE === 'all') PERIOD_MODE = 'year';
    render();
  };
  window.fkeSetPeriodQuarter = function (q) { PERIOD_QUARTER = q; render(); };
  window.fkeSetPeriodMonth = function (m) { PERIOD_MONTH = m; render(); };
  window.fkeSetPeriodWeek = function (w) { PERIOD_WEEK = w; render(); };
  window.fkeReloadTracker = function () {
    VERSION_CACHE = {};
    TRACKER_ITEMS = [];
    DATA_NOTE = 'Reloading tracker…';
    render();
    loadTrackerDirect(function () {
      render();
      refresh(function () { render(); });
    });
  };
  window.fkeOv = function (kpi, id, act) { setOverride(kpi, id, act); };
  window.fkeInfo = function (id) { window.fkeOpenItem(id); };
  window.fkePickProj = function (sel) {
    var id = parseInt(sel.value, 10);
    var p = projects().filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    if ($('fkeRegFes')) $('fkeRegFes').value = meta(p.id).title || '';
    if ($('fkeRegCust')) $('fkeRegCust').value = p.customerName !== '—' ? p.customerName : '';
  };
  window.fkeSaveReg = function (ev) {
    ev.preventDefault();
    if (!canEdit()) return false;
    var fd = new FormData(ev.target);
    function toSp(d) { return d ? d + 'T12:00:00Z' : null; }
    function send(typeName) {
      var payload = {
        __metadata: { type: typeName },
        Title: String(fd.get('activityType')) + ' — ' + (fd.get('fneManager') || '')
      };
      payload[RF.Activity_Type] = fd.get('activityType');
      payload[RF.FNE_Manager] = fd.get('fneManager');
      payload[RF.FES] = fd.get('fes') || '';
      payload[RF.Customer_Name] = fd.get('customer') || '';
      payload[RF.Notes] = fd.get('notes') || '';
      var pid = parseInt(fd.get('projectId'), 10);
      if (pid) payload[RF.Project_Item_Id] = pid;
      var od = toSp(fd.get('openedDate'));
      if (od) payload[RF.Opened_Date] = od;
      spPost(site() + "/_api/web/lists/getbytitle('" + encodeURIComponent(REG_LIST) + "')/items", payload, function (err) {
        if (err) alert('Save failed. Create list ' + REG_LIST + ' (see FNE_KPI_LIST_SETUP.md).');
        else refresh(function () { TAB = 'log'; render(); });
      });
    }
    if (REG_ITEM_TYPE) { send(REG_ITEM_TYPE); return false; }
    spGet(site() + "/_api/web/lists/getbytitle('" + encodeURIComponent(REG_LIST) + "')?$select=ListItemEntityTypeFullName", function (err, data) {
      if (err || !data || !data.d) { alert('List ' + REG_LIST + ' not found.'); return; }
      REG_ITEM_TYPE = data.d.ListItemEntityTypeFullName;
      send(REG_ITEM_TYPE);
    });
    return false;
  };

  window.fkeShowMain = function (navEl) {
    document.querySelectorAll('.nav-item').forEach(function (n) { n.classList.remove('active'); });
    if (navEl) navEl.classList.add('active');
    injectCss();
    KPI_VISIBLE = true;
    ITEM_FROM_KPI = false;
    hideOthers();
    var view = $('viewKpiEscalation');
    if (view) view.style.display = 'block';
    var root = ensureView();
    if (root) root.innerHTML = '<p class="fke-note" style="padding:1rem">Loading tracker &amp; KPI…</p>';
    ensureTrackerData(function () {
      render();
      refresh(function () { render(); });
    });
  };
  window.fkeOnDashboardLaunch = function () {
    injectCss();
    if (typeof applyKpiNavVisibility === 'function') applyKpiNavVisibility();
    openHashItemWhenReady();
  };
  window.addEventListener('hashchange', openHashItemWhenReady);
  openHashItemWhenReady();
})();
// END fne-kpi-escalation.js v20261228n
