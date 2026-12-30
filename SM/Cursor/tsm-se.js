// ============================================================
// TSM_SE.JS — TSM Small Enterprise Module
// Data source: SharePoint list "TSM_SE_Accounts"
// Upload: Excel → parse → update-only upload to SP list
// ============================================================
(function () {
    'use strict';

    const SP_URL          = 'http://sharedspaces:8086/sites/SM';
    const TSM_LIST        = 'TSM_SE_Accounts';
    const EXCEL_URL       = SP_URL + '/Shared%20Documents/ServiceManagement/TSM_SE/TSM_SE_Accounts.xlsx';
    const ADMIN_EMAILS    = ['ubaid.mir@du.ae', 'tehleel.lone1@du.ae'];

    // Month column name mapping — three forms SharePoint uses:
    // displayName  : what you see in the list UI         e.g. 'Jan26'
    // internalName : hex-encoded internal name           e.g. '_x004a_an26'
    // oDataName    : EntityPropertyName used in POST/MERGE e.g. 'OData__x004a_an26'
    // readKey      : key returned in GET responses       e.g. 'OData__x004a_an26'
    const MONTH_MAP = [
        { display:'Jan26', internal:'_x004a_an26', odata:'OData__x004a_an26' },
        { display:'Feb26', internal:'_x0046_eb26', odata:'OData__x0046_eb26' },
        { display:'Mar26', internal:'_x004d_ar26', odata:'OData__x004d_ar26' },
        { display:'Apr26', internal:'_x0041_pr26', odata:'OData__x0041_pr26' },
        { display:'May26', internal:'_x004d_ay26', odata:'OData__x004d_ay26' },
        { display:'Jun26', internal:'_x004a_un26', odata:'OData__x004a_un26' },
        { display:'Jul26', internal:'_x004a_ul26', odata:'OData__x004a_ul26' },
        { display:'Aug26', internal:'_x0041_ug26', odata:'OData__x0041_ug26' },
        { display:'Sep26', internal:'_x0053_ep26', odata:'OData__x0053_ep26' },
        { display:'Oct26', internal:'_x004f_ct26', odata:'OData__x004f_ct26' },
        { display:'Nov26', internal:'_x004e_ov26', odata:'OData__x004e_ov26' },
        { display:'Dec26', internal:'_x0044_ec26', odata:'OData__x0044_ec26' },
        { display:'Jan27', internal:'_x004a_an27', odata:'OData__x004a_an27' },
        { display:'Feb27', internal:'_x0046_eb27', odata:'OData__x0046_eb27' },
        { display:'Mar27', internal:'_x004d_ar27', odata:'OData__x004d_ar27' },
        { display:'Apr27', internal:'_x0041_pr27', odata:'OData__x0041_pr27' },
        { display:'May27', internal:'_x004d_ay27', odata:'OData__x004d_ay27' },
        { display:'Jun27', internal:'_x004a_un27', odata:'OData__x004a_un27' },
        { display:'Jul27', internal:'_x004a_ul27', odata:'OData__x004a_ul27' },
        { display:'Aug27', internal:'_x0041_ug27', odata:'OData__x0041_ug27' },
        { display:'Sep27', internal:'_x0053_ep27', odata:'OData__x0053_ep27' },
        { display:'Oct27', internal:'_x004f_ct27', odata:'OData__x004f_ct27' },
        { display:'Nov27', internal:'_x004e_ov27', odata:'OData__x004e_ov27' },
        { display:'Dec27', internal:'_x0044_ec27', odata:'OData__x0044_ec27' },
    ];

    // Convenience lookups built from MONTH_MAP
    const MONTH_KEYS     = MONTH_MAP.map(function(m){ return m.display; });
    // odata key → our row key (lowercase display) — used when reading SP responses
    const ODATA_TO_ROW   = {};
    MONTH_MAP.forEach(function(m){ ODATA_TO_ROW[m.odata] = m.display.toLowerCase(); });
    // internal hex → our row key — fallback for reading
    const INTERNAL_TO_ROW = {};
    MONTH_MAP.forEach(function(m){ INTERNAL_TO_ROW[m.internal] = m.display.toLowerCase(); });
    // display → our row key
    const DISPLAY_TO_ROW = {};
    MONTH_MAP.forEach(function(m){ DISPLAY_TO_ROW[m.display] = m.display.toLowerCase(); });

    // Keep these for any remaining references
    const MONTH_SP_FIELDS    = {};
    MONTH_MAP.forEach(function(m){ MONTH_SP_FIELDS[m.display] = m.internal; });
    const MONTH_SP_INTERNAL  = MONTH_MAP.map(function(m){ return m.internal; });
    const SP_INTERNAL_TO_DISPLAY = {};
    MONTH_MAP.forEach(function(m){ SP_INTERNAL_TO_DISPLAY[m.internal] = m.display; });

    // Map SP field name → our row key (lowercase display name e.g. 'jan26')
    const SP_TO_INTERNAL = {
        Title          : 'code',
        ParentCode     : 'parent',
        CustomerName   : 'customer',
        AccountManager : 'am',
        AccountDirector: 'ad',
        ServiceManager : 'sm',
        LineManager    : 'lm',
        Team           : 'team',
        Segment        : 'segment',
    };
    // e.g. '_x004a_an26' → 'jan26'
    Object.entries(MONTH_SP_FIELDS).forEach(function(entry) {
        SP_TO_INTERNAL[entry[1]] = entry[0].toLowerCase();
    });

    // ── State ─────────────────────────────────────────────────
    window.TSM_SE_DATA           = [];
    window.TSM_SE_LOADED         = false;
    window.TSM_SE_LOADING        = false;
    window.TSM_SE_SEGMENT_FILTER = '';

    // ── Excel column map ──────────────────────────────────────
    const COL_MAP = {
        code    : ['title','account code','accountcode','account_code','code','customerlvl1','customerlevel1','customer lvl 1','customer level 1'],
        parent  : ['parentcode','parent code','parent_code','l-10','l10'],
        customer: ['customername','customer_name','customer name','customer','name','column1'],
        yearMonth: ['yearmonth','year month','year_month','yyyymm'],
        revenue : ['billedrevenue','billed revenue','revenue','billed_revenue'],
        am      : ['accountmanager','account manager','account_manager','am'],
        ad      : ['accountdirector','account director','account_director','ad'],
        sm      : ['servicemanager','service manager','service_manager','sm'],
        lm      : ['linemanager','line manager','line_manager','lm'],
        team    : ['team'],
        segment : ['segment'],
        channel : ['enterprisechannel','enterprise channel'],
        zone    : ['enterprisechannelzone','enterprise channel zone'],
        launch  : ['launchcategory','launch category'],
        payment : ['enterprisepaymentresptypegroup','enterprise payment resp type(group)','enterprise payment resp type group','enterprise payment resp type'],
    };
    // ── FIX 1b: Only map 2026 months in COL_MAP ──
    ['26'].forEach(function(yr) {
        ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].forEach(function(mn) {
            var key = mn + yr;
            COL_MAP[key] = [mn+'_'+yr, mn+'-'+yr,
                mn.charAt(0).toUpperCase()+mn.slice(1)+'_'+yr,
                mn.charAt(0).toUpperCase()+mn.slice(1)+'-'+yr,
                mn.charAt(0).toUpperCase()+mn.slice(1)+' '+yr];
        });
    });

    function normaliseHeader(h) {
        return (h||'').toString().trim().toLowerCase().replace(/[_\-\s()]+/g,'').replace(/x002d/g,'');
    }

    function tsmSeCanonicalCode(code) {
        var s = String(code == null ? '' : code).trim();
        var m = s.match(/^([1-9])\.(\d+)$/);
        if (!m) return s;
        var expected = parseInt(m[1], 10);
        if (m[2].length >= expected) return s;
        return m[1] + '.' + m[2].padEnd(expected, '0');
    }

    function buildHeaderMap(headers) {
        var map = {};
        headers.forEach(function(h, i) {
            var raw = (h || '').toString().trim();
            var norm = normaliseHeader(h), matched = false;
            if (SP_TO_INTERNAL[raw]) {
                map[i] = SP_TO_INTERNAL[raw];
                return;
            }
            for (var field in COL_MAP) {
                var aliases = COL_MAP[field];
                for (var a = 0; a < aliases.length; a++) {
                    if (normaliseHeader(aliases[a]) === norm) { map[i] = field; matched = true; break; }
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
        for (var r = 0; r < Math.min(raw.length, 15); r++) {
            var row = raw[r];
            if (!row || !row.length) continue;
            var map = buildHeaderMap(row.map(function(h) { return (h || '').toString(); }));
            var hasCode = false;
            for (var k in map) {
                if (map[k] === 'code') { hasCode = true; break; }
            }
            if (hasCode) return r;
        }
        return 0;
    }

    // ── Parse Excel → array of row objects ───────────────────
    function parseExcelToRows(arrayBuffer) {
        var workbook = XLSX.read(arrayBuffer, { type: 'array' });
        var sheet    = workbook.Sheets[workbook.SheetNames[0]];
        var raw      = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        if (!raw || raw.length < 2) return [];

        var headerRowIdx = findExcelHeaderRow(raw);
        var headers      = raw[headerRowIdx].map(function(h){ return (h||'').toString(); });
        var headerMap    = buildHeaderMap(headers);
        var monthCols    = {};
        headers.forEach(function(_, i) {
            var field = headerMap[i];
            if (field && /^[a-z]{3}26$/.test(field)) monthCols[field] = true;
        });
        var rows = [];

        for (var r = headerRowIdx + 1; r < raw.length; r++) {
            var row = raw[r];
            if (!row || row.every(function(c){ return c===''||c===null||c===undefined; })) continue;

            var obj = {};
            headers.forEach(function(_, i) {
                var field = headerMap[i];
                if (field && !field.startsWith('__extra__')) obj[field] = row[i] !== undefined ? row[i] : '';
            });

            obj.customer = (obj.customer||'').toString().trim();
            obj.code     = tsmSeCanonicalCode(obj.code);
            obj.parent   = tsmSeCanonicalCode(obj.parent || obj.code);
            obj.am       = (obj.am      ||'').toString().trim();
            obj.ad       = (obj.ad      ||'').toString().trim();
            obj.sm       = (obj.sm      ||'').toString().trim();
            obj.lm       = (obj.lm      ||'').toString().trim();
            obj.team     = (obj.team    ||'TSM_SE').toString().trim();
            obj.segment  = (obj.segment ||'').toString().trim();

            if (!obj.code) continue;

            obj._monthsInExcel = monthCols;
            ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].forEach(function(mn) {
                var k = mn + '26';
                if (obj[k] !== undefined && obj[k] !== '') {
                    var v = obj[k];
                    obj[k] = typeof v === 'number' ? v : (parseFloat((v+'').replace(/,/g,''))||0);
                } else {
                    delete obj[k];
                }
            });

            // avg from last 3 completed months
            try {
                if (typeof getLastThreeCompletedMonths === 'function') {
                    var last3 = getLastThreeCompletedMonths();
                    obj.avg = last3.map(function(m){ return obj[m.key]||0; }).reduce(function(s,v){ return s+v; },0)/3;
                } else { obj.avg = 0; }
            } catch(e) { obj.avg = 0; }

            rows.push(obj);
        }
        return rows;
    }

    function yearMonthToRowKey(ym) {
        var s = String(ym == null ? '' : ym).replace(/\D/g, '');
        if (s.length !== 6) return null;
        var mn = parseInt(s.slice(4, 6), 10);
        if (mn < 1 || mn > 12) return null;
        var names = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
        return names[mn - 1] + s.slice(2, 4);
    }

    function parseRevenueExcelRows(arrayBuffer) {
        var workbook = XLSX.read(arrayBuffer, { type: 'array' });
        var sheet = workbook.Sheets[workbook.SheetNames[0]];
        var raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        if (!raw || raw.length < 2) return { format: 'legacy', rows: [] };

        var headerRowIdx = findExcelHeaderRow(raw);
        var headers = raw[headerRowIdx].map(function (h) { return (h || '').toString(); });
        var headerMap = buildHeaderMap(headers);
        var hasYearMonth = false;
        var hasCode = false;
        for (var k in headerMap) {
            if (headerMap[k] === 'yearMonth') hasYearMonth = true;
            if (headerMap[k] === 'code') hasCode = true;
        }
        if (!hasYearMonth || !hasCode) {
            return { format: 'legacy', rows: [] };
        }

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
            var code = tsmSeCanonicalCode(obj.code);
            if (!code) continue;
            sourceRows++;
            var monthKey = yearMonthToRowKey(obj.yearMonth);
            var revRaw = obj.revenue;
            var revenue = revRaw === '' || revRaw == null ? null : (typeof revRaw === 'number' ? revRaw : (parseFloat(String(revRaw).replace(/,/g, '')) || 0));
            if (!agg[code]) {
                agg[code] = {
                    code: code,
                    customer: String(obj.customer || '').trim(),
                    am: String(obj.am || '').trim(),
                    ad: String(obj.ad || '').trim(),
                    channel: [],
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
            if (obj.channel) agg[code].channel.push(String(obj.channel).trim());
            if (obj.zone) agg[code].zone.push(String(obj.zone).trim());
            if (obj.launch) agg[code].launch.push(String(obj.launch).trim());
            if (obj.payment) agg[code].payment.push(String(obj.payment).trim());
            if (obj.yearMonth) agg[code].yearMonths.push(String(obj.yearMonth).trim());
            agg[code].sourceRows++;
            if (monthKey && revenue != null) {
                agg[code].months[monthKey] = (agg[code].months[monthKey] || 0) + revenue;
            }
        }
        return {
            format: 'revenue',
            sourceRows: sourceRows,
            rows: Object.keys(agg).map(function (k) {
                var row = agg[k];
                row.channel = tsmSeJoinUnique(row.channel);
                row.zone = tsmSeJoinUnique(row.zone);
                row.launch = tsmSeJoinUnique(row.launch);
                row.payment = tsmSeJoinUnique(row.payment);
                row.yearMonths = tsmSeJoinUnique(row.yearMonths);
                return row;
            })
        };
    }

    function tsmSeJoinUnique(list) {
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

    function tsmSeMonthDisplayFromKey(key) {
        if (!key || key.length < 5) return key;
        return key.charAt(0).toUpperCase() + key.slice(1, 3) + '-' + key.slice(3);
    }

    function tsmSeFmtUploadMoney(v) {
        var n = Number(v);
        if (!isFinite(n)) return tsmSeEscHtml(v);
        return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    }

    function tsmSeUploadDetailFromRow(row, existing) {
        var internal = existing ? spItemToRow(existing) : {};
        var months = row.months || {};
        if (!row.months) {
            months = {};
            MONTH_MAP.forEach(function (m) {
                var key = m.display.toLowerCase();
                if (row[key] !== undefined) months[key] = row[key];
            });
        }
        return {
            code: row.code,
            customer: row.customer || internal.customer || '',
            am: row.am || internal.am || '',
            ad: row.ad || internal.ad || '',
            channel: row.channel || '',
            zone: row.zone || '',
            launch: row.launch || '',
            payment: row.payment || '',
            yearMonths: row.yearMonths || '',
            months: months,
            row: row
        };
    }

    function tsmSeCollectMonthKeys(rows) {
        var seen = {};
        var keys = [];
        (rows || []).forEach(function (row) {
            Object.keys((row && row.months) || {}).forEach(function (mk) {
                if (!seen[mk]) {
                    seen[mk] = true;
                    keys.push(mk);
                }
            });
        });
        keys.sort();
        return keys;
    }

    function tsmSeBuildRevenueUploadPlan(excelRows, existingMap) {
        var plan = { updates: [], unchanged: [], unknown: [], newCandidates: [], monthKeys: [] };
        excelRows.forEach(function (row) {
            var code = tsmSeCanonicalCode(row.code);
            var existing = existingMap[code];
            var detail = tsmSeUploadDetailFromRow(row, existing);
            if (!existing) {
                plan.unknown.push(Object.assign(detail, { action: 'pending' }));
                return;
            }
            var internal = spItemToRow(existing);
            var changes = [];
            Object.keys(row.months || {}).forEach(function (mk) {
                var newVal = row.months[mk];
                var oldVal = internal[mk] != null ? internal[mk] : 0;
                if (Number(oldVal) !== Number(newVal)) {
                    changes.push({ field: mk, label: tsmSeMonthDisplayFromKey(mk) + ' revenue', from: oldVal, to: newVal });
                }
            });
            if (row.customer && String(row.customer).trim() && String(existing.CustomerName || '').trim() !== String(row.customer).trim()) {
                changes.push({ field: 'customer', label: 'Customer Name', from: existing.CustomerName || '', to: row.customer });
            }
            if (row.am && String(row.am).trim() && String(existing.AccountManager || '').trim() !== String(row.am).trim()) {
                changes.push({ field: 'am', label: 'Account Manager', from: existing.AccountManager || '', to: row.am });
            }
            if (row.ad && String(row.ad).trim() && String(existing.AccountDirector || '').trim() !== String(row.ad).trim()) {
                changes.push({ field: 'ad', label: 'Account Director', from: existing.AccountDirector || '', to: row.ad });
            }
            if (!changes.length) plan.unchanged.push(detail);
            else plan.updates.push({ code: code, id: existing.ID, row: row, changes: changes, detail: detail });
        });
        plan.monthKeys = tsmSeCollectMonthKeys(excelRows);
        return plan;
    }

    function tsmSeValueChanged(oldVal, newVal) {
        return String(oldVal == null ? '' : oldVal).trim() !== String(newVal == null ? '' : newVal).trim();
    }

    function tsmSeNumberChanged(oldVal, newVal) {
        var a = oldVal === '' || oldVal == null ? 0 : Number(oldVal);
        var b = newVal === '' || newVal == null ? 0 : Number(newVal);
        return a !== b;
    }

    function tsmSeBuildWideUploadPlan(rows, existingMap) {
        var plan = { updates: [], unchanged: [], unknown: [], newCandidates: [], monthKeys: [] };
        rows.forEach(function (row) {
            var code = tsmSeCanonicalCode(row.code);
            if (!code) return;
            var existing = existingMap[code];
            var detail = tsmSeUploadDetailFromRow(row, existing);
            if (!existing) {
                plan.unknown.push(Object.assign(detail, { row: row, action: 'ignore' }));
                return;
            }
            var internal = spItemToRow(existing);
            var changes = [];
            [
                ['parent', 'Parent Code', internal.parent, row.parent],
                ['customer', 'Customer Name', internal.customer, row.customer],
                ['am', 'Account Manager', internal.am, row.am],
                ['ad', 'Account Director', internal.ad, row.ad],
                ['sm', 'Service Manager', internal.sm, row.sm],
                ['lm', 'Line Manager', internal.lm, row.lm],
                ['team', 'Team', internal.team, row.team || 'TSM_SE'],
                ['segment', 'Segment', internal.segment, row.segment]
            ].forEach(function (f) {
                if (row[f[0]] !== undefined && tsmSeValueChanged(f[2], f[3])) {
                    changes.push({ field: f[0], label: f[1], from: f[2] || '', to: f[3] || '' });
                }
            });
            MONTH_MAP.forEach(function (m) {
                var key = m.display.toLowerCase();
                if (row[key] === undefined) return;
                var oldVal = internal[key] != null ? internal[key] : 0;
                if (tsmSeNumberChanged(oldVal, row[key])) {
                    changes.push({ field: key, label: tsmSeMonthDisplayFromKey(key) + ' revenue', from: oldVal, to: row[key] });
                }
            });
            if (!changes.length) plan.unchanged.push(detail);
            else plan.updates.push({ code: code, id: existing.ID, row: row, changes: changes, detail: detail });
        });
        plan.monthKeys = tsmSeCollectMonthKeys(plan.updates.map(function (u) { return u.detail; }).concat(plan.unchanged).concat(plan.unknown));
        return plan;
    }

    // ── Convert internal row → SP list item ──────────────────
    function rowToSPItem(row) {
        var item = {
            __metadata    : { type: 'SP.Data.TSM_x005f_SE_x005f_AccountsListItem' },
            Title          : row.code,
            ParentCode     : row.parent     || '',
            CustomerName   : row.customer   || '',
            AccountManager : row.am         || '',
            AccountDirector: row.ad         || '',
            ServiceManager : row.sm         || '',
            LineManager    : row.lm         || '',
            Team           : row.team       || 'TSM_SE',
            Segment        : row.segment    || '',
        };
        // Write using OData__ names (EntityPropertyName) — only form SP accepts on POST/MERGE
        var monthKeys = row._monthsInExcel || {};
        MONTH_MAP.forEach(function(m) {
            var key = m.display.toLowerCase();
            if (Object.keys(monthKeys).length && !monthKeys[key]) return;
            if (row[key] !== undefined) item[m.odata] = row[key];
            else if (!Object.keys(monthKeys).length) item[m.odata] = 0;
        });
        return item;
    }

    // ── Convert SP list item → internal row ──────────────────
    function spItemToRow(item) {
        var row = { _source: 'tsm_se', _spId: item.ID };
        // Map known non-month fields
        var knownFields = ['Title','ParentCode','CustomerName','AccountManager',
            'AccountDirector','ServiceManager','LineManager','Team','Segment','Notes'];
        var knownMap = {
            Title:'code', ParentCode:'parent', CustomerName:'customer',
            AccountManager:'am', AccountDirector:'ad', ServiceManager:'sm',
            LineManager:'lm', Team:'team', Segment:'segment', Notes:'notes'
        };
        knownFields.forEach(function(f) {
            row[knownMap[f]] = item[f] !== undefined ? item[f] : '';
        });
        // Read month values — SP returns them as OData__x004a_an26 etc.
        Object.keys(item).forEach(function(spKey) {
            var rowKey = ODATA_TO_ROW[spKey] || INTERNAL_TO_ROW[spKey] || DISPLAY_TO_ROW[spKey];
            if (rowKey) row[rowKey] = item[spKey] || 0;
        });
        row.type          = 'Group';
        row.isApproved    = true;
        row.requestStatus = 'OnBoarded';
        row.requestType   = 'New Account';
        row.pocName       = '';
        row.pocEmail      = '';
        row.pocPhone      = '';
        row.hasSmHistory  = !!(row.notes && String(row.notes).trim());
        tsmSeApplyRevFlags(row);
        return row;
    }

    var _tsmSeNoteFieldNamesCache = null;

    async function tsmSeDiscoverNoteFieldNames() {
        if (_tsmSeNoteFieldNamesCache) return _tsmSeNoteFieldNamesCache.slice();
        var names = [];
        var list = TSM_LIST.replace(/'/g, "''");
        try {
            var fieldRes = await fetch(SP_URL + "/_api/web/lists/getbytitle('" + list + "')/fields?$select=InternalName,Title,TypeAsString&$top=300", {
                headers: { Accept: 'application/json;odata=verbose' },
                credentials: 'include'
            });
            if (fieldRes.ok) {
                var fieldData = await fieldRes.json();
                ((fieldData.d && fieldData.d.results) || []).forEach(function (f) {
                    var internal = String(f.InternalName || '');
                    var type = String(f.TypeAsString || '');
                    if (!internal || !/note|multiline/i.test(type)) return;
                    var blob = (internal + ' ' + String(f.Title || '')).toLowerCase();
                    if (internal === 'Notes' || /notes?|history/.test(blob)) names.push(internal);
                });
            }
        } catch (e) {}
        names = names.filter(function (n, i) { return n && names.indexOf(n) === i; });
        if (!names.length) names = ['Notes'];
        _tsmSeNoteFieldNamesCache = names;
        return names.slice();
    }

    function tsmSePickNoteText(item, fieldNames) {
        if (!item) return '';
        var texts = (fieldNames || []).map(function (n) {
            return item[n] != null ? String(item[n]).trim() : '';
        }).filter(Boolean);
        texts.sort(function (a, b) { return b.length - a.length; });
        return texts[0] || '';
    }

    async function tsmSeAttachNotes(rows) {
        if (!rows || !rows.length) return rows;
        var byId = {};
        rows.forEach(function (r) { if (r._spId) byId[r._spId] = r; });
        var noteFields = await tsmSeDiscoverNoteFieldNames();
        var select = 'ID,' + noteFields.join(',');
        var base = SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST.replace(/'/g, "''") + "')/items?$select=";
        var url = base + select + '&$top=5000';
        try {
            while (url) {
                var res = await fetch(url, {
                    headers: { Accept: 'application/json;odata=verbose' },
                    credentials: 'include'
                });
                if (!res.ok) {
                    if (noteFields.join(',') !== 'Notes') {
                        noteFields = ['Notes'];
                        select = 'ID,Notes';
                        url = base + select + '&$top=5000';
                        continue;
                    }
                    break;
                }
                var data = await res.json();
                ((data.d && data.d.results) || []).forEach(function (item) {
                    var row = byId[item.ID];
                    if (!row) return;
                    var notes = tsmSePickNoteText(item, noteFields);
                    if (notes) {
                        row.notes = notes;
                        row.hasSmHistory = true;
                    }
                });
                url = (data.d && data.d.__next) || null;
            }
        } catch (e) {
            console.warn('[TSM_SE] Notes follow-up load skipped:', e && e.message);
        }
        return rows;
    }

    function tsmSeApplyRevFlags(row) {
        try {
            if (typeof getLastThreeCompletedMonths === 'function') {
                var last3 = getLastThreeCompletedMonths();
                var c0 = row[last3[0].key] || 0;
                var c1 = row[last3[1].key] || 0;
                var c2 = row[last3[2].key] || 0;
                row.avg = (c0 + c1 + c2) / 3;
            } else { row.avg = 0; }
        } catch (e) { row.avg = 0; }
        row.isRevDrop = row.avg < 1000;
        row.isRevUpgrade = row.avg >= 10000;
    }

    async function tsmSeMergePendingTransfers() {
        var listName = window.SP_LIST || 'Service Manager Request';
        var url = SP_URL + "/_api/web/lists/getbytitle('" + listName.replace(/'/g, "''") + "')/items?" +
            "$select=ID,Title,Request_x0020_Status,Request_x0020_Type,Proposed_x0020_Team,Transfer_Request_Date,Account_Source,Dashboard_Active&" +
            "$filter=Request_x0020_Type eq 'Transfer' and (Request_x0020_Status eq 'Transfer_Pending' or Request_x0020_Status eq 'AM_Approved')&$top=5000";
        try {
            var res = await fetch(url, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
            if (!res.ok) return;
            var data = await res.json();
            var rows = (data.d.results || []).filter(function (r) {
                return String(r.Account_Source || '').trim().toUpperCase() === 'TSM_SE';
            });
            var byCode = {};
            rows.forEach(function (r) {
                byCode[String(r.Title || '').trim()] = r;
            });
            window.TSM_SE_DATA.forEach(function (acc) {
                var t = byCode[String(acc.code || '').trim()];
                if (t) {
                    acc.requestType = 'Transfer';
                    var st = String(t.Request_x0020_Status || '').trim();
                    if (/^transfer[_-]?pending$/i.test(st.replace(/\s+/g, '_')) || st.toUpperCase() === 'TRANSFER_PENDING') {
                        st = 'Transfer_Pending';
                    }
                    acc.requestStatus = st || 'Transfer_Pending';
                    acc.proposedTeam = t.Proposed_x0020_Team || '';
                    acc.transferDaysPassed = t.Transfer_Request_Date
                        ? Math.floor((new Date() - new Date(t.Transfer_Request_Date)) / 86400000)
                        : null;
                } else if (acc.requestType === 'Transfer') {
                    acc.requestType = 'New Account';
                    acc.requestStatus = 'OnBoarded';
                    acc.proposedTeam = '';
                    acc.transferDaysPassed = null;
                }
                tsmSeApplyRevFlags(acc);
            });
        } catch (e) {
            console.warn('[TSM_SE] Pending transfer merge failed:', e.message);
        }
    }

    // ── Get SP form digest ────────────────────────────────────
    async function getDigest() {
        var res = await fetch(SP_URL + '/_api/contextinfo', {
            method: 'POST',
            headers: { 'Accept': 'application/json;odata=verbose' },
            credentials: 'include'
        });
        if (!res.ok) throw new Error('Failed to get digest');
        return (await res.json()).d.GetContextWebInformation.FormDigestValue;
    }

    // ── Load ALL records with progress spinner ───────────────
    var SLIM_SELECT = [
        'ID','Title','ParentCode','CustomerName',
        'AccountManager','AccountDirector','ServiceManager','LineManager','Team','Segment','Notes',
        'OData__x004a_an26','OData__x0046_eb26','OData__x004d_ar26',
        'OData__x0041_pr26','OData__x004d_ay26','OData__x004a_un26',
        'OData__x004a_ul26','OData__x0041_ug26','OData__x0053_ep26',
        'OData__x004f_ct26','OData__x004e_ov26','OData__x0044_ec26',
        'OData__x004a_an27','OData__x0046_eb27','OData__x004d_ar27','OData__x0041_pr27',
        'OData__x004d_ay27','OData__x004a_un27','OData__x004a_ul27','OData__x0041_ug27',
        'OData__x0053_ep27','OData__x004f_ct27','OData__x004e_ov27','OData__x0044_ec27'
    ].join(',');

    async function loadFromSPList(onProgress, selectOverride) {
        var allItems = [];
        var select = selectOverride || SLIM_SELECT;
        var url = SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST + "')/items?" +
            "$select=" + select + "&$top=5000&$orderby=ID";

        while (url) {
            var res = await fetch(url, {
                headers: { 'Accept': 'application/json;odata=verbose' },
                credentials: 'include'
            });
            if (!res.ok) {
                var errText = '';
                try {
                    var errData = await res.json();
                    errText = errData.error && errData.error.message ? errData.error.message.value : res.statusText;
                } catch(e) { errText = res.statusText; }
                throw new Error('Failed to load TSM_SE_Accounts: ' + errText);
            }
            var data = await res.json();
            var results = data.d.results || [];
            allItems = allItems.concat(results);

            if (onProgress) onProgress(allItems.length);
            updateSpinner(
                'Loading accounts...',
                Math.min(10 + Math.round(allItems.length / 250), 90),
                allItems.length.toLocaleString() + ' accounts loaded...'
            );

            url = data.d.__next || null;
        }

        return allItems.map(spItemToRow);
    }

    // ── Spinner ───────────────────────────────────────────────
    function showSpinner(msg) {
        var el = document.getElementById('tsmSeSpinner');
        if (!el) {
            el = document.createElement('div');
            el.id = 'tsmSeSpinner';
            el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.5);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;';
            el.innerHTML = '<div style="background:var(--bg-card);border:1px solid var(--border);border-radius:16px;padding:2rem 2.5rem;box-shadow:var(--ch);display:flex;flex-direction:column;align-items:center;gap:14px;min-width:320px;max-width:420px;width:90%;">'
                + '<div style="width:40px;height:40px;border:3px solid var(--border);border-top-color:var(--acc);border-radius:50%;animation:spin 0.8s linear infinite;"></div>'
                + '<div style="font-size:.95rem;font-weight:700;color:var(--t1);text-align:center;" id="tsmSeSpinnerMsg">Loading...</div>'
                + '<div style="width:100%;">'
                +   '<div style="display:flex;justify-content:space-between;margin-bottom:5px;">'
                +     '<span style="font-size:.72rem;color:var(--t3);" id="tsmSeSpinnerLabel">Please wait...</span>'
                +     '<span style="font-size:.72rem;font-weight:700;color:var(--acc);" id="tsmSeSpinnerPct"></span>'
                +   '</div>'
                +   '<div style="width:100%;background:var(--bg-secondary);border-radius:20px;height:8px;overflow:hidden;">'
                +     '<div id="tsmSeSpinnerBar" style="height:100%;background:var(--grad);border-radius:20px;width:0%;transition:width .3s;"></div>'
                +   '</div>'
                + '</div>'
                + '<div style="font-size:.78rem;color:var(--t2);font-weight:600;text-align:center;" id="tsmSeSpinnerCount"></div>'
                + '</div>';
            document.body.appendChild(el);
        }
        document.getElementById('tsmSeSpinnerMsg').textContent   = msg || 'Loading TSM SE data...';
        document.getElementById('tsmSeSpinnerLabel').textContent = 'Please wait...';
        document.getElementById('tsmSeSpinnerPct').textContent   = '';
        document.getElementById('tsmSeSpinnerBar').style.width   = '0%';
        document.getElementById('tsmSeSpinnerCount').textContent = '';
        el.style.display = 'flex';
    }

    function updateSpinner(label, pct, count) {
        var lbl = document.getElementById('tsmSeSpinnerLabel');
        var bar = document.getElementById('tsmSeSpinnerBar');
        var pctEl = document.getElementById('tsmSeSpinnerPct');
        var cnt = document.getElementById('tsmSeSpinnerCount');
        if (lbl && label !== undefined) lbl.textContent = label;
        if (bar && pct !== undefined) bar.style.width = pct + '%';
        if (pctEl && pct !== undefined) pctEl.textContent = Math.round(pct) + '%';
        if (cnt && count !== undefined) cnt.textContent = count;
    }

    function hideSpinner() {
        var el = document.getElementById('tsmSeSpinner');
        if (el) el.style.display = 'none';
    }

    // ── Load TSM_SE data (from SP list only) ─────────────────
    async function loadTSMSEData(spinnerMsg, skipSpinner) {
        if (window.TSM_SE_LOADED) return true;
        if (window.TSM_SE_LOADING) {
            await new Promise(function(resolve) {
                var check = setInterval(function() {
                    if (!window.TSM_SE_LOADING) { clearInterval(check); resolve(); }
                }, 200);
            });
            return window.TSM_SE_LOADED;
        }

        window.TSM_SE_LOADING = true;
        if (!skipSpinner) showSpinner(spinnerMsg || 'Loading TSM SE accounts...');

        try {
            updateSpinner('Loading from SharePoint list...', 10, '');

            var rows;
            try {
                rows = await loadFromSPList(function(loaded) {
                    var pct = Math.min(10 + Math.round(loaded / 220), 90);
                    updateSpinner('Loading accounts...', pct, loaded.toLocaleString() + ' accounts loaded...');
                });
            } catch (loadErr) {
                if (/Notes/i.test(String(loadErr && loadErr.message))) {
                    console.warn('[TSM_SE] Load with Notes failed, retrying without Notes:', loadErr.message);
                    var noNotes = SLIM_SELECT.replace(',Notes', '').replace('Notes,', '');
                    rows = await loadFromSPList(function(loaded) {
                        var pct = Math.min(10 + Math.round(loaded / 220), 90);
                        updateSpinner('Loading accounts...', pct, loaded.toLocaleString() + ' accounts loaded...');
                    }, noNotes);
                } else {
                    throw loadErr;
                }
            }

            updateSpinner('Done!', 100, rows.length.toLocaleString() + ' accounts loaded');

            window.TSM_SE_DATA    = rows;
            await tsmSeAttachNotes(window.TSM_SE_DATA);
            await tsmSeMergePendingTransfers();
            window.TSM_SE_LOADED  = true;
            window.TSM_SE_LOADING = false;
            console.log('[TSM_SE] Loaded', rows.length, 'rows from SP list');
            return true;
        } catch(err) {
            window.TSM_SE_LOADING = false;
            console.error('[TSM_SE] Load failed:', err.message);
            return false;
        } finally {
            hideSpinner();
        }
    }

    window.tsmSeHideSpinner = hideSpinner;

    window.tsmSeRefreshAfterTransfer = async function () {
        window.TSM_SE_LOADED = false;
        var ok = await loadTSMSEData('Refreshing TSM SE...', true);
        if (document.getElementById('filterTeam') && document.getElementById('filterTeam').value === 'TSM_SE') {
            if (typeof tsmSeRenderTSMSEView === 'function') tsmSeRenderTSMSEView();
        }
        hideSpinner();
        return ok;
    };

    // ============================================================
    // UPLOAD MODAL
    // ============================================================
    window.tsmSeShowUploadModal = function() {
        var existing = document.getElementById('tsmSeUploadModal');
        if (existing) existing.remove();

        var modal = document.createElement('div');
        modal.id = 'tsmSeUploadModal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);backdrop-filter:blur(4px);display:flex;align-items:flex-start;justify-content:center;padding:24px;overflow:auto;';
        modal.innerHTML = `
        <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:16px;
            padding:1.75rem;width:100%;max-width:1180px;min-height:calc(100vh - 48px);box-shadow:var(--ch);position:relative;">
            <div style="position:absolute;top:0;left:0;right:0;height:3px;background:var(--grad);border-radius:16px 16px 0 0;"></div>

            <div style="display:flex;align-items:center;gap:.75rem;margin-bottom:1.25rem;">
                <div style="width:40px;height:40px;border-radius:10px;background:var(--grad);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <i data-lucide="upload-cloud" style="width:20px;height:20px;color:#fff;"></i>
                </div>
                <div>
                    <div style="font-size:1rem;font-weight:800;color:var(--t1);">Upload TSM SE Accounts</div>
                    <div style="font-size:.75rem;color:var(--t3);">Upload Excel to SharePoint List — TSM_SE_Accounts</div>
                </div>
                <button type="button" onclick="document.getElementById('tsmSeUploadModal').remove()"
                    style="margin-left:auto;width:28px;height:28px;border-radius:50%;background:var(--bg-input);
                    border:1px solid var(--border);cursor:pointer;display:flex;align-items:center;justify-content:center;color:var(--t1);">
                    <i data-lucide="x" style="width:14px;height:14px;"></i>
                </button>
            </div>

            <!-- Drop zone -->
            <div id="tsmSeDropZone"
                ondragover="event.preventDefault();this.style.borderColor='var(--border-s)'"
                ondragleave="this.style.borderColor='var(--border)'"
                ondrop="tsmSeHandleDrop(event)"
                onclick="document.getElementById('tsmSeFileInput').click()"
                style="border:2px dashed var(--border);border-radius:12px;padding:1.25rem;
                text-align:center;cursor:pointer;transition:border-color .2s;margin-bottom:1rem;">
                <i data-lucide="file-spreadsheet" style="width:32px;height:32px;color:var(--acc);display:block;margin:0 auto .5rem;"></i>
                <div style="font-size:.85rem;font-weight:700;color:var(--t1);margin-bottom:.2rem;">Drop Excel file here or click to browse</div>
                <div style="font-size:.72rem;color:var(--t3);">.xlsx files only</div>
            </div>
            <div style="font-size:.72rem;color:var(--t2);line-height:1.45;margin-bottom:1rem;padding:.65rem .75rem;background:rgba(168,85,247,.08);border-radius:8px;border-left:3px solid var(--acc);">
                <strong>Account Manager / Director columns:</strong> use <strong>corporate email</strong> (e.g. name@du.ae) or exact SharePoint display name.
                Keep these as <strong>text</strong> in TSM_SE_Accounts — do not use Person type on this list. Transfer will map email → Person on Service Manager Request.
            </div>
            <input type="file" id="tsmSeFileInput" accept=".xlsx" style="display:none;" onchange="tsmSeHandleFileSelect(this)">

            <div style="font-size:.72rem;color:var(--t2);line-height:1.45;margin-bottom:1rem;padding:.65rem .75rem;background:rgba(16,185,129,.08);border-radius:8px;border-left:3px solid #10b981;">
                <strong>Update only:</strong> revenue file (Year Month + Customer Lvl 1) shows a preview before finalize. Legacy wide Excel updates changed rows only — nothing is deleted from the list.
            </div>

            <!-- Progress -->
            <div id="tsmSeUploadProgressSection" style="display:none;margin-bottom:1rem;">
                <div style="display:flex;justify-content:space-between;margin-bottom:5px;">
                    <span style="font-size:.75rem;font-weight:600;color:var(--t2);" id="tsmSeUploadLabel">Processing...</span>
                    <span style="font-size:.75rem;font-weight:700;color:var(--acc);" id="tsmSeUploadPct">0%</span>
                </div>
                <div style="background:var(--bg-secondary);border-radius:20px;height:8px;overflow:hidden;margin-bottom:.5rem;">
                    <div id="tsmSeUploadBar" style="height:100%;background:var(--grad);border-radius:20px;width:0%;transition:width .2s;"></div>
                </div>
                <div style="font-size:.78rem;color:var(--t2);font-weight:600;text-align:center;" id="tsmSeUploadCount"></div>
            </div>

            <div id="tsmSeUploadMsg" style="min-height:18px;font-size:.8rem;font-weight:600;text-align:center;margin-bottom:.75rem;"></div>

            <div style="display:flex;gap:.65rem;">
                <button type="button" id="tsmSeUploadSubmit" onclick="tsmSeStartUpload()" class="export-btn" style="flex:1;" disabled>
                    <i data-lucide="upload" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>Upload
                </button>
                <button type="button" onclick="document.getElementById('tsmSeUploadModal').remove()" class="reset-btn">Cancel</button>
            </div>
        </div>`;
        document.body.appendChild(modal);
        if (typeof lucide !== 'undefined') lucide.createIcons();
    };

    window._tsmSeSelectedFile = null;
    window.tsmSeHandleDrop = function(e) { e.preventDefault(); var f=e.dataTransfer.files[0]; if(f) tsmSeSetFile(f); };
    window.tsmSeHandleFileSelect = function(input) { var f=input.files[0]; if(f) tsmSeSetFile(f); };

    function tsmSeSetFile(file) {
        if (!file.name.endsWith('.xlsx')) { tsmSeSetMsg('Only .xlsx files supported.','#ef4444'); return; }
        window._tsmSeSelectedFile = file;
        var dz  = document.getElementById('tsmSeDropZone');
        var btn = document.getElementById('tsmSeUploadSubmit');
        if (dz) dz.innerHTML = '<i data-lucide="file-check" style="width:28px;height:28px;color:#10b981;display:block;margin:0 auto .4rem;"></i>'
            + '<div style="font-size:.85rem;font-weight:700;color:var(--t1);">'+file.name+'</div>'
            + '<div style="font-size:.72rem;color:var(--t3);">'+(file.size/1048576).toFixed(1)+' MB · Ready</div>';
        if (btn) btn.disabled = false;
        window._tsmSeUploadPlan = null;
        window._tsmSeUploadConfirm = null;
        var prev = document.getElementById('tsmSeUploadPreview');
        if (prev) prev.remove();
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function tsmSeSetMsg(msg, color) {
        var el = document.getElementById('tsmSeUploadMsg');
        if (el) { el.textContent = msg; el.style.color = color || 'var(--t2)'; }
    }

    function tsmSeUpdateProgress(label, pct, count) {
        var sec = document.getElementById('tsmSeUploadProgressSection');
        if (sec) sec.style.display = 'block';
        var lbl = document.getElementById('tsmSeUploadLabel');
        var bar = document.getElementById('tsmSeUploadBar');
        var pctEl = document.getElementById('tsmSeUploadPct');
        var cnt = document.getElementById('tsmSeUploadCount');
        if (lbl) lbl.textContent = label;
        if (bar) bar.style.width = pct + '%';
        if (pctEl) pctEl.textContent = Math.round(pct) + '%';
        if (cnt && count !== undefined) cnt.textContent = count;
    }

    function tsmSeUserCanFinalizeUpload() {
        var email = ((window.USER_CONTEXT && window.USER_CONTEXT.userEmail) || '').toLowerCase();
        return ADMIN_EMAILS.indexOf(email) >= 0 || (window.USER_CONTEXT && window.USER_CONTEXT.isAdmin);
    }

    window.tsmSeUploadPreviewTab = function(tab) {
        ['summary','changes','unchanged','missing'].forEach(function (key) {
            var el = document.getElementById('tsmSeUploadTab_' + key);
            if (el) el.style.display = key === tab ? 'block' : 'none';
            var btn = document.getElementById('tsmSeUploadTabBtn_' + key);
            if (btn) btn.className = key === tab ? 'export-btn' : 'reset-btn';
        });
    };

    function tsmSeMonthCells(months, keys) {
        return (keys || []).map(function (mk) {
            var val = months && months[mk] != null ? months[mk] : 0;
            return '<td style="text-align:right;white-space:nowrap;">' + tsmSeFmtUploadMoney(val) + '</td>';
        }).join('');
    }

    function tsmSeDetailTable(rows, monthKeys, opts) {
        opts = opts || {};
        var html = '<div style="overflow:auto;max-height:46vh;border:1px solid var(--border);border-radius:10px;">' +
            '<table style="width:100%;border-collapse:collapse;font-size:.74rem;">' +
            '<thead><tr style="background:var(--bg-secondary);position:sticky;top:0;">' +
            (opts.actions ? '<th style="text-align:left;padding:8px;white-space:nowrap;">Action</th>' : '') +
            '<th style="text-align:left;padding:8px;white-space:nowrap;">Account Code</th>' +
            '<th style="text-align:left;padding:8px;">Customer Name</th>' +
            '<th style="text-align:left;padding:8px;">Account Manager</th>' +
            '<th style="text-align:left;padding:8px;">Account Director</th>' +
            '<th style="text-align:left;padding:8px;">Channel</th>' +
            '<th style="text-align:left;padding:8px;">Zone</th>' +
            '<th style="text-align:left;padding:8px;">Launch Category</th>' +
            '<th style="text-align:left;padding:8px;">Payment Type</th>' +
            '<th style="text-align:left;padding:8px;">Year Month</th>' +
            (monthKeys || []).map(function (mk) {
                return '<th style="text-align:right;padding:8px;">' + tsmSeEscHtml(tsmSeMonthDisplayFromKey(mk)) + '</th>';
            }).join('') +
            (opts.changes ? '<th style="text-align:left;padding:8px;">Changes</th>' : '') +
            '</tr></thead><tbody>';
        rows.forEach(function (row, idx) {
            html += '<tr style="border-top:1px solid var(--border);">' +
                (opts.actions ? '<td style="padding:8px;white-space:nowrap;min-width:132px;"><label style="margin-right:10px;"><input type="radio" name="tsmUnk_' + idx + '" value="ignore" checked> Ignore</label><label><input type="radio" name="tsmUnk_' + idx + '" value="add"> Add new</label></td>' : '') +
                '<td style="padding:8px;font-weight:700;color:var(--acc);white-space:nowrap;min-width:88px;">' + tsmSeEscHtml(row.code) + '</td>' +
                '<td style="padding:8px;">' + tsmSeEscHtml(row.customer || '—') + '</td>' +
                '<td style="padding:8px;">' + tsmSeEscHtml(row.am || '—') + '</td>' +
                '<td style="padding:8px;">' + tsmSeEscHtml(row.ad || '—') + '</td>' +
                '<td style="padding:8px;">' + tsmSeEscHtml(row.channel || '—') + '</td>' +
                '<td style="padding:8px;">' + tsmSeEscHtml(row.zone || '—') + '</td>' +
                '<td style="padding:8px;">' + tsmSeEscHtml(row.launch || '—') + '</td>' +
                '<td style="padding:8px;">' + tsmSeEscHtml(row.payment || '—') + '</td>' +
                '<td style="padding:8px;white-space:nowrap;">' + tsmSeEscHtml(row.yearMonths || '—') + '</td>' +
                tsmSeMonthCells(row.months, monthKeys) +
                (opts.changes ? '<td style="padding:8px;">' + (row.changeHtml || '') + '</td>' : '') +
                '</tr>';
        });
        html += '</tbody></table></div>';
        return html;
    }

    function tsmSeShowUploadPreview(plan, onConfirm) {
        var box = document.getElementById('tsmSeUploadPreview');
        if (!box) {
            box = document.createElement('div');
            box.id = 'tsmSeUploadPreview';
            box.style.cssText = 'margin-bottom:1rem;max-height:62vh;overflow:auto;font-size:.78rem;border:1px solid var(--border);border-radius:10px;padding:.9rem;background:var(--bg-secondary);';
            var msg = document.getElementById('tsmSeUploadMsg');
            if (msg && msg.parentNode) msg.parentNode.insertBefore(box, msg);
        }
        var monthKeys = plan.monthKeys || [];
        var html = '<div style="font-weight:800;color:var(--t1);margin-bottom:.5rem;">Upload review</div>';
        html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:.65rem;">' +
            '<button type="button" id="tsmSeUploadTabBtn_summary" class="export-btn" onclick="tsmSeUploadPreviewTab(\'summary\')" style="padding:6px 10px;font-size:11px;">Summary</button>' +
            '<button type="button" id="tsmSeUploadTabBtn_changes" class="reset-btn" onclick="tsmSeUploadPreviewTab(\'changes\')" style="padding:6px 10px;font-size:11px;">Changes (' + plan.updates.length + ')</button>' +
            '<button type="button" id="tsmSeUploadTabBtn_unchanged" class="reset-btn" onclick="tsmSeUploadPreviewTab(\'unchanged\')" style="padding:6px 10px;font-size:11px;">Unchanged (' + plan.unchanged.length + ')</button>' +
            '<button type="button" id="tsmSeUploadTabBtn_missing" class="reset-btn" onclick="tsmSeUploadPreviewTab(\'missing\')" style="padding:6px 10px;font-size:11px;">Newly added (' + plan.unknown.length + ')</button>' +
            '</div>';
        html += '<div id="tsmSeUploadTab_summary">' +
            '<div><strong>' + plan.updates.length.toLocaleString() + '</strong> existing accounts will change</div>' +
            '<div><strong>' + plan.unchanged.length.toLocaleString() + '</strong> existing accounts unchanged</div>' +
            '<div><strong>' + plan.unknown.length.toLocaleString() + '</strong> accounts are not in TSM_SE and are ignored by default</div>' +
            '<div style="margin-top:.5rem;color:var(--t3);">Finalize updates existing TSM_SE rows. New accounts are added only if selected as Add new.</div>' +
            '</div>';
        html += '<div id="tsmSeUploadTab_changes" style="display:none;">';
        if (plan.updates.length) {
            html += tsmSeDetailTable(plan.updates.map(function (u) {
                var detail = Object.assign({}, u.detail || { code: u.code, months: {} });
                detail.changeHtml = (u.changes || []).map(function (ch) {
                    var from = typeof ch.from === 'number' ? tsmSeFmtUploadMoney(ch.from) : tsmSeEscHtml(ch.from);
                    var to = typeof ch.to === 'number' ? tsmSeFmtUploadMoney(ch.to) : tsmSeEscHtml(ch.to);
                    return tsmSeEscHtml(ch.label) + ': <span style="color:#ef4444;">' + from + '</span> → <span style="color:#10b981;">' + to + '</span>';
                }).join('<br>');
                return detail;
            }), monthKeys, { changes: true });
        } else html += '<div style="color:var(--t3);">No changes found for existing TSM_SE accounts.</div>';
        html += '</div>';
        html += '<div id="tsmSeUploadTab_unchanged" style="display:none;">';
        if (plan.unchanged.length) html += tsmSeDetailTable(plan.unchanged, monthKeys);
        else html += '<div style="color:var(--t3);">No unchanged accounts.</div>';
        html += '</div>';
        html += '<div id="tsmSeUploadTab_missing" style="display:none;">';
        if (plan.unknown.length) {
            html += '<div style="font-weight:700;color:#f97316;margin-bottom:.45rem;">Not in TSM_SE list — default Ignore</div>';
            html += tsmSeDetailTable(plan.unknown, monthKeys, { actions: true });
        } else html += '<div style="color:var(--t3);">No new accounts in the uploaded file.</div>';
        html += '</div>';
        box.innerHTML = html;
        window._tsmSeUploadPlan = plan;
        window._tsmSeUploadConfirm = onConfirm;
        var btn = document.getElementById('tsmSeUploadSubmit');
        if (btn) {
            btn.disabled = !tsmSeUserCanFinalizeUpload();
            btn.innerHTML = '<i data-lucide="check" style="width:14px;height:14px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>Finalize upload';
            if (!tsmSeUserCanFinalizeUpload()) {
                tsmSeSetMsg('Only Tehleel / Ubaid (or Admin) can finalize. Preview is ready for review.', '#f97316');
            }
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    async function tsmSeApplyRevenuePlan(plan, digest) {
        var done = 0;
        var total = plan.updates.length + plan.newCandidates.length;
        for (var i = 0; i < plan.updates.length; i++) {
            var entry = plan.updates[i];
            var patch = {
                __metadata: { type: 'SP.Data.TSM_x005f_SE_x005f_AccountsListItem' }
            };
            entry.changes.forEach(function (ch) {
                if (ch.field === 'parent') patch.ParentCode = ch.to;
                else if (ch.field === 'customer') patch.CustomerName = ch.to;
                else if (ch.field === 'am') patch.AccountManager = ch.to;
                else if (ch.field === 'ad') patch.AccountDirector = ch.to;
                else if (ch.field === 'sm') patch.ServiceManager = ch.to;
                else if (ch.field === 'lm') patch.LineManager = ch.to;
                else if (ch.field === 'team') patch.Team = ch.to || 'TSM_SE';
                else if (ch.field === 'segment') patch.Segment = ch.to;
                else {
                    var m = MONTH_MAP.find(function (mm) { return mm.display.toLowerCase() === ch.field; });
                    if (m) patch[m.odata] = ch.to;
                }
            });
            var updRes = await fetch(SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST + "')/items(" + entry.id + ")", {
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
            if (!updRes.ok) {
                throw new Error('Update failed for ' + entry.code + ': ' + (await updRes.text()).slice(0, 220));
            }
            done++;
            tsmSeUpdateProgress('Applying updates…', 30 + Math.round(done / Math.max(total, 1) * 65), done + ' / ' + total);
        }
        for (var j = 0; j < plan.newCandidates.length; j++) {
            var nc = plan.newCandidates[j];
            var newRow = nc.row ? Object.assign({}, nc.row) : {
                code: nc.code,
                customer: nc.customer || '',
                am: nc.am || '',
                ad: nc.ad || '',
                parent: nc.code,
                team: 'TSM_SE',
                segment: '',
                lm: '',
                sm: '',
                _monthsInExcel: {}
            };
            if (!newRow._monthsInExcel) newRow._monthsInExcel = {};
            Object.keys(nc.months || {}).forEach(function (mk) {
                newRow[mk] = nc.months[mk];
                newRow._monthsInExcel[mk] = true;
            });
            var body = rowToSPItem(newRow);
            var addRes = await fetch(SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST + "')/items", {
                method: 'POST',
                headers: {
                    Accept: 'application/json;odata=verbose',
                    'Content-Type': 'application/json;odata=verbose',
                    'X-RequestDigest': digest
                },
                credentials: 'include',
                body: JSON.stringify(body)
            });
            if (!addRes.ok) {
                throw new Error('Create failed for ' + (body.Title || '?') + ': ' + (await addRes.text()).slice(0, 220));
            }
            done++;
        }
        tsmSeUpdateProgress('Done', 100, done + ' rows applied');
    }

    window.tsmSeStartUpload = async function() {
        var file = window._tsmSeSelectedFile;
        if (!file) return;

        if (window._tsmSeUploadPlan && tsmSeUserCanFinalizeUpload()) {
            var btn0 = document.getElementById('tsmSeUploadSubmit');
            if (btn0) btn0.disabled = true;
            try {
                var plan = window._tsmSeUploadPlan;
                plan.newCandidates = [];
                (plan.unknown || []).forEach(function (u, idx) {
                    var pick = document.querySelector('input[name="tsmUnk_' + idx + '"]:checked');
                    if (pick && pick.value === 'add') plan.newCandidates.push(u);
                });
                var digest0 = await getDigest();
                tsmSeUpdateProgress('Applying…', 15, '');
                await tsmSeApplyRevenuePlan(plan, digest0);
                window.TSM_SE_DATA = [];
                window.TSM_SE_LOADED = false;
                await loadTSMSEData('Reloading…', true);
                tsmSeSetMsg('✅ TSM_SE upload complete.', '#10b981');
                setTimeout(function () { var m = document.getElementById('tsmSeUploadModal'); if (m) m.remove(); }, 2000);
            } catch (e) {
                tsmSeSetMsg('Error: ' + e.message, '#ef4444');
                if (btn0) btn0.disabled = false;
            }
            return;
        }

        var btn = document.getElementById('tsmSeUploadSubmit');
        if (btn) btn.disabled = true;

        try {
            tsmSeUpdateProgress('Parsing Excel file...', 5, '');
            tsmSeSetMsg('');
            var buf = await file.arrayBuffer();
            var parsed = parseRevenueExcelRows(buf);
            var digest = await getDigest();

            if (parsed.format === 'revenue') {
                if (!parsed.rows.length) throw new Error('No valid revenue rows. Need Customer Lvl 1 / Code and Year Month columns.');
                var existingMap = {};
                var fetchUrl = SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST + "')/items?$top=5000";
                while (fetchUrl) {
                    var res = await fetch(fetchUrl, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
                    if (!res.ok) throw new Error('Failed to load TSM_SE list');
                    var data = await res.json();
                    data.d.results.forEach(function (item) { existingMap[tsmSeCanonicalCode(item.Title)] = item; });
                    tsmSeUpdateProgress('Fetching existing TSM_SE accounts...', 8,
                        Object.keys(existingMap).length.toLocaleString() + ' accounts fetched');
                    fetchUrl = data.d.__next || null;
                }
                var plan = tsmSeBuildRevenueUploadPlan(parsed.rows, existingMap);
                tsmSeUpdateProgress('Preview ready', 12, (parsed.sourceRows || parsed.rows.length) + ' rows · ' + parsed.rows.length + ' accounts');
                tsmSeShowUploadPreview(plan);
                if (btn) btn.disabled = !tsmSeUserCanFinalizeUpload();
                return;
            }

            var rows = parseExcelToRows(buf);
            if (!rows.length) throw new Error('No valid rows found. Excel must have a Title (account code) column.');
            tsmSeUpdateProgress('Excel parsed', 10, rows.length.toLocaleString() + ' rows found in Excel');
            var existingMapWide = {};
            var fetchUrlWide = SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST + "')/items?$top=5000";
            while (fetchUrlWide) {
                var resWide = await fetch(fetchUrlWide, { headers: { Accept: 'application/json;odata=verbose' }, credentials: 'include' });
                if (!resWide.ok) throw new Error('Failed to load TSM_SE list');
                var dataWide = await resWide.json();
                dataWide.d.results.forEach(function (item) { existingMapWide[tsmSeCanonicalCode(item.Title)] = item; });
                tsmSeUpdateProgress('Fetching existing TSM_SE accounts...', 12,
                    Object.keys(existingMapWide).length.toLocaleString() + ' accounts fetched');
                fetchUrlWide = dataWide.d.__next || null;
            }
            var widePlan = tsmSeBuildWideUploadPlan(rows, existingMapWide);
            tsmSeUpdateProgress('Preview ready', 15, rows.length.toLocaleString() + ' rows checked');
            tsmSeShowUploadPreview(widePlan);
            if (btn) btn.disabled = !tsmSeUserCanFinalizeUpload();
            return;
        } catch (err) {
            tsmSeSetMsg('Error: ' + err.message, '#ef4444');
            console.error('[TSM_SE Upload]', err);
            if (btn) btn.disabled = false;
        }
    };

    // ── Smart Upload (update / insert changed rows only) ─────
    async function tsmSeSmartUpload(rows, digest) {
        tsmSeUpdateProgress('Fetching existing list data...', 12, '');

        var existingMap = {};
        // ── FIX: only select columns that exist in the list ──
        // No $select on month columns — let SP return all fields
        var fetchUrl = SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST + "')/items?" +
            "$top=5000";

        while (fetchUrl) {
            var res = await fetch(fetchUrl, { headers: { 'Accept': 'application/json;odata=verbose' }, credentials: 'include' });
            if (!res.ok) throw new Error('Failed to fetch existing items');
            var data = await res.json();
            data.d.results.forEach(function(item) { existingMap[tsmSeCanonicalCode(item.Title)] = item; });
            fetchUrl = data.d.__next || null;
        }

        tsmSeUpdateProgress('Comparing rows...', 20, Object.keys(existingMap).length.toLocaleString() + ' existing items loaded');

        var toInsert = [], toUpdate = [], skipped = 0;

        rows.forEach(function(row) {
            var existing = existingMap[tsmSeCanonicalCode(row.code)];
            if (!existing) {
                toInsert.push(row);
            } else {
                var changed = false;
                if ((existing.CustomerName||'') !== (row.customer||'')) changed = true;
                if ((existing.ParentCode||'') !== (row.parent||'')) changed = true;
                if ((existing.AccountManager||'') !== (row.am||'')) changed = true;
                if ((existing.AccountDirector||'') !== (row.ad||'')) changed = true;
                if ((existing.ServiceManager||'') !== (row.sm||'')) changed = true;
                if ((existing.LineManager||'') !== (row.lm||'')) changed = true;
                if ((existing.Segment||'') !== (row.segment||'')) changed = true;
                if (!changed) {
                    MONTH_MAP.forEach(function(m) {
                        // SP returns OData__ key in GET responses
                        var existingVal = existing[m.odata] || existing[m.internal] || 0;
                        var rowVal      = row[m.display.toLowerCase()] || 0;
                        if (!changed && existingVal !== rowVal) changed = true;
                    });
                }
                if (changed) { toUpdate.push({ row: row, id: existing.ID }); }
                else { skipped++; }
            }
        });

        tsmSeUpdateProgress('Comparison done', 25,
            toInsert.length + ' to insert · ' + toUpdate.length + ' to update · ' + skipped + ' unchanged (skipped)');
        await new Promise(function(r){ setTimeout(r, 500); });

        var total = toInsert.length + toUpdate.length;
        var done  = 0;

        for (var i = 0; i < toUpdate.length; i += 50) {
            var batch = toUpdate.slice(i, i + 50);
            await Promise.all(batch.map(function(entry) {
                var item = rowToSPItem(entry.row);
                delete item.__metadata;
                item.__metadata = { type: 'SP.Data.TSM_x005f_SE_x005f_AccountsListItem' };
                return fetch(SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST + "')/items(" + entry.id + ")", {
                    method: 'POST',
                    headers: {
                        'Accept': 'application/json;odata=verbose',
                        'Content-Type': 'application/json;odata=verbose',
                        'X-RequestDigest': digest, 'IF-MATCH': '*', 'X-HTTP-Method': 'MERGE'
                    },
                    credentials: 'include',
                    body: JSON.stringify(item)
                });
            }));
            done += batch.length;
            var pct = 25 + Math.round(done / Math.max(total, 1) * 35);
            tsmSeUpdateProgress('Updating changed items...', pct, done + ' of ' + toUpdate.length + ' updated');
            if (done % 200 === 0) digest = await getDigest();
        }

        if (toInsert.length > 0) {
            await tsmSeInsertRows(toInsert, digest, done, total, 60, 'Inserting new');
        } else {
            tsmSeUpdateProgress('Done!', 100, 'No new items to insert');
        }
    }

    // ── Insert rows in batches ────────────────────────────────
    async function tsmSeInsertRows(rows, digest, doneStart, total, startPct, label) {
        var done = doneStart || 0;
        for (var i = 0; i < rows.length; i += 50) {
            var batch = rows.slice(i, i + 50);
            await Promise.all(batch.map(async function(row) {
                var body = rowToSPItem(row);
                var res = await fetch(SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST + "')/items", {
                    method: 'POST',
                    headers: {
                        'Accept': 'application/json;odata=verbose',
                        'Content-Type': 'application/json;odata=verbose',
                        'X-RequestDigest': digest
                    },
                    credentials: 'include',
                    body: JSON.stringify(body)
                });
                if (!res.ok) {
                    var errText = await res.text();
                    throw new Error('Create failed for ' + (body.Title || '?') + ': ' + errText.slice(0, 220));
                }
            }));
            done += batch.length;
            var pct = startPct + Math.round((i + batch.length) / rows.length * (100 - startPct));
            tsmSeUpdateProgress(label + ' items...', Math.min(pct, 99),
                done.toLocaleString() + ' of ' + (total||rows.length).toLocaleString() + ' processed');
            if ((i + 50) % 200 === 0) digest = await getDigest();
        }
    }

    // ── Upload button (admin/owner only) ──────────────────────
    window.tsmSeInjectUploadBtn = function() {
        var email = (window.USER_CONTEXT && window.USER_CONTEXT.userEmail || '').toLowerCase();
        var isAdmin = window.USER_CONTEXT && window.USER_CONTEXT.isAdmin;
        var teamIsSe = (document.getElementById('filterTeam') || {}).value === 'TSM_SE' || window.TSM_SE_ACTIVE;
        if (!isAdmin && !ADMIN_EMAILS.includes(email)) return;
        if (!teamIsSe) {
            var old = document.getElementById('tsmSeUploadBtn');
            if (old) old.remove();
            return;
        }
        if (document.getElementById('tsmSeUploadBtn')) return;

        var headerActions = document.querySelector('#dashboardContent .header .header-actions') ||
            document.querySelector('#dashboard-view .header-actions') ||
            document.querySelector('.table-actions');
        if (!headerActions) return;

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'tsmSeUploadBtn';
        btn.className = 'export-btn';
        btn.title = 'Upload TSM SE Accounts (Excel → TSM_SE_Accounts list)';
        btn.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
        btn.innerHTML = '<i data-lucide="upload" style="width:14px;height:14px;display:inline-block;vertical-align:middle;"></i><span style="font-size:.78rem;">Upload TSM SE</span>';
        btn.onclick = window.tsmSeShowUploadModal;
        headerActions.insertBefore(btn, headerActions.firstChild);
        if (typeof lucide !== 'undefined') lucide.createIcons();
    };

    // ── Segment dropdown ──────────────────────────────────────
    function injectSegmentContainer() {
        var filtersGrid = document.querySelector('.filters-grid');
        if (!filtersGrid || document.getElementById('tsmSeSegmentChips')) return;
        var div = document.createElement('div');
        div.id = 'tsmSeSegmentChips';
        div.style.display = 'none';
        filtersGrid.appendChild(div);
    }

    window.tsmSeRenderSegmentChips = function() {
        var teamFilter = document.getElementById('filterTeam');
        var container  = document.getElementById('tsmSeSegmentChips');
        if (!container) { tsmSeSyncHeaderActions(); return; }

        var show = (teamFilter && teamFilter.value === 'TSM_SE') ||
                   (window.USER_CONTEXT && window.USER_CONTEXT.role === 'TSM_SE_Viewer');
        if (!show) {
            container.style.display = 'none';
            window.TSM_SE_SEGMENT_FILTER = '';
            tsmSeSyncHeaderActions();
            return;
        }

        var segments = [];
        var seen = {};
        window.TSM_SE_DATA.forEach(function(r) {
            if (r.segment && !seen[r.segment]) { seen[r.segment] = true; segments.push(r.segment); }
        });
        segments.sort();
        if (!segments.length) { container.style.display = 'none'; tsmSeSyncHeaderActions(); return; }

        container.style.display = 'block';
        var insightBadge = '';
        if (window.TSM_SE_INSIGHT_FILTER && window.TSM_SE_INSIGHT_FILTER.type && window.TSM_SE_INSIGHT_FILTER.type !== 'focus') {
            var il = window.TSM_SE_INSIGHT_LABEL || 'Insight filter active';
            insightBadge = '<span style="display:inline-flex;align-items:center;gap:6px;font-size:.72rem;font-weight:700;color:#b45309;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.35);padding:.35rem .55rem;border-radius:8px;">' +
                tsmSeEscAttr(il) +
                ' <button type="button" onclick="tsmSeClearInsightFilter()" style="background:none;border:none;padding:0;cursor:pointer;color:inherit;font-weight:800;line-height:1;" title="Clear insight filter">×</button></span>';
        }
        container.innerHTML = '<div style="display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;">' +
            '<div class="filter-group"><label class="filter-label">Segment</label>' +
            '<select class="filter-select" id="tsmSeSegmentSelect" onchange="tsmSeSetSegment(this.value)">' +
            '<option value="">All Segments</option>' +
            segments.map(function(s) {
                return '<option value="'+s+'"'+(window.TSM_SE_SEGMENT_FILTER===s?' selected':'')+'>'+s+'</option>';
            }).join('') +
            '</select></div>' +
            insightBadge +
            '</div>';
        tsmSeSyncHeaderActions();
        if (typeof lucide !== 'undefined') lucide.createIcons();
    };

    window.TSM_SE_INSIGHT_FILTER = null;

    function tsmSeIsTsmSeView() {
        var teamFilter = document.getElementById('filterTeam');
        return !!(window.TSM_SE_ACTIVE || (teamFilter && teamFilter.value === 'TSM_SE') ||
            (window.USER_CONTEXT && window.USER_CONTEXT.role === 'TSM_SE_Viewer'));
    }

    function tsmSeEnsureInsightsButton() {
        var rnps = document.getElementById('loadAnalyticsBtn');
        if (!rnps) return null;
        var wrap = document.getElementById('tsmSeHeaderActions');
        if (!wrap) {
            wrap = document.createElement('div');
            wrap.id = 'tsmSeHeaderActions';
            wrap.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;gap:8px;';
            rnps.parentNode.insertBefore(wrap, rnps);
            wrap.appendChild(rnps);
        }
        var btn = document.getElementById('tsmSeInsightsBtn');
        if (!btn) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'tsmSeInsightsBtn';
            btn.className = 'export-btn';
            btn.title = 'TSM SE book health';
            btn.style.cssText = 'padding:.5rem 1.1rem;font-size:.82rem;display:none;';
            btn.innerHTML = '<i data-lucide="info" style="width:15px;height:15px;display:inline-block;vertical-align:middle;margin-right:6px;"></i>TSM SE Insights';
            btn.addEventListener('click', function () { tsmSeShowAccountsSummary(); });
            wrap.insertBefore(btn, rnps);
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
        return btn;
    }

    function tsmSeSyncHeaderActions() {
        var btn = tsmSeEnsureInsightsButton();
        if (btn) btn.style.display = tsmSeIsTsmSeView() ? '' : 'none';
    }

    function tsmSeFmtMoney(v) {
        var n = parseFloat(v) || 0;
        return typeof formatCurrency === 'function' ? formatCurrency(n) : n.toLocaleString();
    }

    function tsmSeLastNMonths(n) {
        var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        var today = new Date();
        var months = [];
        for (var i = n; i >= 1; i--) {
            var d = new Date(today.getFullYear(), today.getMonth() - i, 1);
            var mn = names[d.getMonth()];
            var yr = String(d.getFullYear()).slice(-2);
            months.push({ label: mn + '-' + yr, key: mn.toLowerCase() + yr });
        }
        return months;
    }

    function tsmSeLast3Months() {
        if (typeof getLastThreeCompletedMonths === 'function') return getLastThreeCompletedMonths();
        return tsmSeLastNMonths(3);
    }

    function tsmSeMonthVal(a, m) {
        if (!a || !m) return 0;
        return parseFloat(a[m.key]) || 0;
    }

    function tsmSeSumMonths(a, months) {
        var s = 0;
        (months || []).forEach(function (m) { s += tsmSeMonthVal(a, m); });
        return s;
    }

    function tsmSeIsPendingTransfer(a) {
        return a && a.requestType === 'Transfer' &&
            (a.requestStatus === 'Transfer_Pending' || a.requestStatus === 'AM_Approved' || a.requestStatus === 'Not Onboarded');
    }

    function tsmSeClassifyAccount(a, last3) {
        last3 = last3 || tsmSeLast3Months();
        var v = last3.map(function (m) { return tsmSeMonthVal(a, m); });
        var dead = last3.length > 0 && v.every(function (n) { return n === 0; });
        var latest = v.length ? v[v.length - 1] : 0;
        var prior = 0;
        for (var i = 0; i < v.length - 1; i++) prior += v[i];
        var silent = !dead && latest === 0 && prior > 0;
        var avg = typeof a.avg === 'number' ? a.avg : (v.length ? (v[0] + (v[1] || 0) + (v[2] || 0)) / Math.max(v.length, 1) : 0);
        var high = avg >= 10000;
        var low = avg < 1000;
        return {
            pending: tsmSeIsPendingTransfer(a),
            dead: dead,
            silent: silent,
            lowAlive: low && !dead,
            high: high,
            healthy: !low && !high,
            live: !dead,
            avg: avg
        };
    }

    function tsmSeIsInactiveAccount(a, last3) {
        return tsmSeClassifyAccount(a, last3).dead;
    }

    function tsmSeEnsurePerson(map, name) {
        if (!map[name]) map[name] = { name: name, total: 0, live: 0, dead: 0, silent: 0, high: 0, pending: 0, rev: 0 };
        return map[name];
    }

    function tsmSeBuildPortfolioAnalysis(data) {
        data = data || [];
        var last3 = tsmSeLast3Months();
        var last4 = tsmSeLastNMonths(4);
        var monthLabels = last3.map(function (m) { return m.label; }).join(', ') || '—';
        var latestLabel = last3.length ? last3[last3.length - 1].label : '';
        var buckets = { dead: 0, silent: 0, lowAlive: 0, healthy: 0, high: 0, pending: 0, dead4: 0, live: 0 };
        var monthRev = last3.map(function () { return 0; });
        var totalRev3 = 0;
        var segMap = {};
        var lmMap = {};
        var smMap = {};
        var unassigned = 0;

        data.forEach(function (a) {
            var c = tsmSeClassifyAccount(a, last3);
            if (c.dead) buckets.dead++; else buckets.live++;
            if (c.silent) buckets.silent++;
            if (c.lowAlive) buckets.lowAlive++;
            if (c.healthy) buckets.healthy++;
            if (c.high) buckets.high++;
            if (c.pending) buckets.pending++;
            if (last4.length === 4 && last4.every(function (m) { return tsmSeMonthVal(a, m) === 0; })) buckets.dead4++;
            if (!a.lm && !a.sm) unassigned++;

            last3.forEach(function (m, i) { monthRev[i] += tsmSeMonthVal(a, m); });
            var rev3 = tsmSeSumMonths(a, last3);
            totalRev3 += rev3;

            var seg = a.segment || '(No segment)';
            if (!segMap[seg]) segMap[seg] = { segment: seg, total: 0, live: 0, dead: 0, rev: 0 };
            segMap[seg].total++;
            if (c.dead) segMap[seg].dead++; else segMap[seg].live++;
            segMap[seg].rev += rev3;

            var lm = tsmSeEnsurePerson(lmMap, a.lm || '(No LM)');
            lm.total++;
            if (c.dead) lm.dead++; else lm.live++;
            if (c.silent) lm.silent++;
            if (c.high) lm.high++;
            if (c.pending) lm.pending++;
            lm.rev += rev3;

            var sm = tsmSeEnsurePerson(smMap, a.sm || '(No SM)');
            sm.total++;
            if (c.dead) sm.dead++; else sm.live++;
            if (c.silent) sm.silent++;
            if (c.high) sm.high++;
            if (c.pending) sm.pending++;
            sm.rev += rev3;
        });

        function sortOwners(map) {
            return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
                if (b.dead !== a.dead) return b.dead - a.dead;
                return b.live - a.live;
            });
        }

        var mom = 0;
        if (monthRev.length >= 2 && monthRev[monthRev.length - 2] > 0) {
            mom = ((monthRev[monthRev.length - 1] - monthRev[monthRev.length - 2]) / monthRev[monthRev.length - 2]) * 100;
        }

        var lms = sortOwners(lmMap);
        var worstLm = lms.filter(function (x) { return x.name !== '(No LM)' && x.dead > 0; })[0];
        var headline = '';
        var total = data.length;
        if (!total) {
            headline = 'No TSM SE accounts loaded.';
        } else if (buckets.dead > 0) {
            var pct = Math.round(buckets.dead / total * 100);
            headline = pct + '% of the book (' + buckets.dead.toLocaleString() + ' accounts) has no bill in ' + monthLabels +
                (worstLm ? '. Highest 0-bill load: ' + worstLm.name + ' (' + worstLm.dead.toLocaleString() + ').' : '.');
        } else if (buckets.silent > 0) {
            headline = buckets.silent.toLocaleString() + ' accounts went to zero in ' + latestLabel + ' after still billing in the prior months.';
        } else if (buckets.high > 0) {
            headline = 'Book is live. ' + buckets.high.toLocaleString() + ' accounts average ≥ 10k — Rev-up transfer candidates.';
        } else {
            headline = total.toLocaleString() + ' accounts on the SE book. No 3-month dead accounts in this window.';
        }

        return {
            monthLabels: monthLabels,
            latestLabel: latestLabel,
            last3: last3,
            last4: last4,
            total: total,
            buckets: buckets,
            monthRev: monthRev,
            mom: mom,
            totalRev3: totalRev3,
            unassigned: unassigned,
            headline: headline,
            segments: Object.keys(segMap).map(function (k) { return segMap[k]; }).sort(function (a, b) { return b.total - a.total; }),
            lms: lms,
            sms: sortOwners(smMap)
        };
    }

    window.tsmSeApplyViewFilters = function (rows) {
        var out = (rows || []).slice();
        var f = window.TSM_SE_INSIGHT_FILTER;
        if (!f || !f.type) return out;
        var last3 = tsmSeLast3Months();
        var last4 = tsmSeLastNMonths(4);
        function cls(a) { return tsmSeClassifyAccount(a, last3); }
        if (f.type === 'inactive' || f.type === 'dead') {
            return out.filter(function (a) { return cls(a).dead; });
        }
        if (f.type === 'active' || f.type === 'live') {
            return out.filter(function (a) { return cls(a).live; });
        }
        if (f.type === 'silent') return out.filter(function (a) { return cls(a).silent; });
        if (f.type === 'low_alive') return out.filter(function (a) { return cls(a).lowAlive; });
        if (f.type === 'healthy') return out.filter(function (a) { return cls(a).healthy; });
        if (f.type === 'high' || f.type === 'rev_up') return out.filter(function (a) { return cls(a).high; });
        if (f.type === 'rev_drop') return out.filter(function (a) { return a.isRevDrop; });
        if (f.type === 'dead4') {
            return out.filter(function (a) {
                return last4.length === 4 && last4.every(function (m) { return tsmSeMonthVal(a, m) === 0; });
            });
        }
        if (f.type === 'transfer_pending') return out.filter(tsmSeIsPendingTransfer);
        if (f.type === 'lm' && f.value) {
            out = out.filter(function (a) { return a.lm === f.value; });
            if (f.inactiveOnly || f.deadOnly) out = out.filter(function (a) { return cls(a).dead; });
            if (f.liveOnly) out = out.filter(function (a) { return cls(a).live; });
            return out;
        }
        if (f.type === 'sm' && f.value) {
            out = out.filter(function (a) { return a.sm === f.value; });
            if (f.inactiveOnly || f.deadOnly) out = out.filter(function (a) { return cls(a).dead; });
            if (f.liveOnly) out = out.filter(function (a) { return cls(a).live; });
            return out;
        }
        if (f.type === 'focus') return out;
        if (f.type === 'segment' && f.value) return out.filter(function (a) { return (a.segment || '') === f.value; });
        return out;
    };

    window.tsmSeApplyInsightFilter = function (filterSpec, label) {
        window.TSM_SE_INSIGHT_FILTER = filterSpec || null;
        window.TSM_SE_INSIGHT_LABEL = label || '';
        var modal = document.getElementById('tsmSeAnalysisModal');
        if (modal) modal.remove();
        if (typeof window.smApplyTsmSeFilters === 'function') {
            window.smApplyTsmSeFilters();
        } else if (typeof tsmSeRenderTSMSEView === 'function') {
            tsmSeRenderTSMSEView();
        }
        if (filterSpec && filterSpec.type === 'focus' && filterSpec.code) {
            var search = document.getElementById('agGridSearch');
            if (search) {
                search.value = filterSpec.code;
                if (typeof searchAGGrid === 'function') searchAGGrid(filterSpec.code);
            }
        }
        if (typeof tsmSeRenderSegmentChips === 'function') tsmSeRenderSegmentChips();
    };

    window.tsmSeClearInsightFilter = function () {
        window.tsmSeApplyInsightFilter(null, '');
        var search = document.getElementById('agGridSearch');
        if (search) {
            search.value = '';
            if (typeof searchAGGrid === 'function') searchAGGrid('');
        }
    };

    function tsmSeEscAttr(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function tsmSeEscHtml(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function tsmSeInjectAnalysisStyles() {
        if (document.getElementById('tsmSeAnalysisStyles')) return;
        var st = document.createElement('style');
        st.id = 'tsmSeAnalysisStyles';
        st.textContent =
            '#tsmSeAnalysisModal .tsm-an-hero{background:linear-gradient(135deg,rgba(168,85,247,.14),rgba(14,165,233,.08));border:1px solid var(--border);border-radius:14px;padding:1rem 1.15rem;margin-bottom:1rem;}' +
            '#tsmSeAnalysisModal .tsm-an-hero p{margin:.35rem 0 0;font-size:.86rem;line-height:1.55;color:var(--t2);}' +
            '#tsmSeAnalysisModal .tsm-an-kicker{font-size:.68rem;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--acc);}' +
            '#tsmSeAnalysisModal .tsm-an-buckets{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:.65rem;margin:0 0 1.1rem;}' +
            '#tsmSeAnalysisModal .tsm-an-bucket{text-align:left;cursor:pointer;background:var(--bg-secondary);border:1px solid var(--border);border-radius:12px;padding:.85rem .9rem;transition:border-color .15s,transform .15s;}' +
            '#tsmSeAnalysisModal .tsm-an-bucket:hover{border-color:var(--acc);transform:translateY(-1px);}' +
            '#tsmSeAnalysisModal .tsm-an-kpi{font-size:1.45rem;font-weight:800;line-height:1.15;}' +
            '#tsmSeAnalysisModal .tsm-an-lbl{font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--t3);margin-bottom:.3rem;}' +
            '#tsmSeAnalysisModal .tsm-an-sub{font-size:.7rem;color:var(--t3);margin-top:.28rem;line-height:1.35;}' +
            '#tsmSeAnalysisModal .tsm-an-months{display:grid;grid-template-columns:repeat(3,1fr);gap:.55rem;margin-bottom:1.1rem;}' +
            '#tsmSeAnalysisModal .tsm-an-card{background:var(--bg-secondary);border:1px solid var(--border);border-radius:12px;padding:.75rem .9rem;}' +
            '#tsmSeAnalysisModal .tsm-an-table{width:100%;border-collapse:collapse;font-size:.78rem;}' +
            '#tsmSeAnalysisModal .tsm-an-table th{text-align:left;padding:.4rem .45rem;font-size:.62rem;text-transform:uppercase;color:var(--t3);border-bottom:1px solid var(--border);}' +
            '#tsmSeAnalysisModal .tsm-an-table td{padding:.42rem .45rem;border-bottom:1px solid var(--border);color:var(--t2);}' +
            '#tsmSeAnalysisModal .tsm-an-link{background:none;border:none;padding:0;color:var(--acc);font-weight:700;cursor:pointer;font-size:inherit;text-align:left;}' +
            '#tsmSeAnalysisModal .tsm-an-link:hover{text-decoration:underline;}' +
            '#tsmSeAnalysisModal .tsm-an-section{margin-top:1.15rem;}' +
            '#tsmSeAnalysisModal .tsm-an-section h4{margin:0 0 .55rem;font-size:.86rem;font-weight:800;color:var(--t1);}' +
            '#tsmSeAnalysisModal .tsm-an-pills{display:flex;flex-wrap:wrap;gap:.45rem;}' +
            '#tsmSeAnalysisModal .tsm-an-pill{border:1px solid var(--border);background:var(--bg-secondary);border-radius:999px;padding:.35rem .7rem;font-size:.75rem;cursor:pointer;color:var(--t1);}' +
            '#tsmSeAnalysisModal .tsm-an-pill:hover{border-color:var(--acc);}' +
            '#tsmSeAnalysisModal .tsm-an-cols{display:grid;grid-template-columns:1fr 1fr;gap:1rem;}' +
            '@media (max-width:820px){#tsmSeAnalysisModal .tsm-an-cols{grid-template-columns:1fr;}}';
        document.head.appendChild(st);
    }

    function tsmSeBucketCard(opts) {
        var pct = opts.total ? Math.round((opts.count / opts.total) * 100) : 0;
        return '<button type="button" class="tsm-an-bucket" data-insight="' + tsmSeEscAttr(opts.insight) + '">' +
            '<div class="tsm-an-lbl" title="' + tsmSeEscAttr(opts.info || opts.hint || '') + '">' + tsmSeEscHtml(opts.label) + ' <span style="color:var(--acc);font-weight:900;">ⓘ</span></div>' +
            '<div class="tsm-an-kpi" style="color:' + opts.color + ';">' + (opts.count || 0).toLocaleString() + '</div>' +
            '<div class="tsm-an-sub">' + pct + '% of book · ' + tsmSeEscHtml(opts.hint) + '</div></button>';
    }

    function tsmSeOwnerRows(list, kind) {
        return list.slice(0, 12).map(function (r) {
            var deadPct = r.total ? Math.round(r.dead / r.total * 100) : 0;
            return '<tr>' +
                '<td><button type="button" class="tsm-an-link" data-insight="' + kind + '" data-value="' + tsmSeEscAttr(r.name) + '">' + tsmSeEscHtml(r.name) + '</button></td>' +
                '<td><button type="button" class="tsm-an-link" data-insight="' + kind + '_live" data-value="' + tsmSeEscAttr(r.name) + '">' + r.live.toLocaleString() + '</button></td>' +
                '<td><button type="button" class="tsm-an-link" style="color:#ef4444;" data-insight="' + kind + '_dead" data-value="' + tsmSeEscAttr(r.name) + '">' + r.dead.toLocaleString() + '</button></td>' +
                '<td>' + deadPct + '%</td>' +
                '<td>' + tsmSeFmtMoney(r.rev) + '</td></tr>';
        }).join('');
    }

    window.tsmSeShowAccountsSummary = function () {
        tsmSeSyncHeaderActions();
        var data = window.TSM_SE_DATA || [];
        var a = tsmSeBuildPortfolioAnalysis(data);
        tsmSeInjectAnalysisStyles();

        var existing = document.getElementById('tsmSeAnalysisModal');
        if (existing) existing.remove();

        var b = a.buckets;
        var momColor = a.mom >= 0 ? '#10b981' : '#ef4444';
        var momLabel = (a.mom >= 0 ? '+' : '') + a.mom.toFixed(1) + '% vs prior month';

        var monthCards = a.last3.map(function (m, i) {
            return '<div class="tsm-an-card"><div class="tsm-an-lbl">' + tsmSeEscHtml(m.label) + '</div>' +
                '<div style="font-size:1.05rem;font-weight:800;color:var(--t1);">' + tsmSeFmtMoney(a.monthRev[i] || 0) + '</div></div>';
        }).join('');

        var segPills = a.segments.map(function (s) {
            var val = s.segment === '(No segment)' ? '' : s.segment;
            var dp = s.total ? Math.round(s.dead / s.total * 100) : 0;
            return '<button type="button" class="tsm-an-pill" data-insight="segment" data-value="' + tsmSeEscAttr(val) + '">' +
                tsmSeEscHtml(s.segment) + ' · ' + s.total.toLocaleString() + ' · ' + dp + '% no bill</button>';
        }).join('');

        var overlay = document.createElement('div');
        overlay.id = 'tsmSeAnalysisModal';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.62);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:1rem;';
        overlay.innerHTML =
            '<div style="background:var(--bg-card);border:1px solid var(--border);border-radius:16px;width:100%;max-width:980px;max-height:92vh;display:flex;flex-direction:column;box-shadow:0 24px 64px rgba(0,0,0,.35);">' +
            '<div style="padding:1.05rem 1.25rem;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:12px;">' +
            '<div><h3 style="margin:0;font-size:1.05rem;font-weight:800;color:var(--t1);display:flex;align-items:center;gap:8px;"><i data-lucide="activity"></i>TSM SE book health</h3>' +
            '<p style="margin:.3rem 0 0;font-size:.72rem;color:var(--t3);">' + a.total.toLocaleString() + ' accounts · last 3 closed months: ' + tsmSeEscHtml(a.monthLabels) + ' · click any number to open that set in the grid</p></div>' +
            '<div style="display:flex;gap:8px;"><button type="button" class="reset-btn" data-insight="clear">Clear grid filter</button><button type="button" class="reset-btn" id="tsmSeAnalysisClose">Close</button></div></div>' +
            '<div style="padding:1.1rem 1.25rem;overflow-y:auto;flex:1;">' +
            '<div class="tsm-an-hero"><div class="tsm-an-kicker">What matters</div><p>' + tsmSeEscHtml(a.headline) + '</p></div>' +
            '<div class="tsm-an-buckets">' +
            tsmSeBucketCard({ insight: 'dead', label: 'No bill', count: b.dead, total: a.total, color: '#ef4444', hint: '3 months at 0', info: 'Accounts with zero billed revenue across the last 3 closed months.' }) +
            tsmSeBucketCard({ insight: 'silent', label: 'Newly silent', count: b.silent, total: a.total, color: '#f59e0b', hint: a.latestLabel + ' went to zero' }) +
            tsmSeBucketCard({ insight: 'low_alive', label: 'Low bill', count: b.lowAlive, total: a.total, color: '#f97316', hint: 'Avg < 1k' }) +
            tsmSeBucketCard({ insight: 'healthy', label: 'Core book', count: b.healthy, total: a.total, color: '#10b981', hint: 'Avg 1k-10k' }) +
            tsmSeBucketCard({ insight: 'high', label: 'Rev up ≥ 10k', count: b.high, total: a.total, color: '#3b82f6', hint: 'Transfer up candidates' }) +
            tsmSeBucketCard({ insight: 'transfer_pending', label: 'Transfer in flight', count: b.pending, total: a.total, color: '#a855f7', hint: 'Waiting AM / SD' }) +
            '</div>' +
            '<div class="tsm-an-section"><h4>Billed revenue trajectory</h4>' +
            '<div class="tsm-an-months">' + monthCards + '</div>' +
            '<div style="font-size:.75rem;color:var(--t3);margin-top:-.4rem;margin-bottom:.8rem;">Combined 3-month billed: <strong style="color:var(--t1);">' + tsmSeFmtMoney(a.totalRev3) + '</strong> · <span style="color:' + momColor + ';font-weight:700;">' + momLabel + '</span>' +
            (b.dead4 ? ' · <button type="button" class="tsm-an-link" data-insight="dead4">' + b.dead4.toLocaleString() + ' at $0 for 4 months</button>' : '') +
            '</div></div>' +
            '<div class="tsm-an-cols">' +
            '<div class="tsm-an-section" style="margin-top:0;"><h4>0-bill ownership</h4>' +
            '<table class="tsm-an-table"><thead><tr><th>Line manager</th><th>Billing</th><th>No bill</th><th>No bill %</th><th>3-mo billed</th></tr></thead><tbody>' +
            (tsmSeOwnerRows(a.lms, 'lm') || '<tr><td colspan="5">No data</td></tr>') + '</tbody></table>' +
            '<p style="margin:.45rem 0 0;font-size:.68rem;color:var(--t3);">Billing = at least one billed month. No bill = zero billed across the last 3 closed months.</p></div>' +
            '<div class="tsm-an-section" style="margin-top:0;"><h4>SM 0-bill view</h4>' +
            '<table class="tsm-an-table"><thead><tr><th>Service manager</th><th>Billing</th><th>No bill</th><th>No bill %</th><th>3-mo billed</th></tr></thead><tbody>' +
            (tsmSeOwnerRows(a.sms, 'sm') || '<tr><td colspan="5">No data</td></tr>') + '</tbody></table></div></div>' +
            '<div class="tsm-an-section"><h4>Segment mix</h4><div class="tsm-an-pills">' +
            (segPills || '<span style="font-size:.78rem;color:var(--t3);">No segment values.</span>') +
            '</div></div>' +
            '</div></div>';

        document.body.appendChild(overlay);
        overlay.querySelector('#tsmSeAnalysisClose').addEventListener('click', function () { overlay.remove(); });
        overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });

        overlay.querySelectorAll('[data-insight]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var kind = btn.getAttribute('data-insight');
                var val = btn.getAttribute('data-value') || '';
                if (kind === 'clear') { tsmSeClearInsightFilter(); return; }
                if (kind === 'dead') { tsmSeApplyInsightFilter({ type: 'dead' }, 'No bill (3 months)'); return; }
                if (kind === 'silent') { tsmSeApplyInsightFilter({ type: 'silent' }, 'Newly silent'); return; }
                if (kind === 'low_alive') { tsmSeApplyInsightFilter({ type: 'low_alive' }, 'Rev down, still live'); return; }
                if (kind === 'healthy') { tsmSeApplyInsightFilter({ type: 'healthy' }, 'Core book (1k-10k)'); return; }
                if (kind === 'high') { tsmSeApplyInsightFilter({ type: 'high' }, 'Rev up ≥ 10k'); return; }
                if (kind === 'transfer_pending') { tsmSeApplyInsightFilter({ type: 'transfer_pending' }, 'Transfer in flight'); return; }
                if (kind === 'dead4') { tsmSeApplyInsightFilter({ type: 'dead4' }, 'No bill (4 months)'); return; }
                if (kind === 'segment') { tsmSeApplyInsightFilter({ type: 'segment', value: val }, 'Segment: ' + (val || '(blank)')); return; }
                if (kind === 'lm') { tsmSeApplyInsightFilter({ type: 'lm', value: val }, 'LM: ' + val); return; }
                if (kind === 'lm_dead') { tsmSeApplyInsightFilter({ type: 'lm', value: val, deadOnly: true }, 'LM no bill: ' + val); return; }
                if (kind === 'lm_live') { tsmSeApplyInsightFilter({ type: 'lm', value: val, liveOnly: true }, 'LM live: ' + val); return; }
                if (kind === 'sm') { tsmSeApplyInsightFilter({ type: 'sm', value: val }, 'SM: ' + val); return; }
                if (kind === 'sm_dead') { tsmSeApplyInsightFilter({ type: 'sm', value: val, deadOnly: true }, 'SM no bill: ' + val); return; }
                if (kind === 'sm_live') { tsmSeApplyInsightFilter({ type: 'sm', value: val, liveOnly: true }, 'SM live: ' + val); return; }
            });
        });

        if (typeof lucide !== 'undefined') lucide.createIcons();
    };

    function tsmSePlainText(node) {
        if (!node) return '';
        var clone = node.cloneNode(true);
        clone.querySelectorAll('table').forEach(function (t) { t.remove(); });
        return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    }
    async function tsmSeListGuid() {
        if (window._TSM_SE_LIST_GUID) return window._TSM_SE_LIST_GUID;
        var res = await fetch(SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST.replace(/'/g, "''") + "')?$select=Id", {
            headers: { Accept: 'application/json;odata=verbose' },
            credentials: 'include'
        });
        if (!res.ok) throw new Error('Could not open TSM_SE_Accounts');
        var data = await res.json();
        window._TSM_SE_LIST_GUID = data.d.Id;
        return window._TSM_SE_LIST_GUID;
    }
    async function tsmSeItemId(accountCode, row) {
        if (row && row._spId) return row._spId;
        var safe = String(accountCode || '').replace(/'/g, "''");
        var res = await fetch(SP_URL + "/_api/web/lists/getbytitle('" + TSM_LIST.replace(/'/g, "''") + "')/items?$select=ID,Title&$filter=Title eq '" + safe + "'&$top=1", {
            headers: { Accept: 'application/json;odata=verbose' },
            credentials: 'include'
        });
        if (!res.ok) return null;
        var data = await res.json();
        var hit = data.d && data.d.results && data.d.results[0];
        if (hit && row) row._spId = hit.ID;
        return hit ? hit.ID : null;
    }
    function tsmSeCollectVersionFields(row, fields) {
        var seen = {};
        fields.forEach(function (f) { seen[f.label] = true; });
        row.querySelectorAll('tr').forEach(function (tr) {
            var tds = tr.querySelectorAll(':scope > td');
            if (tds.length < 2) return;
            var label = tsmSePlainText(tds[0]);
            var value = tsmSePlainText(tds[tds.length - 1]);
            if (!label || seen[label]) return;
            if (/^(no\.?|modified|modified by)$/i.test(label)) return;
            if (/^\d+\.\d+$/.test(label)) return;
            seen[label] = true;
            fields.push({ label: label, value: value || '—' });
        });
    }
    function tsmSeParseVersionsPage(html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var table = doc.querySelector('table.ms-settingsframe') || doc.querySelector('table.ms-listviewtable');
        var rows = table ? Array.prototype.slice.call(table.querySelectorAll('tr')) : Array.prototype.slice.call(doc.querySelectorAll('tr'));
        var entries = [];
        var current = null;
        rows.forEach(function (row) {
            var cells = row.querySelectorAll(':scope > td, :scope > th');
            if (cells.length < 2) return;
            var first = tsmSePlainText(cells[0]).replace(/\s*View\s*$/i, '').trim();
            var ver = first.match(/^(\d+\.\d+)$/);
            if (ver) {
                if (current) entries.push(current);
                current = {
                    version: ver[1],
                    modified: tsmSePlainText(cells[1]),
                    editor: cells.length > 2 ? tsmSePlainText(cells[2]) : '',
                    fields: []
                };
                tsmSeCollectVersionFields(row, current.fields);
                return;
            }
            if (current) tsmSeCollectVersionFields(row, current.fields);
        });
        if (current) entries.push(current);
        entries.sort(function (a, b) { return parseFloat(b.version) - parseFloat(a.version); });
        return entries;
    }
    window.tsmSeParseVersionsHtml = tsmSeParseVersionsPage;
    async function tsmSeFetchVersionHistory(itemId) {
        if (!itemId) return [];
        var listGuid = await tsmSeListGuid();
        var guidParam = listGuid;
        if (guidParam && String(guidParam).charAt(0) !== '{') guidParam = '{' + guidParam + '}';
        var url = SP_URL + '/_layouts/15/Versions.aspx?list=' + encodeURIComponent(guidParam) + '&ID=' + itemId;
        var res = await fetch(url, { credentials: 'include' });
        if (!res.ok) throw new Error('Version history page returned ' + res.status);
        return tsmSeParseVersionsPage(await res.text());
    }

    window.tsmSeHistoryTab = function(tab) {
        ['transfer','versions'].forEach(function (key) {
            var el = document.getElementById('tsmSeHistTab_' + key);
            if (el) el.style.display = key === tab ? 'block' : 'none';
            var btn = document.getElementById('tsmSeHistBtn_' + key);
            if (btn) btn.className = key === tab ? 'export-btn' : 'reset-btn';
        });
    };

    async function tsmSeLoadTransferNotes(itemId) {
        if (!itemId) return '';
        var list = TSM_LIST.replace(/'/g, "''");
        var names = await tsmSeDiscoverNoteFieldNames();
        async function readWith(fields) {
            var select = fields.join(',');
            var res = await fetch(SP_URL + "/_api/web/lists/getbytitle('" + list + "')/items(" + itemId + ")?$select=" + select, {
                headers: { Accept: 'application/json;odata=verbose' },
                credentials: 'include'
            });
            if (!res.ok) return '';
            var data = await res.json();
            return tsmSePickNoteText(data.d || {}, fields);
        }
        try {
            var text = await readWith(names);
            if (!text && names.join(',') !== 'Notes') text = await readWith(['Notes']);
            return text || '';
        } catch (e) {
            return '';
        }
    }

    window.tsmSeShowAccountHistory = async function (accountCode, spItemId) {
        var code = String(accountCode || '').trim();
        var row = (window.TSM_SE_DATA || []).find(function (r) { return String(r.code).trim() === code; });
        var itemId = spItemId || (row && row._spId) || null;
        if (!itemId) itemId = await tsmSeItemId(code, row);
        if (!itemId) {
            alert('Could not find this account in TSM_SE_Accounts.');
            return;
        }
        var heading = code + (row && row.customer ? ' · ' + row.customer : '');
        if (typeof window.smShowItemHistoryForList !== 'function') {
            alert('History view is not available. Publish servicemanagement.html with the latest dashboard script, then hard-refresh.');
            return;
        }
        var notes = (row && row.notes) || '';
        try {
            if (!notes) notes = await tsmSeLoadTransferNotes(itemId);
            if (notes && row) row.notes = notes;
        } catch (eN) { notes = notes || ''; }
        try {
            await window.smShowItemHistoryForList(TSM_LIST, itemId, heading, notes);
        } catch (e) {
            alert('Could not load version history: ' + (e && e.message ? e.message : e));
        }
    };

    window.tsmSeSetSegment = function(seg) {
        window.TSM_SE_SEGMENT_FILTER = seg;
        tsmSeRenderTSMSEView();
    };

    // ── Ensure TSM_SE in team dropdown ───────────────────────
    function ensureTeamDropdown() {
        var ts = document.getElementById('filterTeam');
        if (!ts) return;
        var exists = Array.from(ts.options).some(function(o){ return o.value === 'TSM_SE'; });
        if (!exists) {
            var opt = document.createElement('option');
            opt.value = 'TSM_SE'; opt.textContent = 'TSM_SE';
            ts.appendChild(opt);
        }
    }

    // ── TSM_SE specific AG Grid column definitions ───────────
    function tsmSeGetColumnDefs() {
        var lastThree = typeof getLastThreeCompletedMonths === 'function'
            ? getLastThreeCompletedMonths() : [];
        var cols = [
            { field:'code',     headerName:'Account Code',    filter:'agTextColumnFilter', pinned:'left', width:160, cellStyle:{fontWeight:'700'} },
            { field:'parent',   headerName:'Parent Code',     filter:'agTextColumnFilter', width:140 },
            { field:'customer', headerName:'Customer Name',   filter:'agTextColumnFilter', width:220 },
            { field:'segment',  headerName:'Segment',         filter:'agSetColumnFilter',  width:130 },
            { field:'team',     headerName:'Team',            filter:'agSetColumnFilter',  width:100 },
            { field:'lm',       headerName:'Line Manager',    filter:'agTextColumnFilter', width:160 },
            { field:'sm',       headerName:'Service Manager', filter:'agTextColumnFilter', width:160 },
            { field:'am',       headerName:'Account Manager', filter:'agTextColumnFilter', width:160 },
            { field:'ad',       headerName:'Account Director',filter:'agTextColumnFilter', width:160 },
            { field:'assignmentDate', headerName:'Assignment Date', filter:'agTextColumnFilter', width:140,
                valueFormatter: function(p) {
                    return typeof smFormatAssignmentDate === 'function' ? smFormatAssignmentDate(p.value) : (p.value || '');
                }
            },
            { field:'assignmentDays', headerName:'Days Since Assignment', filter:'agNumberColumnFilter', width:180,
                valueFormatter: function(p) {
                    return typeof smFormatAssignmentAge === 'function' ? smFormatAssignmentAge(p.data && p.data.assignmentDate) : (p.value == null ? '' : String(p.value));
                }
            },
        ];
        lastThree.forEach(function(m) {
            cols.push({
                field: m.key,
                headerName: m.label,
                filter: 'agNumberColumnFilter',
                width: 130,
                type: 'numericColumn',
                valueFormatter: function(p) {
                    return typeof formatCurrency === 'function' ? formatCurrency(p.value||0) : (p.value||0);
                }
            });
        });
        cols.push({
            field:'avg', headerName:'Avg Revenue',
            filter:'agNumberColumnFilter', width:130, type:'numericColumn',
            valueFormatter: function(p) {
                return typeof formatCurrency === 'function' ? formatCurrency(p.value||0) : (p.value||0);
            },
            cellStyle: { fontWeight:'700' }
        });
        cols.push({
            field:'actions', headerName:'Actions', width:168, pinned:'right', sortable:false, filter:false, autoHeight:true,
            cellRenderer: function(params) {
                var a = params.data;
                var uc = window.USER_CONTEXT || {};
                var canTransfer = !uc.isReadOnly && (uc.isAdmin || uc.isTSMManager || (a.lm === uc.userName) || (a.sm === uc.userName));
                var transferOpen = a.requestType === 'Transfer' &&
                    (a.requestStatus === 'Transfer_Pending' || a.requestStatus === 'AM_Approved' || a.requestStatus === 'Not Onboarded');
                var esc = function(v) { return String(v || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"); };
                var html = '<div style="display:flex;flex-direction:column;gap:3px;padding:4px 2px;">';
                if (canTransfer) {
                    if (transferOpen) {
                        var tLabel = a.requestStatus === 'AM_Approved' ? 'Transfer: AM Approved' : 'Pending AM Approval';
                        var tColor = a.requestStatus === 'AM_Approved' ? 'linear-gradient(135deg,#10b981,#059669)' : 'linear-gradient(135deg,#f97316,#ea580c)';
                        html += '<button type="button" class="export-btn" disabled style="padding:3px 7px;font-size:10px;width:100%;background:' + tColor + ';color:#fff;opacity:0.85;cursor:default;">' + tLabel + '</button>';
                    } else if (a.isRevDrop || a.isRevUpgrade) {
                        var dir = a.isRevDrop ? ' (Rev down)' : ' (Rev up)';
                        html += '<button type="button" class="export-btn" style="padding:3px 7px;font-size:10px;width:100%;background:linear-gradient(135deg,#f97316,#ea580c);color:#fff;" onclick="tsmSeOpenTransfer(\'' + esc(a.code) + '\')">Transfer' + dir + '</button>';
                    }
                }
                html += '<button type="button" class="reset-btn" style="padding:3px 7px;font-size:10px;width:100%;" onclick="tsmSeShowAccountHistory(\'' + esc(a.code) + '\',' + (a._spId ? String(a._spId) : 'null') + ')">History</button>';
                html += '</div>';
                return html;
            },
            onCellClicked: function() { setTimeout(function(){ if (typeof lucide !== 'undefined') lucide.createIcons(); }, 80); }
        });
        return cols;
    }

    window.tsmSeOpenTransfer = function(accountCode) {
        var a = (window.TSM_SE_DATA || []).find(function(r) { return r.code === accountCode; });
        if (!a || typeof openTransferRequest !== 'function') return;
        openTransferRequest(a.code, a.customer, a.team || 'TSM_SE', a.lm, a.sm, a.am, a.ad, {
            fromTsmSe: true,
            tsmSeItemId: a._spId,
            seRow: a,
            transferDirection: a.isRevDrop ? 'Rev Down' : (a.isRevUpgrade ? 'Rev Up' : '')
        });
    };

    // ── Override renderTable for TSM_SE ──────────────────────
    function tsmSeRenderGrid(data) {
        var gridDiv = document.getElementById('myGrid');
        if (!gridDiv) return;

        if (window.tsmSeGridApi) {
            try { window.tsmSeGridApi.destroy(); } catch (e) {}
        }
        if (window.agGridApi && window.agGridApi !== window.tsmSeGridApi) {
            try { window.agGridApi.destroy(); } catch (e) {}
        }
        window.agGridApi = null;
        window.tsmSeGridApi = null;
        gridDiv.innerHTML = '';

        var colDefs = tsmSeGetColumnDefs();
        if (typeof smEnhanceColDefTree === 'function') {
            colDefs = colDefs.map(function (c) { return smEnhanceColDefTree(c); });
        }
        var gridOptions = {
            columnDefs: colDefs,
            rowData: data,
            defaultColDef: { sortable: true, filter: true, resizable: true, minWidth: 100 },
            pagination: true,
            paginationPageSize: 50,
            paginationPageSizeSelector: [25, 50, 100, 200],
            rowHeight: 60,
            headerHeight: 44,
            animateRows: true,
            enableCellTextSelection: true,
            suppressMenuHide: false,
            onGridReady: function(params) {
                window.agGridApi = params.api;
                window.tsmSeGridApi = params.api;
                var q = window._agGridQuickFilterText;
                if (q) {
                    try { params.api.setGridOption('quickFilterText', q); } catch (e) {}
                }
            }
        };

        agGrid.createGrid(gridDiv, gridOptions);
    }
    window.tsmSeRenderGrid = tsmSeRenderGrid;

    function tsmSeExcelText(v) {
        var s = String(v == null ? '' : v).replace(/"/g, '""');
        return '="' + s + '"';
    }

    window.tsmSeExportExcel = function () {
        var rows = [];
        if (window.tsmSeGridApi) {
            window.tsmSeGridApi.forEachNodeAfterFilterAndSort(function (node) { if (node.data) rows.push(node.data); });
        }
        if (!rows.length) rows = (window.TSM_SE_DATA || []).slice();
        var monthHeaders = MONTH_MAP.filter(function (m) { return /26$/.test(m.display); });
        var headers = ['Account Code','Parent Code','Customer Name','Team','Segment','Line Manager','Service Manager','Account Manager','Account Director','Assignment Date','Days Since Assignment']
            .concat(monthHeaders.map(function (m) { return m.display; }));
        var html = '<html><head><meta charset="utf-8"></head><body><table border="1" cellspacing="0" cellpadding="4">';
        html += '<tr><td colspan="' + headers.length + '" style="background:#a855f7;color:#fff;font-weight:bold;text-align:center;">TSM_SE Accounts Export</td></tr>';
        html += '<tr>' + headers.map(function (h) { return '<th style="background:#ede9fe;">' + tsmSeEscHtml(h) + '</th>'; }).join('') + '</tr>';
        rows.forEach(function (r) {
            var vals = [
                tsmSeExcelText(r.code),
                tsmSeExcelText(r.parent),
                r.customer || '', r.team || '', r.segment || '', r.lm || '', r.sm || '', r.am || '', r.ad || '',
                typeof smFormatAssignmentDate === 'function' ? smFormatAssignmentDate(r.assignmentDate) : (r.assignmentDate || ''),
                typeof smFormatAssignmentAge === 'function' ? smFormatAssignmentAge(r.assignmentDate) : ''
            ].concat(monthHeaders.map(function (m) { return r[m.display.toLowerCase()] || 0; }));
            html += '<tr>' + vals.map(function (v, idx) {
                var style = idx < 2 ? 'mso-number-format:\\@;' : '';
                return '<td style="' + style + '">' + tsmSeEscHtml(v) + '</td>';
            }).join('') + '</tr>';
        });
        html += '</table></body></html>';
        var link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([html], { type: 'application/vnd.ms-excel' }));
        link.download = 'TSM_SE_Accounts_' + new Date().toISOString().slice(0, 10) + '.xls';
        link.click();
    };

    function tsmSePatchExportToExcel() {
        if (window._tsmSeExportPatched || typeof window.exportToExcel !== 'function') return;
        window._tsmSeExportPatched = true;
        var original = window.exportToExcel;
        window.exportToExcel = function () {
            if (tsmSeIsTsmSeView()) return window.tsmSeExportExcel();
            return original.apply(this, arguments);
        };
    }

    // ── Render TSM_SE view from TSM_SE_DATA only ─────────────
    function tsmSePopulateLmSmDropdowns() {
        try {
            var lms = [], sms = [], lmSeen = {}, smSeen = {};
            window.TSM_SE_DATA.forEach(function(a) {
                if (a.lm && !lmSeen[a.lm]) { lmSeen[a.lm]=true; lms.push(a.lm); }
                if (a.sm && !smSeen[a.sm]) { smSeen[a.sm]=true; sms.push(a.sm); }
            });
            lms.sort(); sms.sort();
            var lmSel = document.getElementById('filterLM');
            var smSel = document.getElementById('filterSM');
            if (lmSel) {
                var curLM = lmSel.value;
                lmSel.innerHTML = '<option value="">All Line Managers</option>';
                lms.forEach(function(lm) {
                    var o = document.createElement('option');
                    o.value = lm; o.textContent = lm;
                    if (lm === curLM) o.selected = true;
                    lmSel.appendChild(o);
                });
                lmSel.disabled = false;
            }
            if (smSel) {
                var curSM = smSel.value;
                smSel.innerHTML = '<option value="">All Service Managers</option>';
                sms.forEach(function(sm) {
                    var o = document.createElement('option');
                    o.value = sm; o.textContent = sm;
                    if (sm === curSM) o.selected = true;
                    smSel.appendChild(o);
                });
                smSel.disabled = false;
            }
        } catch(e) {}
    }

    function tsmSeRenderTSMSEView() {
        if (!window.TSM_SE_DATA.length) return;
        tsmSePatchExportToExcel();
        tsmSeSyncHeaderActions();
        tsmSePopulateLmSmDropdowns();
        if (typeof window.smApplyTsmSeFilters === 'function') {
            window.smApplyTsmSeFilters();
            return;
        }
        tsmSeRenderGrid(window.TSM_SE_DATA);
        tsmSeRenderSegmentChips();
    }

    // ── Team filter hook ──────────────────────────────────────
    function hookTeamFilter() {
        var teamFilter = document.getElementById('filterTeam');
        if (!teamFilter || teamFilter._tsmSeHooked) return;
        teamFilter._tsmSeHooked = true;

        teamFilter.addEventListener('change', async function() {
            tsmSeRenderSegmentChips();

            if (this.value !== 'TSM_SE') {
                window.TSM_SE_SEGMENT_FILTER = '';
                tsmSeSyncHeaderActions();
                try { if (typeof populateFilters === 'function') populateFilters(); } catch(e) {}
                try { if (typeof applyFilters    === 'function') applyFilters();    } catch(e) {}
                return;
            }

            if (!window.TSM_SE_LOADED) {
                showSpinner('Loading TSM SE accounts...');
                var ok = await loadTSMSEData(null, true);
                if (!ok) { hideSpinner(); return; }
                ensureTeamDropdown();
                var tf = document.getElementById('filterTeam');
                if (tf) tf.value = 'TSM_SE';
            } else {
                showSpinner('Rendering TSM SE accounts...');
                await new Promise(function(r){ setTimeout(r, 50); });
            }

            if (typeof applyFilters === 'function') applyFilters();
            else tsmSeRenderTSMSEView();
            if (typeof window.tsmSeInjectUploadBtn === 'function') window.tsmSeInjectUploadBtn();
            hideSpinner();
        });
    }

    // ── Account search fallback ───────────────────────────────
    window.tsmSeEnhanceAccountSearch = function() {
        if (window._tsmSeSearchPatched) return;
        window._tsmSeSearchPatched = true;

        var origSearch = window.searchAccount;
        if (typeof origSearch !== 'function') return;

        window.searchAccount = async function() {
            var codeInput  = document.getElementById('searchAccountCode');
            var query      = (codeInput ? codeInput.value.trim() : '');
            var queryLower = query.toLowerCase();

            await origSearch.call(this);

            var detailsSection = document.getElementById('accountDetailsSection');
            if (detailsSection && detailsSection.style.display !== 'none') return;
            if (!query) return;

            if (!window.TSM_SE_LOADED) {
                var errEl = document.getElementById('searchErrorMessage');
                if (errEl) {
                    errEl.style.display = 'block';
                    errEl.style.background = 'rgba(168,85,247,0.08)';
                    errEl.style.borderLeftColor = 'var(--acc)';
                    errEl.innerHTML = '<div style="display:flex;align-items:center;gap:12px;">'
                        + '<div style="width:18px;height:18px;border:2px solid var(--border);border-top-color:var(--acc);border-radius:50%;animation:spin 0.8s linear infinite;flex-shrink:0;"></div>'
                        + '<div><div style="font-weight:700;color:var(--acc);">Searching TSM SE accounts...</div>'
                        + '<div style="font-size:12px;color:var(--t3);">Loading from SharePoint list...</div></div>'
                        + '</div>';
                }
                var ok = await loadTSMSEData(null, true);
                if (!ok) return;
            }

            if (!window.TSM_SE_DATA.length) return;

            var match =
                window.TSM_SE_DATA.find(function(r){ return (r.code||'').toLowerCase() === queryLower; }) ||
                window.TSM_SE_DATA.find(function(r){ return (r.customer||'').toLowerCase().includes(queryLower); });

            if (!match) {
                var errEl2 = document.getElementById('searchErrorMessage');
                if (errEl2) {
                    errEl2.style.display = 'block';
                    errEl2.style.background = 'rgba(239,68,68,0.1)';
                    errEl2.style.borderLeftColor = '#ef4444';
                    errEl2.innerHTML = '<div style="display:flex;align-items:center;gap:12px;">'
                        + '<i data-lucide="alert-circle" style="width:20px;height:20px;color:#ef4444;"></i>'
                        + '<div><div style="font-weight:700;color:#ef4444;margin-bottom:4px;">Account Not Found</div>'
                        + '<div style="font-size:13px;color:var(--t3);">Not found in main list or TSM SE accounts.</div></div>'
                        + '</div>';
                    if (typeof lucide !== 'undefined') lucide.createIcons();
                }
                return;
            }

            var errEl3 = document.getElementById('searchErrorMessage');
            if (errEl3) errEl3.style.display = 'none';
            tsmSeDisplayAccountDetails(match);
        };
    };

    function tsmSeDisplayAccountDetails(account) {
        var last3 = typeof getLastThreeCompletedMonths === 'function' ? getLastThreeCompletedMonths() : [];
        var fields = [
            ['Account Code',     account.code],
            ['Parent Code',      account.parent   || 'N/A'],
            ['Customer Name',    account.customer],
            ['Team',             account.team],
            ['Segment',          account.segment  || 'N/A'],
            ['Line Manager',     account.lm       || 'N/A'],
            ['Service Manager',  account.sm       || 'N/A'],
            ['Account Manager',  account.am       || 'N/A'],
            ['Account Director', account.ad       || 'N/A'],
            ['Data Source',      '<span style="color:var(--acc);font-weight:700;">TSM SE List</span>'],
        ];
        last3.forEach(function(m) {
            if (account[m.key] !== undefined)
                fields.push([m.label + ' Revenue', typeof formatCurrency === 'function' ? formatCurrency(account[m.key]) : account[m.key]]);
        });
        var html = '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px;">';
        fields.forEach(function(f) {
            html += '<div style="padding:12px;background:rgba(168,85,247,0.1);border-radius:8px;">'
                + '<div style="font-size:11px;color:var(--t3);margin-bottom:4px;font-weight:600;">'+f[0]+'</div>'
                + '<div style="font-size:14px;font-weight:600;">'+f[1]+'</div></div>';
        });
        html += '</div>';
        var contentEl = document.getElementById('accountDetailsContent');
        var sectionEl = document.getElementById('accountDetailsSection');
        if (contentEl) contentEl.innerHTML = html;
        if (sectionEl) sectionEl.style.display = 'block';
        var relatedEl = document.getElementById('relatedAccountsSection');
        if (relatedEl) relatedEl.style.display = 'none';
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    // ── applyFilters patch for segment ────────────────────────
    window.tsmSePatchApplyFilters = function() {
        if (window._tsmSeFilterPatched) return;
        var orig = window.applyFilters;
        if (typeof orig !== 'function') return;
        window._tsmSeFilterPatched = true;
        window.applyFilters = function() {
            orig.call(this);
            if (typeof window.tsmSeRenderSegmentChips === 'function') window.tsmSeRenderSegmentChips();
            if (typeof window.tsmSeInjectUploadBtn === 'function') window.tsmSeInjectUploadBtn();
        };
    };

    // ── Viewer restrictions ───────────────────────────────────
    window.tsmSeApplyViewerRestrictions = function() {
        if (!window.USER_CONTEXT || window.USER_CONTEXT.role !== 'TSM_SE_Viewer') return;
        var allowedSections = ['dashboard-view','suggestionsView','processDocsView','contactUsView','eta-view','pm-view'];
        var allowedLabels   = ['Newsletter','Dashboard','Events / TT / Activity','Project Management','Suggestion Box','Process Documents','Contact Us'];
        document.querySelectorAll('.nav-item').forEach(function(item) {
            var section = item.getAttribute('data-section');
            var label   = ((item.querySelector('.nav-label')||{}).textContent||'').trim();
            if (!allowedSections.includes(section) && !allowedLabels.includes(label)) item.style.display = 'none';
        });
        document.querySelectorAll('.nav-section-label').forEach(function(lbl) {
            var next = lbl.nextElementSibling, hasVisible = false;
            while (next && !next.classList.contains('nav-section-label')) {
                if (next.classList.contains('nav-item') && next.style.display !== 'none') { hasVisible=true; break; }
                next = next.nextElementSibling;
            }
            if (!hasVisible) lbl.style.display = 'none';
        });
    };

    // ── Main Init ─────────────────────────────────────────────
    window.tsmSeInit = async function() {
        var role = window.USER_CONTEXT ? window.USER_CONTEXT.role : '';
        var needsSetup = ['Admin','TSM_SE_Viewer','TSM Manager','Line Manager','Service Manager'].includes(role);
        if (!needsSetup) return;

        injectSegmentContainer();
        hookTeamFilter();
        tsmSeSyncHeaderActions();
        window.tsmSeInjectUploadBtn();
        window.tsmSePatchApplyFilters();
        window.tsmSeEnhanceAccountSearch();

        if (role === 'TSM_SE_Viewer') {
            var ok = await loadTSMSEData('Loading TSM SE Dashboard...');
            if (ok) {
                window.tsmSeApplyViewerRestrictions();
                ensureTeamDropdown();
                tsmSeRenderTSMSEView();
                hideSpinner();
            }
        }
    };

    window.tsmSeRenderTable = tsmSeRenderTSMSEView;

    console.log('[TSM_SE] Module loaded - SP List mode (2026–2027 months, transfer enabled)');
})();
