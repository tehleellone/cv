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

    function rowDate(row, kind) {
        if (kind === 'tt') return parseDate(row.OPEN_TIME || row.CLOSE_DATE);
        if (kind === 'events') return parseDate(row.CREATED || row.Date);
        return parseDate(row.ACTIVITY_CREATION || row.ACTIVITY_CLOSE_DT);
    }

    function rowMonthKey(row, kind) {
        var d = rowDate(row, kind);
        if (d) return monthKeyFromDate(d);
        if (row && row.Year && String(row.Year) !== 'NaN' && (row._etaMonthNum || row.Month)) {
            var monthNum = row._etaMonthNum;
            if (!monthNum && row.Month) {
                var idx = MONTHS_SHORT.indexOf(String(row.Month).split('-')[0]);
                if (idx >= 0) monthNum = idx + 1;
            }
            if (monthNum) return String(row.Year) + '-' + String(monthNum).padStart(2, '0');
        }
        return '';
    }

    function monthsWithData(eta) {
        var keys = {};
        [['tt', eta.tts], ['events', eta.events], ['activities', eta.activities]].forEach(function (pair) {
            (pair[1] || []).forEach(function (row) {
                var key = rowMonthKey(row, pair[0]);
                if (key) keys[key] = true;
            });
        });
        return Object.keys(keys).sort();
    }

    function monthInfoFromKey(key) {
        var p = String(key || '').split('-');
        var date = new Date(+p[0], +p[1] - 1, 1);
        if (typeof getMonthInfo === 'function') return getMonthInfo(date);
        return {
            label: MONTHS_SHORT[date.getMonth()] + '-' + String(date.getFullYear()).slice(-2),
            field: MONTHS_SHORT[date.getMonth()] + '_x002d_' + String(date.getFullYear()).slice(-2),
            month: date.getMonth(),
            year: date.getFullYear()
        };
    }

    function lastThreeMonthsForReview(reviewDate) {
        var months = [];
        for (var i = 2; i >= 0; i--) {
            months.push(monthInfoFromKey(monthKeyFromDate(new Date(reviewDate.getFullYear(), reviewDate.getMonth() - i, 1))));
        }
        return months;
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
        var available = monthsWithData(eta);
        var reviewDate;
        if (eta.filterYear && eta.filterMonth) {
            reviewDate = new Date(+eta.filterYear, +eta.filterMonth - 1, 1);
        } else {
            var prevKeyGuess = '';
            if (typeof getPreviousMonth === 'function') {
                var prev = getPreviousMonth();
                prevKeyGuess = prev.year + '-' + String(prev.month + 1).padStart(2, '0');
            } else {
                var now = new Date();
                prevKeyGuess = monthKeyFromDate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
            }
            var chosen = available.indexOf(prevKeyGuess) >= 0 ? prevKeyGuess : (available[available.length - 1] || prevKeyGuess);
            var parts = String(chosen).split('-');
            reviewDate = new Date(+parts[0], +parts[1] - 1, 1);
        }
        var monthKey = monthKeyFromDate(reviewDate);
        var prevKey = prevMonthKey(monthKey);

        function inMonth(row, kind) {
            return rowMonthKey(row, kind) === monthKey;
        }

        var currentPlans = planRowsFromState(rateState, monthKey);
        if (!currentPlans.length) currentPlans = workingPlans(rateState);
        var prevPlans = planRowsFromState(rateState, prevKey);
        var changes = currentPlans.filter(function (p) { return p.changeType === 'New service' || p.changeType === 'Reducing'; });

        var activities = (eta.activities || []).filter(function (r) { return inMonth(r, 'activities'); });
        var tickets = (eta.tts || []).filter(function (r) { return inMonth(r, 'tt'); });
        var events = (eta.events || []).filter(function (r) { return inMonth(r, 'events'); });
        var complaints = events.filter(isComplaint).map(function (r) { return Object.assign({ _source: 'Event' }, r); })
            .concat(tickets.filter(isComplaint).map(function (r) { return Object.assign({ _source: 'TT' }, r); }));

        var months = lastThreeMonthsForReview(reviewDate);
        var revenue = revenueSeries(account, months);
        var monthLabels = months.map(function (m) { return m.label; });
        var revenueRows = [[account.code, 'Parent'].concat(revenue.map(function (r) { return money(r.value); }))];
        var scope = eta.scope || (typeof smEditEtaAccountScope === 'function' ? smEditEtaAccountScope(account) : { children: [] });
        var childRevenue = [];
        (scope.children || []).forEach(function (child) {
            var childAcc = (typeof ALL_DATA !== 'undefined' ? ALL_DATA : []).find(function (a) { return a.code === child.code; });
            var series = revenueSeries(childAcc, months);
            revenueRows.push([child.code, 'Child'].concat(series.map(function (r) { return money(r.value); })));
            childRevenue.push({ code: child.code, name: child.name || child.code, series: series });
        });

        return {
            customer: account.customer || account.code,
            accountCode: account.code,
            monthKey: monthKey,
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
            revenueMonthNames: months.map(function (m) { return MONTHS[m.month]; }),
            revenueRows: revenueRows,
            childRevenue: childRevenue
        };
    }

    function loadScript(src, globalName) {
        if (window[globalName]) return Promise.resolve(window[globalName]);
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.onload = function () {
                if (window[globalName]) resolve(window[globalName]);
                else reject(new Error(globalName + ' did not load.'));
            };
            s.onerror = function () { reject(new Error('Could not load ' + src)); };
            document.head.appendChild(s);
        });
    }

    function xmlDoc(xml) {
        return new DOMParser().parseFromString(xml, 'application/xml');
    }

    function xmlText(doc) {
        return new XMLSerializer().serializeToString(doc);
    }

    function localName(node) {
        return node.localName || String(node.nodeName || '').split(':').pop();
    }

    function childrenBy(node, name) {
        return Array.prototype.filter.call(node.childNodes || [], function (child) {
            return child.nodeType === 1 && localName(child) === name;
        });
    }

    function allBy(node, name) {
        var out = [];
        function walk(n) {
            if (!n) return;
            if (n.nodeType === 1 && localName(n) === name) out.push(n);
            Array.prototype.forEach.call(n.childNodes || [], walk);
        }
        walk(node);
        return out;
    }

    function setTextNodes(container, value) {
        var texts = allBy(container, 't');
        var text = value == null ? '' : String(value);
        if (!texts.length) return;
        texts[0].textContent = text;
        for (var i = 1; i < texts.length; i++) texts[i].textContent = '';
    }

    function replaceExactText(doc, from, to) {
        allBy(doc, 't').forEach(function (node) {
            if ((node.textContent || '') === from) node.textContent = to;
        });
    }

    function fillTable(table, rows) {
        var trs = childrenBy(table, 'tr');
        for (var r = 1; r < trs.length; r++) {
            var cells = childrenBy(trs[r], 'tc');
            var row = rows[r - 1] || [];
            cells.forEach(function (cell, c) {
                setTextNodes(cell, row[c] == null || row[c] === '' ? '' : row[c]);
            });
        }
    }

    function ordinalDate(val) {
        var d = parseDate(val);
        if (!d) return val || '';
        var day = d.getDate();
        var suf = (day % 10 === 1 && day !== 11) ? 'st' : (day % 10 === 2 && day !== 12) ? 'nd' : (day % 10 === 3 && day !== 13) ? 'rd' : 'th';
        return String(day).padStart(2, '0') + suf + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    }

    function activityTypeLabel(row) {
        var area = String(row.OPTY_AREA || row.ACTIVITY_TYPE || '').trim();
        if (/vas/i.test(area)) return 'VAS';
        if (/bill/i.test(area)) return 'Billing';
        if (/service detail/i.test(area)) return 'Service Details';
        return area || 'Service Details';
    }

    function activityChartBucket(row) {
        var label = activityTypeLabel(row).toLowerCase();
        if (label.indexOf('vas') >= 0) return 'VAS';
        if (label.indexOf('bill') >= 0) return 'Billing';
        if (label.indexOf('activ') >= 0) return 'Activation';
        if (label.indexOf('regist') >= 0) return 'Registration';
        if (label.indexOf('suspen') >= 0) return 'Suspension';
        if (label.indexOf('modif') >= 0) return 'Modification';
        if (label.indexOf('cancel') >= 0) return 'Cancellation';
        if (label.indexOf('service') >= 0) return 'Other';
        return 'Other';
    }

    function updateChartCaches(xml, series) {
        var doc = xmlDoc(xml);
        var sers = allBy(doc, 'ser');
        series.forEach(function (item, idx) {
            var ser = sers[idx];
            if (!ser) return;
            if (item.cats) {
                var catVals = allBy(allBy(ser, 'cat')[0] || ser, 'v');
                item.cats.forEach(function (cat, i) {
                    if (catVals[i]) catVals[i].textContent = String(cat);
                });
            }
            if (item.vals) {
                var numVals = allBy(allBy(ser, 'val')[0] || ser, 'v');
                item.vals.forEach(function (val, i) {
                    if (numVals[i]) numVals[i].textContent = String(val);
                });
            }
        });
        return xmlText(doc);
    }

    function zipHasSlide(zip, slideNo) {
        var want = 'ppt/slides/slide' + slideNo + '.xml';
        var found = false;
        zip.forEach(function (rel) {
            var name = String(rel || '').replace(/\\/g, '/').toLowerCase();
            if (name === want || name.slice(-want.length) === want) found = true;
        });
        return found;
    }

    function findZipFile(zip, path) {
        var direct = zip.file(path);
        if (direct) return direct;
        var want = String(path || '').replace(/\\/g, '/').toLowerCase();
        var match = null;
        zip.forEach(function (rel, file) {
            var name = String(rel || '').replace(/\\/g, '/').toLowerCase();
            if (!match && (name === want || name.slice(-want.length) === want)) match = file;
        });
        return match;
    }

    async function templateBufferIsComplete(JSZip, buffer) {
        try {
            var zip = await JSZip.loadAsync(buffer);
            return zipHasSlide(zip, 9) && zipHasSlide(zip, 15);
        } catch (err) {
            return false;
        }
    }

    async function fetchTemplateBuffer() {
        var JSZip = await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js', 'JSZip');
        var site = (typeof SP_URL !== 'undefined' && SP_URL) ? SP_URL : 'http://sharedspaces:8086/sites/SM';
        var urls = [
            site + '/Shared%20Documents/msr-template.pptx',
            site + '/Shared%20Documents/ServiceManagement/msr-template.pptx',
            site + '/Shared%20Documents/5.97338.pptx',
            'msr-template.pptx',
            '/msr-template.pptx'
        ];
        var lastErr = '';
        for (var i = 0; i < urls.length; i++) {
            try {
                var res = await fetch(urls[i], { credentials: 'include' });
                if (!res.ok) {
                    lastErr = urls[i] + ' (' + res.status + ')';
                    continue;
                }
                var buffer = await res.arrayBuffer();
                if (await templateBufferIsComplete(JSZip, buffer)) return buffer;
                lastErr = urls[i] + ' is not the original 15-slide Monthly Service Review deck';
            } catch (err) {
                lastErr = err.message || String(err);
            }
        }
        throw new Error('Publish the original 15-slide deck as msr-template.pptx in Shared Documents. ' + lastErr);
    }

    function downloadBlob(blob, fileName) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    }

    function plansForLob(plans, lob) {
        return (plans || []).filter(function (p) { return p.lob === lob; });
    }

    function planTableRows(plans, start, count) {
        var rows = [];
        for (var i = 0; i < count; i++) {
            var plan = plans[start + i];
            rows.push(plan ? [plan.plan, plan.quantity] : ['', '']);
        }
        return rows;
    }

    function changeTableRows(changes) {
        var counts = {
            Activation: 0,
            Migration: 0,
            Modification: 0,
            Suspension: 0,
            Cancellation: 0
        };
        (changes || []).forEach(function (p) {
            if (p.changeType === 'New service') counts.Activation += 1;
            else if (p.changeType === 'Reducing') counts.Modification += 1;
        });
        return [
            ['Activation', counts.Activation],
            ['Migration', counts.Migration],
            ['Modification', counts.Modification],
            ['Suspension', counts.Suspension],
            ['Cancellation', counts.Cancellation]
        ];
    }

    function activityTableRows(rows) {
        return (rows || []).map(function (r) {
            return [
                activityTypeLabel(r),
                [r.DESCRIPTION, r.ACTIVITY_ID ? ('Activity # ' + r.ACTIVITY_ID) : ''].filter(Boolean).join(' '),
                r.ACTIVITY_STATUS || '',
                ordinalDate(r.ACTIVITY_CLOSE_DT || r.ACTIVITY_CREATION),
                r.COMMENTS || (isCompletedStatus(r.ACTIVITY_STATUS) ? 'Request completed' : '')
            ];
        });
    }

    async function fillTemplatePpt(model) {
        var JSZip = await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js', 'JSZip');
        var zip = await JSZip.loadAsync(await fetchTemplateBuffer());

        async function read(path) {
            var file = findZipFile(zip, path);
            if (!file) throw new Error('The published template is missing ' + path + '. Publish the original 15-slide msr-template.pptx.');
            return await file.async('string');
        }
        function write(path, value) {
            zip.file(path, value);
        }

        var cover = xmlDoc(await read('ppt/slides/slide1.xml'));
        replaceExactText(cover, 'Shelf Drilling Management Services DMCC - 5.97338', model.customer + ' - ' + model.accountCode);
        replaceExactText(cover, 'November 2026', model.monthLabel);
        write('ppt/slides/slide1.xml', xmlText(cover));

        var mobilePrev = plansForLob(model.prevPlans, 'Mobile');
        var mobileCurr = plansForLob(model.currentPlans, 'Mobile');
        var fixedPrev = plansForLob(model.prevPlans, 'Fixed');
        var fixedCurr = plansForLob(model.currentPlans, 'Fixed');
        var mobileChanges = changeTableRows(model.changes.filter(function (p) { return p.lob === 'Mobile'; }));
        var fixedChanges = changeTableRows(model.changes.filter(function (p) { return p.lob === 'Fixed'; }));

        async function fillPortfolio(slideNo, prevPlans, currPlans, changes, start, count) {
            var path = 'ppt/slides/slide' + slideNo + '.xml';
            var doc = xmlDoc(await read(path));
            var tables = allBy(doc, 'tbl');
            if (tables[0]) fillTable(tables[0], planTableRows(prevPlans, start, count));
            if (tables[1]) fillTable(tables[1], changes);
            if (tables[2]) fillTable(tables[2], planTableRows(currPlans, start, count));
            replaceExactText(doc, 'Establishment Card Expiry: 10', '');
            replaceExactText(doc, 'th', '');
            replaceExactText(doc, ' May 2027', '');
            write(path, xmlText(doc));
        }
        await fillPortfolio(3, mobilePrev, mobileCurr, mobileChanges, 0, 4);
        await fillPortfolio(4, mobilePrev, mobileCurr, mobileChanges, 4, 4);
        await fillPortfolio(5, fixedPrev, fixedCurr, fixedChanges, 0, 4);
        await fillPortfolio(6, fixedPrev, fixedCurr, fixedChanges, 4, 3);

        var sla = slaForActivities(model.activities);
        var slide7 = xmlDoc(await read('ppt/slides/slide7.xml'));
        var slaNodes = allBy(slide7, 't').filter(function (n) { return (n.textContent || '') === '100'; });
        if (slaNodes[0]) slaNodes[0].textContent = String(sla.pct);
        write('ppt/slides/slide7.xml', xmlText(slide7));

        var completed = model.activities.filter(function (r) { return isCompletedStatus(r.ACTIVITY_STATUS); }).length;
        var inProgress = Math.max(0, model.activities.length - completed);
        write('ppt/charts/chart1.xml', updateChartCaches(await read('ppt/charts/chart1.xml'), [
            { cats: ['Completed', 'In Progress'], vals: [completed, inProgress] }
        ]));
        var typeCats = ['Activation', 'Registration', 'Suspension', 'Modification', 'Cancellation', 'Other', 'Billing', 'VAS'];
        var typeCounts = typeCats.map(function (cat) {
            return model.activities.filter(function (r) { return activityChartBucket(r) === cat; }).length;
        });
        write('ppt/charts/chart2.xml', updateChartCaches(await read('ppt/charts/chart2.xml'), [
            { cats: typeCats, vals: typeCounts }
        ]));
        var lobCats = ['Service Detail', 'VAS', 'Billing'];
        var lobCounts = lobCats.map(function (cat) {
            return model.activities.filter(function (r) {
                var label = activityTypeLabel(r);
                if (cat === 'Service Detail') return label === 'Service Details' || (label !== 'VAS' && label !== 'Billing');
                return label === cat;
            }).length;
        });
        write('ppt/charts/chart3.xml', updateChartCaches(await read('ppt/charts/chart3.xml'), [
            { cats: lobCats, vals: lobCounts }
        ]));

        var activityRows = activityTableRows(model.activities);
        for (var s = 0; s < 3; s++) {
            var slideNo = 8 + s;
            var path = 'ppt/slides/slide' + slideNo + '.xml';
            var doc = xmlDoc(await read(path));
            var tables = allBy(doc, 'tbl');
            var chunk = [];
            for (var i = 0; i < 4; i++) chunk.push(activityRows[s * 4 + i] || ['', '', '', '', '']);
            if (tables[0]) fillTable(tables[0], chunk);
            write(path, xmlText(doc));
        }

        var complaints = model.complaints || [];
        var slide11 = xmlDoc(await read('ppt/slides/slide11.xml'));
        allBy(slide11, 't').forEach(function (node) {
            var t = node.textContent || '';
            if (t === '100') node.textContent = String(complaints.length ? 100 : 0);
            if (t === 'No complaints were reported in ') {
                node.textContent = complaints.length
                    ? (complaints.length + ' complaint' + (complaints.length === 1 ? '' : 's') + ' recorded in ')
                    : 'No complaints were reported in ';
            }
            if (t === 'November') node.textContent = MONTHS[parseInt(model.monthKey.split('-')[1], 10) - 1];
            if (t === ' 2026') node.textContent = ' ' + model.monthKey.split('-')[0];
        });
        write('ppt/slides/slide11.xml', xmlText(slide11));

        var billingComplaints = complaints.filter(isBillingRow).length;
        write('ppt/charts/chart4.xml', updateChartCaches(await read('ppt/charts/chart4.xml'), [
            { cats: ['Billing', 'Non-Billing'], vals: [billingComplaints, Math.max(0, complaints.length - billingComplaints)] }
        ]));
        var closedComplaints = complaints.filter(function (r) { return isCompletedStatus(r.STATUS || r.TT_STATUS); }).length;
        write('ppt/charts/chart5.xml', updateChartCaches(await read('ppt/charts/chart5.xml'), [
            { cats: ['Closed', 'In Progress'], vals: [closedComplaints, Math.max(0, complaints.length - closedComplaints)] }
        ]));

        var slide12 = xmlDoc(await read('ppt/slides/slide12.xml'));
        var complaintTables = allBy(slide12, 'tbl');
        var complaintRow = complaints[0]
            ? [complaints[0].AREA || complaints[0].TYPE || '', complaints[0].SERVICE_NUMBER || complaints[0].TICKET_NUMBER || '', complaints[0].DESCRIPTION || '', complaints[0].STATUS || complaints[0].TT_STATUS || '', complaints.length > 1 ? ('+' + (complaints.length - 1) + ' more') : '']
            : ['NA', 'NA', 'NA', 'NA', 'NA'];
        if (complaintTables[0]) fillTable(complaintTables[0], [complaintRow]);
        write('ppt/slides/slide12.xml', xmlText(slide12));

        function fillBillingSlide(slideNo, accountCode) {
            return read('ppt/slides/slide' + slideNo + '.xml').then(function (xml) {
                var doc = xmlDoc(xml);
                allBy(doc, 't').forEach(function (node) {
                    if ((node.textContent || '').indexOf('Billing review - ') === 0) {
                        node.textContent = 'Billing review - ' + accountCode;
                    }
                });
                write('ppt/slides/slide' + slideNo + '.xml', xmlText(doc));
            });
        }
        await fillBillingSlide(13, model.accountCode);
        var child = (model.childRevenue && model.childRevenue[0]) || null;
        await fillBillingSlide(14, child ? child.code : (model.accountCode + ' child'));

        var monthNames = model.revenueMonthNames || [];
        var billed = (model.revenue || []).map(function (r) { return Number(r.value) || 0; });
        write('ppt/charts/chart6.xml', updateChartCaches(await read('ppt/charts/chart6.xml'), [
            { cats: monthNames, vals: billed },
            { cats: monthNames, vals: [0, 0, 0] },
            { cats: monthNames, vals: [0, 0, 0] }
        ]));
        var childBilled = child ? child.series.map(function (r) { return Number(r.value) || 0; }) : [0, 0, 0];
        write('ppt/charts/chart7.xml', updateChartCaches(await read('ppt/charts/chart7.xml'), [
            { cats: monthNames, vals: childBilled },
            { cats: monthNames, vals: [0, 0, 0] },
            { cats: monthNames, vals: [0, 0, 0] }
        ]));

        var blob = await zip.generateAsync({
            type: 'blob',
            mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        });
        downloadBlob(blob, 'MSR_' + model.accountCode + '_' + model.monthLabel.replace(/\s+/g, '_') + '.pptx');
        return blob;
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
            await fillTemplatePpt(model);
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

    window.smMsrCollectModel = collectModel;
    window.smMsrFillTemplatePpt = fillTemplatePpt;
})();
