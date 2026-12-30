// ============================================================

// SM-UPLOAD.JS — Service Manager Request bulk upload
// Revenue Excel (Year Month + Customer Lvl 1) → preview → backup → MERGE / POST
// ============================================================
(function () {
    'use strict';

    var SP_URL = 'http://sharedspaces:8086/sites/SM';
    var SP_LIST = 'Service Manager Request';
    var LIST_ITEM_TYPE = 'SP.Data.Service_x0020_Manager_x0020_RequestListItem';
    var ADMIN_EMAILS = ['ubaid.mir@du.ae', 'tehleel.lone1@du.ae'];

    var READ_ONLY_ON_MERGE = {
        ID: true, Id: true, GUID: true, Created: true, Modified: true,
        AuthorId: true, EditorId: true, FileSystemObjectType: true,
        OData__ColorTag: true, Attachments: true, ContentTypeId: true
    };

    var PERSON_FIELDS = {
        Line_x0020_Manager: 'Line_x0020_ManagerId',
        Service_x0020_Manager: 'Service_x0020_ManagerId',
        Secondary_x0020_Service_x0020_Ma: 'Secondary_x0020_Service_x0020_MaId',
        Account_x0020_Manager: 'Account_x0020_ManagerId',
        Account_x0020_Director: 'Account_x0020_DirectorId',
        Service_x0020_Director: 'Service_x0020_DirectorId',
        Requested_x0020_By: 'Requested_x0020_ById'
    };

    var SKIP_UPLOAD_FIELDS = {
        LinkTitle: true, LinkTitleNoMenu: true, Edit: true, DocIcon: true,
        ContentType: true, ContentTypeId: true, _UIVersionString: true, Attachments: true,
        ItemChildCount: true, FolderChildCount: true, AppAuthor: true, AppEditor: true,
        FileSystemObjectType: true, GUID: true, UniqueId: true, Author: true, Editor: true
    };

    var SM_MONTH_FIELDS = (function () {
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        var fields = ['Oct_x002d_25', 'Nov_x002d_25', 'Dec_x002d_25'];
        ['26', '27'].forEach(function (yy) {
            months.forEach(function (m) { fields.push(m + '_x002d_' + yy); });
        });
        return fields;
    })();

    var COL_MAP = {
        code: ['title', 'account code', 'accountcode', 'account_code', 'code', 'customerlvl1', 'customerlevel1', 'customer lvl 1', 'customer level 1'],
        customer: ['customername', 'customer_name', 'customer name', 'customer', 'name', 'column1'],
        yearMonth: ['yearmonth', 'year month', 'year_month', 'yyyymm'],
        revenue: ['billedrevenue', 'billed revenue', 'revenue', 'billed_revenue'],
        am: ['accountmanager', 'account manager', 'account_manager', 'am'],
        ad: ['accountdirector', 'account director', 'account_director', 'ad'],
        channel: ['enterprisechannel', 'enterprise channel', 'segment'],
        zone: ['enterprisechannelzone', 'enterprise channel zone'],
        launch: ['launchcategory', 'launch category'],
        payment: ['enterprisepaymentresptypegroup', 'enterprise payment resp type(group)', 'enterprise payment resp type group', 'enterprise payment resp type']
    };

    function normaliseHeader(h) {
        return (h || '').toString().trim().toLowerCase().replace(/[_\-\s()]+/g, '').replace(/x002d/g, '');
    }

    function smUploadCanonicalCode(code) {
        var s = String(code == null ? '' : code).trim();
        var m = s.match(/^([1-9])\.(\d+)$/);
        if (!m) return s;
        var expected = parseInt(m[1], 10);
        if (m[2].length >= expected) return s;
        return m[1] + '.' + m[2].padEnd(expected, '0');
    }

    function buildHeaderMap(headers) {
        var map = {};
        headers.forEach(function (h, i) {
            var raw = (h || '').toString().trim();
            var norm = normaliseHeader(h);
            var matched = false;
            for (var field in COL_MAP) {
                var aliases = COL_MAP[field];
                for (var a = 0; a < aliases.length; a++) {
                    if (normaliseHeader(aliases[a]) === norm) {
                        map[i] = field;
                        matched = true;
                        break;
                    }
                }
                if (matched) break;
            }
            if (!matched) map[i] = raw ? ('__extra__' + raw) : '__skip__';
        });
        var codeIdx = -1;
        var hasCustomer = false;
        Object.keys(map).forEach(function (k) {
            if (map[k] === 'code') codeIdx = parseInt(k, 10);
            if (map[k] === 'customer') hasCustomer = true;
        });
        if (!hasCustomer && codeIdx >= 0) {
            var next = codeIdx + 1;
            if (map[next] === '__skip__' || map[next] == null) map[next] = 'customer';
        }
        return map;
    }

    function findExcelHeaderRow(raw) {
        for (var r = 0; r < Math.min(raw.length, 20); r++) {
            var row = raw[r];
            if (!row || !row.length) continue;
            var map = buildHeaderMap(row.map(function (h) { return (h || '').toString(); }));
            var hasCode = false;
            var hasYearMonth = false;
            var hasRevenue = false;
            for (var k in map) {
                if (map[k] === 'code') hasCode = true;
                if (map[k] === 'yearMonth') hasYearMonth = true;
                if (map[k] === 'revenue') hasRevenue = true;
            }
            if (hasCode && hasYearMonth && hasRevenue) return r;
        }
        return -1;
    }

    function yearMonthToRowKey(ym) {
        var s = String(ym == null ? '' : ym).replace(/\D/g, '');
        if (s.length !== 6) return null;
        var mn = parseInt(s.slice(4, 6), 10);
        if (mn < 1 || mn > 12) return null;
        var names = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
        return names[mn - 1] + s.slice(2, 4);
    }

    function monthKeyToSpField(key) {
        if (!key || key.length < 5) return null;
        var mn = key.slice(0, 3);
        var yr = key.slice(3);
        var cap = mn.charAt(0).toUpperCase() + mn.slice(1);
        return cap + '_x002d_' + yr;
    }

    function monthDisplayFromKey(key) {
        if (!key || key.length < 5) return key;
        return key.charAt(0).toUpperCase() + key.slice(1, 3) + '-' + key.slice(3);
    }

    function smIsListMonthKey(key) {
        return SM_MONTH_FIELDS.indexOf(monthKeyToSpField(key)) >= 0;
    }

    function serializeCellValue(v) {
        if (v == null || v === '') return '';
        if (typeof v === 'object') {
            if (v.__deferred) return '';
            if (v.results) return JSON.stringify(v.results);
            if (v.Title != null) return String(v.Title);
            return JSON.stringify(v);
        }
        return v;
    }

    function normalizeCompareValue(v) {
        if (v == null || v === '') return '';
        if (typeof v === 'number') return String(v);
        if (typeof v === 'boolean') return v ? '1' : '0';
        return String(v).trim();
    }

    function personTitle(v) {
        if (!v) return '';
        if (typeof v === 'string') return v.trim();
        return (v.Title || v.LookupValue || '').trim();
    }

    function smEscape(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function smFmtMoney(v) {
        var n = Number(v);
        if (!isFinite(n)) return smEscape(v);
        return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    }

    function smJoinUnique(list) {
        var seen = {};
        var out = [];
        (list || []).forEach(function (v) {
            var s = String(v || '').trim();
            if (!s || seen[s]) return;
            seen[s] = true;
            out.push(s);
        });
        return out.join(', ');
    }

    async function getDigest() {
        var res = await fetch(SP_URL + '/_api/contextinfo', {
            method: 'POST',
            headers: { Accept: 'application/json;odata=verbose' },
            credentials: 'include'
        });
        if (!res.ok) throw new Error('Failed to get digest');
        return (await res.json()).d.GetContextWebInformation.FormDigestValue;
    }

    function smIsExpandField(field) {
        var type = String((field && field.TypeAsString) || '');
        var name = String((field && field.InternalName) || '');
        if (SKIP_UPLOAD_FIELDS[name]) return false;
        if (type === 'User' || type === 'UserMulti') return true;
        return !!PERSON_FIELDS[name];
    }

    function smIsUploadField(field) {
        var name = String((field && field.InternalName) || '');
        var type = String((field && field.TypeAsString) || '');
        if (!name || field.Hidden || SKIP_UPLOAD_FIELDS[name]) return false;
        if (type === 'Computed' || type === 'Attachments' || type === 'File' || type === 'Lookup' || type === 'LookupMulti') return false;
        return true;
    }

    function smFieldSelectParts(field) {
        var name = field.InternalName;
        if (!smIsExpandField(field)) return { select: [name], expand: [] };
        return {
            select: [name + '/Id', name + '/Title', name + '/EMail'],
            expand: [name]
        };
    }

    function smBuildListItemsQueries(fields) {
        var usable = (fields || []).filter(smIsUploadField);
        var chunks = [];
        var select = ['ID'];
        var expand = [];
        var budget = 1500;

        function queryLen() {
            return ('$select=' + select.join(',') + (expand.length ? '&$expand=' + expand.join(',') : '') + '&$top=5000').length;
        }
        function flush() {
            if (select.length <= 1 && !expand.length) return;
            chunks.push('$select=' + select.join(',') + (expand.length ? '&$expand=' + expand.join(',') : '') + '&$top=5000');
            select = ['ID'];
            expand = [];
        }

        usable.forEach(function (field) {
            if (field.InternalName === 'ID') return;
            var parts = smFieldSelectParts(field);
            select = select.concat(parts.select);
            expand = expand.concat(parts.expand);
            if (queryLen() > budget) {
                select = select.slice(0, select.length - parts.select.length);
                expand = expand.slice(0, expand.length - parts.expand.length);
                flush();
                select = ['ID'].concat(parts.select);
                expand = parts.expand.slice();
            }
        });
        flush();
        if (!chunks.length) {
            chunks.push('$select=ID,Title&$top=5000');
        }
        return chunks;
    }

    async function smFetchListFields() {
        var list = SP_LIST.replace(/'/g, "''");
        var url = SP_URL + "/_api/web/lists/getbytitle('" + list + "')/fields?$select=InternalName,Hidden,TypeAsString&$top=500";
        var res = await fetch(url, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
        if (!res.ok) throw new Error('Failed to load list fields');
        var data = await res.json();
        return (data.d.results || []).filter(smIsUploadField);
    }

    async function smFetchListFieldNames() {
        var fields = await smFetchListFields();
        window._smUploadFields = fields;
        var names = fields.map(function (f) { return f.InternalName; });
        names.sort(function (a, b) {
            if (a === 'ID') return -1;
            if (b === 'ID') return 1;
            if (a === 'Title') return -1;
            if (b === 'Title') return 1;
            return a.localeCompare(b);
        });
        return names;
    }

    async function smFetchPagedItems(query, onProgress) {
        var list = SP_LIST.replace(/'/g, "''");
        var byId = {};
        var url = SP_URL + "/_api/web/lists/getbytitle('" + list + "')/items?" + query;
        while (url) {
            var res = await fetch(url, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
            if (!res.ok) {
                var errText = '';
                try { errText = await res.text(); } catch (e) {}
                var spMsg = '';
                try { spMsg = JSON.parse(errText).error.message.value; } catch (e2) {}
                throw new Error(spMsg || ('Failed to load list items (' + res.status + ')'));
            }
            var data = await res.json();
            (data.d.results || []).forEach(function (item) {
                var id = item.ID || item.Id;
                byId[id] = Object.assign(byId[id] || {}, item);
            });
            if (onProgress) onProgress(Object.keys(byId).length);
            url = (data.d && data.d.__next) || null;
        }
        return Object.keys(byId).map(function (id) { return byId[id]; });
    }

    async function smFetchAllListItems(onProgress) {
        var fields = window._smUploadFields || await smFetchListFields();
        window._smUploadFields = fields;
        var byId = {};
        var queries = smBuildListItemsQueries(fields);
        var chunks = await Promise.all(queries.map(function (query) {
            return smFetchPagedItems(query, onProgress);
        }));
        chunks.forEach(function (chunk) {
            chunk.forEach(function (item) {
                var id = item.ID || item.Id;
                byId[id] = Object.assign(byId[id] || {}, item);
            });
        });
        return Object.keys(byId).map(function (id) { return byId[id]; });
    }

    async function smFetchRevenueListItems(onProgress) {
        var select = ['ID', 'Title', 'Customer_x0020_Name', 'Segment',
            'Account_x0020_Manager/Id', 'Account_x0020_Manager/Title', 'Account_x0020_Manager/EMail',
            'Account_x0020_Director/Id', 'Account_x0020_Director/Title', 'Account_x0020_Director/EMail'
        ].concat(SM_MONTH_FIELDS);
        var query = '$select=' + select.join(',') +
            '&$expand=Account_x0020_Manager,Account_x0020_Director&$top=5000';
        return smFetchPagedItems(query, onProgress);
    }

    function smItemToBackupRow(item, fieldNames) {
        var row = {};
        fieldNames.forEach(function (fn) {
            row[fn] = serializeCellValue(item[fn]);
        });
        return row;
    }

    function smDownloadBackupWorkbook(items, fieldNames) {
        var now = new Date();
        var stamp = now.getFullYear() + '-' +
            String(now.getMonth() + 1).padStart(2, '0') + '-' +
            String(now.getDate()).padStart(2, '0') + ' ' +
            String(now.getHours()).padStart(2, '0') +
            String(now.getMinutes()).padStart(2, '0');
        var aoa = [fieldNames.slice()];
        items.forEach(function (item) {
            var flat = smItemToBackupRow(item, fieldNames);
            aoa.push(fieldNames.map(function (fn) { return flat[fn]; }));
        });
        var ws = XLSX.utils.aoa_to_sheet(aoa);
        var wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Service Manager Request');
        XLSX.writeFile(wb, 'Service Management Request List ' + stamp + '.xlsx');
    }

    function indexExistingItems(items) {
        var byCode = {};
        var byId = {};
        items.forEach(function (item) {
            byId[item.ID] = item;
            var code = smUploadCanonicalCode(item.Title);
            byCode[code] = item;
            if (typeof window.smAccountCodeVariants === 'function') {
                window.smAccountCodeVariants(item.Title).forEach(function (v) {
                    if (!byCode[v]) byCode[v] = item;
                });
            }
        });
        return { byCode: byCode, byId: byId };
    }

    function smChoiceText(v) {
        if (v == null || v === '') return '';
        if (typeof v === 'object') {
            if (v.results) return smChoiceText(v.results[0]);
            return String(v.Label || v.Value || v.Title || '').replace(/\u00a0/g, ' ').trim();
        }
        return String(v).replace(/\u00a0/g, ' ').trim();
    }

    function spItemToInternal(item) {
        var row = { _spId: item.ID, code: item.Title || '' };
        row.customer = item.Customer_x0020_Name || '';
        row.segment = smChoiceText(item.Segment);
        row.am = personTitle(item.Account_x0020_Manager);
        row.ad = personTitle(item.Account_x0020_Director);
        SM_MONTH_FIELDS.forEach(function (f) {
            var key = f.replace(/_x002d_/g, '').toLowerCase();
            row[key] = parseFloat(item[f]) || 0;
        });
        return row;
    }

    function valueChanged(a, b) {
        return normalizeCompareValue(a) !== normalizeCompareValue(b);
    }

    function numberChanged(a, b) {
        return Number(a || 0) !== Number(b || 0);
    }

    function parseRevenueExcelRows(arrayBuffer) {
        var workbook = XLSX.read(arrayBuffer, { type: 'array' });
        var sheet = workbook.Sheets[workbook.SheetNames[0]];
        var raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        if (!raw || raw.length < 2) return { format: 'empty', rows: [] };

        var headerRowIdx = findExcelHeaderRow(raw);
        if (headerRowIdx < 0) return { format: 'invalid', rows: [] };

        var headers = raw[headerRowIdx].map(function (h) { return (h || '').toString(); });
        var headerMap = buildHeaderMap(headers);
        var agg = {};
        var sourceRows = 0;

        for (var r = headerRowIdx + 1; r < raw.length; r++) {
            var row = raw[r];
            if (!row || row.every(function (c) { return c === '' || c == null; })) continue;
            var obj = {};
            headers.forEach(function (_, i) {
                var field = headerMap[i];
                if (field && !String(field).startsWith('__')) obj[field] = row[i] !== undefined ? row[i] : '';
            });
            var code = smUploadCanonicalCode(obj.code);
            if (!code) continue;
            sourceRows++;
            var monthKey = yearMonthToRowKey(obj.yearMonth);
            var revRaw = obj.revenue;
            var revenue = revRaw === '' || revRaw == null ? null :
                (typeof revRaw === 'number' ? revRaw : (parseFloat(String(revRaw).replace(/,/g, '')) || 0));
            if (!agg[code]) {
                agg[code] = {
                    code: code,
                    customer: String(obj.customer || '').trim(),
                    am: String(obj.am || '').trim(),
                    ad: String(obj.ad || '').trim(),
                    channel: '',
                    zone: [],
                    launch: [],
                    payment: [],
                    yearMonths: [],
                    months: {},
                    sourceRows: 0
                };
            }
            if (obj.customer) agg[code].customer = String(obj.customer).trim();
            if (obj.am) agg[code].am = String(obj.am).trim();
            if (obj.ad) agg[code].ad = String(obj.ad).trim();
            if (obj.channel) agg[code].channel = String(obj.channel).trim();
            if (obj.zone) agg[code].zone.push(String(obj.zone).trim());
            if (obj.launch) agg[code].launch.push(String(obj.launch).trim());
            if (obj.payment) agg[code].payment.push(String(obj.payment).trim());
            if (obj.yearMonth) agg[code].yearMonths.push(String(obj.yearMonth).trim());
            agg[code].sourceRows++;
            if (monthKey && revenue != null && smIsListMonthKey(monthKey)) {
                agg[code].months[monthKey] = (agg[code].months[monthKey] || 0) + revenue;
            }
        }

        return {
            format: 'revenue',
            sourceRows: sourceRows,
            rows: Object.keys(agg).map(function (k) {
                var row = agg[k];
                row.zone = smJoinUnique(row.zone);
                row.launch = smJoinUnique(row.launch);
                row.payment = smJoinUnique(row.payment);
                row.yearMonths = smJoinUnique(row.yearMonths);
                return row;
            })
        };
    }

    function smUnknownFromRow(row) {
        return {
            code: row.code,
            customer: row.customer || '',
            am: row.am || '',
            ad: row.ad || '',
            channel: row.channel || '',
            zone: row.zone || '',
            launch: row.launch || '',
            payment: row.payment || '',
            yearMonths: row.yearMonths || '',
            months: row.months || {},
            sourceRows: row.sourceRows || 0,
            action: 'pending'
        };
    }

    function smBuildRevenueUploadPlan(excelRows, index) {
        var plan = { mode: 'revenue', updates: [], unchanged: [], unknown: [], newCandidates: [], monthKeys: [] };
        var monthSeen = {};
        excelRows.forEach(function (row) {
            Object.keys(row.months || {}).forEach(function (mk) {
                if (!monthSeen[mk]) {
                    monthSeen[mk] = true;
                    plan.monthKeys.push(mk);
                }
            });
            var code = smUploadCanonicalCode(row.code);
            var existing = index.byCode[code];
            if (!existing) {
                plan.unknown.push(smUnknownFromRow(row));
                return;
            }
            var internal = spItemToInternal(existing);
            var changes = [];
            Object.keys(row.months || {}).forEach(function (mk) {
                var newVal = row.months[mk];
                var oldVal = internal[mk] != null ? internal[mk] : 0;
                if (numberChanged(oldVal, newVal)) {
                    changes.push({ field: mk, spField: monthKeyToSpField(mk), label: monthDisplayFromKey(mk) + ' revenue', from: oldVal, to: newVal });
                }
            });
            if (row.customer && valueChanged(internal.customer, row.customer)) {
                changes.push({ field: 'customer', spField: 'Customer_x0020_Name', label: 'Customer Name', from: internal.customer, to: row.customer });
            }
            if (row.am && valueChanged(internal.am, row.am)) {
                changes.push({ field: 'am', spField: 'Account_x0020_Manager', personIdField: 'Account_x0020_ManagerId', label: 'Account Manager', from: internal.am, to: row.am });
            }
            if (row.ad && valueChanged(internal.ad, row.ad)) {
                changes.push({ field: 'ad', spField: 'Account_x0020_Director', personIdField: 'Account_x0020_DirectorId', label: 'Account Director', from: internal.ad, to: row.ad });
            }
            if (row.channel && valueChanged(internal.segment, row.channel)) {
                changes.push({ field: 'segment', spField: 'Segment', label: 'Segment', from: internal.segment, to: row.channel });
            }
            var detail = {
                code: code,
                customer: row.customer || internal.customer || '',
                am: row.am || internal.am || '',
                ad: row.ad || internal.ad || '',
                channel: row.channel || internal.segment || '',
                zone: row.zone || '',
                launch: row.launch || '',
                payment: row.payment || '',
                yearMonths: row.yearMonths || '',
                months: row.months || {},
                currentMonths: internal
            };
            if (!changes.length) plan.unchanged.push(detail);
            else plan.updates.push({ code: code, id: existing.ID, row: row, changes: changes, detail: detail });
        });
        plan.monthKeys.sort();
        return plan;
    }

    function smUserCanFinalizeUpload() {
        var email = ((window.USER_CONTEXT && window.USER_CONTEXT.userEmail) || '').toLowerCase();
        return ADMIN_EMAILS.indexOf(email) >= 0 || (window.USER_CONTEXT && window.USER_CONTEXT.isAdmin);
    }

    function smSetMsg(text, color) {
        var el = document.getElementById('smUploadMsg');
        if (el) { el.textContent = text || ''; el.style.color = color || 'var(--t2)'; }
    }

    function smUpdateProgress(label, pct, count) {
        var sec = document.getElementById('smUploadProgressSection');
        if (sec) sec.style.display = 'block';
        var lbl = document.getElementById('smUploadLabel');
        var bar = document.getElementById('smUploadBar');
        var pctEl = document.getElementById('smUploadPct');
        var cnt = document.getElementById('smUploadCount');
        if (lbl) lbl.textContent = label;
        if (bar) bar.style.width = pct + '%';
        if (pctEl) pctEl.textContent = Math.round(pct) + '%';
        if (cnt && count !== undefined) cnt.textContent = count;
    }

    window.smUploadPreviewTab = function (tab) {
        ['summary', 'changes', 'unchanged', 'missing'].forEach(function (key) {
            var el = document.getElementById('smUploadTab_' + key);
            if (el) el.style.display = key === tab ? 'block' : 'none';
            var btn = document.getElementById('smUploadTabBtn_' + key);
            if (btn) btn.className = key === tab ? 'export-btn' : 'reset-btn';
        });
    };

    function smMonthCells(months, keys) {
        return (keys || []).map(function (mk) {
            var val = months && months[mk] != null ? months[mk] : 0;
            return '<td style="text-align:right;white-space:nowrap;">' + smFmtMoney(val) + '</td>';
        }).join('');
    }

    function smDetailTable(rows, monthKeys, opts) {
        opts = opts || {};
        var html = '<div style="overflow:auto;max-height:46vh;border:1px solid var(--border);border-radius:10px;">' +
            '<table style="width:100%;border-collapse:collapse;font-size:.74rem;">' +
            '<thead><tr style="background:var(--bg-secondary);position:sticky;top:0;">' +
            (opts.actions ? '<th style="text-align:left;padding:8px;white-space:nowrap;">Action</th>' : '') +
            '<th style="text-align:left;padding:8px;white-space:nowrap;">Account Code</th>' +
            '<th style="text-align:left;padding:8px;">Customer Name</th>' +
            '<th style="text-align:left;padding:8px;">Account Manager</th>' +
            '<th style="text-align:left;padding:8px;">Account Director</th>' +
            '<th style="text-align:left;padding:8px;">Segment</th>' +
            '<th style="text-align:left;padding:8px;">Zone</th>' +
            '<th style="text-align:left;padding:8px;">Launch Category</th>' +
            '<th style="text-align:left;padding:8px;">Payment Type</th>' +
            '<th style="text-align:left;padding:8px;">Year Month</th>' +
            (monthKeys || []).map(function (mk) {
                return '<th style="text-align:right;padding:8px;">' + smEscape(monthDisplayFromKey(mk)) + '</th>';
            }).join('') +
            (opts.changes ? '<th style="text-align:left;padding:8px;">Changes</th>' : '') +
            '</tr></thead><tbody>';
        var limit = opts.limit || rows.length;
        var shown = rows.slice(0, limit);
        shown.forEach(function (row, idx) {
            html += '<tr style="border-top:1px solid var(--border);">' +
                (opts.actions ? '<td style="padding:8px;white-space:nowrap;min-width:132px;"><label style="margin-right:10px;"><input type="radio" name="smUnk_' + idx + '" value="ignore" checked> Ignore</label><label><input type="radio" name="smUnk_' + idx + '" value="add"> Add new</label></td>' : '') +
                '<td style="padding:8px;font-weight:700;color:var(--acc);white-space:nowrap;min-width:88px;">' + smEscape(row.code) + '</td>' +
                '<td style="padding:8px;">' + smEscape(row.customer || '—') + '</td>' +
                '<td style="padding:8px;">' + smEscape(row.am || '—') + '</td>' +
                '<td style="padding:8px;">' + smEscape(row.ad || '—') + '</td>' +
                '<td style="padding:8px;">' + smEscape(row.channel || '—') + '</td>' +
                '<td style="padding:8px;">' + smEscape(row.zone || '—') + '</td>' +
                '<td style="padding:8px;">' + smEscape(row.launch || '—') + '</td>' +
                '<td style="padding:8px;">' + smEscape(row.payment || '—') + '</td>' +
                '<td style="padding:8px;white-space:nowrap;">' + smEscape(row.yearMonths || '—') + '</td>' +
                smMonthCells(row.months, monthKeys) +
                (opts.changes ? '<td style="padding:8px;">' + (row.changeHtml || '') + '</td>' : '') +
                '</tr>';
        });
        html += '</tbody></table></div>';
        if (rows.length > shown.length) {
            html += '<div style="margin-top:8px;color:var(--t3);">Showing first ' + shown.length.toLocaleString() + ' of ' + rows.length.toLocaleString() + ' accounts.</div>';
        }
        return html;
    }

    function smShowUploadPreview(plan) {
        var box = document.getElementById('smUploadPreview');
        if (!box) {
            box = document.createElement('div');
            box.id = 'smUploadPreview';
            box.style.cssText = 'margin-bottom:1rem;max-height:62vh;overflow:auto;font-size:.78rem;border:1px solid var(--border);border-radius:10px;padding:.9rem;background:var(--bg-secondary);';
            var msg = document.getElementById('smUploadMsg');
            if (msg && msg.parentNode) msg.parentNode.insertBefore(box, msg);
        }
        var monthKeys = plan.monthKeys || [];
        var html = '<div style="font-weight:800;color:var(--t1);margin-bottom:.5rem;">Upload review</div>';
        html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:.65rem;">' +
            '<button type="button" id="smUploadTabBtn_summary" class="export-btn" onclick="smUploadPreviewTab(\'summary\')" style="padding:6px 10px;font-size:11px;">Summary</button>' +
            '<button type="button" id="smUploadTabBtn_changes" class="reset-btn" onclick="smUploadPreviewTab(\'changes\')" style="padding:6px 10px;font-size:11px;">Changes (' + plan.updates.length + ')</button>' +
            '<button type="button" id="smUploadTabBtn_unchanged" class="reset-btn" onclick="smUploadPreviewTab(\'unchanged\')" style="padding:6px 10px;font-size:11px;">Unchanged (' + plan.unchanged.length + ')</button>' +
            '<button type="button" id="smUploadTabBtn_missing" class="reset-btn" onclick="smUploadPreviewTab(\'missing\')" style="padding:6px 10px;font-size:11px;">Ignored (' + plan.unknown.length + ')</button>' +
            '</div>';

        html += '<div id="smUploadTab_summary">' +
            '<div><strong>' + plan.updates.length.toLocaleString() + '</strong> existing accounts will change</div>' +
            '<div><strong>' + plan.unchanged.length.toLocaleString() + '</strong> existing accounts unchanged</div>' +
            '<div><strong>' + plan.unknown.length.toLocaleString() + '</strong> accounts are not in Service Manager Request and are ignored by default</div>' +
            '<div style="margin-top:.5rem;color:var(--t3);">Finalize updates existing accounts only. New accounts in the file are ignored.</div>' +
            '</div>';

        html += '<div id="smUploadTab_changes" style="display:none;">';
        if (plan.updates.length) {
            html += smDetailTable(plan.updates.map(function (u) {
                var detail = Object.assign({}, u.detail);
                detail.changeHtml = u.changes.map(function (ch) {
                    var from = typeof ch.from === 'number' ? smFmtMoney(ch.from) : smEscape(ch.from);
                    var to = typeof ch.to === 'number' ? smFmtMoney(ch.to) : smEscape(ch.to);
                    return smEscape(ch.label) + ': <span style="color:#ef4444;">' + from + '</span> → <span style="color:#10b981;">' + to + '</span>';
                }).join('<br>');
                return detail;
            }), monthKeys, { changes: true, limit: 150 });
        } else html += '<div style="color:var(--t3);">No changes found for existing accounts.</div>';
        html += '</div>';

        html += '<div id="smUploadTab_unchanged" style="display:none;">';
        if (plan.unchanged.length) html += smDetailTable(plan.unchanged, monthKeys, { limit: 150 });
        else html += '<div style="color:var(--t3);">No unchanged accounts.</div>';
        html += '</div>';

        html += '<div id="smUploadTab_missing" style="display:none;">';
        if (plan.unknown.length) {
            html += '<div style="font-weight:700;color:#f97316;margin-bottom:.45rem;">Not in Service Manager Request — ignored</div>';
            html += smDetailTable(plan.unknown, monthKeys, { limit: 150 });
        } else html += '<div style="color:var(--t3);">No ignored accounts in the uploaded file.</div>';
        html += '</div>';

        box.innerHTML = html;
        box.style.display = 'block';
        window._smUploadPlan = plan;
        var btn = document.getElementById('smUploadSubmit');
        if (btn) {
            btn.disabled = !smUserCanFinalizeUpload();
            btn.innerHTML = '<i data-lucide="check" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>Finalize upload';
            if (!smUserCanFinalizeUpload()) smSetMsg('Only Admin / Tehleel / Ubaid can finalize. Preview is ready for review.', '#f97316');
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    async function smResolvePersonIdForUpload(name) {
        if (!name || !String(name).trim()) return null;
        var key = String(name).trim().toLowerCase();
        window._smUploadPersonIds = window._smUploadPersonIds || {};
        if (Object.prototype.hasOwnProperty.call(window._smUploadPersonIds, key)) {
            return window._smUploadPersonIds[key];
        }
        var pid = null;
        if (typeof window.smResolvePersonId === 'function') {
            try {
                pid = await window.smResolvePersonId(name);
            } catch (e) { pid = null; }
        }
        window._smUploadPersonIds[key] = pid;
        return pid;
    }

    async function smMapPool(items, limit, worker) {
        var index = 0;
        async function run() {
            while (index < items.length) {
                var current = index++;
                await worker(items[current], current);
            }
        }
        var runners = [];
        var n = Math.min(limit, items.length || 0);
        for (var i = 0; i < n; i++) runners.push(run());
        await Promise.all(runners);
    }

    async function smChangeToPatch(ch) {
        var patch = {};
        var spField = ch.spField || ch.field;
        if (ch.personIdField && ch.to) {
            var pid = await smResolvePersonIdForUpload(ch.to);
            if (pid) patch[ch.personIdField] = pid;
            return patch;
        }
        if (spField && /_x002d_/.test(spField) && (typeof ch.to === 'number' || /^-?\d/.test(String(ch.to)))) {
            patch[spField] = Number(ch.to) || 0;
            return patch;
        }
        if (spField && /^[A-Za-z]/.test(spField)) {
            patch[spField] = ch.to;
        }
        return patch;
    }

    async function smApplyPlan(plan, digest) {
        var done = 0;
        var failed = [];
        var total = plan.updates.length;
        var digestLock = Promise.resolve();
        async function refreshDigest() {
            digestLock = digestLock.then(function () { return getDigest(); }).then(function (next) {
                digest = next;
                return next;
            });
            return digestLock;
        }
        await smMapPool(plan.updates, 8, async function (entry) {
            try {
                var patch = { __metadata: { type: LIST_ITEM_TYPE } };
                for (var c = 0; c < entry.changes.length; c++) {
                    var part = await smChangeToPatch(entry.changes[c]);
                    Object.keys(part).forEach(function (k) { patch[k] = part[k]; });
                }
                var url = SP_URL + "/_api/web/lists/getbytitle('" + SP_LIST.replace(/'/g, "''") + "')/items(" + entry.id + ")";
                var res = await fetch(url, {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json;odata=verbose',
                        'Content-Type': 'application/json;odata=verbose',
                        'X-RequestDigest': digest,
                        'IF-MATCH': '*',
                        'X-HTTP-Method': 'MERGE'
                    },
                    credentials: 'include',
                    body: JSON.stringify(patch)
                });
                if (res.status === 403) {
                    await refreshDigest();
                    res = await fetch(url, {
                        method: 'POST',
                        headers: {
                            Accept: 'application/json;odata=verbose',
                            'Content-Type': 'application/json;odata=verbose',
                            'X-RequestDigest': digest,
                            'IF-MATCH': '*',
                            'X-HTTP-Method': 'MERGE'
                        },
                        credentials: 'include',
                        body: JSON.stringify(patch)
                    });
                }
                if (!res.ok) {
                    failed.push(entry.code + ': ' + (await res.text()).slice(0, 120));
                }
            } catch (err) {
                failed.push(entry.code + ': ' + (err && err.message ? err.message : 'update failed'));
            }
            done++;
            if (done % 25 === 0) await refreshDigest();
            smUpdateProgress('Applying updates…', 35 + Math.round(done / Math.max(total, 1) * 55), done + ' / ' + total);
        });
        if (failed.length) {
            throw new Error('Updated ' + (total - failed.length) + ', failed ' + failed.length + '. First error: ' + failed[0]);
        }
    }

    function smSetSelectedFile(file) {
        if (!file) return;
        if (!/\.xlsx$/i.test(file.name)) {
            smSetMsg('Only .xlsx files supported.', '#ef4444');
            return;
        }
        window._smSelectedFile = file;
        window._smUploadPlan = null;
        var prev = document.getElementById('smUploadPreview');
        if (prev) prev.remove();
        var dz = document.getElementById('smUploadDropZone');
        var btn = document.getElementById('smUploadSubmit');
        if (dz) {
            dz.innerHTML = '<i data-lucide="file-check" style="width:28px;height:28px;color:#10b981;display:block;margin:0 auto .4rem;"></i>' +
                '<div style="font-size:.85rem;font-weight:700;color:var(--t1);">' + smEscape(file.name) + '</div>' +
                '<div style="font-size:.72rem;color:var(--t3);">' + (file.size / 1048576).toFixed(1) + ' MB · Ready</div>';
        }
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="upload" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>Upload';
        }
        smSetMsg('');
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    window.smShowUploadModal = function () {
        var existing = document.getElementById('smUploadModal');
        if (existing) existing.remove();

        var modal = document.createElement('div');
        modal.id = 'smUploadModal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);backdrop-filter:blur(4px);display:flex;align-items:flex-start;justify-content:center;padding:24px;overflow:auto;';
        modal.innerHTML = '<div style="background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:1.75rem;width:100%;max-width:1180px;min-height:calc(100vh - 48px);box-shadow:var(--ch);position:relative;">' +
            '<div style="position:absolute;top:0;left:0;right:0;height:3px;background:var(--grad);border-radius:16px 16px 0 0;"></div>' +
            '<div style="display:flex;align-items:center;gap:.75rem;margin-bottom:1.25rem;">' +
            '<div style="width:40px;height:40px;border-radius:10px;background:var(--grad);display:flex;align-items:center;justify-content:center;"><i data-lucide="upload-cloud" style="width:20px;height:20px;color:#fff;"></i></div>' +
            '<div><div style="font-size:1rem;font-weight:800;color:var(--t1);">Upload Revenue</div>' +
            '<div style="font-size:.75rem;color:var(--t3);">Upload Excel to SharePoint List — Service Manager Request</div></div>' +
            '<button type="button" onclick="document.getElementById(\'smUploadModal\').remove()" style="margin-left:auto;width:28px;height:28px;border-radius:50%;border:1px solid var(--border);cursor:pointer;"><i data-lucide="x" style="width:14px;height:14px;"></i></button></div>' +
            '<div id="smUploadDropZone" style="border:2px dashed var(--border);border-radius:12px;padding:1.25rem;text-align:center;cursor:pointer;margin-bottom:1rem;">' +
            '<i data-lucide="file-spreadsheet" style="width:32px;height:32px;color:var(--acc);display:block;margin:0 auto .5rem;"></i>' +
            '<div style="font-size:.85rem;font-weight:700;color:var(--t1);margin-bottom:.2rem;">Drop Excel file here or click to browse</div>' +
            '<div style="font-size:.72rem;color:var(--t3);">.xlsx files only</div></div>' +
            '<div id="smUploadHint" style="font-size:.72rem;color:var(--t2);line-height:1.45;margin-bottom:1rem;padding:.65rem .75rem;background:rgba(16,185,129,.08);border-radius:8px;">' +
            '<strong>Update only:</strong> revenue file (Year Month + Customer Lvl 1 + Enterprise Channel + Billed Revenue) shows a preview before finalize. Existing accounts are updated, including Segment from Enterprise Channel. New accounts are ignored.</div>' +
            '<input type="file" id="smUploadFileInput" accept=".xlsx" style="display:none;" />' +
            '<div id="smUploadProgressSection" style="display:none;margin-bottom:1rem;"><div style="display:flex;justify-content:space-between;font-size:.75rem;font-weight:600;margin-bottom:4px;">' +
            '<span id="smUploadLabel">Processing</span><span id="smUploadPct">0%</span></div>' +
            '<div style="height:8px;background:var(--bg-secondary);border-radius:20px;overflow:hidden;"><div id="smUploadBar" style="height:100%;background:var(--grad);width:0%;"></div></div>' +
            '<div id="smUploadCount" style="font-size:.78rem;text-align:center;margin-top:6px;"></div></div>' +
            '<div id="smUploadMsg" style="min-height:18px;font-size:.8rem;font-weight:600;text-align:center;margin-bottom:.75rem;"></div>' +
            '<div style="display:flex;gap:10px;"><button type="button" id="smUploadSubmit" onclick="smStartUpload()" class="export-btn" style="flex:1;" disabled>Upload</button>' +
            '<button type="button" onclick="document.getElementById(\'smUploadModal\').remove()" class="reset-btn">Cancel</button></div></div>';
        document.body.appendChild(modal);

        var dz = document.getElementById('smUploadDropZone');
        var inp = document.getElementById('smUploadFileInput');
        dz.onclick = function () { inp.click(); };
        dz.ondragover = function (e) { e.preventDefault(); dz.style.borderColor = 'var(--border-s)'; };
        dz.ondragleave = function () { dz.style.borderColor = 'var(--border)'; };
        dz.ondrop = function (e) {
            e.preventDefault();
            dz.style.borderColor = 'var(--border)';
            if (e.dataTransfer.files && e.dataTransfer.files[0]) smSetSelectedFile(e.dataTransfer.files[0]);
        };
        inp.onchange = function () {
            if (inp.files && inp.files[0]) smSetSelectedFile(inp.files[0]);
        };
        window._smUploadPlan = null;
        window._smSelectedFile = null;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    };

    window.smStartUpload = async function () {
        var file = window._smSelectedFile;
        if (!file) return;

        if (window._smUploadPlan && smUserCanFinalizeUpload()) {
            var btn0 = document.getElementById('smUploadSubmit');
            if (btn0) btn0.disabled = true;
            try {
                var plan = window._smUploadPlan;
                plan.newCandidates = [];
                smUpdateProgress('Downloading full list backup…', 5, '');
                smSetMsg('Saving backup (all rows, all columns)…', '#a855f7');
                var fieldNames = window._smUploadFieldNames || await smFetchListFieldNames();
                window._smUploadFieldNames = fieldNames;
                var allItems = await smFetchAllListItems(function (n) {
                    smUpdateProgress('Loading list for backup…', 8 + Math.min(n / 80, 12), n + ' rows');
                });
                smDownloadBackupWorkbook(allItems, fieldNames);
                smSetMsg('Backup downloaded. Applying upload…', '#10b981');
                smUpdateProgress('Applying changes…', 25, '');
                var digest = await getDigest();
                await smApplyPlan(plan, digest);
                smSetMsg('Upload complete. Refreshing dashboard…', '#10b981');
                if (typeof window.smReloadDashboard === 'function') {
                    await window.smReloadDashboard();
                } else {
                    location.reload();
                }
                smUpdateProgress('Done', 100, '');
                setTimeout(function () {
                    var m = document.getElementById('smUploadModal');
                    if (m) m.remove();
                }, 1500);
            } catch (e) {
                smSetMsg('Error: ' + e.message, '#ef4444');
                if (btn0) btn0.disabled = false;
            }
            return;
        }

        var btn = document.getElementById('smUploadSubmit');
        if (btn) btn.disabled = true;
        try {
            smUpdateProgress('Parsing Excel…', 5, '');
            var buf = await file.arrayBuffer();
            var parsed = parseRevenueExcelRows(buf);
            if (parsed.format !== 'revenue' || !parsed.rows.length) {
                throw new Error('No valid revenue rows. Use the same file as TSM SE: Year Month, Customer Lvl 1, and Billed Revenue.');
            }
            smUpdateProgress('Loading Service Manager Request…', 8, parsed.rows.length + ' accounts in file');
            var items = await smFetchRevenueListItems(function (n) {
                smUpdateProgress('Loading Service Manager Request…', 10, n + ' accounts fetched');
            });
            var plan = smBuildRevenueUploadPlan(parsed.rows, indexExistingItems(items));
            smUpdateProgress('Preview ready', 15, parsed.sourceRows + ' rows · ' + parsed.rows.length + ' accounts');
            smShowUploadPreview(plan);
            if (btn) btn.disabled = !smUserCanFinalizeUpload();
        } catch (err) {
            smSetMsg('Error: ' + err.message, '#ef4444');
            if (btn) btn.disabled = false;
        }
    };

    window.smInjectUploadBtn = function () {
        var email = ((window.USER_CONTEXT && window.USER_CONTEXT.userEmail) || '').toLowerCase();
        var isAdmin = window.USER_CONTEXT && window.USER_CONTEXT.isAdmin;
        var tsmActive = window.TSM_SE_ACTIVE || ((document.getElementById('filterTeam') || {}).value === 'TSM_SE');
        if (!isAdmin && ADMIN_EMAILS.indexOf(email) < 0) {
            var rm = document.getElementById('smUploadBtn');
            if (rm) rm.remove();
            return;
        }
        if (tsmActive) {
            var old = document.getElementById('smUploadBtn');
            if (old) old.remove();
            return;
        }
        if (document.getElementById('smUploadBtn')) return;

        var headerActions = document.querySelector('#dashboardContent .header .header-actions') ||
            document.querySelector('#dashboard-view .header-actions') ||
            document.querySelector('.table-actions');
        if (!headerActions) return;

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'smUploadBtn';
        btn.className = 'export-btn';
        btn.title = 'Upload Revenue';
        btn.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
        btn.innerHTML = '<i data-lucide="upload" style="width:14px;height:14px;"></i><span style="font-size:.78rem;">Upload Revenue</span>';
        btn.onclick = window.smShowUploadModal;
        headerActions.insertBefore(btn, headerActions.firstChild);
        if (typeof lucide !== 'undefined') lucide.createIcons();
    };

    window.smParseRevenueExcelRows = parseRevenueExcelRows;
    window.smBuildRevenueUploadPlan = smBuildRevenueUploadPlan;
})();
