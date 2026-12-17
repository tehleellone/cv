// fne-kpi-escalation.js — FNE KPI & Escalation Portal (SharePoint REST)
// Host on FGKA Site Assets; open via same-origin URL (not file://).

(function () {
  'use strict';

  const SP_SITE = 'http://sharedspaces:8081/sites/FGKA';
  const SP_TRACKER = 'FNE Tracker GKLA 23-24';
  const SP_ACCESS = 'FNE_ACCESS';
  const SP_ESC = 'FNE_Escalation_Register';
  const SP_KPI = 'FNE_KPI_Results';
  const ROLLOUT_PORTAL_URL = SP_SITE + '/SiteAssets/fne.html';

  const STATUS_DONE = ['completed', 'cancelled'];
  const STATUS_ACTIVE = ['in progress', 'inprogress', 'on hold', 'onhold'];

  const KPI_CATALOG = [
    { name: 'On-Time Project Delivery Rate', specialist: 90, leader: 92 },
    { name: 'Feasibility & Survey SLA', specialist: 95, leader: 95 },
    { name: 'Connected POI Conversion', specialist: 90, leader: 90 },
    { name: 'Progress Tracking Accuracy', specialist: 98, leader: 98 },
    { name: 'Stakeholder Satisfaction', specialist: 90, leader: 90 },
    { name: 'Business Case Accuracy / Budget Control', specialist: 95, leader: 95 },
    { name: 'Risk & Contractor SLA', specialist: 90, leader: 95 },
    { name: 'Documentation / Team Development', specialist: 98, leader: 100 }
  ];

  const F = {
    FES: 'Title',
    SUB_REQ: 'Sub_x0020_Request_x0020_',
    IMPL_TYPE: 'Implementation_x0020_Type',
    START_DATE: 'Recived_x0020_Date',
    SLA: 'SAL',
    EXP_RFS: 'Expected_x0020_RSF_x0020_Date',
    BUILD_STATUS: 'Building_x0020_Connectivity',
    CUST_NAME: 'Customer_x0020_Name',
    REQ_STATUS: 'Request_x0020_Status',
    PROJ_TYPE: 'ProjectType',
    BID_REF: 'BidRef',
    FNE_MGR: 'FNEManager',
    RFS_BASELINE: 'RFS_x0020_Baseline',
    PROJ_HEALTH: 'Project_x0020_Health',
    BLOCKER: 'Current_x0020_Blocker',
    CRITICAL_PROJ: 'Critical_x0020_Projects',
    IMPL_START: 'Implementation_Start_Date'
  };

  window.FNE_RFS_READ_NAMES = ['RFS_x0020_Baseline'];
  window.FNE_RFS_WRITE_FIELD = 'RFS_x0020_Baseline';
  window.FNE_RFS_FIELDS_READY = false;
  window.USER = { email: '', name: '', role: '', IsAdmin: false };

  let PROJECTS = [];
  let ESCALATIONS = [];
  let KPIS = [];
  let ESC_ITEM_TYPE = '';
  let KPI_ITEM_TYPE = '';
  let ESC_LIST_OK = false;
  let KPI_LIST_OK = false;
  let LAST_COMPUTED_DELIVERY = null;
  let _digest = null;
  let _digestExpiry = 0;
  let _currentView = 'dashboard';

  function el(id) { return document.getElementById(id); }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fnePad2(n) { return String(n).padStart(2, '0'); }

  function fneParseSpDate(val) {
    if (val == null || val === '' || val === '—') return null;
    if (val instanceof Date) {
      if (isNaN(val)) return null;
      return val.getFullYear() + '-' + fnePad2(val.getMonth() + 1) + '-' + fnePad2(val.getDate());
    }
    if (typeof val === 'object') return fneParseSpDate(val.Value || val.value || null);
    const s = String(val).trim();
    let m = s.match(/\/Date\((-?\d+)/);
    if (m) {
      const d = new Date(parseInt(m[1], 10));
      if (!isNaN(d)) return d.getUTCFullYear() + '-' + fnePad2(d.getUTCMonth() + 1) + '-' + fnePad2(d.getUTCDate());
    }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    const d = new Date(s);
    if (!isNaN(d)) return d.getFullYear() + '-' + fnePad2(d.getMonth() + 1) + '-' + fnePad2(d.getDate());
    return null;
  }

  function fmtDate(iso) {
    const day = fneParseSpDate(iso);
    if (day) { const p = day.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
    return iso ? String(iso) : '—';
  }

  function fneTodayStr() {
    const d = new Date();
    return d.getFullYear() + '-' + fnePad2(d.getMonth() + 1) + '-' + fnePad2(d.getDate());
  }

  function fneDaysUntil(iso) {
    const s = fneParseSpDate(iso);
    if (!s) return null;
    const exp = new Date(s + 'T12:00:00');
    const today = new Date(fneTodayStr() + 'T12:00:00');
    return Math.round((exp - today) / 86400000);
  }

  function fnePickActualRfs(it) {
    if (!it) return null;
    const names = window.FNE_RFS_READ_NAMES || [F.RFS_BASELINE];
    for (let i = 0; i < names.length; i++) {
      const v = it[names[i]];
      if (v != null && v !== '') return fneParseSpDate(v);
    }
    const keys = Object.keys(it);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (/expected|delay|reason/i.test(k)) continue;
      if ((/actual/i.test(k) && /rfs/i.test(k)) || /baseline/i.test(k)) {
        const v = it[k];
        if (v != null && v !== '') return fneParseSpDate(v);
      }
    }
    return null;
  }

  function resolveRfsFields(cb) {
    if (window.FNE_RFS_FIELDS_READY) { if (cb) cb(); return; }
    const url = SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_TRACKER) +
      "')/fields?$select=Title,InternalName,ReadOnlyField,TypeAsString&$filter=Hidden eq false&$top=400";
    spGet(url, function (err, data) {
      const names = [];
      if (!err && data && data.d && data.d.results) {
        data.d.results.forEach(function (field) {
          const t = String(field.Title || '').toLowerCase();
          if ((t.indexOf('actual') >= 0 && t.indexOf('rfs') >= 0) || t === 'rfs baseline') {
            if (names.indexOf(field.InternalName) < 0) names.push(field.InternalName);
          }
        });
      }
      if (names.indexOf('RFS_x0020_Baseline') < 0) names.push('RFS_x0020_Baseline');
      window.FNE_RFS_READ_NAMES = names;
      window.FNE_RFS_FIELDS_READY = true;
      if (cb) cb();
    });
  }

  function spGet(url, cb) {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.setRequestHeader('Accept', 'application/json;odata=verbose');
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        try { cb(null, JSON.parse(xhr.responseText)); } catch (e) { cb(e, null); }
      } else cb(new Error('HTTP ' + xhr.status), null);
    };
    xhr.onerror = function () { cb(new Error('Network error'), null); };
    xhr.send();
  }

  function getDigest(cb) {
    const now = Date.now();
    if (_digest && now < _digestExpiry) { cb(_digest); return; }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', SP_SITE + '/_api/contextinfo', true);
    xhr.setRequestHeader('Accept', 'application/json;odata=verbose');
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const d = JSON.parse(xhr.responseText);
          _digest = d.d.GetContextWebInformation.FormDigestValue;
          _digestExpiry = now + (d.d.GetContextWebInformation.FormDigestTimeoutSeconds - 60) * 1000;
          cb(_digest);
        } catch (e) { cb(null); }
      } else cb(null);
    };
    xhr.send();
  }

  function spRequest(method, url, body, extraHeaders, cb) {
    getDigest(function (digest) {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.setRequestHeader('Accept', 'application/json;odata=verbose');
      if (body != null) xhr.setRequestHeader('Content-Type', 'application/json;odata=verbose');
      if (digest) xhr.setRequestHeader('X-RequestDigest', digest);
      if (extraHeaders) {
        Object.keys(extraHeaders).forEach(function (k) {
          xhr.setRequestHeader(k, extraHeaders[k]);
        });
      }
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status >= 200 && xhr.status < 300) {
          try { cb(null, xhr.responseText ? JSON.parse(xhr.responseText) : {}); }
          catch (e) { cb(null, {}); }
        } else cb(new Error('HTTP ' + xhr.status + ' ' + xhr.responseText), null);
      };
      xhr.onerror = function () { cb(new Error('Network error'), null); };
      xhr.send(body != null ? JSON.stringify(body) : null);
    });
  }

  function spPost(url, body, cb) { spRequest('POST', url, body, null, cb); }

  function spMerge(url, body, cb) {
    spRequest('POST', url, body, { 'X-HTTP-Method': 'MERGE', 'IF-MATCH': '*' }, cb);
  }

  function spDelete(url, cb) {
    spRequest('POST', url, null, { 'X-HTTP-Method': 'DELETE', 'IF-MATCH': '*' }, cb);
  }

  function setLoading(msg) {
    const s = el('loadingStep');
    if (s) s.textContent = msg || '';
  }

  function normStatus(s) {
    return String(s || '').trim().toLowerCase();
  }

  function mapProject(it) {
    return {
      id: it.Id,
      fes: it[F.FES] || '—',
      customerName: it[F.CUST_NAME] || '—',
      bidRef: it[F.BID_REF] || '—',
      fneManager: it[F.FNE_MGR] || '—',
      requestStatus: it[F.REQ_STATUS] || '—',
      projectHealth: it[F.PROJ_HEALTH] || '—',
      expectedRFS: it[F.EXP_RFS] || null,
      actualRFS: fnePickActualRfs(it),
      blocker: it[F.BLOCKER] || '—',
      projectType: it[F.PROJ_TYPE] || '—',
      critical: it[F.CRITICAL_PROJ] || '—',
      implStart: it[F.IMPL_START] || null
    };
  }

  function trackerSelect() {
    const cols = ['Id', F.FES, F.CUST_NAME, F.BID_REF, F.FNE_MGR, F.REQ_STATUS, F.PROJ_HEALTH,
      F.EXP_RFS, F.RFS_BASELINE, F.BLOCKER, F.PROJ_TYPE, F.CRITICAL_PROJ, F.IMPL_START];
    (window.FNE_RFS_READ_NAMES || []).forEach(function (n) {
      if (n && cols.indexOf(n) < 0) cols.push(n);
    });
    return cols.join(',');
  }

  function loadProjects(cb) {
    setLoading('Loading FNE Tracker…');
  const select = trackerSelect();
  let all = [];
  function fetchPage(url) {
      spGet(url, function (err, data) {
        if (err) { PROJECTS = []; if (cb) cb(err); return; }
        all = all.concat(data.d.results);
        if (data.d.__next) fetchPage(data.d.__next);
        else {
          PROJECTS = all.map(mapProject).sort(function (a, b) { return b.id - a.id; });
          populateProjectDatalist();
          if (cb) cb(null);
        }
      });
    }
    const url = SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_TRACKER) +
      "')/items?$select=" + encodeURIComponent(select) + "&$top=5000&$orderby=Id asc";
    fetchPage(url);
  }

  function mapEsc(it) {
    return {
      id: it.Id,
      title: it.Title || '',
      projectRef: it.ProjectRef || '',
      fesRef: it.FESRef || '',
      trackerId: it.TrackerItemId != null ? it.TrackerItemId : '',
      customer: it.CustomerName || '',
      category: it.Category || '',
      priority: it.Priority || '',
      owner: it.Owner || '',
      escDate: it.EscalationDate || null,
      due: it.DueDate || null,
      status: it.EscStatus || 'Open',
      details: it.Details || ''
    };
  }

  function loadEscalations(cb) {
    if (!ESC_LIST_OK) { ESCALATIONS = []; if (cb) cb(null); return; }
    const url = SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_ESC) +
      "')/items?$select=Id,Title,ProjectRef,FESRef,TrackerItemId,CustomerName,Category,Priority,Owner,EscalationDate,DueDate,EscStatus,Details&$top=5000&$orderby=Id desc";
    spGet(url, function (err, data) {
      if (err) { ESCALATIONS = []; if (cb) cb(err); return; }
      ESCALATIONS = (data.d.results || []).map(mapEsc);
      if (cb) cb(null);
    });
  }

  function mapKpi(it) {
    return {
      id: it.Id,
      role: it.KpiRole || '',
      name: it.KpiName || '',
      owner: it.KpiOwner || '',
      period: it.KpiPeriod || '',
      target: Number(it.KpiTarget),
      actual: Number(it.KpiActual)
    };
  }

  function loadKpis(cb) {
    if (!KPI_LIST_OK) { KPIS = []; if (cb) cb(null); return; }
    const url = SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_KPI) +
      "')/items?$select=Id,Title,KpiRole,KpiName,KpiOwner,KpiPeriod,KpiTarget,KpiActual&$top=5000&$orderby=Id desc";
    spGet(url, function (err, data) {
      if (err) { KPIS = []; if (cb) cb(err); return; }
      KPIS = (data.d.results || []).map(mapKpi);
      if (cb) cb(null);
    });
  }

  function checkList(title, cb) {
    const url = SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(title) +
      "')?$select=Id,Title,ListItemEntityTypeFullName";
    spGet(url, function (err, data) {
      if (err || !data || !data.d) cb(null, false);
      else cb(data.d.ListItemEntityTypeFullName || '', true);
    });
  }

  function createList(title, desc, cb) {
    const body = {
      __metadata: { type: 'SP.List' },
      AllowContentTypes: true,
      BaseTemplate: 100,
      ContentTypesEnabled: true,
      Description: desc,
      Title: title
    };
    spPost(SP_SITE + '/_api/web/lists', body, function (err, data) {
      if (err) { if (cb) cb(err); return; }
      checkList(title, function (type, ok) { if (cb) cb(ok ? null : new Error('create failed'), type); });
    });
  }

  function addTextField(listTitle, fieldTitle, cb) {
    const body = {
      __metadata: { type: 'SP.FieldText' },
      FieldTypeKind: 2,
      Title: fieldTitle
    };
    spPost(SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(listTitle) + "')/fields", body, function () {
      if (cb) cb();
    });
  }

  function addNumberField(listTitle, fieldTitle, cb) {
    const body = { __metadata: { type: 'SP.FieldNumber' }, FieldTypeKind: 9, Title: fieldTitle };
    spPost(SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(listTitle) + "')/fields", body, function () {
      if (cb) cb();
    });
  }

  function addDateField(listTitle, fieldTitle, cb) {
    const body = { __metadata: { type: 'SP.FieldDateTime' }, FieldTypeKind: 4, Title: fieldTitle, DisplayFormat: 0 };
    spPost(SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(listTitle) + "')/fields", body, function () {
      if (cb) cb();
    });
  }

  function addChoiceField(listTitle, fieldTitle, choices, cb) {
    const body = {
      __metadata: { type: 'SP.FieldChoice' },
      FieldTypeKind: 6,
      Title: fieldTitle,
      Choices: { __metadata: { type: 'Collection(Edm.String)' }, results: choices }
    };
    spPost(SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(listTitle) + "')/fields", body, function () {
      if (cb) cb();
    });
  }

  function addNoteField(listTitle, fieldTitle, cb) {
    const body = { __metadata: { type: 'SP.FieldMultiLineText' }, FieldTypeKind: 3, Title: fieldTitle };
    spPost(SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(listTitle) + "')/fields", body, function () {
      if (cb) cb();
    });
  }

  function runSequential(tasks, done) {
    let i = 0;
    function next(err) {
      if (err) { if (done) done(err); return; }
      if (i >= tasks.length) { if (done) done(null); return; }
      tasks[i++](next);
    }
    next();
  }

  function provisionEscalationList(cb) {
    const fields = [
      function (n) { addTextField(SP_ESC, 'ProjectRef', n); },
      function (n) { addTextField(SP_ESC, 'FESRef', n); },
      function (n) { addNumberField(SP_ESC, 'TrackerItemId', n); },
      function (n) { addTextField(SP_ESC, 'CustomerName', n); },
      function (n) {
        addChoiceField(SP_ESC, 'Category', [
          'Permit / ROW', 'Contractor Delay', 'GIS / Feasibility', 'Survey',
          'ECD / RFS', 'Customer Access', 'Financial / Business Case', 'Other'
        ], n);
      },
      function (n) { addChoiceField(SP_ESC, 'Priority', ['Low', 'Medium', 'High', 'Critical'], n); },
      function (n) { addTextField(SP_ESC, 'Owner', n); },
      function (n) { addDateField(SP_ESC, 'EscalationDate', n); },
      function (n) { addDateField(SP_ESC, 'DueDate', n); },
      function (n) {
        addChoiceField(SP_ESC, 'EscStatus', ['Open', 'In Progress', 'Blocked', 'Resolved', 'Closed'], n);
      },
      function (n) { addNoteField(SP_ESC, 'Details', n); }
    ];
    runSequential(fields, cb);
  }

  function provisionKpiList(cb) {
    const fields = [
      function (n) { addTextField(SP_KPI, 'KpiRole', n); },
      function (n) { addTextField(SP_KPI, 'KpiName', n); },
      function (n) { addTextField(SP_KPI, 'KpiOwner', n); },
      function (n) { addTextField(SP_KPI, 'KpiPeriod', n); },
      function (n) { addNumberField(SP_KPI, 'KpiTarget', n); },
      function (n) { addNumberField(SP_KPI, 'KpiActual', n); }
    ];
    runSequential(fields, cb);
  }

  function ensureAuxLists(done) {
    runSequential([
      function (next) {
        checkList(SP_ESC, function (type, ok) {
          ESC_LIST_OK = ok;
          ESC_ITEM_TYPE = type || '';
          next(null);
        });
      },
      function (next) {
        checkList(SP_KPI, function (type, ok) {
          KPI_LIST_OK = ok;
          KPI_ITEM_TYPE = type || '';
          next(null);
        });
      }
    ], done);
  }

  window.fneKpiProvisionLists = function () {
    const btn = el('btnProvision');
    if (btn) { btn.disabled = true; btn.textContent = 'Creating lists…'; }
    runSequential([
      function (next) {
        checkList(SP_ESC, function (type, ok) {
          if (ok) { ESC_LIST_OK = true; ESC_ITEM_TYPE = type; next(null); return; }
          createList(SP_ESC, 'FNE escalation register for KPI portal', function (err) {
            if (err) { next(err); return; }
            provisionEscalationList(function (e2) {
              checkList(SP_ESC, function (t, o) { ESC_LIST_OK = o; ESC_ITEM_TYPE = t; next(e2); });
            });
          });
        });
      },
      function (next) {
        checkList(SP_KPI, function (type, ok) {
          if (ok) { KPI_LIST_OK = true; KPI_ITEM_TYPE = type; next(null); return; }
          createList(SP_KPI, 'FNE KPI results', function (err) {
            if (err) { next(err); return; }
            provisionKpiList(function (e2) {
              checkList(SP_KPI, function (t, o) { KPI_LIST_OK = o; KPI_ITEM_TYPE = t; next(e2); });
            });
          });
        });
      }
    ], function (err) {
      if (btn) { btn.disabled = false; btn.textContent = 'Create missing lists'; }
      if (err) alert('List setup failed (need site permission): ' + err.message);
      else {
        loadEscalations(function () { loadKpis(function () { renderSetupBanner(); renderAll(); }); });
      }
    });
  };

  function computeDeliveryKpi() {
    const completed = PROJECTS.filter(function (p) {
      return normStatus(p.requestStatus) === 'completed';
    });
    let eligible = 0;
    let onTime = 0;
    completed.forEach(function (p) {
      const exp = fneParseSpDate(p.expectedRFS);
      const act = fneParseSpDate(p.actualRFS);
      if (!exp || !act) return;
      eligible++;
      if (act <= exp) onTime++;
    });
    const pct = eligible ? Math.round((onTime / eligible) * 1000) / 10 : null;
    LAST_COMPUTED_DELIVERY = { eligible: eligible, onTime: onTime, pct: pct };
    return LAST_COMPUTED_DELIVERY;
  }

  function isActiveProject(p) {
    const s = normStatus(p.requestStatus);
    return s && STATUS_DONE.indexOf(s) < 0;
  }

  function isAtRisk(p) {
    if (!isActiveProject(p)) return false;
    const health = String(p.projectHealth || '').toLowerCase();
    if (health.indexOf('red') >= 0 || health.indexOf('amber') >= 0) return true;
    const days = fneDaysUntil(p.expectedRFS);
    if (days !== null && days < 0) return true;
    return String(p.critical || '').toLowerCase() === 'yes';
  }

  function isOpenEsc(e) {
    const s = normStatus(e.status);
    return s !== 'resolved' && s !== 'closed';
  }

  function escAgeDays(e) {
    const start = fneParseSpDate(e.escDate) || fneParseSpDate(e.due);
    if (!start) return '—';
    const a = new Date(start + 'T12:00:00');
    const b = new Date(fneTodayStr() + 'T12:00:00');
    return Math.max(0, Math.round((b - a) / 86400000));
  }

  function findProjectByPick(text) {
    const t = String(text || '').trim().toLowerCase();
    if (!t) return null;
    return PROJECTS.find(function (p) {
      return String(p.fes).toLowerCase() === t ||
        String(p.customerName).toLowerCase() === t ||
        (String(p.fes) + ' — ' + String(p.customerName)).toLowerCase() === t ||
        String(p.bidRef).toLowerCase() === t;
    }) || PROJECTS.find(function (p) {
      return String(p.fes).toLowerCase().indexOf(t) >= 0 ||
        String(p.customerName).toLowerCase().indexOf(t) >= 0;
    });
  }

  function populateProjectDatalist() {
    const dl = el('escProjectList');
    if (!dl) return;
    dl.innerHTML = PROJECTS.slice(0, 2000).map(function (p) {
      const label = escHtml(p.fes) + ' — ' + escHtml(p.customerName);
      return '<option value="' + label + '" data-id="' + p.id + '"></option>';
    }).join('');
  }

  function renderSetupBanner() {
    const box = el('setupBanner');
    if (!box) return;
    if (ESC_LIST_OK && KPI_LIST_OK) { box.innerHTML = ''; return; }
    const missing = [];
    if (!ESC_LIST_OK) missing.push(SP_ESC);
    if (!KPI_LIST_OK) missing.push(SP_KPI);
    box.innerHTML = '<div class="note warn"><strong>Lists not found:</strong> ' + escHtml(missing.join(', ')) +
      '. Escalations and KPI entries need these lists. ' +
      '<button type="button" class="btn secondary" id="btnProvision" style="margin-left:.5rem" onclick="fneKpiProvisionLists()">Create missing lists</button> ' +
      'See FNE_KPI_LIST_SETUP.md for manual steps.</div>';
  }

  function renderDashboard() {
    const active = PROJECTS.filter(isActiveProject).length;
    const del = computeDeliveryKpi();
    const openEsc = ESCALATIONS.filter(isOpenEsc).length;
    const critEsc = ESCALATIONS.filter(function (e) {
      return isOpenEsc(e) && String(e.priority).toLowerCase() === 'critical';
    }).length;
    const atRisk = PROJECTS.filter(isAtRisk).length;

    if (el('nActive')) el('nActive').textContent = String(active);
    if (el('nOnTime')) el('nOnTime').textContent = del.pct != null ? del.pct + '%' : '—';
    if (el('nEscOpen')) el('nEscOpen').textContent = String(openEsc);
    if (el('nEscCrit')) el('nEscCrit').textContent = String(critEsc);
    if (el('nAtRisk')) el('nAtRisk').textContent = String(atRisk);
    if (el('nKpi')) el('nKpi').textContent = String(KPIS.length);

    const note = el('kpiDeliveryNote');
    if (note) {
      if (del.pct == null) {
        note.textContent = 'Not enough completed projects with both Expected RFS and Actual RFS to compute on-time delivery.';
      } else {
        note.textContent = 'On-time project delivery: ' + del.onTime + ' of ' + del.eligible +
          ' completed projects with RFS dates met or beat Expected RFS (' + del.pct + '%). Target reference: 90% Specialist / 92% Team Leader.';
      }
    }
  }

  function renderKpiTargets() {
    const box = el('kpiTargetsTable');
    if (!box) return;
    let html = '<table><thead><tr><th>KPI</th><th>Specialist</th><th>Team Leader</th></tr></thead><tbody>';
    KPI_CATALOG.forEach(function (k) {
      html += '<tr><td>' + escHtml(k.name) + '</td><td>' + k.specialist + '%</td><td>' + k.leader + '%</td></tr>';
    });
    html += '</tbody></table>';
    box.innerHTML = html;

    const sel = el('kpiNameSelect');
    if (sel && !sel.options.length) {
      KPI_CATALOG.forEach(function (k) {
        const o = document.createElement('option');
        o.value = k.name;
        o.textContent = k.name;
        sel.appendChild(o);
      });
    }
  }

  function renderKpiTable() {
    const tb = el('kpiTableBody');
    if (!tb) return;
    tb.innerHTML = KPIS.map(function (k) {
      const met = !isNaN(k.actual) && !isNaN(k.target) && k.actual >= k.target;
      return '<tr><td>' + escHtml(k.role) + '</td><td>' + escHtml(k.name) + '</td><td>' + escHtml(k.owner) +
        '</td><td>' + escHtml(k.period) + '</td><td>' + k.target + '</td><td>' + k.actual + '</td><td>' +
        (met ? 'Met' : 'Below target') + '</td><td><button type="button" class="btn danger" style="padding:.25rem .5rem;font-size:.72rem" onclick="fneKpiDeleteKpi(' + k.id + ')">Delete</button></td></tr>';
    }).join('') || '<tr><td colspan="8">No KPI records yet.</td></tr>';
  }

  function priorityBadge(p) {
    const l = String(p || '').toLowerCase();
    if (l === 'critical') return '<span class="badge critical">Critical</span>';
    if (l === 'high') return '<span class="badge critical">High</span>';
    return escHtml(p);
  }

  function renderEscTable() {
    const tb = el('escTableBody');
    if (!tb) return;
    if (!ESC_LIST_OK) {
      tb.innerHTML = '<tr><td colspan="10">Create ' + escHtml(SP_ESC) + ' to store escalations.</td></tr>';
      return;
    }
    tb.innerHTML = ESCALATIONS.map(function (e) {
      const st = normStatus(e.status);
      const badge = st === 'resolved' || st === 'closed' ? 'resolved' : 'open';
      return '<tr><td>' + escHtml(e.fesRef || e.projectRef) + '</td><td>' + escHtml(e.customer) +
        '</td><td>' + escHtml(e.category) + '</td><td>' + priorityBadge(e.priority) + '</td><td>' + escHtml(e.owner) +
        '</td><td>' + fmtDate(e.due) + '</td><td>' + escAgeDays(e) + '</td><td><span class="badge ' + badge + '">' +
        escHtml(e.status) + '</span></td><td>' + escHtml(e.details) +
        '</td><td><button type="button" class="btn danger" style="padding:.25rem .5rem;font-size:.72rem" onclick="fneKpiDeleteEsc(' + e.id + ')">Delete</button></td></tr>';
    }).join('') || '<tr><td colspan="10">No escalations logged.</td></tr>';
  }

  function renderProjects() {
    const tb = el('projTableBody');
    if (!tb) return;
    const q = String((el('projSearch') && el('projSearch').value) || '').trim().toLowerCase();
    const rows = PROJECTS.filter(function (p) {
      if (!q) return true;
      return [p.fes, p.customerName, p.bidRef, p.fneManager, p.requestStatus].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    tb.innerHTML = rows.slice(0, 500).map(function (p) {
      return '<tr><td>' + escHtml(p.fes) + '</td><td>' + escHtml(p.customerName) + '</td><td>' + escHtml(p.bidRef) +
        '</td><td>' + escHtml(p.fneManager) + '</td><td>' + escHtml(p.requestStatus) + '</td><td>' + escHtml(p.projectHealth) +
        '</td><td>' + fmtDate(p.expectedRFS) + '</td><td>' + fmtDate(p.actualRFS) + '</td><td>' + escHtml(p.blocker) +
        '</td><td><button type="button" class="btn secondary" style="padding:.2rem .45rem;font-size:.7rem" onclick="fneKpiPrefillEsc(' + p.id + ')">Escalate</button></td></tr>';
    }).join('') || '<tr><td colspan="10">No projects loaded.</td></tr>';
  }

  function renderAll() {
    renderDashboard();
    renderKpiTargets();
    renderKpiTable();
    renderEscTable();
    if (_currentView === 'projects') renderProjects();
    const sync = el('hdrSync');
    if (sync) sync.textContent = 'Synced ' + new Date().toLocaleTimeString();
  }

  window.fneKpiShowView = function (view, btn) {
    _currentView = view;
    ['dashboard', 'kpis', 'escalations', 'projects'].forEach(function (v) {
      const node = el('view-' + v);
      if (node) node.classList.toggle('hide', v !== view);
    });
    document.querySelectorAll('nav.tabs button').forEach(function (b) {
      b.classList.toggle('active', b === btn);
    });
    if (view === 'projects') renderProjects();
  };

  window.fneKpiRenderProjects = renderProjects;

  window.fneKpiPrefillEsc = function (id) {
    const p = PROJECTS.find(function (x) { return x.id === id; });
    if (!p) return;
    fneKpiShowView('escalations', document.querySelector('nav.tabs button[data-view="escalations"]'));
    const inp = el('escProjectPick');
    if (inp) inp.value = p.fes + ' — ' + p.customerName;
    const own = document.querySelector('#escForm input[name="owner"]');
    if (own && !own.value) own.value = p.fneManager !== '—' ? p.fneManager : (USER.name || '');
  };

  function isoForSpDateInput(ymd) {
    if (!ymd) return null;
    const d = new Date(ymd + 'T12:00:00');
    return isNaN(d) ? null : d.toISOString();
  }

  function onKpiSubmit(e) {
    e.preventDefault();
    if (!KPI_LIST_OK) { alert('KPI list missing. Use Create missing lists or see FNE_KPI_LIST_SETUP.md'); return; }
    const fd = new FormData(e.target);
    const title = fd.get('period') + ' — ' + fd.get('name');
    const body = {
      __metadata: { type: KPI_ITEM_TYPE },
      Title: title,
      KpiRole: fd.get('role'),
      KpiName: fd.get('name'),
      KpiOwner: fd.get('owner'),
      KpiPeriod: fd.get('period'),
      KpiTarget: Number(fd.get('target')),
      KpiActual: Number(fd.get('actual'))
    };
    spPost(SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_KPI) + "')/items", body, function (err) {
      if (err) { alert('Save failed: ' + err.message); return; }
      e.target.reset();
      if (el('kpiOwner')) el('kpiOwner').value = USER.name || '';
      loadKpis(function () { renderAll(); });
    });
  }

  function onEscSubmit(e) {
    e.preventDefault();
    if (!ESC_LIST_OK) { alert('Escalation list missing. Use Create missing lists.'); return; }
    const fd = new FormData(e.target);
    const proj = findProjectByPick(fd.get('projectPick'));
    const title = 'ESC-' + (proj ? proj.fes : fd.get('projectPick')) + '-' + fd.get('category');
    const body = {
      __metadata: { type: ESC_ITEM_TYPE },
      Title: title.substring(0, 250),
      ProjectRef: proj ? proj.bidRef : '',
      FESRef: proj ? proj.fes : String(fd.get('projectPick')),
      CustomerName: proj ? proj.customerName : '',
      Category: fd.get('category'),
      Priority: fd.get('priority'),
      Owner: fd.get('owner'),
      EscalationDate: isoForSpDateInput(fneTodayStr()),
      DueDate: isoForSpDateInput(fd.get('due')),
      EscStatus: fd.get('status'),
      Details: fd.get('details')
    };
    if (proj) body.TrackerItemId = proj.id;
    spPost(SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_ESC) + "')/items", body, function (err) {
      if (err) { alert('Save failed: ' + err.message); return; }
      e.target.reset();
      loadEscalations(function () { renderAll(); });
    });
  }

  window.fneKpiDeleteKpi = function (id) {
    if (!confirm('Delete this KPI record?')) return;
    const url = SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_KPI) + "')/items(" + id + ')';
    spDelete(url, function (err) {
      if (err) alert(err.message);
      loadKpis(function () { renderAll(); });
    });
  };

  window.fneKpiDeleteEsc = function (id) {
    if (!confirm('Delete this escalation?')) return;
    const url = SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_ESC) + "')/items(" + id + ')';
    spDelete(url, function (err) {
      if (err) alert(err.message);
      loadEscalations(function () { renderAll(); });
    });
  };

  window.fneKpiPushComputedKpi = function () {
    const del = LAST_COMPUTED_DELIVERY || computeDeliveryKpi();
    if (del.pct == null) { alert('No computed delivery percentage available yet.'); return; }
    if (!KPI_LIST_OK) { alert('Create KPI list first.'); return; }
    const period = new Date().getFullYear() + '-AUTO';
    const body = {
      __metadata: { type: KPI_ITEM_TYPE },
      Title: period + ' — On-Time Project Delivery Rate (computed)',
      KpiRole: 'FNE Team Leader',
      KpiName: 'On-Time Project Delivery Rate',
      KpiOwner: USER.name || USER.email,
      KpiPeriod: period,
      KpiTarget: 92,
      KpiActual: del.pct
    };
    spPost(SP_SITE + "/_api/web/lists/getbytitle('" + encodeURIComponent(SP_KPI) + "')/items", body, function (err) {
      if (err) alert(err.message);
      else loadKpis(function () { renderAll(); });
    });
  };

  window.fneKpiExportCsv = function (kind) {
    let cols; let rows;
    if (kind === 'kpis') {
      cols = ['role', 'name', 'owner', 'period', 'target', 'actual'];
      rows = KPIS;
    } else {
      cols = ['fesRef', 'customer', 'category', 'priority', 'owner', 'due', 'status', 'details'];
      rows = ESCALATIONS;
    }
    const quote = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    const lines = [cols.join(',')].concat(rows.map(function (r) {
      return cols.map(function (c) { return quote(r[c]); }).join(',');
    }));
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'FNE_' + kind + '_' + fneTodayStr() + '.csv';
    a.click();
  };

  function initAccess() {
    el('landingPage').style.display = 'flex';
    spGet(SP_SITE + '/_api/web/currentuser?$select=Title,Email', function (err, data) {
      if (err) {
        el('lName').textContent = 'Access denied';
        el('lEmail').textContent = 'Open this page from SharePoint Site Assets (same site), not as a local file.';
        el('accessNote').textContent = err.message;
        return;
      }
      USER.email = data.d.Email;
      USER.name = data.d.Title;
      spGet(SP_SITE + "/_api/web/lists/getbytitle('" + SP_ACCESS + "')/items?$select=UserEmailID,Role&$filter=UserEmailID eq '" + USER.email + "'", function (err2, data2) {
        if (err2 || !data2.d.results.length) {
          el('lName').textContent = 'No access';
          el('lEmail').textContent = USER.email;
          el('accessNote').textContent = 'No row in FNE_ACCESS for this user.';
          return;
        }
        USER.role = data2.d.results[0].Role || 'Viewer';
        USER.IsAdmin = ['Admin', 'Director'].indexOf(USER.role) >= 0;
        el('lName').textContent = USER.name;
        el('lEmail').textContent = USER.email;
        el('lRole').textContent = USER.role;
        const btn = el('launchBtn');
        btn.disabled = false;
        btn.textContent = 'Launch portal';
        btn.onclick = launchPortal;
        el('accessNote').textContent = 'Access granted.';
      });
    });
  }

  function launchPortal() {
    el('landingPage').style.display = 'none';
    el('loadingOverlay').style.display = 'flex';
    el('appHeader').classList.remove('hide');
    el('appMain').classList.remove('hide');
    if (el('hdrUser')) el('hdrUser').textContent = USER.name + ' · ' + USER.role;
    if (el('kpiOwner')) el('kpiOwner').value = USER.name || '';

    resolveRfsFields(function () {
      ensureAuxLists(function () {
        renderSetupBanner();
        loadProjects(function (err) {
          if (err) setLoading('Tracker load failed: ' + err.message);
          loadEscalations(function () {
            loadKpis(function () {
              el('loadingOverlay').style.display = 'none';
              renderAll();
            });
          });
        });
      });
    });
  }

  window.fneKpiDevLogin = function () {
    const email = (el('devEmail') && el('devEmail').value) || '';
    if (!email) return;
    USER.email = email;
    USER.name = email.split('@')[0].replace(/\./g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    USER.role = el('devRole').value || 'Admin';
    USER.IsAdmin = true;
    el('lName').textContent = USER.name + ' (dev)';
    el('lEmail').textContent = USER.email;
    el('lRole').textContent = USER.role;
    el('launchBtn').disabled = false;
    el('launchBtn').onclick = launchPortal;
  };

  window.fneKpiRefreshAll = function () {
    el('loadingOverlay').style.display = 'flex';
    setLoading('Refreshing…');
    loadProjects(function () {
      loadEscalations(function () {
        loadKpis(function () {
          el('loadingOverlay').style.display = 'none';
          renderAll();
        });
      });
    });
  };

  function wireUi() {
    const r = el('rolloutLinkHdr');
    const r2 = el('rolloutLinkLand');
    if (r) r.href = ROLLOUT_PORTAL_URL;
    if (r2) r2.href = ROLLOUT_PORTAL_URL;
    const ref = el('btnRefresh');
    if (ref) ref.onclick = fneKpiRefreshAll;
    const kf = el('kpiForm');
    if (kf) kf.addEventListener('submit', onKpiSubmit);
    const ef = el('escForm');
    if (ef) ef.addEventListener('submit', onEscSubmit);
    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey && e.shiftKey && e.key === 'D') {
        const dc = el('devConsole');
        if (dc) dc.style.display = dc.style.display === 'none' ? 'flex' : 'none';
      }
    });
  }

  wireUi();
  initAccess();
})();

