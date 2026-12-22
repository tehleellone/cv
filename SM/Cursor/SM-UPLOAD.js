// ============================================================
// SM-UPLOAD.JS — Service Manager Request bulk upload
// Excel → preview → full-list backup → MERGE / POST
// ============================================================
(function () {
    'use strict';

    var SP_URL = 'http://sharedspaces:8086/sites/SM';
    var SP_LIST = 'Service Manager Request';
    var LIST_ITEM_TYPE = 'SP.Data.Service_x0020_Manager_x0020_RequestListItem';
    var ADMIN_EMAILS = ['ubaid.mir@du.ae', 'tehleel.lone@du.ae'];
    var PERSON_EXPAND = 'Line_x0020_Manager,Service_x0020_Manager,Secondary_x0020_Service_x0020_Ma,Account_x0020_Manager,Account_x0020_Director';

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
        Account_x0020_Director: 'Account_x0020_DirectorId'
    };

    var SM_MONTH_FIELDS = (function () {
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        var fields = ['Oct_x002d_25', 'Nov_x002d_25', 'Dec_x002d_25'];
        ['26', '27'].forEach(function (yy) {
            months.forEach(function (m) { fields.push(m + '_x002d_' + yy); });
        });
        return fields;
    })();

    var SP_TO_INTERNAL = {
        Title: 'code',
        Parent_x0020_Code: 'parent',
        Customer_x0020_Name: 'customer',
        Team: 'team',
        Request_x0020_Status: 'requestStatus',
        Request_x0020_Type: 'requestType',
        Segment: 'segment'
    };
    SM_MONTH_FIELDS.forEach(function (f) {
        var key = f.replace(/_x002d_/g, '').toLowerCase();
        SP_TO_INTERNAL[f] = key;
    });

    var COL_MAP = {
        code: ['title', 'account code', 'accountcode', 'customerlvl1', 'customer level 1', 'customer lvl 1'],
        parent: ['parentcode', 'parent code', 'parent_x0020_code'],
        customer: ['customername', 'customer name', 'customer_x0020_name', 'customer'],
        yearMonth: ['yearmonth', 'year month', 'yyyymm'],
        revenue: ['billedrevenue', 'billed revenue', 'revenue'],
        am: ['accountmanager', 'account manager', 'account_x0020_manager'],
        ad: ['accountdirector', 'account director', 'account_x0020_director'],
        sm: ['servicemanager', 'service manager', 'service_x0020_manager'],
        lm: ['linemanager', 'line manager', 'line_x0020_manager'],
        team: ['team'],
        segment: ['segment']
    };
    ['25', '26', '27'].forEach(function (yr) {
        ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].forEach(function (mn) {
            var key = mn + yr;
            var cap = mn.charAt(0).toUpperCase() + mn.slice(1);
            COL_MAP[key] = [
                mn + '_' + yr, mn + '-' + yr, cap + '_' + yr, cap + '-' + yr,
                cap + '_x002d_' + yr, mn + '_x002d_' + yr
            ];
        });
    });

    function normaliseHeader(h) {
        return (h || '').toString().trim().toLowerCase().replace(/[_\-\s]+/g, '').replace(/x002d/g, '');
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
            if (!raw) { map[i] = '__skip__'; return; }
            if (SP_TO_INTERNAL[raw]) {
                map[i] = SP_TO_INTERNAL[raw];
                return;
            }
            var norm = normaliseHeader(raw);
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
            if (!matched) map[i] = '__extra__' + raw;
        });
        return map;
    }

    function findExcelHeaderRow(raw) {
        for (var r = 0; r < Math.min(raw.length, 20); r++) {
            var row = raw[r];
            if (!row || !row.length) continue;
            var headers = row.map(function (h) { return (h || '').toString(); });
            var map = buildHeaderMap(headers);
            var hasCode = false;
            var internalCount = 0;
            for (var k in map) {
                if (map[k] === 'code') hasCode = true;
                if (String(map[k]).indexOf('__extra__') === 0) internalCount++;
            }
            var hasIdCol = headers.some(function (h) { return String(h || '').trim() === 'ID'; });
            if (hasCode && hasIdCol && internalCount >= 8) return { idx: r, mode: 'backup' };
            if (hasCode) return { idx: r, mode: 'upload' };
        }
        return { idx: 0, mode: 'upload' };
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

    async function getDigest() {
        var res = await fetch(SP_URL + '/_api/contextinfo', {
            method: 'POST',
            headers: { Accept: 'application/json;odata=verbose' },
            credentials: 'include'
        });
        if (!res.ok) throw new Error('Failed to get digest');
        return (await res.json()).d.GetContextWebInformation.FormDigestValue;
    }

    async function smFetchListFieldNames() {
        var list = SP_LIST.replace(/'/g, "''");
        var url = SP_URL + "/_api/web/lists/getbytitle('" + list + "')/fields?$select=InternalName,Hidden&$top=500";
        var res = await fetch(url, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
        if (!res.ok) throw new Error('Failed to load list fields');
        var data = await res.json();
        var names = [];
        (data.d.results || []).forEach(function (f) {
            if (!f.Hidden && f.InternalName) names.push(f.InternalName);
        });
        names.sort(function (a, b) {
            if (a === 'ID') return -1;
            if (b === 'ID') return 1;
            if (a === 'Title') return -1;
            if (b === 'Title') return 1;
            return a.localeCompare(b);
        });
        return names;
    }

    async function smFetchAllListItems(onProgress) {
        var list = SP_LIST.replace(/'/g, "''");
        var all = [];
        var url = SP_URL + "/_api/web/lists/getbytitle('" + list + "')/items?$top=5000&$expand=" + PERSON_EXPAND;
        while (url) {
            var res = await fetch(url, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
            if (!res.ok) throw new Error('Failed to load list items');
            var data = await res.json();
            all = all.concat(data.d.results || []);
            if (onProgress) onProgress(all.length);
            url = (data.d && data.d.__next) || null;
        }
        return all;
    }

    function smItemToBackupRow(item, fieldNames) {
        var row = {};
        fieldNames.forEach(function (fn) {
            var v = item[fn];
            row[fn] = serializeCellValue(v);
        });
        return row;
    }

    function smUploadTemplateMonthHeaders() {
        var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        var labels = ['Oct-25', 'Nov-25', 'Dec-25'];
        months.forEach(function (m) { labels.push(m + '-26'); });
        months.forEach(function (m) { labels.push(m + '-27'); });
        return labels;
    }

    var SM_UPLOAD_ACCOUNT_HEADERS = [
        'Account Code', 'Parent Code', 'Customer Name', 'Team',
        'Line Manager', 'Service Manager', 'Account Manager', 'Account Director', 'Segment'
    ].concat(smUploadTemplateMonthHeaders());

    var SM_UPLOAD_REVENUE_HEADERS = [
        'Account Code', 'Year Month', 'Billed Revenue', 'Customer Name', 'Account Manager', 'Account Director'
    ];

    /** Single upload template — one row per account, all columns in row 1. */
    window.smDownloadSmUploadTemplate = function () {
        if (typeof XLSX === 'undefined') {
            smSetMsg('Excel library not loaded. Refresh the page.', '#ef4444');
            return;
        }
        var headers = SM_UPLOAD_ACCOUNT_HEADERS;
        var aoa = [headers];
        for (var i = 0; i < 200; i++) {
            aoa.push(headers.map(function () { return ''; }));
        }
        var ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = headers.map(function (h) {
            return { wch: Math.min(28, Math.max(12, String(h).length + 2)) };
        });
        var wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Service Manager Request');
        XLSX.writeFile(wb, 'SM Upload Template.xlsx');
    };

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

    function spItemToInternal(item) {
        var row = { _spId: item.ID, code: item.Title || '' };
        row.parent = item.Parent_x0020_Code || '';
        row.customer = item.Customer_x0020_Name || '';
        row.team = item.Team || '';
        row.lm = personTitle(item.Line_x0020_Manager);
        row.sm = personTitle(item.Service_x0020_Manager);
        row.am = personTitle(item.Account_x0020_Manager);
        row.ad = personTitle(item.Account_x0020_Director);
        row.segment = item.Segment || '';
        SM_MONTH_FIELDS.forEach(function (f) {
            var key = f.replace(/_x002d_/g, '').toLowerCase();
            row[key] = parseFloat(item[f]) || 0;
        });
        return row;
    }

    function valueChanged(a, b) {
        return normalizeCompareValue(a) !== normalizeCompareValue(b);
    }

    function smCellFilled(val) {
        if (val === undefined || val === null) return false;
        if (typeof val === 'string' && !String(val).trim()) return false;
        return true;
    }

    function numberChanged(a, b) {
        return Number(a || 0) !== Number(b || 0);
    }

    function parseRevenueExcelRows(arrayBuffer) {
        var workbook = XLSX.read(arrayBuffer, { type: 'array' });
        var sheet = workbook.Sheets[workbook.SheetNames[0]];
        var raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        if (!raw || raw.length < 2) return { format: 'legacy', rows: [] };

        var headerInfo = findExcelHeaderRow(raw);
        if (headerInfo.mode === 'backup') return { format: 'backup', raw: raw, headerIdx: headerInfo.idx };

        var headers = raw[headerInfo.idx].map(function (h) { return (h || '').toString(); });
        var headerMap = buildHeaderMap(headers);
        var hasYearMonth = false;
        var hasCode = false;
        for (var k in headerMap) {
            if (headerMap[k] === 'yearMonth') hasYearMonth = true;
            if (headerMap[k] === 'code') hasCode = true;
        }
        if (!hasYearMonth || !hasCode) return { format: 'legacy', rows: [] };

        var agg = {};
        for (var r = headerInfo.idx + 1; r < raw.length; r++) {
            var row = raw[r];
            if (!row || row.every(function (c) { return c === '' || c == null; })) continue;
            var obj = {};
            headers.forEach(function (_, i) {
                var field = headerMap[i];
                if (field && !String(field).startsWith('__')) obj[field] = row[i] !== undefined ? row[i] : '';
            });
            var code = smUploadCanonicalCode(obj.code);
            if (!code) continue;
            var monthKey = yearMonthToRowKey(obj.yearMonth);
            var revRaw = obj.revenue;
            var revenue = revRaw === '' || revRaw == null ? null :
                (typeof revRaw === 'number' ? revRaw : (parseFloat(String(revRaw).replace(/,/g, '')) || 0));
            if (!agg[code]) {
                agg[code] = { code: code, customer: String(obj.customer || '').trim(), am: String(obj.am || '').trim(), ad: String(obj.ad || '').trim(), months: {} };
            }
            if (obj.customer) agg[code].customer = String(obj.customer).trim();
            if (obj.am) agg[code].am = String(obj.am).trim();
            if (obj.ad) agg[code].ad = String(obj.ad).trim();
            if (monthKey && revenue != null) agg[code].months[monthKey] = revenue;
        }
        return { format: 'revenue', rows: Object.keys(agg).map(function (k) { return agg[k]; }) };
    }

    function parseExcelToRows(arrayBuffer) {
        var workbook = XLSX.read(arrayBuffer, { type: 'array' });
        var sheet = workbook.Sheets[workbook.SheetNames[0]];
        var raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        if (!raw || raw.length < 2) return { format: 'empty', rows: [], raw: raw };

        var headerInfo = findExcelHeaderRow(raw);
        var headers = raw[headerInfo.idx].map(function (h) { return (h || '').toString(); });
        var headerMap = buildHeaderMap(headers);

        if (headerInfo.mode === 'backup') {
            var backupRows = [];
            for (var r = headerInfo.idx + 1; r < raw.length; r++) {
                var row = raw[r];
                if (!row || row.every(function (c) { return c === '' || c == null; })) continue;
                var obj = { _fields: {} };
                headers.forEach(function (h, i) {
                    var field = headerMap[i];
                    var rawName = String(h || '').trim();
                    if (!rawName) return;
                    var val = row[i] !== undefined ? row[i] : '';
                    if (String(field).indexOf('__extra__') === 0) {
                        obj._fields[rawName] = val;
                    } else if (field && field !== '__skip__') {
                        obj[field] = val;
                        obj._fields[rawName] = val;
                    }
                });
                if (obj._fields.ID) obj._id = parseInt(obj._fields.ID, 10);
                if (obj._fields.Title) obj.code = smUploadCanonicalCode(obj._fields.Title);
                else if (obj.code) obj.code = smUploadCanonicalCode(obj.code);
                if (!obj.code && !obj._id) continue;
                backupRows.push(obj);
            }
            return { format: 'backup', rows: backupRows, headers: headers, headerMap: headerMap };
        }

        var monthCols = {};
        headers.forEach(function (_, i) {
            var field = headerMap[i];
            if (field && /^[a-z]{3}(25|26|27)$/.test(field)) monthCols[field] = true;
        });
        var rows = [];
        for (var r2 = headerInfo.idx + 1; r2 < raw.length; r2++) {
            var row2 = raw[r2];
            if (!row2 || row2.every(function (c) { return c === '' || c == null; })) continue;
            var obj2 = {};
            headers.forEach(function (_, i) {
                var field = headerMap[i];
                if (field && !String(field).startsWith('__')) obj2[field] = row2[i] !== undefined ? row2[i] : '';
            });
            obj2.code = smUploadCanonicalCode(obj2.code);
            if (!obj2.code) continue;
            obj2.parent = smUploadCanonicalCode(obj2.parent || obj2.code);
            obj2._monthsInExcel = monthCols;
            Object.keys(monthCols).forEach(function (mk) {
                if (obj2[mk] !== undefined && obj2[mk] !== '') {
                    var v = obj2[mk];
                    obj2[mk] = typeof v === 'number' ? v : (parseFloat(String(v).replace(/,/g, '')) || 0);
                } else delete obj2[mk];
            });
            rows.push(obj2);
        }
        return { format: 'wide', rows: rows };
    }

    function smBuildRevenueUploadPlan(excelRows, index) {
        var plan = { mode: 'revenue', updates: [], unchanged: [], unknown: [] };
        excelRows.forEach(function (row) {
            var code = smUploadCanonicalCode(row.code);
            var existing = index.byCode[code];
            if (!existing) {
                plan.unknown.push({ code: code, customer: row.customer || '', am: row.am || '', ad: row.ad || '', months: row.months || {}, action: 'pending' });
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
            if (row.am && valueChanged(internal.am, row.am)) {
                changes.push({ field: 'am', spField: 'Account_x0020_Manager', personIdField: 'Account_x0020_ManagerId', label: 'Account Manager', from: internal.am, to: row.am });
            }
            if (row.ad && valueChanged(internal.ad, row.ad)) {
                changes.push({ field: 'ad', spField: 'Account_x0020_Director', personIdField: 'Account_x0020_DirectorId', label: 'Account Director', from: internal.ad, to: row.ad });
            }
            if (!changes.length) plan.unchanged.push({ code: code });
            else plan.updates.push({ code: code, id: existing.ID, row: row, changes: changes });
        });
        return plan;
    }

    function smBuildWideUploadPlan(rows, index) {
        var plan = { mode: 'wide', updates: [], unchanged: [], unknown: [] };
        rows.forEach(function (row) {
            var code = smUploadCanonicalCode(row.code);
            if (!code) return;
            var existing = index.byCode[code];
            if (!existing) {
                plan.unknown.push({ code: code, row: row, action: 'ignore' });
                return;
            }
            var internal = spItemToInternal(existing);
            var changes = [];
            [
                ['parent', 'Parent_x0020_Code', 'Parent Code', internal.parent, row.parent],
                ['customer', 'Customer_x0020_Name', 'Customer Name', internal.customer, row.customer],
                ['am', 'Account_x0020_Manager', 'Account Manager', internal.am, row.am, 'Account_x0020_ManagerId'],
                ['ad', 'Account_x0020_Director', 'Account Director', internal.ad, row.ad, 'Account_x0020_DirectorId'],
                ['sm', 'Service_x0020_Manager', 'Service Manager', internal.sm, row.sm, 'Service_x0020_ManagerId'],
                ['lm', 'Line_x0020_Manager', 'Line Manager', internal.lm, row.lm, 'Line_x0020_ManagerId'],
                ['team', 'Team', 'Team', internal.team, row.team]
            ].forEach(function (f) {
                if (!smCellFilled(row[f[0]])) return;
                if (valueChanged(f[3], f[4])) {
                    changes.push({ field: f[0], spField: f[1], personIdField: f[5] || null, label: f[2], from: f[3] || '', to: f[4] || '' });
                }
            });
            Object.keys(row._monthsInExcel || {}).forEach(function (mk) {
                if (row[mk] === undefined) return;
                var spF = monthKeyToSpField(mk);
                var oldVal = internal[mk] != null ? internal[mk] : 0;
                if (numberChanged(oldVal, row[mk])) {
                    changes.push({ field: mk, spField: spF, label: monthDisplayFromKey(mk) + ' revenue', from: oldVal, to: row[mk] });
                }
            });
            if (!changes.length) plan.unchanged.push({ code: code });
            else plan.updates.push({ code: code, id: existing.ID, row: row, changes: changes });
        });
        return plan;
    }

    function smBuildBackupRestorePlan(rows, index) {
        var plan = { mode: 'backup', updates: [], unchanged: [], unknown: [] };
        rows.forEach(function (row) {
            var existing = null;
            if (row._id && index.byId[row._id]) existing = index.byId[row._id];
            else if (row.code) existing = index.byCode[row.code];
            if (!existing) {
                plan.unknown.push({ code: row.code || ('ID ' + row._id), action: 'ignore', row: row });
                return;
            }
            var changes = [];
            Object.keys(row._fields || {}).forEach(function (fn) {
                if (READ_ONLY_ON_MERGE[fn]) return;
                var newVal = row._fields[fn];
                var oldVal = serializeCellValue(existing[fn]);
                if (PERSON_FIELDS[fn]) {
                    oldVal = personTitle(existing[fn]) || String(existing[PERSON_FIELDS[fn]] || '');
                    newVal = String(newVal || '').trim();
                }
                if (valueChanged(oldVal, newVal)) {
                    changes.push({
                        field: fn,
                        spField: fn,
                        personIdField: PERSON_FIELDS[fn] || null,
                        label: fn,
                        from: oldVal,
                        to: newVal
                    });
                }
            });
            if (!changes.length) plan.unchanged.push({ code: existing.Title || row.code });
            else plan.updates.push({ code: existing.Title, id: existing.ID, row: row, changes: changes });
        });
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

    function smShowUploadPreview(plan) {
        var box = document.getElementById('smUploadPreview');
        if (!box) {
            box = document.createElement('div');
            box.id = 'smUploadPreview';
            var msg = document.getElementById('smUploadMsg');
            if (msg && msg.parentNode) msg.parentNode.insertBefore(box, msg);
        }
        var modeLabel = plan.mode === 'backup' ? ' (full-list restore file)' :
            plan.mode === 'revenue' ? ' (revenue file)' : ' (account sheet)';
        var html = '<div style="font-size:.8rem;font-weight:800;color:var(--t1);margin-bottom:8px;">Upload preview' + modeLabel + '</div>';
        html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">' +
            '<button type="button" id="smUploadTabBtn_summary" class="export-btn" onclick="smUploadPreviewTab(\'summary\')" style="padding:6px 10px;font-size:11px;">Summary</button>' +
            '<button type="button" id="smUploadTabBtn_changes" class="reset-btn" onclick="smUploadPreviewTab(\'changes\')" style="padding:6px 10px;font-size:11px;">Changes (' + plan.updates.length + ')</button>' +
            '<button type="button" id="smUploadTabBtn_unchanged" class="reset-btn" onclick="smUploadPreviewTab(\'unchanged\')" style="padding:6px 10px;font-size:11px;">Unchanged</button>' +
            '<button type="button" id="smUploadTabBtn_missing" class="reset-btn" onclick="smUploadPreviewTab(\'missing\')" style="padding:6px 10px;font-size:11px;">Not in list (' + plan.unknown.length + ')</button></div>';

        html += '<div id="smUploadTab_summary" style="font-size:.78rem;color:var(--t2);line-height:1.5;">' +
            '<b style="color:var(--t1);">' + plan.updates.length + '</b> accounts will change · ' +
            '<b style="color:var(--t1);">' + plan.unchanged.length + '</b> unchanged · ' +
            '<b style="color:var(--t1);">' + plan.unknown.length + '</b> not matched<br>' +
            '<span style="color:#f97316;">Finalize downloads a full list backup first, then applies changes.</span></div>';

        html += '<div id="smUploadTab_changes" style="display:none;max-height:320px;overflow:auto;font-size:.75rem;">';
        plan.updates.slice(0, 200).forEach(function (u) {
            html += '<div style="border:1px solid var(--border);border-radius:8px;padding:8px;margin-bottom:6px;">' +
                '<div style="font-weight:700;color:var(--acc);">' + smEscape(u.code) + '</div><ul style="margin:4px 0 0 16px;">';
            u.changes.forEach(function (ch) {
                html += '<li>' + smEscape(ch.label) + ': <span style="color:#ef4444;">' + smEscape(ch.from) + '</span> → <span style="color:#10b981;">' + smEscape(ch.to) + '</span></li>';
            });
            html += '</ul></div>';
        });
        if (plan.updates.length > 200) html += '<div style="color:var(--t3);">… and ' + (plan.updates.length - 200) + ' more</div>';
        html += '</div>';

        html += '<div id="smUploadTab_unchanged" style="display:none;max-height:240px;overflow:auto;font-size:.75rem;color:var(--t3);">' +
            plan.unchanged.slice(0, 100).map(function (u) { return smEscape(u.code); }).join(', ') +
            (plan.unchanged.length > 100 ? ' …' : '') + '</div>';

        html += '<div id="smUploadTab_missing" style="display:none;max-height:280px;overflow:auto;font-size:.75rem;">';
        plan.unknown.forEach(function (u, idx) {
            html += '<div style="padding:6px 0;border-bottom:1px solid var(--border);">' + smEscape(u.code) +
                (plan.mode === 'revenue' ? '<div style="margin-top:4px;"><label style="margin-right:10px;"><input type="radio" name="smUnk_' + idx + '" value="ignore" checked> Ignore</label>' +
                    '<label><input type="radio" name="smUnk_' + idx + '" value="add"> Add new</label></div>' : '') + '</div>';
        });
        html += '</div>';

        box.innerHTML = html;
        box.style.display = 'block';
        window._smUploadPlan = plan;
        window._smUploadFieldNames = window._smUploadFieldNames || null;
        var btn = document.getElementById('smUploadSubmit');
        if (btn) {
            btn.disabled = !smUserCanFinalizeUpload();
            btn.innerHTML = '<i data-lucide="check" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>Finalize upload';
            if (!smUserCanFinalizeUpload()) smSetMsg('Only Admin / Tehleel / Ubaid can finalize.', '#f97316');
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function smEscape(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    async function smResolvePersonIdForUpload(name) {
        if (!name || !String(name).trim()) return null;
        if (typeof window.smResolvePersonId === 'function') {
            try {
                return await window.smResolvePersonId(name);
            } catch (e) { return null; }
        }
        return null;
    }

    async function smChangeToPatch(ch) {
        var patch = {};
        var spField = ch.spField || ch.field;
        if (ch.personIdField && ch.to) {
            var pid = await smResolvePersonIdForUpload(ch.to);
            if (pid) patch[ch.personIdField] = pid;
            return patch;
        }
        if (spField && /^[a-z]{3}(25|26|27)$/.test(ch.field)) {
            patch[spField] = Number(ch.to) || 0;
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
        var total = plan.updates.length;
        for (var i = 0; i < plan.updates.length; i++) {
            var entry = plan.updates[i];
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
            if (!res.ok) {
                throw new Error('Update failed for ' + entry.code + ': ' + (await res.text()).slice(0, 240));
            }
            done++;
            if (done % 40 === 0) digest = await getDigest();
            smUpdateProgress('Applying updates…', 35 + Math.round(done / Math.max(total, 1) * 55), done + ' / ' + total);
        }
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
            '<div><div style="font-size:1rem;font-weight:800;color:var(--t1);">Upload Service Management</div>' +
            '<div style="font-size:.75rem;color:var(--t3);">Excel → Service Manager Request list (preview, backup, then apply)</div></div>' +
            '<button type="button" onclick="document.getElementById(\'smUploadModal\').remove()" style="margin-left:auto;width:28px;height:28px;border-radius:50%;border:1px solid var(--border);cursor:pointer;"><i data-lucide="x" style="width:14px;height:14px;"></i></button></div>' +
            '<div style="margin-bottom:1rem;">' +
            '<button type="button" class="export-btn" onclick="smDownloadSmUploadTemplate()" style="padding:10px 14px;font-size:.78rem;width:100%;justify-content:center;"><i data-lucide="download" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>Download Excel template</button>' +
            '</div>' +
            '<div style="font-size:.7rem;color:var(--t3);margin:-4px 0 12px;line-height:1.45;">One file: <b>SM Upload Template.xlsx</b> — headers in row 1, add one row per account. Fill only columns you want to update (revenue months Oct-25 through Dec-27 included).</div>' +
            '<div id="smUploadDropZone" style="border:2px dashed var(--border);border-radius:12px;padding:1.25rem;text-align:center;cursor:pointer;margin-bottom:1rem;">' +
            '<i data-lucide="file-spreadsheet" style="width:32px;height:32px;color:var(--acc);display:block;margin:0 auto .5rem;"></i>' +
            '<div style="font-size:.85rem;font-weight:700;">Drop Excel or click to browse (.xlsx)</div>' +
            '<div style="font-size:.72rem;color:var(--t3);margin-top:4px;">Revenue sheet · wide account sheet · or full backup file (restore)</div></div>' +
            '<input type="file" id="smUploadFileInput" accept=".xlsx,.xls" style="display:none;" />' +
            '<div id="smUploadProgressSection" style="display:none;margin-bottom:1rem;"><div style="display:flex;justify-content:space-between;font-size:.75rem;font-weight:600;margin-bottom:4px;">' +
            '<span id="smUploadLabel">Processing</span><span id="smUploadPct">0%</span></div>' +
            '<div style="height:8px;background:var(--bg-secondary);border-radius:20px;overflow:hidden;"><div id="smUploadBar" style="height:100%;background:var(--grad);width:0%;"></div></div>' +
            '<div id="smUploadCount" style="font-size:.78rem;text-align:center;margin-top:6px;"></div></div>' +
            '<div id="smUploadMsg" style="min-height:18px;font-size:.8rem;font-weight:600;text-align:center;margin-bottom:.75rem;"></div>' +
            '<div style="display:flex;gap:10px;"><button type="button" id="smUploadSubmit" onclick="smStartUpload()" class="export-btn" style="flex:1;" disabled>Upload &amp; preview</button>' +
            '<button type="button" onclick="document.getElementById(\'smUploadModal\').remove()" class="reset-btn">Cancel</button></div></div>';
        document.body.appendChild(modal);

        var dz = document.getElementById('smUploadDropZone');
        var inp = document.getElementById('smUploadFileInput');
        dz.onclick = function () { inp.click(); };
        inp.onchange = function () {
            if (inp.files && inp.files[0]) {
                window._smSelectedFile = inp.files[0];
                var sub = document.getElementById('smUploadSubmit');
                if (sub) { sub.disabled = false; sub.textContent = 'Upload & preview'; }
                smSetMsg('Selected: ' + inp.files[0].name, 'var(--t2)');
            }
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
                await smApplyPlan(window._smUploadPlan, digest);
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
            var parsedWide = parseExcelToRows(buf);
            var index = indexExistingItems(await smFetchAllListItems());
            window._smUploadFieldNames = await smFetchListFieldNames();

            if (parsedWide.format === 'backup') {
                var planB = smBuildBackupRestorePlan(parsedWide.rows, index);
                smShowUploadPreview(planB);
                if (btn) btn.disabled = !smUserCanFinalizeUpload();
                return;
            }

            var parsedRev = parseRevenueExcelRows(buf);
            if (parsedRev.format === 'revenue' && parsedRev.rows.length) {
                var planR = smBuildRevenueUploadPlan(parsedRev.rows, index);
                smShowUploadPreview(planR);
                if (btn) btn.disabled = !smUserCanFinalizeUpload();
                return;
            }

            if (parsedWide.format === 'wide' && parsedWide.rows.length) {
                var planW = smBuildWideUploadPlan(parsedWide.rows, index);
                smShowUploadPreview(planW);
                if (btn) btn.disabled = !smUserCanFinalizeUpload();
                return;
            }
            throw new Error('No valid rows. Use revenue columns, wide account sheet, or a full backup export.');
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
        btn.title = 'Upload Service Manager Request list';
        btn.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
        btn.innerHTML = '<i data-lucide="upload" style="width:14px;height:14px;"></i><span style="font-size:.78rem;">Upload SM List</span>';
        btn.onclick = window.smShowUploadModal;
        headerActions.insertBefore(btn, headerActions.firstChild);
        if (typeof lucide !== 'undefined') lucide.createIcons();
    };
})();
