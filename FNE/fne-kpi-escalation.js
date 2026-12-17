// fne-kpi-escalation.js — KPI & Escalation menu for FNE2
// Upload to: /sites/FGKA/SiteAssets/fne-kpi-escalation.js
// Load AFTER fnetracker.js. Last line must stay the END marker.

(function () {
  var ESC_LIST = 'FNE_Escalation_Register';
  var TAB = 'dashboard';
  var ESCALATIONS = [];
  var META = {};
  var ITEM_TYPE = '';
  var PROJ_SEARCH = '';
  var PROGRESS_DAYS = 7;
  var FEAS_HOURS = 24;
  var SLA = { Critical: 2, High: 5, Medium: 10, Low: 15 };
  var F = {
    Project_Item_Id: 'Project_Item_Id',
    FES: 'FES',
    Bid_Ref: 'Bid_Ref',
    Customer_Name: 'Customer_Name',
    Escalation_Category: 'Escalation_Category',
    Priority: 'Priority',
    Escalation_Date: 'Escalation_Date',
    Target_Resolution_Date: 'Target_Resolution_Date',
    Status: 'Status',
    Current_Blocker: 'Current_Blocker',
    Action_Required: 'Action_Required',
    Remarks: 'Remarks',
    Resolution_Date: 'Resolution_Date'
  };
  var KPI_DEF = [
    { key: 'onTime', name: 'On-Time Project Delivery Rate', specialist: 90, leader: 92 },
    { key: 'feasibility', name: 'Feasibility SLA (update within 24 hours)', specialist: 95, leader: 95 },
    { key: 'progress', name: 'Progress Tracking Accuracy (update within 7 days)', specialist: 98, leader: 98 },
    { key: 'satisfaction', name: 'Stakeholder Satisfaction', specialist: 90, leader: 90, na: true },
    { key: 'financial', name: 'Business Case Accuracy / Budget Control', specialist: 95, leader: 95 },
    { key: 'risk', name: 'Risk & Contractor SLA', specialist: 90, leader: 95 },
    { key: 'documentation', name: 'Documentation / Team Development', specialist: 98, leader: 100, na: true }
  ];

  function $(id) { return document.getElementById(id); }
  function h(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  }
  function choice(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'object' && v.Value != null) return String(v.Value);
    return String(v);
  }
  function n(v) { return typeof num === 'function' ? num(v) : (parseFloat(v) || 0); }
  function day(iso) {
    if (typeof fneParseSpDate === 'function') {
      var d = fneParseSpDate(iso);
      if (d) return d;
    }
    if (!iso) return null;
    var m = String(iso).match(/\/Date\((-?\d+)/);
    if (m) {
      var dt = new Date(parseInt(m[1], 10));
      if (!isNaN(dt)) return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
    }
    var d2 = new Date(iso);
    if (isNaN(d2)) return null;
    return d2.getFullYear() + '-' + pad(d2.getMonth() + 1) + '-' + pad(d2.getDate());
  }
  function pad(x) { return String(x).length < 2 ? '0' + x : String(x); }
  function fmt(iso) { return typeof fmtDate === 'function' ? fmtDate(iso) : (day(iso) || '—'); }
  function diff(a, b) {
    if (!a || !b) return null;
    return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
  }
  function hours(a, b) {
    var s = new Date(a), e = new Date(b);
    if (isNaN(s) || isNaN(e)) return null;
    return (e - s) / 3600000;
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function projects() { return Array.isArray(window.ALL_ITEMS) ? window.ALL_ITEMS : []; }
  function meta(id) { return META[id] || {}; }
  function done(s) { return String(s || '').toLowerCase() === 'completed'; }
  function inProg(s) {
    s = String(s || '').toLowerCase();
    return s === 'in progress' || s === 'inprogress';
  }
  function closed(s) {
    s = String(s || '').toLowerCase();
    return s === 'resolved' || s === 'closed';
  }
  function canEdit() {
    return window.USER && window.USER.kpiView && String(window.USER.role || '').toLowerCase() !== 'viewer';
  }

  function injectCss() {
    if ($('fkeCss')) return;
    var st = document.createElement('style');
    st.id = 'fkeCss';
    st.textContent =
      '#fkeRoot{color:var(--t1);padding:.25rem 0 1.5rem}' +
      '#fkeRoot .fke-head h2{margin:0 0 .25rem;font-size:1.15rem;font-weight:800;color:var(--acc)}' +
      '#fkeRoot .fke-head p{margin:0 0 .85rem;font-size:.84rem;color:var(--t2)}' +
      '#fkeRoot .fke-tabs{display:flex;flex-wrap:wrap;gap:.4rem;margin:0 0 1rem}' +
      '#fkeRoot .fke-tabs button{border:0;background:var(--bg-input);color:var(--t1);border-radius:8px;padding:.5rem .95rem;font-weight:600;cursor:pointer;font-size:.82rem}' +
      '#fkeRoot .fke-tabs button.active{background:var(--acc);color:#fff}' +
      '#fkeRoot .fke-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.7rem;margin-bottom:1rem}' +
      '#fkeRoot .fke-card{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:.9rem 1rem;box-shadow:var(--cs)}' +
      '#fkeRoot .fke-card .lbl{font-size:.7rem;text-transform:uppercase;letter-spacing:.04em;color:var(--t3);font-weight:700}' +
      '#fkeRoot .fke-card .val{font-size:1.55rem;font-weight:800;color:var(--acc);margin-top:.2rem}' +
      '#fkeRoot .fke-panel{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:1rem 1.1rem;margin-bottom:1rem;box-shadow:var(--cs)}' +
      '#fkeRoot .fke-panel h3{margin:0 0 .7rem;font-size:.95rem;font-weight:800;color:var(--t1)}' +
      '#fkeRoot .fke-note{font-size:.82rem;color:var(--t2);margin:.35rem 0}' +
      '#fkeRoot .fke-note ul{margin:.4rem 0 0 1.1rem;padding:0}' +
      '#fkeRoot .fke-note li{margin:.25rem 0}' +
      '#fkeRoot table.fke{width:100%;border-collapse:collapse;font-size:.8rem;color:var(--t1)}' +
      '#fkeRoot table.fke th,#fkeRoot table.fke td{padding:.5rem .45rem;border-bottom:1px solid var(--border);text-align:left;vertical-align:top}' +
      '#fkeRoot table.fke th{background:var(--bg-secondary);font-weight:700;color:var(--t2)}' +
      '#fkeRoot label{display:block;font-weight:600;font-size:.78rem;margin:.45rem 0 .2rem;color:var(--t1)}' +
      '#fkeRoot input,#fkeRoot select,#fkeRoot textarea{width:100%;box-sizing:border-box;padding:.45rem .6rem;border:1px solid var(--border);border-radius:7px;background:var(--bg-input);color:var(--t1);font-size:.82rem}' +
      '#fkeRoot textarea{min-height:70px}' +
      '#fkeRoot .fke-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:.55rem}' +
      '#fkeRoot .badge{display:inline-block;border-radius:10px;padding:.12rem .45rem;font-size:.7rem;font-weight:700}' +
      '#fkeRoot .b-red{background:rgba(220,38,38,.12);color:#dc2626}' +
      '#fkeRoot .b-green{background:rgba(22,163,74,.12);color:#16a34a}' +
      '#fkeRoot .b-amber{background:rgba(217,119,6,.12);color:#d97706}' +
      '#fkeRoot .b-blue{background:rgba(37,99,235,.12);color:#2563eb}' +
      '#fkeRoot .scroll{overflow:auto;max-height:480px}';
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
    if (view && !$('fkeRoot')) {
      view.innerHTML = '<div id="fkeRoot"></div>';
    }
    if (view) view.style.display = 'block';
    return $('fkeRoot');
  }

  function hideOthers() {
    var ids = ['viewDashboard', 'viewAnalytics', 'viewFneForm', 'viewFneList', 'viewFneBulkUpload'];
    for (var i = 0; i < ids.length; i++) {
      var e = $(ids[i]);
      if (e) e.style.display = 'none';
    }
    ensureView();
  }

  function onTime(item) {
    if (!done(item.requestStatus)) return null;
    var exp = day(item.expectedRFS), act = day(item.rfsBaseline);
    if (!exp || !act) return null;
    return act <= exp;
  }
  function feas(pr) {
    var start = pr.created || pr.item.startDate, mod = pr.modified;
    if (!start || !mod) return null;
    var hrs = hours(start, mod);
    return hrs == null ? null : hrs <= FEAS_HOURS;
  }
  function prog(pr) {
    if (!inProg(pr.item.requestStatus)) return null;
    var mod = day(pr.modified);
    if (!mod) return false;
    var d = diff(mod, today());
    return d != null && d <= PROGRESS_DAYS;
  }
  function fin(item) { return n(item.estimatedCost) > 0 || n(item.tcv) > 0; }
  function risk(item) {
    if (String(item.criticalProjects || '').toLowerCase() === 'yes') return false;
    if (item.projectHealth === 'Red') return false;
    if (typeof fneIsOverdueRfs === 'function' && fneIsOverdueRfs(item)) return false;
    var b = String(meta(item.id).blocker || '');
    if (b && b !== '—') return false;
    return true;
  }
  function pct(met, total) { return total ? Math.round((met / total) * 1000) / 10 : null; }
  function calc(mgr) {
    var list = projects().map(function (it) {
      return { item: it, created: meta(it.id).created, modified: meta(it.id).modified };
    });
    if (mgr) list = list.filter(function (pr) { return pr.item.fneManager === mgr; });
    var completed = list.filter(function (pr) { return done(pr.item.requestStatus); });
    var otE = completed.filter(function (pr) { return onTime(pr.item) !== null; });
    var feasE = list.filter(function (pr) { return feas(pr) !== null; });
    var progE = list.filter(function (pr) { return prog(pr) !== null; });
    var finE = list.filter(function (pr) { return inProg(pr.item.requestStatus) || done(pr.item.requestStatus); });
    var riskE = list.filter(function (pr) { return inProg(pr.item.requestStatus); });
    function pack(arr, fn) {
      var m = 0;
      for (var i = 0; i < arr.length; i++) if (fn(arr[i])) m++;
      return { pct: pct(m, arr.length), met: m, total: arr.length };
    }
    return {
      onTime: pack(otE, function (pr) { return onTime(pr.item) === true; }),
      feasibility: pack(feasE, function (pr) { return feas(pr) === true; }),
      progress: pack(progE, function (pr) { return prog(pr) === true; }),
      satisfaction: { na: true },
      financial: pack(finE, function (pr) { return fin(pr.item); }),
      risk: pack(riskE, function (pr) { return risk(pr.item); }),
      documentation: { na: true }
    };
  }

  function tabsHtml() {
    var tabs = [
      ['dashboard', 'Dashboard'],
      ['kpis', 'KPIs'],
      ['escalations', 'Escalations'],
      ['projects', 'Projects (live)'],
      ['vendor', 'Vendor'],
      ['financial', 'Financial'],
      ['reports', 'Reports']
    ];
    var out = '<nav class="fke-tabs">';
    for (var i = 0; i < tabs.length; i++) {
      out += '<button type="button" class="' + (TAB === tabs[i][0] ? 'active' : '') + '" onclick="fkeSetTab(\'' + tabs[i][0] + '\')">' + tabs[i][1] + '</button>';
    }
    return out + '</nav>';
  }
  function headHtml() {
    var u = window.USER || {};
    return '<div class="fke-head">' +
      '<h2>FNE KPI &amp; Escalation Monitoring</h2>' +
      '<p>Specialist &amp; Team Leader · FES, Expected RFS, Actual RFS and delivery governance. Tracker stays the master project record.</p>' +
      '<p class="fke-note">' + h(u.name || '') + (u.role ? ' · ' + h(u.role) : '') +
      ' · ' + projects().length + ' tracker projects loaded</p></div>';
  }

  function stats() {
    var p = projects();
    var open = 0, crit = 0, i;
    for (i = 0; i < ESCALATIONS.length; i++) {
      if (!closed(ESCALATIONS[i].status)) {
        open++;
        if (String(ESCALATIONS[i].priority).toLowerCase() === 'critical') crit++;
      }
    }
    var approaching = 0, overdue = 0, atRisk = 0, stale = 0, active = 0;
    for (i = 0; i < p.length; i++) {
      if (inProg(p[i].requestStatus) || String(p[i].requestStatus).toLowerCase() === 'on hold') active++;
      if (typeof fneIsApproachingRfs === 'function' && fneIsApproachingRfs(p[i])) approaching++;
      if (typeof fneIsOverdueRfs === 'function' && fneIsOverdueRfs(p[i])) overdue++;
      if (p[i].projectHealth === 'Red' || p[i].projectHealth === 'Amber') atRisk++;
      if (prog({ item: p[i], modified: meta(p[i].id).modified }) === false) stale++;
    }
    return { total: p.length, active: active, open: open, crit: crit, approaching: approaching, overdue: overdue, atRisk: atRisk, stale: stale, team: calc(null) };
  }

  function card(label, value) {
    return '<div class="fke-card"><div class="lbl">' + label + '</div><div class="val">' + value + '</div></div>';
  }
  function showPct(r) {
    if (!r || r.na) return 'N/A';
    if (r.pct == null) return '—';
    return r.pct + '%';
  }

  function renderDashboard(s) {
    return '<div class="fke-cards">' +
      card('Projects (all)', s.total) +
      card('Active / in progress', s.active) +
      card('On-time delivery %', showPct(s.team.onTime)) +
      card('Open escalations', s.open) +
      card('Critical escalations', s.crit) +
      card('At-risk (Amber/Red)', s.atRisk) +
      card('RFS overdue', s.overdue) +
      card('Stale updates (&gt;7d)', s.stale) +
      '</div>' +
      '<div class="fke-panel"><h3>Computed delivery KPI (from tracker)</h3>' +
      '<p class="fke-note">Completed projects where Actual RFS is on or before Expected RFS. Cancelled / On Hold excluded. ' +
      (s.team.onTime.total ? ('Result: <strong>' + s.team.onTime.met + ' of ' + s.team.onTime.total + '</strong> eligible completed projects.') : 'No eligible completed projects with both dates yet.') +
      '</p></div>' +
      '<div class="fke-panel"><h3>Team KPI snapshot</h3>' +
      '<div class="scroll"><table class="fke"><thead><tr><th>KPI</th><th>Specialist target</th><th>Team Leader target</th><th>Team actual</th><th>Count</th></tr></thead><tbody>' +
      KPI_DEF.map(function (k) {
        var r = s.team[k.key] || {};
        return '<tr><td>' + h(k.name) + '</td><td>' + k.specialist + '%</td><td>' + k.leader + '%</td><td>' +
          (k.na ? '<span class="badge b-amber">N/A — no source field</span>' : showPct(r)) +
          '</td><td>' + (k.na ? '—' : ((r.met || 0) + '/' + (r.total || 0))) + '</td></tr>';
      }).join('') +
      '</tbody></table></div></div>' +
      '<div class="fke-panel"><h3>Monitoring priorities</h3><div class="fke-note"><ul>' +
      '<li>Review FES, Expected RFS, Actual RFS and project health daily.</li>' +
      '<li>Resolve critical escalations within SLA (Critical 2d, High 5d, Medium 10d, Low 15d).</li>' +
      '<li>Feasibility SLA: first update within 24 hours of the request being received.</li>' +
      '<li>Progress reporting: In Progress projects must be updated at least every 7 days.</li>' +
      '<li>Projects tab is read-only from FNE Tracker — update delivery data in Tracker List / New Entry.</li>' +
      '</ul></div></div>' +
      renderAlerts(s);
  }

  function renderAlerts() {
    var rows = '';
    var p = projects();
    var shown = 0;
    for (var i = 0; i < p.length && shown < 50; i++) {
      var kind = (typeof fneIsOverdueRfs === 'function' && fneIsOverdueRfs(p[i])) ? 'overdue' :
        ((typeof fneIsApproachingRfs === 'function' && fneIsApproachingRfs(p[i])) ? 'approaching' : null);
      if (!kind) continue;
      shown++;
      rows += '<tr><td>' + (kind === 'overdue' ? '<span class="badge b-red">RFS overdue</span>' : '<span class="badge b-amber">RFS ≤4 days</span>') +
        '</td><td>' + h(p[i].customerName) + '</td><td>' + fmt(p[i].expectedRFS) + ' · ' + h(p[i].fneManager) +
        '</td><td><button type="button" class="export-btn" onclick="fkeMailRfs(' + p[i].id + ',\'' + kind + '\')">Email owner</button></td></tr>';
    }
    for (i = 0; i < ESCALATIONS.length; i++) {
      if (closed(ESCALATIONS[i].status) || !breach(ESCALATIONS[i])) continue;
      rows += '<tr><td><span class="badge b-red">Escalation SLA</span></td><td>' + h(ESCALATIONS[i].customerName) +
        '</td><td>' + h(ESCALATIONS[i].category) + ' / ' + h(ESCALATIONS[i].priority) +
        '</td><td><button type="button" class="export-btn" onclick="fkeMailEsc(' + ESCALATIONS[i].id + ')">Email</button></td></tr>';
    }
    if (!rows) rows = '<tr><td colspan="4">No critical alerts right now.</td></tr>';
    return '<div class="fke-panel"><h3>Alerts (manual Outlook)</h3><div class="scroll"><table class="fke"><thead><tr><th>Type</th><th>Customer</th><th>Detail</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  function renderKpis(s) {
    var mgrs = [];
    var seen = {};
    projects().forEach(function (p) {
      if (p.fneManager && p.fneManager !== '—' && !seen[p.fneManager]) { seen[p.fneManager] = 1; mgrs.push(p.fneManager); }
    });
    mgrs.sort();
    var head = '<tr><th>Role</th><th>KPI</th><th>Owner</th><th>Period</th><th>Target</th><th>Actual</th><th>Result</th></tr>';
    var body = '';
    var year = String(new Date().getFullYear());
    KPI_DEF.forEach(function (k) {
      var r = s.team[k.key] || {};
      var actual = k.na ? 'N/A' : showPct(r);
      var result = k.na ? '—' : (r.pct != null && r.pct >= k.leader ? '<span class="badge b-green">Met</span>' : '<span class="badge b-amber">Below target</span>');
      body += '<tr><td>FNE Team Leader</td><td>' + h(k.name) + '</td><td>Team</td><td>' + year + '</td><td>' + k.leader + '%</td><td>' + actual + '</td><td>' + result + '</td></tr>';
      mgrs.forEach(function (m) {
        var mr = calc(m)[k.key] || {};
        var a2 = k.na ? 'N/A' : showPct(mr);
        var res2 = k.na ? '—' : (mr.pct != null && mr.pct >= k.specialist ? '<span class="badge b-green">Met</span>' : '<span class="badge b-amber">Below target</span>');
        body += '<tr><td>FNE Specialist</td><td>' + h(k.name) + '</td><td>' + h(m) + '</td><td>' + year + '</td><td>' + k.specialist + '%</td><td>' + a2 + '</td><td>' + res2 + '</td></tr>';
      });
    });
    return '<div class="fke-panel"><h3>KPI targets (reference)</h3>' +
      '<p class="fke-note">Draft targets from the annual review. Change later in this script if management amends them. Connected POI conversion is not used.</p>' +
      '<div class="scroll"><table class="fke"><thead><tr><th>KPI</th><th>Specialist</th><th>Team Leader</th></tr></thead><tbody>' +
      KPI_DEF.map(function (k) { return '<tr><td>' + h(k.name) + '</td><td>' + k.specialist + '%</td><td>' + k.leader + '%</td></tr>'; }).join('') +
      '</tbody></table></div></div>' +
      '<div class="fke-panel"><h3>KPI register (computed from tracker)</h3>' +
      '<p class="fke-note">Actuals are calculated from FNE Tracker GKLA 23-24. Stakeholder satisfaction and documentation stay N/A until those registers exist.</p>' +
      '<div class="scroll"><table class="fke"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div></div>';
  }

  function aging(e) {
    var start = day(e.escalationDate);
    var end = e.resolutionDate ? day(e.resolutionDate) : today();
    if (!start || !end) return '—';
    return diff(start, end) + 'd';
  }
  function breach(e) {
    if (closed(e.status)) return false;
    var target = day(e.targetResolutionDate);
    if (target && today() > target) return true;
    var sla = SLA[e.priority] != null ? SLA[e.priority] : 10;
    var start = day(e.escalationDate);
    if (!start) return false;
    var d = diff(start, today());
    return d != null && d > sla;
  }

  function renderEscalations() {
    var opts = '<option value="">Search / select a tracker project…</option>';
    projects().slice(0, 3000).forEach(function (p) {
      opts += '<option value="' + p.id + '">' + p.id + ' — ' + h(meta(p.id).title || p.customerName) + '</option>';
    });
    var form = canEdit() ? (
      '<div class="fke-panel"><h3>Log escalation</h3>' +
      '<form onsubmit="return fkeSaveEsc(event)">' +
      '<div class="fke-grid">' +
      '<div><label>Project (FNE Tracker)</label><select name="projectItemId" onchange="fkeEscPick(this)" required>' + opts + '</select></div>' +
      '<div><label>FES</label><input name="fes" id="fkeEscFes"></div>' +
      '<div><label>Bid Ref</label><input name="bidRef" id="fkeEscBid"></div>' +
      '<div><label>Customer</label><input name="customerName" id="fkeEscCust"></div>' +
      '<div><label>Category</label><select name="category">' +
      '<option>Permit</option><option>Contractor</option><option>Technical</option><option>Access</option><option>Delivery</option>' +
      '</select></div>' +
      '<div><label>Priority</label><select name="priority"><option>Low</option><option>Medium</option><option>High</option><option>Critical</option></select></div>' +
      '<div><label>Status</label><select name="status"><option>Open</option><option>In Progress</option><option>Resolved</option><option>Closed</option></select></div>' +
      '<div><label>Escalation date</label><input type="date" name="escalationDate"></div>' +
      '<div><label>Due / target resolution</label><input type="date" name="targetResolutionDate"></div>' +
      '<div><label>Resolution date</label><input type="date" name="resolutionDate"></div>' +
      '</div>' +
      '<label>Current blocker</label><textarea name="currentBlocker"></textarea>' +
      '<label>Issue / next action</label><textarea name="actionRequired"></textarea>' +
      '<label>Remarks</label><textarea name="remarks"></textarea>' +
      '<button type="submit" class="export-btn" style="margin-top:.75rem">Add escalation to SharePoint</button>' +
      '</form></div>'
    ) : '<div class="fke-panel"><p class="fke-note">Viewer: escalation list is read-only.</p></div>';

    var rows = '';
    if (!ESCALATIONS.length) {
      rows = '<tr><td colspan="10">No escalations yet. Create SharePoint list <strong>FNE_Escalation_Register</strong> if save fails, then add a record here.</td></tr>';
    } else {
      ESCALATIONS.forEach(function (e) {
        rows += '<tr><td>' + e.id + '</td><td>' + h(e.fes) + '</td><td>' + h(e.customerName) + '</td><td>' + h(e.category) +
          '</td><td>' + (String(e.priority).toLowerCase() === 'critical' ? '<span class="badge b-red">' + h(e.priority) + '</span>' : h(e.priority)) +
          '</td><td>' + h(e.status) + '</td><td>' + fmt(e.targetResolutionDate) + '</td><td>' + aging(e) +
          '</td><td>' + h(e.actionRequired) + '</td><td><button type="button" class="export-btn" onclick="fkeMailEsc(' + e.id + ')">Email</button></td></tr>';
      });
    }
    return form +
      '<div class="fke-panel"><h3>Escalation register</h3>' +
      '<div class="scroll"><table class="fke"><thead><tr><th>ID</th><th>Project / FES</th><th>Customer</th><th>Category</th><th>Priority</th><th>Status</th><th>Due</th><th>Age</th><th>Details</th><th></th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' +
      '<button type="button" class="export-btn" style="margin-top:.6rem" onclick="fkeExportEsc()">Export escalations CSV</button></div>';
  }

  function renderProjects() {
    var q = (PROJ_SEARCH || '').toLowerCase();
    var rows = '';
    var nShow = 0;
    projects().forEach(function (p) {
      if (nShow >= 500) return;
      var fes = meta(p.id).title || p.fesRef || '';
      var blob = [p.customerName, p.fneManager, p.bidRef, fes, String(p.id)].join(' ').toLowerCase();
      if (q && blob.indexOf(q) < 0) return;
      nShow++;
      var flag = '';
      if (typeof fneIsOverdueRfs === 'function' && fneIsOverdueRfs(p)) flag = '<span class="badge b-red">Overdue</span>';
      else if (typeof fneIsApproachingRfs === 'function' && fneIsApproachingRfs(p)) flag = '<span class="badge b-amber">≤4 days</span>';
      rows += '<tr><td>' + h(fes) + '</td><td>' + h(p.customerName) + '</td><td>' + h(p.bidRef) + '</td><td>' + h(p.fneManager) +
        '</td><td>' + h(p.requestStatus) + '</td><td>' + h(p.projectHealth) + '</td><td>' + fmt(p.expectedRFS) +
        '</td><td>' + fmt(p.rfsBaseline) + '</td><td>' + h(meta(p.id).blocker || '—') + '</td><td>' + flag + '</td></tr>';
    });
    if (!rows) rows = '<tr><td colspan="10">No projects match this search. If this is empty for everyone, tracker data has not loaded yet — open Dashboard first, then come back here.</td></tr>';
    return '<div class="fke-panel"><h3>FNE Tracker projects (read-only)</h3>' +
      '<p class="fke-note">Data from list <strong>FNE Tracker GKLA 23-24</strong>. Updates are done in Tracker List / New Entry — not on this screen.</p>' +
      '<label>Search</label><input type="search" placeholder="Customer, FES, Bid ref, manager…" value="' + h(PROJ_SEARCH) + '" oninput="fkeProjSearch(this.value)">' +
      '<div class="scroll" style="margin-top:.75rem"><table class="fke"><thead><tr>' +
      '<th>FES</th><th>Customer</th><th>Bid Ref</th><th>FNE Manager</th><th>Status</th><th>Health</th><th>Expected RFS</th><th>Actual RFS</th><th>Blocker</th><th></th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  function renderVendor() {
    var rows = '';
    ESCALATIONS.forEach(function (e) {
      if (closed(e.status) || !/contractor|delivery|permit|access/i.test(e.category)) return;
      rows += '<tr><td>' + e.id + '</td><td>' + e.projectItemId + '</td><td>' + h(e.customerName) + '</td><td>' + h(e.category) + '</td><td>' + h(e.priority) + '</td><td>' + h(e.status) + '</td></tr>';
    });
    if (!rows) rows = '<tr><td colspan="6">No open contractor / delivery / permit / access escalations.</td></tr>';
    return '<div class="fke-panel"><h3>Vendor &amp; contractor monitoring</h3>' +
      '<p class="fke-note">There is no vendor list on the tracker. This view uses escalation category (Contractor, Delivery, Permit, Access).</p>' +
      '<div class="scroll"><table class="fke"><thead><tr><th>ID</th><th>Proj</th><th>Customer</th><th>Category</th><th>Priority</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  function renderFinancial() {
    if (!(window.USER && (window.USER.IsAdmin || String(window.USER.role || '').toLowerCase().indexOf('manager') >= 0))) {
      return '<div class="fke-panel"><h3>Financial monitoring</h3><p class="fke-note">Limited to Admin / FNE Manager.</p></div>';
    }
    var tcv = 0, est = 0, rows = '', shown = 0;
    projects().forEach(function (p) {
      tcv += n(p.tcv); est += n(p.estimatedCost);
      if (!inProg(p.requestStatus) || shown >= 300) return;
      shown++;
      rows += '<tr><td>' + p.id + '</td><td>' + h(p.customerName) + '</td><td>' + h(p.fneManager) + '</td><td>' + money(p.estimatedCost) + '</td><td>' + money(p.mrc) + '</td><td>' + money(p.otc) + '</td><td>' + money(p.tcv) + '</td></tr>';
    });
    return '<div class="fke-cards">' + card('Portfolio TCV', money(tcv)) + card('Sum estimated cost', money(est)) + '</div>' +
      '<div class="fke-panel"><h3>In-progress project costs</h3><p class="fke-note">Informational — there is no approved-budget field, so this is not a % “within budget” KPI.</p>' +
      '<div class="scroll"><table class="fke"><thead><tr><th>ID</th><th>Customer</th><th>Manager</th><th>Est. cost</th><th>MRC</th><th>OTC</th><th>TCV</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7">None</td></tr>') + '</tbody></table></div></div>';
  }
  function money(v) {
    var x = n(v);
    if (!x) return '—';
    if (x >= 1e6) return (x / 1e6).toFixed(2) + 'M';
    if (x >= 1e3) return (x / 1e3).toFixed(1) + 'K';
    return String(Math.round(x));
  }

  function renderReports(s) {
    return '<div class="fke-panel"><h3>Reports</h3>' +
      '<p class="fke-note">Snapshot ' + new Date().toLocaleString('en-GB') + ' · Open escalations ' + s.open + ' · RFS overdue ' + s.overdue + '</p>' +
      '<button type="button" class="export-btn" onclick="fkeExportProjects()">Export projects CSV</button> ' +
      '<button type="button" class="export-btn" onclick="fkeExportEsc()">Export escalations CSV</button></div>';
  }

  function render() {
    injectCss();
    var root = ensureView();
    if (!root) return;
    var s = stats();
    var html = headHtml() + tabsHtml();
    if (TAB === 'kpis') html += renderKpis(s);
    else if (TAB === 'escalations') html += renderEscalations();
    else if (TAB === 'projects') html += renderProjects();
    else if (TAB === 'vendor') html += renderVendor();
    else if (TAB === 'financial') html += renderFinancial();
    else if (TAB === 'reports') html += renderReports(s);
    else html += renderDashboard(s);
    root.innerHTML = html;
  }

  function mapEsc(it) {
    return {
      id: it.Id,
      projectItemId: n(it[F.Project_Item_Id]),
      fes: it[F.FES] || '',
      bidRef: it[F.Bid_Ref] || '',
      customerName: it[F.Customer_Name] || '',
      category: choice(it[F.Escalation_Category]),
      priority: choice(it[F.Priority]) || 'Medium',
      status: choice(it[F.Status]) || 'Open',
      escalationDate: it[F.Escalation_Date],
      targetResolutionDate: it[F.Target_Resolution_Date],
      currentBlocker: it[F.Current_Blocker] || '',
      actionRequired: it[F.Action_Required] || '',
      remarks: it[F.Remarks] || '',
      resolutionDate: it[F.Resolution_Date]
    };
  }

  function loadMeta(cb) {
    var site = window.SP_SITE || 'http://sharedspaces:8081/sites/FGKA';
    var url = site + "/_api/web/lists/getbytitle('FNE Tracker GKLA 23-24')/items?$select=Id,Title,Created,Modified,Current_x0020_Blocker&$top=5000";
    if (typeof spGet !== 'function') { if (cb) cb(); return; }
    spGet(url, function (err, data) {
      META = {};
      if (!err && data && data.d && data.d.results) {
        data.d.results.forEach(function (it) {
          META[it.Id] = { title: it.Title || '', created: it.Created, modified: it.Modified, blocker: choice(it.Current_x0020_Blocker) || '' };
        });
      }
      if (cb) cb();
    });
  }
  function loadEsc(cb) {
    var site = window.SP_SITE || 'http://sharedspaces:8081/sites/FGKA';
    var sel = 'Id,' + F.Project_Item_Id + ',' + F.FES + ',' + F.Bid_Ref + ',' + F.Customer_Name + ',' +
      F.Escalation_Category + ',' + F.Priority + ',' + F.Escalation_Date + ',' + F.Target_Resolution_Date + ',' +
      F.Status + ',' + F.Current_Blocker + ',' + F.Action_Required + ',' + F.Remarks + ',' + F.Resolution_Date;
    var url = site + "/_api/web/lists/getbytitle('" + encodeURIComponent(ESC_LIST) + "')/items?$select=" + encodeURIComponent(sel) + '&$top=5000&$orderby=Id desc';
    if (typeof spGet !== 'function') { if (cb) cb(); return; }
    spGet(url, function (err, data) {
      ESCALATIONS = (!err && data && data.d) ? data.d.results.map(mapEsc) : [];
      if (cb) cb();
    });
  }
  function refresh(cb) {
    loadMeta(function () { loadEsc(function () { if (cb) cb(); }); });
  }

  function mgrMail(name) {
    var map = {
      'husham salih': 'husham.salih@du.ae',
      'tehleel lone': 'tehleel.lone@du.ae',
      'jamal sattar': 'jamal.sattar@du.ae',
      'arafat wanchoo': 'arafat.wanchoo@du.ae',
      'ishfaq deen': 'ishfaq.deen@du.ae'
    };
    return map[String(name || '').toLowerCase().trim()] || '';
  }
  function mailTo(to, subj, body) {
    var a = document.createElement('a');
    a.href = 'mailto:' + (to ? encodeURIComponent(to) : '') + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
  function csv(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = name;
    a.click();
  }
  function q(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }

  window.fkeSetTab = function (t) { TAB = t; render(); };
  window.fkeProjSearch = function (v) { PROJ_SEARCH = v; render(); };
  window.fkeEscPick = function (sel) {
    var id = parseInt(sel.value, 10);
    var p = projects().filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    if ($('fkeEscFes')) $('fkeEscFes').value = meta(p.id).title || '';
    if ($('fkeEscBid')) $('fkeEscBid').value = p.bidRef !== '—' ? p.bidRef : '';
    if ($('fkeEscCust')) $('fkeEscCust').value = p.customerName !== '—' ? p.customerName : '';
  };
  window.fkeMailRfs = function (id, kind) {
    var p = projects().filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    mailTo(mgrMail(p.fneManager),
      (kind === 'overdue' ? '[Overdue] Expected RFS — ' : '[Reminder] Expected RFS approaching — ') + p.customerName,
      'Project ID: ' + p.id + '\nCustomer: ' + p.customerName + '\nExpected RFS: ' + fmt(p.expectedRFS) + '\nFNE Manager: ' + p.fneManager + '\nStatus: ' + p.requestStatus);
  };
  window.fkeMailEsc = function (id) {
    var e = ESCALATIONS.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    mailTo('', '[Escalation] ' + e.priority + ' — ' + (e.customerName || e.fes),
      'ID: ' + e.id + '\nProject: ' + e.projectItemId + '\nFES: ' + e.fes + '\nCategory: ' + e.category + '\n' + (e.actionRequired || ''));
  };
  window.fkeExportProjects = function () {
    var lines = ['fes,customer,bidRef,manager,status,health,expRfs,actRfs'];
    projects().forEach(function (p) {
      lines.push([meta(p.id).title, p.customerName, p.bidRef, p.fneManager, p.requestStatus, p.projectHealth, fmt(p.expectedRFS), fmt(p.rfsBaseline)].map(q).join(','));
    });
    csv('FNE_KPI_projects.csv', lines.join('\r\n'));
  };
  window.fkeExportEsc = function () {
    var lines = ['id,fes,customer,category,priority,status,due'];
    ESCALATIONS.forEach(function (e) {
      lines.push([e.id, e.fes, e.customerName, e.category, e.priority, e.status, fmt(e.targetResolutionDate)].map(q).join(','));
    });
    csv('FNE_escalations.csv', lines.join('\r\n'));
  };
  window.fkeSaveEsc = function (ev) {
    ev.preventDefault();
    if (!canEdit()) { alert('Read-only'); return false; }
    var fd = new FormData(ev.target);
    var projId = parseInt(fd.get('projectItemId'), 10);
    var site = window.SP_SITE || 'http://sharedspaces:8081/sites/FGKA';
    function toSp(d) { return d ? d + 'T12:00:00Z' : null; }
    function send(typeName) {
      var payload = { __metadata: { type: typeName }, Title: 'ESC-' + projId + '-' + (fd.get('category') || 'Issue') };
      payload[F.Project_Item_Id] = projId;
      payload[F.FES] = fd.get('fes') || '';
      payload[F.Bid_Ref] = fd.get('bidRef') || '';
      payload[F.Customer_Name] = fd.get('customerName') || '';
      payload[F.Escalation_Category] = fd.get('category');
      payload[F.Priority] = fd.get('priority');
      payload[F.Status] = fd.get('status');
      payload[F.Current_Blocker] = fd.get('currentBlocker') || '';
      payload[F.Action_Required] = fd.get('actionRequired') || '';
      payload[F.Remarks] = fd.get('remarks') || '';
      var ed = toSp(fd.get('escalationDate')); if (ed) payload[F.Escalation_Date] = ed;
      var td = toSp(fd.get('targetResolutionDate')); if (td) payload[F.Target_Resolution_Date] = td;
      var rd = toSp(fd.get('resolutionDate')); if (rd) payload[F.Resolution_Date] = rd;
      spPost(site + "/_api/web/lists/getbytitle('" + encodeURIComponent(ESC_LIST) + "')/items", payload, function (err) {
        if (err) alert('Save failed. Create list FNE_Escalation_Register with the agreed columns.');
        else refresh(function () { TAB = 'escalations'; render(); });
      });
    }
    if (ITEM_TYPE) { send(ITEM_TYPE); return false; }
    spGet(site + "/_api/web/lists/getbytitle('" + encodeURIComponent(ESC_LIST) + "')?$select=ListItemEntityTypeFullName", function (err, data) {
      if (err || !data || !data.d) { alert('List FNE_Escalation_Register not found.'); return; }
      ITEM_TYPE = data.d.ListItemEntityTypeFullName;
      send(ITEM_TYPE);
    });
    return false;
  };

  window.fkeShowMain = function (navEl) {
    document.querySelectorAll('.nav-item').forEach(function (n) { n.classList.remove('active'); });
    if (navEl) navEl.classList.add('active');
    injectCss();
    hideOthers();
    var root = ensureView();
    if (root) root.innerHTML = '<p class="fke-note" style="padding:1rem">Loading KPI screens…</p>';
    render();
    refresh(function () { render(); });
  };
  window.fkeOnDashboardLaunch = function () {
    injectCss();
    if (typeof applyKpiNavVisibility === 'function') applyKpiNavVisibility();
  };
})();
// END fne-kpi-escalation.js v20261217k
