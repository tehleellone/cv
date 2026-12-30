(function () {
    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    function esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function money(v) {
        var n = Number(v) || 0;
        return n.toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function parseDate(val) {
        if (!val) return null;
        if (val instanceof Date && !isNaN(val.getTime())) return val;
        var s = String(val).trim();
        var iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]);
        var dmy = s.match(/^(\d{1,2})[\/\-](\w{3}|\d{1,2})[\/\-](\d{4})/);
        if (dmy) {
            var mon = dmy[2];
            var mi = MONTHS_SHORT.indexOf(mon);
            if (mi < 0) mi = parseInt(mon, 10) - 1;
            if (mi >= 0) return new Date(+dmy[3], mi, +dmy[1]);
        }
        var d = new Date(s);
        return isNaN(d.getTime()) ? null : d;
    }

    function daysBetween(a, b) {
        if (!a || !b) return null;
        return Math.round((b.getTime() - a.getTime()) / 86400000);
    }

    function parseTriplet(typeVal) {
        var raw = String(typeVal || '').trim();
        var parts = raw.split('_').filter(Boolean);
        var segment = parts[0] || '';
        var lob = '';
        var category = '';
        parts.forEach(function (p) {
            var u = p.toLowerCase();
            if (!lob && (u.indexOf('mobile') >= 0 || u.indexOf('fixed') >= 0 || u.indexOf('managed') >= 0)) lob = p;
            if (!category && (u.indexOf('billing') >= 0 || u === 'other' || u.indexOf('service') >= 0 || u.indexOf('product') >= 0 || u.indexOf('general') >= 0)) category = p;
        });
        if (!lob && parts[1]) lob = parts[1];
        if (!category && parts.length) category = parts[parts.length - 1];
        var billing = /billing/i.test(raw) || /billing/i.test(category);
        return {
            raw: raw || '—',
            segment: /^ent$/i.test(segment) ? 'Enterprise' : (segment || '—'),
            lob: lob || '—',
            category: billing ? 'Billing' : (category || 'Other'),
            billing: billing
        };
    }

    function isCompletedStatus(status) {
        return /done|closed|complete|resolved|cancel|reject|shared/i.test(String(status || ''));
    }

    function isOpenStatus(status) {
        return /open|assign|unassign|progress|queue|pending/i.test(String(status || '')) && !isCompletedStatus(status);
    }

    function countBy(rows, fn) {
        var map = {};
        (rows || []).forEach(function (row) {
            var key = fn(row) || '—';
            map[key] = (map[key] || 0) + 1;
        });
        return Object.keys(map).sort(function (a, b) { return map[b] - map[a]; }).map(function (k) {
            return { label: k, value: map[k] };
        });
    }

    function barChart(items, color) {
        var rows = items && items.length ? items : [{ label: 'None', value: 0 }];
        var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([1]));
        var html = '<div class="bars">';
        rows.slice(0, 8).forEach(function (row) {
            var pct = Math.round((row.value / max) * 100);
            html += '<div class="bar-row"><div class="bar-label">' + esc(row.label) + '</div>' +
                '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:' + color + '"></div></div>' +
                '<div class="bar-val">' + row.value + '</div></div>';
        });
        html += '</div>';
        return html;
    }

    function tableHtml(headers, rows) {
        var html = '<table><thead><tr>' + headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>';
        if (!rows.length) {
            html += '<tr><td colspan="' + headers.length + '" class="empty">No records for this account in the selected month.</td></tr>';
        }
        rows.forEach(function (row) {
            html += '<tr>' + row.map(function (cell) { return '<td>' + esc(cell == null || cell === '' ? '—' : cell) + '</td>'; }).join('') + '</tr>';
        });
        html += '</tbody></table>';
        return html;
    }

    function kpi(label, value) {
        return '<div class="kpi"><div class="kpi-val">' + esc(value) + '</div><div class="kpi-lbl">' + esc(label) + '</div></div>';
    }

    function page(title, body) {
        return '<section class="page"><header class="page-h"><div><div class="brand">du · Monthly Service Review</div><h2>' +
            esc(title) + '</h2></div><div class="page-meta" data-meta></div></header>' + body +
            '<footer class="page-f">Internal · Prepared for the customer service review</footer></section>';
    }

    function slaForActivities(rows) {
        var completed = (rows || []).filter(function (r) { return String(r.ACTIVITY_STATUS || '') === 'Done'; });
        if (!completed.length) return { pct: 0, met: 0, total: 0 };
        var met = 0;
        completed.forEach(function (r) {
            var created = parseDate(r.ACTIVITY_CREATION);
            var closed = parseDate(r.ACTIVITY_CLOSE_DT);
            var days = daysBetween(created, closed);
            if (days == null) {
                var age = String(r.AGEING_ACTIVITY || '').match(/(\d+)/);
                days = age ? parseInt(age[1], 10) : null;
            }
            if (days != null && days <= 2) met += 1;
        });
        return { pct: Math.round((met / completed.length) * 100), met: met, total: completed.length };
    }

    function slaForTickets(rows) {
        var withSla = (rows || []).filter(function (r) { return r.SLA; });
        if (!withSla.length) return { pct: 0, met: 0, total: 0 };
        var met = withSla.filter(function (r) { return String(r.SLA).toLowerCase() !== 'breached'; }).length;
        return { pct: Math.round((met / withSla.length) * 100), met: met, total: withSla.length };
    }

    function isBillingRow(row) {
        var ticketType = String(row.TICKET_TYPE || '');
        if (/non[\s_-]*billing/i.test(ticketType)) return false;
        if (/^billing$/i.test(ticketType.trim())) return true;
        if (/billing/i.test(row.AREA || '')) return true;
        return parseTriplet(row.TYPE).billing;
    }

    function isComplaint(row) {
        var blob = [row.TYPE, row.AREA, row.SUB_AREA, row.TICKET_TYPE].join(' ').toLowerCase();
        return blob.indexOf('complaint') >= 0;
    }

    function planRowsFromState(state, monthKey) {
        if (!state || !state.rows) return [];
        return (state.rows || []).filter(function (r) { return r.monthKey === monthKey; }).reduce(function (out, row) {
            var plans = row.plans && row.plans.length ? row.plans : (row.plan ? [row.plan] : []);
            if (row.plan && plans.indexOf(row.plan) < 0) plans = [row.plan];
            plans.forEach(function (plan) {
                out.push({
                    lob: row.lob === 'Fixed' ? 'Fixed' : 'Mobile',
                    plan: plan,
                    quantity: Number(row.quantity) || 0,
                    changeType: row.changeType || ''
                });
            });
            return out;
        }, []);
    }

    function workingPlans(state) {
        return (state && state.working ? state.working : []).filter(function (r) { return r.plan; });
    }

    function monthKeyFromDate(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    }

    function prevMonthKey(key) {
        var p = String(key || '').split('-');
        var d = new Date(+p[0], +p[1] - 2, 1);
        return monthKeyFromDate(d);
    }

    function monthLabel(key) {
        var p = String(key || '').split('-');
        if (p.length < 2) return key || '';
        return MONTHS[(+p[1]) - 1] + ' ' + p[0];
    }

    function revenueSeries(account, months) {
        return (months || []).map(function (m) {
            return {
                label: m.label || ((MONTHS_SHORT[m.month] || '') + '-' + String(m.year).slice(-2)),
                value: account && account.allMonths ? (Number(account.allMonths[m.field]) || 0) : 0
            };
        });
    }

    function buildHtml(model) {
        var meta = esc(model.customer) + ' · ' + esc(model.accountCode) + ' · ' + esc(model.monthLabel);
        var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Monthly Service Review · ' +
            esc(model.accountCode) + '</title><style>' + css() + '</style></head><body>';

        html += '<section class="page cover"><div class="cover-top">du</div>' +
            '<div class="cover-card"><div class="cover-kicker">Monthly Service Review</div>' +
            '<h1>' + esc(model.customer) + '</h1>' +
            '<div class="cover-code">' + esc(model.accountCode) + '</div>' +
            '<div class="cover-month">' + esc(model.monthLabel) + '</div></div>' +
            '<div class="cover-foot">Prepared for customer review · Service Management</div></section>';

        html += page('Portfolio overview', portfolioBody(model));
        html += page('Service requests · Activities', activityBody(model));
        html += page('Trouble tickets', ticketBody(model));
        html += page('Events', eventBody(model));
        html += page('Complaints', complaintBody(model));
        html += page('Revenue · last 3 months', revenueBody(model));
        html += '<section class="page close"><h2>Thank you</h2><p>Add life to life</p></section>';
        html += '<script>document.querySelectorAll("[data-meta]").forEach(function(el){el.textContent=' +
            JSON.stringify(model.customer + ' · ' + model.accountCode + ' · ' + model.monthLabel) +
            '});window.onload=function(){setTimeout(function(){window.print();},250);};<\/script>';
        html += '</body></html>';
        return html;
    }

    function portfolioBody(model) {
        var html = '<div class="kpis">' +
            kpi('Mobile services', model.currentPlans.filter(function (p) { return p.lob === 'Mobile'; }).length) +
            kpi('Fixed services', model.currentPlans.filter(function (p) { return p.lob === 'Fixed'; }).length) +
            kpi('New services', model.changes.filter(function (p) { return p.changeType === 'New service'; }).length) +
            kpi('Reducing', model.changes.filter(function (p) { return p.changeType === 'Reducing'; }).length) +
            '</div>';
        html += '<div class="split">';
        html += '<div><h3>Previous month · ' + esc(model.prevMonthLabel) + '</h3>' +
            tableHtml(['LOB', 'Service', 'Quantity'], model.prevPlans.map(function (p) { return [p.lob, p.plan, p.quantity]; })) + '</div>';
        html += '<div><h3>Current services · ' + esc(model.monthLabel) + '</h3>' +
            tableHtml(['LOB', 'Service', 'Quantity'], model.currentPlans.map(function (p) { return [p.lob, p.plan, p.quantity]; })) + '</div>';
        html += '</div>';
        html += '<h3>Changes this month</h3>' +
            tableHtml(['LOB', 'Service', 'Quantity', 'Change'], model.changes.map(function (p) {
                return [p.lob, p.plan, p.quantity, p.changeType || '—'];
            }));
        return html;
    }

    function activityBody(model) {
        var rows = model.activities;
        var sla = slaForActivities(rows);
        var completed = rows.filter(function (r) { return isCompletedStatus(r.ACTIVITY_STATUS); }).length;
        var open = rows.filter(function (r) { return isOpenStatus(r.ACTIVITY_STATUS); }).length;
        var html = '<p class="lead">' + sla.pct + '% of completed service requests closed within SLA (' + sla.met + ' of ' + sla.total + ').</p>';
        html += '<div class="kpis">' + kpi('Requests', rows.length) + kpi('Completed', completed) + kpi('In progress', open) + kpi('SLA', sla.pct + '%') + '</div>';
        html += '<div class="charts3">' +
            '<div><h3>Status</h3>' + barChart(countBy(rows, function (r) { return isCompletedStatus(r.ACTIVITY_STATUS) ? 'Completed' : 'In Progress'; }), '#7c3aed') + '</div>' +
            '<div><h3>Service request type</h3>' + barChart(countBy(rows, function (r) { return r.OPTY_AREA || r.ACTIVITY_TYPE || 'Other'; }), '#c724b1') + '</div>' +
            '<div><h3>LOB</h3>' + barChart(countBy(rows, function (r) { return r.OPTY_CD || parseTriplet(r.ACTIVITY_TYPE).lob; }), '#0f766e') + '</div>' +
            '</div>';
        html += tableHtml(
            ['Account', 'Relation', 'Type', 'LOB', 'Description', 'Status', 'Due date', 'Comments'],
            rows.map(function (r) {
                return [r._etaAccount, r._etaRelation, r.OPTY_AREA || r.ACTIVITY_TYPE, r.OPTY_CD, r.DESCRIPTION, r.ACTIVITY_STATUS, r.ACTIVITY_CLOSE_DT || r.ACTIVITY_CREATION, r.COMMENTS];
            })
        );
        return html;
    }

    function ticketBody(model) {
        var rows = model.tickets;
        var sla = slaForTickets(rows);
        var html = '<div class="kpis">' +
            kpi('Tickets', rows.length) +
            kpi('Completed', rows.filter(function (r) { return isCompletedStatus(r.TT_STATUS); }).length) +
            kpi('In progress', rows.filter(function (r) { return isOpenStatus(r.TT_STATUS); }).length) +
            kpi('SLA within target', sla.pct + '%') +
            '</div>';
        html += '<div class="charts3">' +
            '<div><h3>Status</h3>' + barChart(countBy(rows, function (r) { return isCompletedStatus(r.TT_STATUS) ? 'Completed' : 'In Progress'; }), '#7c3aed') + '</div>' +
            '<div><h3>Billing vs other</h3>' + barChart(countBy(rows, function (r) { return isBillingRow(r) ? 'Billing' : 'Non-Billing'; }), '#c724b1') + '</div>' +
            '<div><h3>Service request type</h3>' + barChart(countBy(rows, function (r) { return r.AREA || 'Other'; }), '#0f766e') + '</div>' +
            '</div>';
        html += tableHtml(
            ['Account', 'Ticket', 'Type', 'LOB', 'Area', 'Status', 'SLA', 'Opened', 'Closed'],
            rows.map(function (r) {
                var t = parseTriplet(r.TYPE);
                return [r._etaAccount, r.TICKET_NUMBER, r.TYPE, t.lob, r.AREA, r.TT_STATUS, r.SLA, r.OPEN_TIME, r.CLOSE_DATE];
            })
        );
        return html;
    }

    function eventBody(model) {
        var rows = model.events.filter(function (r) { return !isComplaint(r); });
        var html = '<div class="kpis">' + kpi('Events', rows.length) +
            kpi('Completed', rows.filter(function (r) { return isCompletedStatus(r.STATUS); }).length) +
            kpi('In progress', rows.filter(function (r) { return isOpenStatus(r.STATUS); }).length) + '</div>';
        html += '<div class="charts3">' +
            '<div><h3>Status</h3>' + barChart(countBy(rows, function (r) { return isCompletedStatus(r.STATUS) ? 'Completed' : 'In Progress'; }), '#7c3aed') + '</div>' +
            '<div><h3>Billing vs other</h3>' + barChart(countBy(rows, function (r) { return isBillingRow(r) ? 'Billing' : 'Non-Billing'; }), '#c724b1') + '</div>' +
            '<div><h3>Service request type</h3>' + barChart(countBy(rows, function (r) { return r.AREA || 'Other'; }), '#0f766e') + '</div>' +
            '</div>';
        html += tableHtml(
            ['Account', 'Type', 'LOB', 'Area', 'Sub area', 'Status', 'Service number', 'Created'],
            rows.map(function (r) {
                var t = parseTriplet(r.TYPE);
                return [r._etaAccount, r.TYPE, t.lob, r.AREA, r.SUB_AREA, r.STATUS, r.SERVICE_NUMBER, r.CREATED];
            })
        );
        return html;
    }

    function complaintBody(model) {
        var rows = model.complaints;
        var html = rows.length
            ? '<p class="lead">' + rows.length + ' complaint' + (rows.length === 1 ? '' : 's') + ' recorded in ' + esc(model.monthLabel) + '.</p>'
            : '<p class="lead">No complaints were reported in ' + esc(model.monthLabel) + '.</p>';
        html += '<div class="kpis">' + kpi('Complaints', rows.length) +
            kpi('Billing', rows.filter(isBillingRow).length) +
            kpi('Non-billing', rows.filter(function (r) { return !isBillingRow(r); }).length) +
            kpi('Closed', rows.filter(function (r) { return isCompletedStatus(r.STATUS || r.TT_STATUS); }).length) +
            '</div>';
        html += '<div class="split">' +
            '<div><h3>Billing vs non-billing</h3>' + barChart(countBy(rows, function (r) { return isBillingRow(r) ? 'Billing' : 'Non-Billing'; }), '#c724b1') + '</div>' +
            '<div><h3>Closed vs in progress</h3>' + barChart(countBy(rows, function (r) { return isCompletedStatus(r.STATUS || r.TT_STATUS) ? 'Closed' : 'In Progress'; }), '#7c3aed') + '</div>' +
            '</div>';
        html += tableHtml(
            ['Account', 'Source', 'Type', 'Area', 'Number', 'Status', 'Description'],
            rows.map(function (r) {
                return [r._etaAccount, r._source, r.TYPE, r.AREA || r.SUB_AREA, r.SERVICE_NUMBER || r.TICKET_NUMBER, r.STATUS || r.TT_STATUS, r.DESCRIPTION];
            })
        );
        return html;
    }

    function revenueBody(model) {
        var html = '<p class="lead">Billed revenue for this account over the last 3 completed months.</p>';
        html += '<div class="kpis">' + model.revenue.map(function (r) { return kpi(r.label, money(r.value)); }).join('') + '</div>';
        html += barChart(model.revenue.map(function (r) { return { label: r.label, value: Number(r.value) || 0 }; }), '#7c3aed');
        html += tableHtml(['Account', 'Relation'].concat(model.revenueMonths), model.revenueRows);
        return html;
    }

    function css() {
        return '@page{size:A4 landscape;margin:12mm}' +
            'body{margin:0;font-family:Inter,Segoe UI,Arial,sans-serif;color:#1e1133;background:#fff}' +
            '.page{page-break-after:always;min-height:180mm;display:flex;flex-direction:column;padding-bottom:8px}' +
            '.cover{background:#1a0a2e;color:#fff;display:flex;flex-direction:column;justify-content:space-between;padding:28px 32px}' +
            '.cover-top{font-weight:800;letter-spacing:.08em}' +
            '.cover-card{border:1px solid rgba(255,255,255,.28);border-radius:18px;padding:36px 40px;max-width:720px}' +
            '.cover-kicker{font-size:28px;font-weight:500;margin-bottom:18px}' +
            '.cover h1{font-size:34px;line-height:1.2;margin:0 0 10px}' +
            '.cover-code,.cover-month{font-size:22px;opacity:.92}' +
            '.cover-foot{font-size:12px;opacity:.7}' +
            '.page-h{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #7c3aed;padding-bottom:8px;margin-bottom:16px}' +
            '.brand{font-size:11px;font-weight:700;color:#7c3aed;letter-spacing:.04em}' +
            '.page-h h2{margin:4px 0 0;font-size:22px}' +
            '.page-meta{font-size:12px;color:#4b3f6b}' +
            '.page-f{margin-top:auto;padding-top:12px;font-size:10px;color:#8b7aad}' +
            '.lead{font-size:14px;margin:0 0 12px}' +
            '.kpis{display:flex;gap:10px;margin:0 0 14px}' +
            '.kpi{flex:1;border:1px solid #ead9ff;border-radius:10px;padding:10px 12px;background:#faf6ff}' +
            '.kpi-val{font-size:20px;font-weight:800}' +
            '.kpi-lbl{font-size:11px;color:#4b3f6b;margin-top:2px}' +
            '.split,.charts3{display:grid;gap:16px;margin-bottom:14px}' +
            '.split{grid-template-columns:1fr 1fr}' +
            '.charts3{grid-template-columns:1fr 1fr 1fr}' +
            'h3{font-size:13px;margin:0 0 8px}' +
            'table{width:100%;border-collapse:collapse;font-size:11px}' +
            'th,td{border-bottom:1px solid #ead9ff;padding:6px 7px;text-align:left;vertical-align:top}' +
            'th{background:#f6efff;font-size:10px;text-transform:uppercase;letter-spacing:.03em}' +
            '.empty{color:#8b7aad}' +
            '.bars{display:flex;flex-direction:column;gap:6px}' +
            '.bar-row{display:grid;grid-template-columns:110px 1fr 36px;gap:8px;align-items:center}' +
            '.bar-label{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
            '.bar-track{height:8px;background:#f1e8ff;border-radius:99px;overflow:hidden}' +
            '.bar-fill{height:100%}' +
            '.bar-val{font-size:11px;font-weight:700;text-align:right}' +
            '.close{display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1a0a2e;color:#fff}' +
            '.close h2{font-size:36px;margin:0 0 8px}' +
            '@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}';
    }

    async function collectModel() {
        var account = window.EDIT_ACCOUNT_DATA;
        if (!account && window.EDIT_ACCOUNT_CODE && window.ALL_DATA) {
            account = window.ALL_DATA.find(function (a) { return a.code === window.EDIT_ACCOUNT_CODE; });
        }
        if (!account) throw new Error('Open an account in Edit first.');
        var eta = window._smEditEtaState;
        if (!eta || !eta.loaded) {
            if (typeof window.smLoadEditEtaData === 'function') await window.smLoadEditEtaData();
            eta = window._smEditEtaState;
        }
        if (!eta || !eta.loaded) throw new Error('Load TT Events Activities before extracting the review.');

        var rateState = window._smRatePlanState || {};
        var reviewDate = rateState.date ? new Date(rateState.date) : new Date();
        if (eta.filterYear && eta.filterMonth) {
            reviewDate = new Date(+eta.filterYear, +eta.filterMonth - 1, 1);
        } else if (typeof getPreviousMonth === 'function') {
            var prev = getPreviousMonth();
            reviewDate = new Date(prev.year, prev.month, 1);
        }
        var monthKey = monthKeyFromDate(reviewDate);
        var prevKey = prevMonthKey(monthKey);
        var year = String(reviewDate.getFullYear());
        var monthNum = String(reviewDate.getMonth() + 1);

        function inMonth(row, kind) {
            if (typeof smEditEtaMatchesPeriod === 'function') return smEditEtaMatchesPeriod(row, kind, year, monthNum);
            return true;
        }

        var currentPlans = workingPlans(rateState);
        if (!currentPlans.length) currentPlans = planRowsFromState(rateState, monthKey);
        var prevPlans = planRowsFromState(rateState, prevKey);
        var changes = currentPlans.filter(function (p) { return p.changeType === 'New service' || p.changeType === 'Reducing'; });

        var activities = (eta.activities || []).filter(function (r) { return inMonth(r, 'activities'); });
        var tickets = (eta.tts || []).filter(function (r) { return inMonth(r, 'tt'); });
        var events = (eta.events || []).filter(function (r) { return inMonth(r, 'events'); });
        var complaints = events.filter(isComplaint).map(function (r) { return Object.assign({ _source: 'Event' }, r); });

        var months = typeof getLastThreeCompletedMonths === 'function' ? getLastThreeCompletedMonths() : [];
        var revenue = revenueSeries(account, months);
        var monthLabels = months.map(function (m) { return m.label; });
        var revenueRows = [[account.code, 'Parent'].concat(revenue.map(function (r) { return money(r.value); }))];
        var scope = eta.scope || (typeof smEditEtaAccountScope === 'function' ? smEditEtaAccountScope(account) : { children: [] });
        (scope.children || []).forEach(function (child) {
            var childAcc = (typeof ALL_DATA !== 'undefined' ? ALL_DATA : []).find(function (a) { return a.code === child.code; });
            var series = revenueSeries(childAcc, months);
            revenueRows.push([child.code, 'Child'].concat(series.map(function (r) { return money(r.value); })));
        });

        return {
            customer: account.customer || account.code,
            accountCode: account.code,
            monthLabel: monthLabel(monthKey),
            prevMonthLabel: monthLabel(prevKey),
            currentPlans: currentPlans,
            prevPlans: prevPlans,
            changes: changes,
            activities: activities,
            tickets: tickets,
            events: events,
            complaints: complaints,
            revenue: revenue,
            revenueMonths: monthLabels,
            revenueRows: revenueRows
        };
    }

    function loadPptxGen() {
        if (window.PptxGenJS) return Promise.resolve(window.PptxGenJS);
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js';
            s.onload = function () {
                if (window.PptxGenJS) resolve(window.PptxGenJS);
                else reject(new Error('PowerPoint library did not load.'));
            };
            s.onerror = function () { reject(new Error('Could not load the PowerPoint library.')); };
            document.head.appendChild(s);
        });
    }

    function pptTable(headers, rows) {
        var head = headers.map(function (h) {
            return { text: String(h), options: { fill: { color: 'F6EFFF' }, color: '1E1133', bold: true, align: 'left' } };
        });
        var body = (rows.length ? rows : [headers.map(function (_, i) { return i === 0 ? 'No records for this month.' : ''; })]).map(function (row) {
            return row.map(function (cell) {
                return { text: String(cell == null || cell === '' ? '—' : cell), options: { color: '1E1133', align: 'left' } };
            });
        });
        return [head].concat(body);
    }

    function addSlideChrome(slide, model, title) {
        slide.addShape('rect', { x: 0, y: 0, w: 13.33, h: 0.12, fill: { color: '7C3AED' } });
        slide.addText('du  ·  Monthly Service Review', { x: 0.4, y: 0.22, w: 7, h: 0.24, fontSize: 11, color: '7C3AED', bold: true, margin: 0 });
        slide.addText(model.customer + '  ·  ' + model.accountCode + '  ·  ' + model.monthLabel, {
            x: 6.4, y: 0.22, w: 6.5, h: 0.24, fontSize: 11, color: '4B3F6B', align: 'right', margin: 0
        });
        slide.addText(title, { x: 0.4, y: 0.48, w: 12.5, h: 0.38, fontSize: 22, color: '1E1133', bold: true, margin: 0 });
    }

    function addKpis(slide, items, y) {
        items.forEach(function (item, i) {
            var x = 0.4 + i * 3.2;
            slide.addShape('roundRect', { x: x, y: y, w: 3.0, h: 0.78, fill: { color: 'FAF6FF' }, rectRadius: 0.08 });
            slide.addText(String(item.value), { x: x + 0.12, y: y + 0.08, w: 2.76, h: 0.36, fontSize: 18, bold: true, color: '1E1133', margin: 0 });
            slide.addText(item.label, { x: x + 0.12, y: y + 0.44, w: 2.76, h: 0.24, fontSize: 11, color: '4B3F6B', margin: 0 });
        });
    }

    async function buildPpt(model) {
        var PptxGenJS = await loadPptxGen();
        var pptx = new PptxGenJS();
        pptx.defineLayout({ name: 'MSR', width: 13.33, height: 7.5 });
        pptx.layout = 'MSR';
        pptx.author = 'Service Management';
        pptx.title = 'Monthly Service Review · ' + model.accountCode;
        pptx.subject = model.customer + ' · ' + model.monthLabel;

        var cover = pptx.addSlide();
        cover.addShape('rect', { x: 0, y: 0, w: 13.33, h: 7.5, fill: { color: '1A0A2E' } });
        cover.addText('du', { x: 0.55, y: 0.4, w: 2, h: 0.3, fontSize: 16, color: 'FFFFFF', bold: true, margin: 0 });
        cover.addShape('roundRect', { x: 0.55, y: 2.1, w: 8.4, h: 3.1, fill: { color: '1A0A2E' }, line: { color: 'FFFFFF', pt: 1 }, rectRadius: 0.12 });
        cover.addText('Monthly Service Review', { x: 0.85, y: 2.3, w: 7.8, h: 0.45, fontSize: 26, color: 'FFFFFF', margin: 0 });
        cover.addText(model.customer, { x: 0.85, y: 2.85, w: 7.8, h: 0.7, fontSize: 28, color: 'FFFFFF', bold: true, margin: 0 });
        cover.addText(model.accountCode, { x: 0.85, y: 3.6, w: 7.8, h: 0.35, fontSize: 20, color: 'FFFFFF', margin: 0 });
        cover.addText(model.monthLabel, { x: 0.85, y: 4.05, w: 7.8, h: 0.35, fontSize: 20, color: 'FFFFFF', margin: 0 });
        cover.addText('Prepared for customer review  ·  Service Management', { x: 0.55, y: 6.9, w: 8, h: 0.25, fontSize: 12, color: 'C4B5FD', margin: 0 });

        var portfolio = pptx.addSlide();
        addSlideChrome(portfolio, model, 'Portfolio overview');
        addKpis(portfolio, [
            { label: 'Mobile services', value: model.currentPlans.filter(function (p) { return p.lob === 'Mobile'; }).length },
            { label: 'Fixed services', value: model.currentPlans.filter(function (p) { return p.lob === 'Fixed'; }).length },
            { label: 'New services', value: model.changes.filter(function (p) { return p.changeType === 'New service'; }).length },
            { label: 'Reducing', value: model.changes.filter(function (p) { return p.changeType === 'Reducing'; }).length }
        ], 1.0);
        portfolio.addText('Previous month  ·  ' + model.prevMonthLabel, { x: 0.4, y: 1.95, w: 6, h: 0.28, fontSize: 13, bold: true, color: '1E1133', margin: 0 });
        portfolio.addTable(pptTable(['LOB', 'Service', 'Quantity'], model.prevPlans.map(function (p) { return [p.lob, p.plan, p.quantity]; })), {
            x: 0.4, y: 2.28, w: 6.1, h: 2.3, colW: [1.3, 3.4, 1.4], border: [{ pt: 0.5, color: 'EAD9FF' }], fontFace: 'Calibri', fontSize: 11, valign: 'middle'
        });
        portfolio.addText('Current services  ·  ' + model.monthLabel, { x: 6.8, y: 1.95, w: 6, h: 0.28, fontSize: 13, bold: true, color: '1E1133', margin: 0 });
        portfolio.addTable(pptTable(['LOB', 'Service', 'Quantity'], model.currentPlans.map(function (p) { return [p.lob, p.plan, p.quantity]; })), {
            x: 6.8, y: 2.28, w: 6.1, h: 2.3, colW: [1.3, 3.4, 1.4], border: [{ pt: 0.5, color: 'EAD9FF' }], fontFace: 'Calibri', fontSize: 11, valign: 'middle'
        });
        portfolio.addText('Changes this month', { x: 0.4, y: 4.7, w: 6, h: 0.28, fontSize: 13, bold: true, color: '1E1133', margin: 0 });
        portfolio.addTable(pptTable(['LOB', 'Service', 'Quantity', 'Change'], model.changes.map(function (p) { return [p.lob, p.plan, p.quantity, p.changeType]; })), {
            x: 0.4, y: 5.02, w: 12.5, h: 1.9, colW: [1.6, 5.5, 2.2, 3.2], border: [{ pt: 0.5, color: 'EAD9FF' }], fontFace: 'Calibri', fontSize: 11, valign: 'middle'
        });

        var sla = slaForActivities(model.activities);
        var act = pptx.addSlide();
        addSlideChrome(act, model, 'Service requests  ·  Activities');
        act.addText(sla.pct + '% of completed service requests closed within SLA (' + sla.met + ' of ' + sla.total + ').', {
            x: 0.4, y: 0.95, w: 12.5, h: 0.28, fontSize: 13, color: '1E1133', margin: 0
        });
        addKpis(act, [
            { label: 'Requests', value: model.activities.length },
            { label: 'Completed', value: model.activities.filter(function (r) { return isCompletedStatus(r.ACTIVITY_STATUS); }).length },
            { label: 'In progress', value: model.activities.filter(function (r) { return isOpenStatus(r.ACTIVITY_STATUS); }).length },
            { label: 'SLA', value: sla.pct + '%' }
        ], 1.3);
        act.addChart(pptx.charts.BAR, [
            { name: 'Status', labels: countBy(model.activities, function (r) { return isCompletedStatus(r.ACTIVITY_STATUS) ? 'Completed' : 'In Progress'; }).map(function (x) { return x.label; }), values: countBy(model.activities, function (r) { return isCompletedStatus(r.ACTIVITY_STATUS) ? 'Completed' : 'In Progress'; }).map(function (x) { return x.value; }) }
        ], { x: 0.4, y: 2.2, w: 4.0, h: 2.2, barGrouping: 'clustered', showValue: true, chartColors: ['7C3AED'], showLegend: false, showTitle: true, title: 'Status' });
        act.addChart(pptx.charts.BAR, [
            { name: 'Type', labels: countBy(model.activities, function (r) { return r.OPTY_AREA || r.ACTIVITY_TYPE || 'Other'; }).map(function (x) { return x.label; }), values: countBy(model.activities, function (r) { return r.OPTY_AREA || r.ACTIVITY_TYPE || 'Other'; }).map(function (x) { return x.value; }) }
        ], { x: 4.6, y: 2.2, w: 4.0, h: 2.2, barGrouping: 'clustered', showValue: true, chartColors: ['C724B1'], showLegend: false, showTitle: true, title: 'Service request type' });
        act.addChart(pptx.charts.BAR, [
            { name: 'LOB', labels: countBy(model.activities, function (r) { return r.OPTY_CD || 'Other'; }).map(function (x) { return x.label; }), values: countBy(model.activities, function (r) { return r.OPTY_CD || 'Other'; }).map(function (x) { return x.value; }) }
        ], { x: 8.8, y: 2.2, w: 4.1, h: 2.2, barGrouping: 'clustered', showValue: true, chartColors: ['0F766E'], showLegend: false, showTitle: true, title: 'LOB' });
        act.addTable(pptTable(
            ['Account', 'Type', 'LOB', 'Description', 'Status', 'Due date'],
            model.activities.slice(0, 6).map(function (r) { return [r._etaAccount, r.OPTY_AREA || r.ACTIVITY_TYPE, r.OPTY_CD, r.DESCRIPTION, r.ACTIVITY_STATUS, r.ACTIVITY_CLOSE_DT || r.ACTIVITY_CREATION]; })
        ), { x: 0.4, y: 4.55, w: 12.5, h: 2.4, colW: [1.5, 1.6, 2.0, 4.5, 1.4, 1.5], border: [{ pt: 0.5, color: 'EAD9FF' }], fontFace: 'Calibri', fontSize: 10, valign: 'middle' });

        var ttSla = slaForTickets(model.tickets);
        var tt = pptx.addSlide();
        addSlideChrome(tt, model, 'Trouble tickets');
        addKpis(tt, [
            { label: 'Tickets', value: model.tickets.length },
            { label: 'Completed', value: model.tickets.filter(function (r) { return isCompletedStatus(r.TT_STATUS); }).length },
            { label: 'In progress', value: model.tickets.filter(function (r) { return isOpenStatus(r.TT_STATUS); }).length },
            { label: 'SLA within target', value: ttSla.pct + '%' }
        ], 1.0);
        tt.addChart(pptx.charts.BAR, [
            { name: 'Billing', labels: countBy(model.tickets, function (r) { return isBillingRow(r) ? 'Billing' : 'Non-Billing'; }).map(function (x) { return x.label; }), values: countBy(model.tickets, function (r) { return isBillingRow(r) ? 'Billing' : 'Non-Billing'; }).map(function (x) { return x.value; }) }
        ], { x: 0.4, y: 1.95, w: 6.1, h: 2.3, showValue: true, chartColors: ['C724B1'], showLegend: false, showTitle: true, title: 'Billing vs other' });
        tt.addChart(pptx.charts.BAR, [
            { name: 'Area', labels: countBy(model.tickets, function (r) { return r.AREA || 'Other'; }).slice(0, 6).map(function (x) { return x.label; }), values: countBy(model.tickets, function (r) { return r.AREA || 'Other'; }).slice(0, 6).map(function (x) { return x.value; }) }
        ], { x: 6.8, y: 1.95, w: 6.1, h: 2.3, showValue: true, chartColors: ['0F766E'], showLegend: false, showTitle: true, title: 'Service request type' });
        tt.addTable(pptTable(
            ['Account', 'Ticket', 'Type', 'Area', 'Status', 'SLA'],
            model.tickets.slice(0, 7).map(function (r) { return [r._etaAccount, r.TICKET_NUMBER, r.TYPE, r.AREA, r.TT_STATUS, r.SLA]; })
        ), { x: 0.4, y: 4.4, w: 12.5, h: 2.5, colW: [1.5, 2.2, 3.0, 2.4, 1.7, 1.7], border: [{ pt: 0.5, color: 'EAD9FF' }], fontFace: 'Calibri', fontSize: 10, valign: 'middle' });

        var events = model.events.filter(function (r) { return !isComplaint(r); });
        var ev = pptx.addSlide();
        addSlideChrome(ev, model, 'Events');
        addKpis(ev, [
            { label: 'Events', value: events.length },
            { label: 'Completed', value: events.filter(function (r) { return isCompletedStatus(r.STATUS); }).length },
            { label: 'In progress', value: events.filter(function (r) { return isOpenStatus(r.STATUS); }).length },
            { label: 'Billing', value: events.filter(isBillingRow).length }
        ], 1.0);
        ev.addTable(pptTable(
            ['Account', 'Type', 'Area', 'Sub area', 'Status', 'Service number', 'Created'],
            events.slice(0, 10).map(function (r) { return [r._etaAccount, r.TYPE, r.AREA, r.SUB_AREA, r.STATUS, r.SERVICE_NUMBER, r.CREATED]; })
        ), { x: 0.4, y: 2.0, w: 12.5, h: 4.8, colW: [1.5, 2.8, 2.2, 2.0, 1.6, 1.4, 1.0], border: [{ pt: 0.5, color: 'EAD9FF' }], fontFace: 'Calibri', fontSize: 10, valign: 'middle' });

        var comp = pptx.addSlide();
        addSlideChrome(comp, model, 'Complaints');
        comp.addText(model.complaints.length ? (model.complaints.length + ' complaint' + (model.complaints.length === 1 ? '' : 's') + ' recorded in ' + model.monthLabel + '.') : ('No complaints were reported in ' + model.monthLabel + '.'), {
            x: 0.4, y: 0.95, w: 12.5, h: 0.28, fontSize: 13, color: '1E1133', margin: 0
        });
        addKpis(comp, [
            { label: 'Complaints', value: model.complaints.length },
            { label: 'Billing', value: model.complaints.filter(isBillingRow).length },
            { label: 'Non-billing', value: model.complaints.filter(function (r) { return !isBillingRow(r); }).length },
            { label: 'Closed', value: model.complaints.filter(function (r) { return isCompletedStatus(r.STATUS || r.TT_STATUS); }).length }
        ], 1.3);
        comp.addTable(pptTable(
            ['Account', 'Source', 'Type', 'Area', 'Number', 'Status', 'Description'],
            model.complaints.slice(0, 8).map(function (r) { return [r._etaAccount, r._source, r.TYPE, r.AREA || r.SUB_AREA, r.SERVICE_NUMBER || r.TICKET_NUMBER, r.STATUS || r.TT_STATUS, r.DESCRIPTION]; })
        ), { x: 0.4, y: 2.25, w: 12.5, h: 4.5, colW: [1.4, 1.2, 2.6, 1.6, 1.6, 1.5, 2.6], border: [{ pt: 0.5, color: 'EAD9FF' }], fontFace: 'Calibri', fontSize: 10, valign: 'middle' });

        var rev = pptx.addSlide();
        addSlideChrome(rev, model, 'Revenue  ·  last 3 months');
        addKpis(rev, model.revenue.map(function (r) { return { label: r.label, value: money(r.value) }; }), 1.0);
        rev.addChart(pptx.charts.BAR, [
            { name: 'Billed revenue', labels: model.revenue.map(function (r) { return r.label; }), values: model.revenue.map(function (r) { return Number(r.value) || 0; }) }
        ], { x: 0.4, y: 1.95, w: 12.5, h: 2.5, showValue: true, chartColors: ['7C3AED'], showLegend: false, showTitle: true, title: 'Billed revenue' });
        rev.addTable(pptTable(['Account', 'Relation'].concat(model.revenueMonths), model.revenueRows), {
            x: 0.4, y: 4.6, w: 12.5, h: 2.2, border: [{ pt: 0.5, color: 'EAD9FF' }], fontFace: 'Calibri', fontSize: 11, valign: 'middle'
        });

        var close = pptx.addSlide();
        close.addShape('rect', { x: 0, y: 0, w: 13.33, h: 7.5, fill: { color: '1A0A2E' } });
        close.addText('Thank you', { x: 0.5, y: 3.0, w: 12.3, h: 0.6, fontSize: 36, color: 'FFFFFF', align: 'center', bold: true, margin: 0 });
        close.addText('Add life to life', { x: 0.5, y: 3.7, w: 12.3, h: 0.35, fontSize: 16, color: 'C4B5FD', align: 'center', margin: 0 });

        await pptx.writeFile({ fileName: 'MSR_' + model.accountCode + '_' + model.monthLabel.replace(/\s+/g, '_') + '.pptx' });
    }

    window.smExtractMsrPdf = async function () {
        var btn = document.getElementById('editExtractPdfBtn');
        try {
            if (btn) { btn.disabled = true; btn.textContent = 'Preparing PDF…'; }
            var model = await collectModel();
            var win = window.open('', '_blank');
            if (!win) throw new Error('Allow pop-ups to extract the PDF.');
            win.document.open();
            win.document.write(buildHtml(model));
            win.document.close();
        } catch (err) {
            alert(err.message || 'Could not extract the Monthly Service Review.');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i data-lucide="file-text" style="width:16px;height:16px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>Extract to PDF';
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
        }
    };

    window.smExtractMsrPpt = async function () {
        var btn = document.getElementById('editExtractPptBtn');
        try {
            if (btn) { btn.disabled = true; btn.textContent = 'Preparing PPT…'; }
            var model = await collectModel();
            await buildPpt(model);
        } catch (err) {
            alert(err.message || 'Could not extract the Monthly Service Review PPT.');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i data-lucide="file-type" style="width:16px;height:16px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>Extract to PPT';
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
        }
    };
})();
