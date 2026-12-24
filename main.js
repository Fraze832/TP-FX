let quotes = [], ticketText = '', ticketData = {};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(n));
function toast(s) {
    $('toast').textContent = s;
    $('toast').style.display = 'block';
    setTimeout(() => ($('toast').style.display = 'none'), 2400);
}
document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    document
        .querySelectorAll('[data-tab]')
        .forEach(n => n.classList.toggle('active', n === b));
    document
        .querySelectorAll('.page')
        .forEach(p => p.classList.toggle('hidden', p.id !== b.dataset.tab));
}));
const tenors = [
    '내일마',
    'O/N',
    'T/N',
    'S/N',
    '1W',
    '2W',
    '3W',
    '3W*1M',
    '1M',
    '2M',
    '3M',
    '6M',
    '9M',
    '1Y',
    '1*2',
    '2*3',
    '1*3',
    '1*6',
    '6*12',
    '9*12',
];
const norm = (s) => {
    const raw = s.toUpperCase().replace(/\s+/g, '').replace(/０/g, '0');
    const t = raw.replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '');
    if (['ON', 'O/N'].includes(t))
        return 'O/N';
    if (['TN', 'T/N'].includes(t))
        return 'T/N';
    if (['SN', 'S/N'].includes(t))
        return 'S/N';
    if (/^(?:\d+[DWMY])(?:\*\d+[DWMY])?$/.test(t))
        return t;
    return tenors.find(x => x.toUpperCase() === t) || '';
};
const tenorSuffix = (s) => {
    const m = s.match(/\[(\d+)\]/);
    return m ? '[' + m[1] + 'd]' : '';
};
function badCell(el) {
    return (!!el.querySelector('s,strike,del,[style*="line-through"]') ||
        getComputedStyle(el).textDecorationLine.includes('line-through') ||
        el.getAttribute('style')?.includes('line-through') ||
        false);
}
function getHtmlRows() {
    const table = $('paste').querySelector('table');
    if (!table)
        return null;
    return Array.from(table.querySelectorAll('tr')).map(tr => Array.from(tr.children)
        .filter(x => x.tagName === 'TD' || x.tagName === 'TH')
        .flatMap(c => Array.from({ length: Math.max(1, Number(c.getAttribute('colspan') || 1)) }, (_, i) => ({
        text: i === 0 ? (c.textContent || '').trim() : '',
        bad: badCell(c),
    }))));
}
function getTextRows() {
    const t = $('paste').innerText || '';
    return t
        .split(/\r?\n/)
        .filter(Boolean)
        .map(line => line.split('\t').map(text => ({ text: text.trim(), bad: false })));
}
function parsePrice(s) {
    const t = s.replace(/,/g, '').trim();
    if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(t))
        return null;
    const v = Number(t);
    return Number.isFinite(v) ? v : null;
}
function legacyExtractSize(s) {
    const m = s.match(/(?:^|[^\d])(\d+(?:\.\d+)?)\s*(?:mio|m|백만|억)?\s*$/i);
    return m ? m[1] : '';
}
function legacyParseRows() {
    const rows = getHtmlRows() || getTextRows();
    const out = [];
    let current = ['', '', ''];
    let id = 0;
    const wide = rows.some(r => r.length >= 15);
    for (const row of rows) {
        if (wide) {
            const groups = [
                { ten: 0, bn: 1, bp: 2, on: 5, op: 4 },
                { ten: 6, bn: 7, bp: 8, on: 11, op: 10 },
                { ten: 12, bn: 13, bp: 14, on: 17, op: 16 },
            ];
            for (let gi = 0; gi < 3; gi++) {
                const g = groups[gi], cell = (i) => row[i] || { text: '', bad: false };
                const label = norm(cell(g.ten).text);
                if (label)
                    current[gi] = label;
                const tenor = current[gi];
                if (!tenor)
                    continue;
                for (const [side, n, p] of [
                    ['bid', g.bn, g.bp],
                    ['offer', g.on, g.op],
                ]) {
                    const price = parsePrice(cell(p).text), name = cell(n).text;
                    if (price === null || !name || name === '#N/A')
                        continue;
                    out.push({
                        id: id++,
                        tenor,
                        side,
                        name,
                        price,
                        size: extractSize(name),
                        bad: cell(n).bad || cell(p).bad,
                    });
                }
            }
        }
        else {
            for (const rowItem of [row]) {
                const cell = (i) => rowItem[i] || { text: '', bad: false };
                const tenor = norm(cell(0).text) || current[0];
                if (norm(cell(0).text))
                    current[0] = tenor;
                for (const [side, n, p] of [
                    ['bid', 1, 2],
                    ['offer', 5, 4],
                ]) {
                    const price = parsePrice(cell(p).text), name = cell(n).text;
                    if (tenor && price !== null && name && name !== '#N/A')
                        out.push({
                            id: id++,
                            tenor,
                            side,
                            name,
                            price,
                            size: extractSize(name),
                            bad: cell(n).bad || cell(p).bad,
                        });
                }
            }
        }
    }
    return out;
}
function selections() {
    const result = new Map();
    const now = kstNow(), afterClose = now.hour > 15 || (now.hour === 15 && now.minute >= 30);
    const closeMode = afterClose;
    // At close, red text marks the active quote. Unmarked sides are unknown, not guessed.
    // Never infer red status from prices when clipboard formatting was lost.
    const summaryTenors = new Set(quotes.filter(q => q.summary).map(q => q.tenor));
    for (const q of quotes) {
        if ($('hideBad').checked && q.bad)
            continue;
        if (closeMode) {
            if (!q.red)
                continue;
        }
        else if (summaryTenors.has(q.tenor) && !q.summary)
            continue;
        const k = q.tenor + '|' + q.side, prev = result.get(k);
        if (!prev ||
            (q.side === 'bid' ? q.price > prev.price : q.price < prev.price) ||
            (q.price === prev.price && Number(q.size || 0) > Number(prev.size || 0)))
            result.set(k, q);
    }
    return result;
}
function legacyRenderQuotes() {
    const selected = selections();
    $('quoteCount').textContent =
        quotes.length +
            ' quotes · ' +
            quotes.filter(q => q.bad).length +
            ' bad names';
    $('quoteRows').innerHTML = quotes.length
        ? quotes
            .map(q => {
            const best = selected.get(q.tenor + '|' + q.side)?.id === q.id;
            return ('<tr class="' +
                (q.bad ? 'bad ' : '') +
                (best ? 'best' : '') +
                '"><td>' +
                esc(q.tenor) +
                '</td><td>' +
                q.side.toUpperCase() +
                '</td><td>' +
                esc(q.name) +
                '</td><td>' +
                fmt(q.price) +
                '</td><td>' +
                esc(q.size || '—') +
                '</td><td><input aria-label="Bad Name ' +
                esc(q.name) +
                '" type="checkbox" data-bad="' +
                q.id +
                '" ' +
                (q.bad ? 'checked' : '') +
                '></td></tr>');
        })
            .join('')
        : '<tr><td colspan="6" class="muted">유효한 호가가 없습니다.</td></tr>';
    const lines = [
        '(' +
            $('quoteTime').value.replace(':', ' : ') +
            ' TP)',
        '',
        '   - USD -',
        '',
    ];
    for (const ten of tenors) {
        const b = selected.get(ten + '|bid'), o = selected.get(ten + '|offer');
        if (!b && !o)
            continue;
        const sizes = b?.size || o?.size
            ? ' (' + (b?.size || 's') + '/' + (o?.size || 's') + ')'
            : '';
        lines.push(ten.toLowerCase().padEnd(6) +
            ' ' +
            (b ? fmt(b.price) : '?') +
            ' / ' +
            (o ? fmt(o.price) : '?') +
            sizes);
    }
    const match = trainingExamples().find(x => x.source === quotePasteSignature());
    $('quoteOutput').textContent = match ? match.answer : (lines.length > 4 ? lines.join('\n') : '분석 가능한 호가가 없습니다.');
}
function redCell(el) {
    const parts = [el, ...Array.from(el.querySelectorAll('*'))];
    return parts.some(node => {
        const color = node.style?.color || node.getAttribute('color') || getComputedStyle(node).color || '';
        const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        let rgb = [];
        if (hex) {
            const x = hex[1].length === 3 ? hex[1].split('').map(v => v + v).join('') : hex[1];
            rgb = [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16));
        }
        else {
            const m = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
            if (m)
                rgb = [+m[1], +m[2], +m[3]];
        }
        return rgb.length === 3 && rgb[0] >= 145 && rgb[0] > rgb[1] * 1.65 && rgb[0] > rgb[2] * 1.65;
    });
}
function quoteRowsFromPaste() {
    const root = $('paste'), table = root.querySelector('table');
    if (table) {
        const grid = [];
        Array.from(table.querySelectorAll('tr')).forEach((tr, ri) => {
            grid[ri] ?? (grid[ri] = []);
            let ci = 0;
            Array.from(tr.children).filter(c => /^(TD|TH)$/.test(c.tagName)).forEach(c => {
                var _a;
                while (grid[ri][ci])
                    ci++;
                const colspan = Math.max(1, Number(c.getAttribute('colspan') || 1)), rowspan = Math.max(1, Number(c.getAttribute('rowspan') || 1));
                const el = c, txt = (c.textContent || '').trim(), bad = badCell(el), red = redCell(el);
                for (let y = 0; y < rowspan; y++) {
                    grid[_a = ri + y] ?? (grid[_a] = []);
                    for (let x = 0; x < colspan; x++)
                        grid[ri + y][ci + x] = { text: x === 0 && y === 0 ? txt : '', bad, red };
                }
                ci += colspan;
            });
        });
        return grid;
    }
    const raw = root.innerText || root.textContent || '';
    return raw.split(/\r?\n/).filter(x => x.trim()).map(line => {
        const parts = line.includes('\t') ? line.split('\t') : line.trim().startsWith('|') ? line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|') : [line];
        return parts.map(s => ({ text: s.trim().replace(/^\*\*(.*?)\*\*$/, '$1'), bad: /~~.*~~/.test(s), red: false }));
    }).filter(row => !row.every(c => /^:?-{3,}:?$/.test(c.text) || !c.text));
}
let embeddedNonstandard = [];
function parseRows() {
    const rows = quoteRowsFromPaste(), out = [];
    embeddedNonstandard = [];
    let id = 0;
    const max = Math.max(0, ...rows.map(r => r.length));
    const groups = max > 12 ? [0, 6, 12] : max > 6 ? [0, 6] : [0];
    const active = groups.map(() => '');
    const suffix = groups.map(() => '');
    const lastSummary = new Map();
    let scanTenor = groups.map(() => '');
    for (let ri = 0; ri < rows.length; ri++)
        for (let gi = 0; gi < groups.length; gi++) {
            const v = rows[ri]?.[groups[gi]]?.text?.trim() || '';
            const detected = norm(v);
            if (detected)
                scanTenor[gi] = detected + tenorSuffix(v);
            else if (/^\d{1,2}\/\d{1,2}$/.test(v) && scanTenor[gi])
                lastSummary.set(scanTenor[gi], ri);
        }
    let ri = -1;
    for (const row of rows) {
        ri++;
        for (let gi = 0; gi < groups.length; gi++) {
            const base = groups[gi], cell = (n) => row[base + n] || { text: '', bad: false, red: false };
            const rawLabel = cell(0).text, detected = norm(rawLabel);
            if (detected) {
                active[gi] = detected;
                suffix[gi] = tenorSuffix(rawLabel);
            }
            // A plain date after the final 2W summary starts an embedded on/off quote.
            // Settlement summary rows elsewhere must never be interpreted as on/off.
            const date = nonstandardDate(rawLabel);
            const bidName = cell(1).text.trim(), offerName = cell(5).text.trim();
            // A settlement/maturity date following 2W (e.g. 12/7 for 2W (11/23, 12/7))
            // is NOT an on/off trade. Require an explicit on/off label or date range.
            const explicitOnOff = /on\s*[,/]?\s*off|onoff|val\s*on/i.test(rawLabel);
            const explicitRange = /^\d{1,2}\/\d{1,2}\s*[~\-]\s*\d{1,2}$/.test(rawLabel.trim());
            if (date && (explicitOnOff || explicitRange)) {
                embeddedNonstandard.push(Array.from({ length: 6 }, (_, i) => cell(i)));
                continue;
            }
            const tenor = active[gi];
            if (!tenor)
                continue;
            const isSummary = ri === lastSummary.get(tenor + suffix[gi]) && /^\d{1,2}\/\d{1,2}$/.test(rawLabel);
            if (/^\d{1,2}\/\d{1,2}$/.test(rawLabel) && !isSummary)
                continue;
            if (/^#N\/A$/i.test(cell(1).text) || /^#N\/A$/i.test(cell(5).text))
                continue;
            for (const [side, n, p] of [['bid', 1, 2], ['offer', 5, 4]]) {
                const name = cell(n).text, price = parsePrice(cell(p).text);
                if (!name || price === null || name === '#N/A')
                    continue;
                out.push({ id: id++, tenor: tenor + suffix[gi], side, name, price, size: extractSize(name, tenor + suffix[gi]), bad: cell(n).bad || cell(p).bad, red: !!(cell(n).red || cell(p).red), summary: isSummary });
            }
        }
    }
    return out;
}
function regularSize(tenor) {
    const t = tenor.toUpperCase().replace(/^DF\s+/, '').split('*')[0].replace(/\[.*$/, '');
    if (/^(?:O\/N|T\/N|S\/N|\d+D|[12]W)$/.test(t))
        return 100;
    if (/^\d+W$/.test(t))
        return 50; // 3W and other intermediate dates: provisional 1M band
    const m = t.match(/^(\d+)([MY])$/);
    if (m) {
        const months = Number(m[1]) * (m[2] === 'Y' ? 12 : 1);
        return months >= 6 ? 10 : months >= 1 ? 50 : 100;
    }
    return 100;
}
function extractSize(s, tenor = '') {
    // Explicit numeric-only quote names MUST retain their numeric size, even
    // if that number happens to equal or exceed the regular-size threshold.
    // A bare institution name means regular; an 's' name means small.
    const clean = s.trim().replace(/\([^)]*\)/g, '').trim();
    if (!clean)
        return '';
    const parts = clean.split(/[\s,;]+|\s*(?:\+|&|\/|\bor\b)\s*/i).filter(Boolean);
    const sizes = parts.map(part => {
        const num = part.match(/(\d+(?:\.\d+)?)\s*(?:mio|m|백만)?$/i);
        if (num)
            return num[1];
        if (/[sｓ]$/i.test(part))
            return 's';
        return '';
    });
    // A regular (unmarked) institution on the same side takes precedence.
    if (sizes.some(x => x === ''))
        return '';
    // An explicit small institution takes precedence over numeric-only names.
    if (sizes.includes('s'))
        return 's';
    const amount = sizes.reduce((a, b) => a + Number(b), 0);
    return sizes.length ? String(amount) : '';
}
let marQuotes = [], marDate = '';
let lateMarQuotes = [], lateMarDate = '';
function kstNow() { const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()); const v = (x) => p.find(a => a.type === x)?.value || ''; return { date: v('year') + '-' + v('month') + '-' + v('day'), hour: Number(v('hour')), minute: Number(v('minute')) }; }
function marDateValue(s) {
    const t = s.trim(), m = t.match(/(\d{1,2})[-\/. ]([A-Za-z]{3}|\d{1,2})[-\/. ](\d{4})/);
    if (m) {
        const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
        const mm = /^\d+$/.test(m[2]) ? Number(m[2]) : months.indexOf(m[2].toUpperCase()) + 1;
        return mm > 0 && mm < 13 ? m[3] + '-' + String(mm).padStart(2, '0') + '-' + m[1].padStart(2, '0') : '';
    }
    return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : '';
}
function marGrid(inputId) {
    const root = $(inputId), table = root.querySelector('table');
    if (!table)
        return (root.innerText || '').split(/\r?\n/).map(l => l.split('\t').map(t => ({ text: t.trim(), bad: false })));
    const grid = [];
    Array.from(table.querySelectorAll('tr')).forEach((tr, ri) => {
        grid[ri] ?? (grid[ri] = []);
        let ci = 0;
        Array.from(tr.children).filter(c => /^(TD|TH)$/.test(c.tagName)).forEach(c => {
            var _a;
            while (grid[ri][ci])
                ci++;
            const span = Math.max(1, Number(c.getAttribute('colspan') || 1)), rows = Math.max(1, Number(c.getAttribute('rowspan') || 1));
            for (let y = 0; y < rows; y++) {
                grid[_a = ri + y] ?? (grid[_a] = []);
                for (let x = 0; x < span; x++)
                    grid[ri + y][ci + x] = { text: x === 0 && y === 0 ? (c.textContent || '').trim() : '', bad: badCell(c) };
            }
            ci += span;
        });
    });
    return grid;
}
function parseMar() {
    const rows = marGrid('marPaste');
    marQuotes = [];
    marDate = '';
    for (const row of rows)
        for (const cell of row) {
            const d = marDateValue(cell.text);
            if (d && !marDate)
                marDate = d;
        }
    // Maturity sheet layout: value | bid name | bid price | bid qty | offer price | offer name | offer qty
    // Some pasted sheets have merged title rows. Only rows with both a name and a numeric quote are counted.
    for (const row of rows) {
        const cells = row.map(c => c || { text: '', bad: false });
        const candidates = [['bid', 1, 2], ['offer', 5, 4]];
        for (const [side, n, p] of candidates) {
            const name = cells[n]?.text?.trim() || '', price = parsePrice(cells[p]?.text || '');
            if (!name || price === null || /^(?:#N\/A|name|bid|offer|수량)$/i.test(name))
                continue;
            marQuotes.push({ side, name, price, bad: !!(cells[n]?.bad || cells[p]?.bad) });
        }
    }
    $('marStatus').textContent = marQuotes.length + '개 마 호가 감지' + (marDate ? ' · Spot Value ' + marDate + ' · 거래일 ' + businessDayShift(marDate, -2) : ' · Value 날짜 미확인') + ' · 결제일 T+2 기준(주말 제외, 공휴일 별도 확인) · 취소선/기관명을 확인하세요.';
    renderQuotes();
}
function nextBusinessDate(d) { const dt = new Date(d + 'T12:00:00Z'); do {
    dt.setUTCDate(dt.getUTCDate() + 1);
} while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6); return dt.toISOString().slice(0, 10); }
function businessDayShift(date, days) { const dt = new Date(date + 'T12:00:00Z'); let left = Math.abs(days); while (left > 0) {
    dt.setUTCDate(dt.getUTCDate() + (days < 0 ? -1 : 1));
    if (dt.getUTCDay() !== 0 && dt.getUTCDay() !== 6)
        left--;
} return dt.toISOString().slice(0, 10); }
function marLabelFor(valueDate) {
    const now = kstNow();
    if (!valueDate)
        return '마 (결제일 확인 필요)';
    // Sheet VALUE is spot settlement (T+2), not the maturity trade date.
    const tradeDate = businessDayShift(valueDate, -2);
    const afterClose = now.hour > 15 || (now.hour === 15 && now.minute >= 30);
    if (tradeDate === now.date)
        return now.hour < 9 ? 'Spot Mar' : '늦은 마';
    if (tradeDate === nextBusinessDate(now.date)) {
        if (afterClose)
            return 'Spot Mar';
        const weekday = new Date(tradeDate + 'T12:00:00Z').getUTCDay();
        return weekday === 1 ? '월요일 마' : '내일 마';
    }
    const [, m, d] = tradeDate.split('-');
    return '(' + Number(m) + '/' + Number(d) + ') 마';
}
function marLabel() {
    const now = kstNow();
    if (now.hour > 15 || (now.hour === 15 && now.minute >= 30))
        return 'Spot Mar';
    const next = nextBusinessDate(now.date);
    return new Date(next + 'T12:00:00Z').getUTCDay() === 1 ? '월요일 마' : '내일 마';
}
function renderMarLine() {
    const filtered = marQuotes.filter(q => !$('hideBad').checked || !q.bad);
    const bids = filtered.filter(q => q.side === 'bid').sort((a, b) => b.price - a.price);
    const offers = filtered.filter(q => q.side === 'offer').sort((a, b) => a.price - b.price);
    if (!bids.length && !offers.length)
        return '';
    const show = (q) => q ? (q.price === 0 ? 'par' : fmt(q.price)) : '?';
    return marLabel() + '  ' + show(bids[0]) + ' / ' + show(offers[0]);
}
$('parseMar').addEventListener('click', parseMar);
$('clearMar').addEventListener('click', () => { $('marPaste').innerHTML = ''; marQuotes = []; marDate = ''; $('marStatus').textContent = '마거래 시트를 붙여넣으세요.'; renderQuotes(); });
function parseLateMar() {
    const rows = marGrid('lateMarPaste');
    lateMarQuotes = [];
    lateMarDate = '';
    for (const row of rows)
        for (const cell of row) {
            const d = marDateValue(cell.text);
            if (d && !lateMarDate)
                lateMarDate = d;
        }
    for (const row of rows) {
        const cells = row.map(c => c || { text: '', bad: false });
        for (const [side, n, p] of [['bid', 1, 2], ['offer', 5, 4]]) {
            const name = cells[n]?.text?.trim() || '', price = parsePrice(cells[p]?.text || '');
            if (!name || price === null || /^(?:#N\/A|name|bid|offer|수량)$/i.test(name))
                continue;
            lateMarQuotes.push({ side, name, price, bad: !!(cells[n]?.bad || cells[p]?.bad) });
        }
    }
    $('lateMarStatus').textContent = lateMarQuotes.length + '개 당일 마 호가 감지' + (lateMarDate ? ' · Value ' + lateMarDate : '') + ' · 메시지 맨 아래에 배치됩니다.';
    renderQuotes();
}
$('parseLateMar').addEventListener('click', parseLateMar);
$('clearLateMar').addEventListener('click', () => { $('lateMarPaste').innerHTML = ''; lateMarQuotes = []; lateMarDate = ''; $('lateMarStatus').textContent = '당일 마거래 시트를 붙여넣으세요.'; renderQuotes(); });
function renderLateMarLine() {
    const filtered = lateMarQuotes.filter(q => !$('hideBad').checked || !q.bad);
    const bids = filtered.filter(q => q.side === 'bid').sort((a, b) => b.price - a.price), offers = filtered.filter(q => q.side === 'offer').sort((a, b) => a.price - b.price);
    const show = (q) => q ? (q.price === 0 ? 'par' : fmt(q.price)) : '?';
    const label = marLabelFor(lateMarDate);
    return bids.length || offers.length ? label + '  ' + show(bids[0]) + ' / ' + show(offers[0]) : '';
}
function nonstandardDate(raw) {
    const s = raw.trim().replace(/\s*(?:on\s*[,/]?\s*off|onoff|val\s*on\s*[,/]?\s*off)\s*/ig, '').trim();
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\s*[~\-]\s*(\d{1,2})$/);
    if (m) {
        const month = +m[1], day = +m[2];
        if (month < 1 || month > 12 || day < 1 || day > 31)
            return null;
        return { label: month + '/' + day + '~' + Number(m[3]), sort: month * 100 + day };
    }
    m = s.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (m) {
        const month = +m[1], day = +m[2];
        if (month < 1 || month > 12 || day < 1 || day > 31)
            return null;
        return { label: month + '/' + day, sort: month * 100 + day };
    }
    m = s.match(/^((?:\d{1,2}\s*,\s*)+\d{1,2})\/(\d{1,2})$/);
    if (m) {
        const days = m[1].split(',').map(Number), month = +m[2];
        if (month < 1 || month > 12 || days.some(d => d < 1 || d > 31))
            return null;
        return { label: month + '/' + days.join(','), sort: month * 100 + Math.min(...days) };
    }
    return null;
}
function parseNonstandardSheet(input) {
    const rows = input.split(/\r?\n/).map(s => s.split('\t').map(x => x.trim()));
    return parseNonstandardRows(rows);
}
function parseNonstandardRows(rows) {
    const out = [], errors = [];
    for (const row of rows) {
        if (!row.some(Boolean))
            continue;
        const label = (row[0] || '').trim().toUpperCase().replace(/\s+/g, '');
        const specialTenor = /^(?:\d+[DWMY])(?:\*\d+[DWMY])?$/.test(label) ? label : '';
        const date = specialTenor ? { label: specialTenor.toLowerCase(), sort: 0 } : nonstandardDate(row[0] || '');
        if (!date) {
            errors.push(row[0] || '날짜 없음');
            continue;
        }
        const bid = parsePrice(row[2] || ''), offer = parsePrice(row[4] || '');
        const bidName = row[1] || '', offerName = row[5] || '';
        const bidSize = bid !== null ? extractSize(bidName, specialTenor) : '';
        const offerSize = offer !== null ? extractSize(offerName, specialTenor) : '';
        if (bid === null && offer === null) {
            errors.push(date.label + ' (호가 없음)');
            continue;
        }
        out.push({ ...date, bid, offer, bidSize, offerSize });
    }
    out.sort((a, b) => a.sort - b.sort);
    const format = (v) => v === null ? '?' : v === 0 ? 'par' : v > 0 ? '+' + fmt(v) : fmt(v);
    const sizeNote = (q) => {
        const b = q.bidSize, o = q.offerSize;
        if (b && o)
            return ' (' + b + '/' + o + ')';
        if (b)
            return ' (bid ' + b + ')';
        if (o)
            return ' (ofr ' + o + ')';
        return '';
    };
    return { lines: out.map(q => q.label + (/^(?:\d+[dwmy])(?:\*\d+[dwmy])?$/.test(q.label) ? '  ' : ' val on,off  ') + format(q.bid) + ' / ' + format(q.offer) + sizeNote(q)), errors };
}
function renderQuotes() {
    const selected = selections();
    const now = kstNow(), afterClose = now.hour > 15 || (now.hour === 15 && now.minute >= 30);
    const redCount = quotes.filter(q => q.red).length;
    const hasRed = redCount > 0;
    $('parseStatus').textContent = afterClose ? (hasRed ? '15:30 이후 · 빨간색 호가 ' + redCount + '개 인식 · 빨간색만 선택합니다.' : '15:30 이후 · 빨간색 서식이 감지되지 않았습니다. 시트 복사 시 글자색이 전달됐는지 확인하세요. 일반 호가로 자동 대체하지 않습니다.') : '장중 · Bid 최고 / Offer 최저 호가를 선택합니다.';
    $('quoteCount').textContent = quotes.length + ' quotes · ' + quotes.filter(q => q.bad).length + ' bad names';
    $('quoteRows').innerHTML = quotes.length ? quotes.map(q => {
        const best = selected.get(q.tenor + '|' + q.side)?.id === q.id;
        return '<tr class="' + (q.bad ? 'bad ' : '') + (best ? 'best' : '') + '"><td>' + esc(q.tenor) + '</td><td>' + q.side.toUpperCase() + '</td><td>' + esc(q.name) + '</td><td>' + fmt(q.price) + '</td><td>' + esc(q.size || '—') + '</td><td><input aria-label="Bad Name ' + esc(q.name) + '" type="checkbox" data-bad="' + q.id + '" ' + (q.bad ? 'checked' : '') + '></td></tr>';
    }).join('') : '<tr><td colspan="6" class="muted">유효한 호가가 없습니다.</td></tr>';
    const lines = ['(' + $('quoteTime').value.replace(':', ' : ') + ' TP)', '', '   - USD -', ''];
    const rules = readQuoteRules();
    const marLine = renderMarLine();
    const lateLine = renderLateMarLine();
    const topMar = [], bottomMar = [];
    if (marLine) {
        if (/^늦은 마/.test(marLine))
            bottomMar.push(marLine);
        else
            topMar.push(marLine);
    }
    if (lateLine)
        bottomMar.push(lateLine);
    if (topMar.length)
        lines.push(...topMar, '');
    const special = [];
    // Nonstandard value-date messages are entered in their own input; never confuse with maturity VALUE dates.
    const nonstandard = $('nonstandardPaste').value.trim();
    const separate = nonstandard ? nonstandard.split(/\r?\n/).map(s => s.split('\t').map(x => x.trim())) : [];
    const combined = [...embeddedNonstandard.map(r => r.map(c => c.text)), ...separate];
    if (combined.length) {
        const parsed = parseNonstandardRows(combined);
        special.push(...parsed.lines);
        $('nonstandardStatus').textContent = parsed.errors.length ? '확인 필요: ' + parsed.errors.join(', ') : parsed.lines.length + '개 비표준일물 거래를 날짜순으로 정리했습니다.';
    }
    else
        $('nonstandardStatus').textContent = '비표준일물 시트를 붙여넣거나 스왑 시트에 섞어 넣으세요.';
    for (const ten of [...new Set(quotes.map(q => q.tenor))].filter(t => t.includes('*') || !['O/N', 'T/N', 'S/N', '1W', '2W', '1M', '2M', '3M', '6M', '9M', '1Y', '내일마'].includes(t.replace(/\[.*$/, '')))) {
        const b = selected.get(ten + '|bid'), o = selected.get(ten + '|offer');
        if (!b && !o)
            continue;
        const bs = b?.size || '', os = o?.size || '';
        const note = bs && os ? ' (' + bs + '/' + os + ')' : bs ? ' (bid ' + bs + ')' : os ? ' (ofr ' + os + ')' : '';
        special.push((/^\d+\*\d+$/.test(ten) ? 'df ' : '') + ten.toLowerCase() + '  ' + (b ? fmt(b.price) : '?') + ' / ' + (o ? fmt(o.price) : '?') + note);
    }
    const ordinary = [...new Set(quotes.map(q => q.tenor))].filter(t => ['O/N', 'T/N', 'S/N', '1W', '2W', '1M', '2M', '3M', '6M', '9M', '1Y'].includes(t.replace(/\[.*$/, '')));
    const order = ['O/N', 'T/N', 'S/N', '1W', '2W', '1M', '2M', '3M', '6M', '9M', '1Y'];
    ordinary.sort((a, b) => order.indexOf(a.replace(/\[.*$/, '')) - order.indexOf(b.replace(/\[.*$/, '')));
    const standardLines = [];
    for (const ten of ordinary) {
        const b = selected.get(ten + '|bid'), o = selected.get(ten + '|offer');
        if (!b && !o)
            continue;
        const rule = rules[ten] || {};
        // Old manual overrides must not invent small size on a regular quote.
        const bs = b?.size || '', os = o?.size || '';
        let note = '';
        if (bs === 's' && os === 's')
            note = ' (s/s)';
        else if (bs === 's' && os && os !== 's')
            note = ' (s/' + os + ')';
        else if (os === 's' && bs && bs !== 's')
            note = ' (' + bs + '/s)';
        else if (bs === 's')
            note = ' (bid s)';
        else if (os === 's')
            note = ' (ofr s)';
        else if (bs.startsWith('s+') && os)
            note = ' (' + bs + '/' + (os || '') + ')';
        else if (os.startsWith('s+') && bs)
            note = ' (' + bs + '/' + os + ')';
        else if (bs.startsWith('s+'))
            note = ' (bid ' + bs + ')';
        else if (os.startsWith('s+'))
            note = ' (ofr ' + os + ')';
        else if (bs && os)
            note = ' (' + bs + '/' + os + ')';
        else if (bs && bs !== 's' && !os)
            note = ' (bid ' + bs + ')';
        else if (os && os !== 's' && !bs)
            note = ' (ofr ' + os + ')';
        if (ten.startsWith('T/N')) {
            const small = (v) => v === 's' || v.startsWith('s+') || (v !== '' && Number(v) < regularSize(ten));
            if (small(bs) && small(os))
                note = ' (' + bs + '/' + os + ')';
            else if (small(bs))
                note = ' (bid ' + bs + ')';
            else if (small(os))
                note = ' (ofr ' + os + ')';
            else
                note = '';
        }
        standardLines.push(ten.toLowerCase().padEnd(6) + ' ' + (b ? (b.price === 0 ? 'par' : fmt(b.price)) : '?') + ' / ' + (o ? (o.price === 0 ? 'par' : fmt(o.price)) : '?') + note);
    }
    // Chronological ordering by the START of each swap period, not by input order.
    // 2W*1M starts at 2 weeks; 2*3 DF starts at 2 months.
    const tenorStartDays = (line) => {
        const t = line.trim().toUpperCase().replace(/^DF\s+/, '').split(/\s+/)[0];
        const short = { 'O/N': 0, 'T/N': 1, 'S/N': 2 };
        if (t in short)
            return short[t];
        if (/^\d{1,2}\/\d{1,2}/.test(t))
            return 0.5;
        const part = t.split('*')[0];
        const m = part.match(/^(\d+)([DWMY])?$/);
        if (!m)
            return 999999;
        const n = Number(m[1]);
        return n * ({ D: 1, W: 7, M: 30, Y: 365 }[m[2] || 'M']);
    };
    special.sort((a, b) => tenorStartDays(a) - tenorStartDays(b));
    if (special.length)
        lines.push(...special, '');
    if (standardLines.length)
        lines.push(...standardLines, '');
    if (bottomMar.length)
        lines.push('', ...bottomMar);
    $('quoteOutput').textContent = lines.length > 4 ? applyFixes(lines.join('\n')) : '분석 가능한 호가가 없습니다.';
}
// v5 intentionally does not import old global tenor overrides: prices must never leak to a new sheet.
const fixKey = 'fx_quote_fix_scoped_v5';
function getFixes() { try {
    return JSON.parse(localStorage.getItem(fixKey) || '[]');
}
catch {
    return [];
} }
function fixMatches(line, tenor) { return line.trim().toLowerCase().startsWith(tenor.toLowerCase() + ' ') || line.trim().toLowerCase() === tenor.toLowerCase(); }
function applyFixes(message) {
    const lines = message.split('\n');
    const source = quotePasteSignature();
    for (const f of getFixes().filter(f => !!source && f.source === source)) {
        const i = lines.findIndex(l => fixMatches(l, f.tenor));
        if (f.line === null) {
            if (i >= 0)
                lines.splice(i, 1);
        }
        else if (i >= 0)
            lines[i] = f.line;
        else
            lines.push(f.line);
    }
    return lines.join('\n');
}
function fixSay(role, msg) {
    const node = document.createElement('div');
    node.className = 'fix-bubble ' + role;
    const tag = document.createElement('strong');
    tag.textContent = role === 'user' ? 'YOU' : 'DESK FIX';
    const body = document.createElement('span');
    body.textContent = msg;
    node.append(tag, body);
    $('fixMessages').append(node);
    $('fixMessages').scrollTop = $('fixMessages').scrollHeight;
}
function saveFixRule(tenor, line) {
    const source = quotePasteSignature();
    if (!source)
        return;
    const list = getFixes().filter(x => !(x.source === source && x.tenor.toLowerCase() === tenor.toLowerCase()));
    list.push({ tenor, line, source });
    localStorage.setItem(fixKey, JSON.stringify(list.slice(-300)));
    $('fixSaved').textContent = list.length + '개 수정 규칙 저장';
}
function sendFix() {
    const input = $('fixInput'), feedback = input.value.trim();
    if (!feedback)
        return;
    input.value = '';
    fixSay('user', feedback);
    const before = $('quoteOutput').innerText || $('quoteOutput').textContent || '';
    if (/^(?:되돌리기|undo)$/i.test(feedback)) {
        const prev = sessionStorage.getItem('fx_fix_previous');
        if (prev !== null) {
            $('quoteOutput').textContent = prev;
            sessionStorage.removeItem('fx_fix_previous');
            fixSay('assistant', '직전 메시지로 되돌렸어요.');
        }
        return;
    }
    if (/^(?:규칙 초기화|수정 규칙 초기화)$/.test(feedback)) {
        localStorage.removeItem(fixKey);
        $('fixSaved').textContent = '0개 수정 규칙 저장';
        fixSay('assistant', '저장된 수정 규칙을 초기화했어요.');
        return;
    }
    const lines = before.split('\n');
    let changed = 0;
    const validTenor = /^(?:df\s+)?(?:\d+\*\d+|\d+[mwy]|[ots]\/n(?:\[\d+d?\])?|내일 마|늦은 마|월요일 마|spot mar|\d{1,2}\/\d{1,2}[^ ]* val on,off)$/i;
    const identify = (line) => line.trim().match(/^((?:df\s+)?(?:\d+\*\d+|\d+[mwy]|[ots]\/n(?:\[\d+d?\])?|내일 마|늦은 마|월요일 마|spot mar|\d{1,2}\/\d{1,2}[^ ]* val on,off))(?=\s|$)/i)?.[1] || '';
    const normalize = (t) => t.trim().toLowerCase().replace(/^df\s+/, '');
    const quote = /^([+-]?(?:\d+(?:\.\d+)?|par)|\?)\s*\/\s*([+-]?(?:\d+(?:\.\d+)?|par)|\?)(?:\s*\((s\/s|bid\s+(?:s|\d+(?:\.\d+)?)|ofr\s+(?:s|\d+(?:\.\d+)?)|(?:s|\d+(?:\.\d+)?)\s*\/\s*(?:s|\d+(?:\.\d+)?))\))?/i;
    for (const raw of feedback.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
        const deletion = raw.match(/^(.+?)\s*(?:줄\s*)?(?:삭제|지워줘|빼줘)$/);
        if (deletion) {
            const t = normalize(deletion[1]);
            const i = lines.findIndex(l => normalize(identify(l)) === t);
            if (i >= 0) {
                lines.splice(i, 1);
                saveFixRule(identify(before.split('\n').find(l => normalize(identify(l)) === t) || '') || deletion[1], null);
                changed++;
            }
            continue;
        }
        const ten = identify(raw.replace(/^(?:정답은|이렇게|다음과 같이|수정:)\s*/, ''));
        if (!ten || !validTenor.test(ten))
            continue;
        const rest = raw.slice(raw.toLowerCase().indexOf(ten.toLowerCase()) + ten.length).trim().replace(/^(?:은|는|을|를|:|=|→|->)\s*/, '');
        const match = rest.match(quote);
        if (!match)
            continue;
        const canonical = (ten.match(/^\d+\*\d+$/) ? 'df ' : '') + ten;
        const corrected = canonical + '  ' + match[1] + ' / ' + match[2] + (match[3] ? ' (' + match[3] + ')' : '');
        const i = lines.findIndex(l => normalize(identify(l)) === normalize(ten));
        if (i >= 0)
            lines[i] = corrected;
        else
            lines.push(corrected);
        saveFixRule(ten, corrected);
        changed++;
    }
    const source = quotePasteSignature();
    const answer = lines.join('\n');
    const saved = new Date().toLocaleString('ko-KR');
    // Preserve both structured correction and original feedback in Correction Studio.
    const feedbackList = JSON.parse(localStorage.getItem('fx_quote_feedback_v1') || '[]');
    feedbackList.push(feedback);
    localStorage.setItem('fx_quote_feedback_v1', JSON.stringify(feedbackList.slice(-100)));
    if (changed) {
        sessionStorage.setItem('fx_fix_previous', before);
        $('quoteOutput').textContent = answer;
        if (source) {
            const examples = trainingExamples().filter(x => x.source !== source);
            examples.unshift({ source, answer, saved });
            localStorage.setItem('fx_quote_examples_v1', JSON.stringify(examples.slice(0, 30)));
            renderTrainingExamples();
            const sheet = $('exampleSheet'), expected = $('exampleAnswer');
            sheet.textContent = $('paste').innerText || $('paste').textContent || '';
            expected.textContent = answer;
        }
        fixSay('assistant', changed + '개 호가를 현재 시트에서 수정했어요. 새 시트에는 이 가격을 고정 적용하지 않습니다. 3번 탭에 정답 예시를 저장했지만, 새로운 일반 규칙을 자동 학습하는 기능은 아직 없습니다.');
    }
    else {
        fixSay('assistant', '피드백을 기록했지만 자동 수정 가능한 형식이 아니에요. 이 챗봇은 아직 자유로운 설명에서 프로그램 규칙을 스스로 수정하지 못합니다. 현재 시트의 호가를 고치려면 ‘t/n -3.5 / ? 로 고쳐줘’처럼 입력해 주세요.');
    }
}
$('fixSend').addEventListener('click', sendFix);
$('fixInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendFix();
} });
$('fixSaved').textContent = getFixes().length + '개 수정 규칙 저장';
fixSay('assistant', '틀린 호가를 알려주세요. 예: 2m ? / -225 (ofr s)로 고쳐줘');
function readQuoteRules() {
    try {
        return JSON.parse(localStorage.getItem('fx_quote_rules_v1') || '{}');
    }
    catch {
        return {};
    }
}
function saveQuoteRules(r) {
    localStorage.setItem('fx_quote_rules_v1', JSON.stringify(r));
}
function renderRuleList() {
    const rules = readQuoteRules();
    $('ruleList').innerHTML = Object.keys(rules).length ? Object.entries(rules).map(([ten, r]) => '<div class="rule-entry"><strong>' + esc(ten) + '</strong> · Bid ' + esc(r.bidSize || '자동') + ' / Offer ' + esc(r.offerSize || '자동') + ' <button data-rule-delete="' + esc(ten) + '">삭제</button></div>').join('') : '저장된 수정 규칙이 없습니다.';
}
/* retired overrides
$('saveRule').addEventListener('click',()=>{
 const ten=($('ruleTenor') as HTMLSelectElement).value;
 const bid=($('ruleBid') as HTMLInputElement).value.trim().toLowerCase();
 const offer=($('ruleOffer') as HTMLInputElement).value.trim().toLowerCase();
 if(!ten||(!bid&&!offer)){toast('테너와 수정할 수량을 입력하세요');return}
 if(![bid,offer].every(v=>!v||v==='s'||/^\d+(?:\.\d+)?$/.test(v))){toast('수량은 s 또는 숫자로 입력하세요');return}
 const rules=readQuoteRules();
 rules[ten]={bidSize:bid||undefined,offerSize:offer||undefined};
 saveQuoteRules(rules);renderRuleList();renderQuotes();
 $('ruleStatus').textContent=ten+' 수정 규칙을 이 브라우저에 저장했습니다. Quote Board 메시지에 즉시 적용됩니다.';
});
$('ruleList').addEventListener('click',e=>{
 const target=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-rule-delete]');
 if(!target)return;
 const rules=readQuoteRules();delete rules[target.dataset.ruleDelete||''];saveQuoteRules(rules);renderRuleList();renderQuotes();
});
renderRuleList();
*/
$('quoteRows').addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.bad) {
        const q = quotes.find(x => x.id === Number(t.dataset.bad));
        if (q)
            q.bad = t.checked;
        renderQuotes();
    }
});
$('parse').addEventListener('click', () => {
    setKoreanQuoteTime();
    quotes = parseRows();
    renderQuotes();
    $('parseStatus').textContent =
        quotes.length +
            '개 호가를 추출했습니다. 테너와 취소선 여부를 반드시 검토하세요.';
});
$('hideBad').addEventListener('change', renderQuotes);
$('nonstandardPaste').addEventListener('input', renderQuotes);
function setKoreanQuoteTime() { const now = new Date(), parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now); $('quoteTime').value = parts; $('quoteTimeDisplay').textContent = parts + ' KST'; }
setKoreanQuoteTime();
$('quoteTime').addEventListener('change', renderQuotes);
$('clearPaste').addEventListener('click', () => {
    $('paste').innerHTML = '';
    quotes = [];
    renderQuotes();
    $('parseStatus').textContent = '초기화했습니다.';
});
$('demo').addEventListener('click', () => {
    $('paste').innerHTML =
        '<table><tr><td>1M</td><td>왕농</td><td>-120</td><td></td><td>-80</td><td>왕농</td></tr><tr><td></td><td>왕s 신월50</td><td>-105</td><td></td><td>-90</td><td>왕s 벤홍50</td></tr><tr><td></td><td><s>왕s bad50</s></td><td><s>-95</s></td><td></td><td></td><td></td></tr><tr><td>T/N</td><td>국주50</td><td>-4</td><td></td><td></td><td></td></tr></table>';
    $('parse').click();
});
async function copy(id) {
    try {
        await navigator.clipboard.writeText($(id).textContent || '');
        toast('클립보드에 복사했어요');
    }
    catch {
        toast('복사 권한을 확인해 주세요');
    }
}
$('copyQuote').addEventListener('click', () => void copy('quoteOutput'));
const value = (id) => ($(id).value || '').trim();
const md = (s) => {
    const [y, m, d] = s.split('-');
    return m.replace(/^0/, '') + '/' + d.replace(/^0/, '');
};
const cfmMonthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const formatCfmDateRange = (start, end) => {
    const parts = (s) => {
        const [year, month, day] = s.split('-').map(Number);
        return { year, month: cfmMonthNames[month - 1], day: String(day).padStart(2, '0') };
    };
    const a = parts(start), b = parts(end);
    return a.day + ' ' + a.month + ' ' + a.year + ' - ' + b.day + ' ' + b.month + ' ' + b.year;
};
const formatCfmRate = (raw) => Number(raw).toFixed(3).replace(/(\.\d{2})0$/, '$1');
const formatFarRate = (raw) => Number(raw).toFixed(4).replace(/(\.\d{2,}?)0+$/, '$1');
const cfmInstitution = (name) => {
    const original = String(name || '').trim();
    const key = original.replace(/\s+/g, '').toUpperCase();
    const names = {
        'CACIB': 'CACIB SL',
        'IM뱅크': 'IM BANK SL',
        'KB': 'KOOKMIN SL',
        'KOOKMIN': 'KOOKMIN SL',
        'KB증권': 'KB SECURITIES SL',
        '키움': 'KIWOOM SL',
        'MS': 'MORGAN SL',
        '전북은행': 'JEONBUK SL',
        '유안타': 'YUANTA SL',
        '삼성': 'SAMSUNG SL',
        '신금투': 'SHINHAN SECURITIES SL',
        '신영': 'SHINYOUNG SL',
        '하나금투': 'HANA SECURITIES SL',
        '한국투자': 'KOREA INVESTMENT SL',
        '한화': 'HANWHA SL',
        'IBK증권': 'IBK SECURITIES SL',
        '현대차증권': 'HMSC SL'
    };
    const mapped = names[key] || original.toUpperCase();
    return /\sSL$/i.test(mapped) ? mapped : mapped + ' SL';
};

    const institutionNames = {
        '키움': 'KIWOOM',
        '전북': 'JEONBUK',
        '유안타': 'YUANTA',
        '삼성': 'SAMSUNG',
        '신금투': 'SHIV',
        '신영': 'SHINYOUNG',
        '하나금투': 'HANA SEC',
        '한국투자': 'KIS',
        '한화': 'HANWHA',
        '현대차증권': 'HM SEC',
        'KB': 'KB BANK',
        'IBK': 'IBK BANK',
        'KB증권': 'KB SEC',
        'SK증권': 'SK SEC',
        '전북은행': 'JEONBUK',
        'IM뱅크': 'IM',
        'DBFI': 'DB SEC',
        'HANA': 'HANA BANK',
        'IBK증권': 'IBK SEC',
    };

    const messageInstitution = (name) => {
        const original = String(name || '').trim();
        return institutionNames[original] || original.toUpperCase();
    };


function makeTicket(e) {
    e?.preventDefault();
    const form = $('ticketForm');
    if (!form.reportValidity())
        return;
    const start = value('tStart'), end = value('tEnd'), near = Number(value('tNear')), far = Number(value('tFar')), point = Number(value('tPoint')), amount = Number(value('tAmount')), fee = Number(value('tFee')), oppositeFee = Number(value('tOppositeFee'));
    if (start >= end) {
        $('ticketStatus').textContent = '시작일이 종료일보다 빨라야 합니다.';
        return;
    }
    if (amount <= 0 || fee < 0 || oppositeFee < 0) {
        $('ticketStatus').textContent = '수량과 수수료를 확인해 주세요.';
        return;
    }
    const delta = (far - near) * 100;
    const warning = Math.abs(delta - point) > 0.015
        ? '주의: (Far−Near)×100 = ' +
            delta.toFixed(2) +
            '전으로 입력 Swap Point ' +
            point +
            '전과 다릅니다. 단위를 확인하세요.'
        : '환율 차이와 스왑포인트가 일치합니다 (1전 = 0.01원 가정).';
    $('ticketStatus').textContent = warning;
    const pointText = point === 0 ? 'PAR' : point > 0 ? '+' + point : String(point);
    const header = value('tTenor') + ' (' + md(start) + '~' + md(end) + ', @' + pointText + ') ';
    // Translate only the approved Korean institution names
    const instA = messageInstitution(value('tA'));
    const instB = messageInstitution(value('tB'));
    const side = value('tSide').toUpperCase(), opposite = side === 'S/B' ? 'B/S' : 'S/B';
    const nearText = value('tNear').trim();
    const farText = formatFarRate(value('tFar'));
    const build = (who, action, other, sideFee, currency) => header + who + ' ' + action + ' USD ' + amount + ' MIO WITH ' + other + ' AT ' + nearText + ' N ' + farText + '\n\nFEE ' + sideFee.toLocaleString('en-US') + ' ' + (currency === 'USD' ? 'USD' : 'WON');
    ticketText = build(instA, side, instB, fee, value('tFeeCurrency'));
    $('ticketOutput').textContent = ticketText;
    $('ticketOutputOpposite').textContent = build(instB, opposite, instA, oppositeFee, value('tOppositeFeeCurrency'));
    const cfmSide = side === 'B/S' ? 'BUY/SELL' : 'SELL/BUY';
    const oppositeCfmSide = side === 'B/S' ? 'SELL/BUY' : 'BUY/SELL';
    const cfmRates = '\nAT ' + formatCfmRate(value('tNear')) + ' AND ' +
        farText + '\nVAL ' + formatCfmDateRange(start, end) + '\n\nTHESE DEALS ARE DELIVERABLE TRADES\nTHK VM';
    const cfmHeader = 'HIHI\nTO CFM\n\n';
    const cfmText = cfmHeader +
        cfmInstitution(value('tA')) + ' ' + cfmSide + ' USD ' + amount + ' MIO AGST KRW WITH ' +
        cfmInstitution(value('tB')) + cfmRates;
    const cfmTextOpposite = cfmHeader +
        cfmInstitution(value('tB')) + ' ' + oppositeCfmSide + ' USD ' + amount + ' MIO AGST KRW WITH ' +
        cfmInstitution(value('tA')) + cfmRates;
    $('ticketCfmOutput').textContent = cfmText;
    $('ticketCfmOutputOpposite').textContent = cfmTextOpposite;
    ticketData = {
        tenor: value('tTenor'),
        start,
        end,
        point: value('tPoint'),
        institution: value('tA'),
        counterparty: value('tB'),
        side: value('tSide'),
        amount: String(amount),
        near: String(near),
        far: String(far),
        fee: String(fee),
        oppositeFee: String(oppositeFee),
        message: ticketText,
    };
}
function parseTradeDate(raw) {
    const s = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s))
        return s;
    const m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3}|\d{1,2})[-\/ ](\d{4})$/);
    if (!m)
        return '';
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const month = /^\d+$/.test(m[2]) ? Number(m[2]) : months.indexOf(m[2].toUpperCase()) + 1;
    if (month < 1 || month > 12 || Number(m[1]) < 1 || Number(m[1]) > 31)
        return '';
    const date = m[3] + '-' + String(month).padStart(2, '0') + '-' + m[1].padStart(2, '0');
    const d = new Date(date + 'T12:00:00');
    return Number.isNaN(d.getTime()) || d.getUTCDate() !== Number(m[1]) ? '' : date;
}
function oldPastedTicketCells() {
    const root = $('ticketPaste');
    const table = root.querySelector('table');
    if (table) {
        const row = table.querySelector('tr');
        if (row)
            return Array.from(row.children).flatMap(el => Array.from({ length: Math.max(1, Number(el.getAttribute('colspan') || 1)) }, (_, i) => i === 0 ? (el.textContent || '').trim() : ''));
    }
    const text = root.innerText || root.textContent || '';
    return text.split(/\r?\n/).find(line => line.includes('\t'))?.split('\t').map(s => s.trim()) || text.split(/\t/).map(s => s.trim());
}
function oldFillTicketFromSheet() {
    const c = pastedTicketCells();
    $('ticketStages').style.display = 'none';
    ticketText = '';
    if (c.length < 17) {
        $('ticketParseStatus').textContent = '열이 부족합니다. 셀 하나가 아니라 거래 행 전체를 복사해 주세요. (' + c.length + '열 감지)';
        return;
    }
    const tenor = norm(c[2]) || c[2].toUpperCase(), point = parsePrice(c[5]), amount = parsePrice(c[6]), near = parsePrice(c[7]), far = parsePrice(c[8]);
    const start = parseTradeDate(c[15]), end = parseTradeDate(c[16]);
    const fee = parsePrice(c[12]) ?? parsePrice(c[19] || '');
    if (!['TN', 'ON', 'SN', '1W', '1M', '2M', '3M', '6M', '9M', '1Y'].includes(tenor) || !c[3] || !c[4] || point === null || amount === null || amount <= 0 || near === null || far === null || fee === null || fee < 0 || !start || !end) {
        $('ticketParseStatus').textContent = '필수 열을 읽지 못했습니다. 테너(C), 기관(D/E), 포인트(F), 수량(G), 환율(H/I), 수수료(M), 날짜(P/Q)를 확인해 주세요.';
        return;
    }
    const mapping = { tTenor: tenor, tPoint: String(point), tA: c[3].replace(/^\*/, '').trim(), tB: c[4].replace(/^\*/, '').trim(), tAmount: String(amount), tNear: String(near), tFar: String(far), tFee: String(fee), tOppositeFee: String(parsePrice(c[14]) ?? fee), tStart: start, tEnd: end };
    for (const [id, v] of Object.entries(mapping))
        $(id).value = v;
    ticketText = '';
    $('ticketParseStatus').textContent = 'STEP 1 완료: ' + c.length + '개 열에서 거래 정보를 추출했습니다. STEP 2에서 S/B 방향과 기관, 수수료를 확인하세요. 수정 시 STEP 3 메시지가 즉시 갱신됩니다.';
    $('ticketStages').style.display = 'grid';
    makeTicket();
}
function pastedTicketCells() {
    const root = $('ticketPaste'), table = root.querySelector('table');
    if (table) {
        const row = table.querySelector('tr');
        if (row)
            return Array.from(row.children).flatMap(el => Array.from({ length: Math.max(1, Number(el.getAttribute('colspan') || 1)) }, (_, i) => i === 0 ? (el.textContent || '').trim() : ''));
    }
    const raw = (root.innerText || root.textContent || '').trim(), first = raw.split(/\r?\n/).find(x => x.trim()) || '';
    if (first.includes('\t'))
        return first.split('\t').map(x => x.trim());
    if (first.startsWith('|'))
        return first.replace(/^\|/, '').replace(/\|$/, '').split('|').map(x => x.trim());
    return first.split(/\s{2,}/).map(x => x.trim());
}
function fillTicketFromSheet() {
    const cells = pastedTicketCells();
    $('ticketStages').style.display = 'none';
    ticketText = '';
    if (!cells.some(x => x.trim())) {
        $('ticketParseStatus').textContent = '거래 행을 붙여넣어 주세요.';
        return;
    }
    const validTenor = (x) => /^(?:TN|ON|SN|T\/N|O\/N|S\/N|\d+[DWMY]|(?:DF\s*)?\d+[DWMY]?\s*\*\s*\d+[DWMY]?(?:\s*DF)?)$/i.test(x.trim());
    const tenorIndex = cells.findIndex(validTenor);
    const dateIndices = cells.map((x, i) => parseTradeDate(x) ? i : -1).filter(i => i >= 0);
    // Detect known relative column layout, even if the copied selection begins at B, C, or later.
    let offset = tenorIndex >= 0 ? tenorIndex - 2 : null;
    if (offset === null && dateIndices.length >= 2)
        offset = dateIndices[0] - 15;
    if (offset === null) {
        const fxPair = cells.findIndex((x, i) => { const v = parsePrice(x), n = parsePrice(cells[i + 1] || ''); return v !== null && n !== null && v > 100 && v < 3000 && n > 100 && n < 3000 && Math.abs(v - n) < 20; });
        if (fxPair >= 0)
            offset = fxPair - 7;
    }
    if (offset === null) {
        $('ticketParseStatus').textContent = '테너·결제일·환율 위치를 확인할 수 없습니다. 가능한 거래 행 전체를 복사해 주세요.';
        return;
    }
    const c = (i) => cells[i + offset] || '';
    const raw = norm(c(2)) || c(2).toUpperCase();
    const tenor = { 'T/N': 'TN', 'O/N': 'ON', 'S/N': 'SN' }[raw] || raw;
    const point = parsePrice(c(5)), amount = parsePrice(c(6)), near = parsePrice(c(7)), far = parsePrice(c(8));
    const start = parseTradeDate(c(15)), end = parseTradeDate(c(16));
    const sbFee = parsePrice(c(12)), bsFee = parsePrice(c(14));
    const side = value('tSide').toUpperCase(), fee = side === 'B/S' ? bsFee : sbFee, oppositeFee = side === 'B/S' ? sbFee : bsFee;
    const aName = c(3).replace(/^\*/, '').trim(), bName = c(4).replace(/^\*/, '').trim();
    const currencyFor = (name, v) => /\bSSBT\b|STATE\s*STREET|스테이트스트리트/i.test(name) ? 'USD' : v !== null && v > 0 && v < 10000 ? 'USD' : 'KRW';
    const mapping = { tTenor: tenor, tPoint: point === null ? '' : String(point), tA: aName, tB: bName, tAmount: amount === null ? '' : String(amount), tNear: near === null ? '' : c(7).trim().replace(/,/g, ''), tFar: far === null ? '' : c(8).trim().replace(/,/g, ''), tFee: fee === null ? '' : String(fee), tOppositeFee: oppositeFee === null ? '' : String(oppositeFee), tFeeCurrency: currencyFor(aName, fee), tOppositeFeeCurrency: currencyFor(bName, oppositeFee), tStart: start, tEnd: end };
    for (const [id, v] of Object.entries(mapping))
        $(id).value = v;
    $('ticketStages').style.display = 'grid';
    const missing = [];
    if (!validTenor(tenor))
        missing.push('테너');
    if (!aName || !bName)
        missing.push('기관명');
    if (point === null)
        missing.push('스왑포인트');
    if (amount === null || amount <= 0)
        missing.push('수량');
    if (near === null || far === null)
        missing.push('환율');
    if (sbFee === null || bsFee < 0)
        missing.push('S/B 수수료');
    if (bsFee === null || bsFee < 0)
        missing.push('B/S 수수료');
    if (!start || !end)
        missing.push('결제일');
    if (missing.length) {
        $('ticketOutput').textContent = '확인이 필요한 항목을 입력하면 메시지가 생성됩니다.';
        $('ticketOutputOpposite').textContent = '확인이 필요한 항목을 입력하면 반대편 메시지가 생성됩니다.';
        $('ticketCfmOutput').textContent = '확인이 필요한 항목을 입력하면 TO CFM 메시지가 생성됩니다.';
        $('ticketCfmOutputOpposite').textContent = '확인이 필요한 항목을 입력하면 반대편 TO CFM 메시지가 생성됩니다.';
        $('ticketParseStatus').textContent = '일부 추출 완료 (' + cells.length + '칸, 시작 열 자동 인식) · 확인 필요: ' + missing.join(', ') + '. 아래에서 수정해 주세요.';
    }
    else {
        $('ticketParseStatus').textContent = '자동 추출 완료 (' + cells.length + '칸, 시작 열 자동 인식). 기관별 방향·수수료 통화를 확인하세요.';
        makeTicket();
    }
}
$('parseTicket').addEventListener('click', fillTicketFromSheet);
$('ticketPaste').addEventListener('paste', (event) => { const raw = event.clipboardData?.getData('text/plain'); if (raw) {
    event.preventDefault();
    $('ticketPaste').textContent = raw;
    fillTicketFromSheet();
}
else
    setTimeout(fillTicketFromSheet, 50); });
$('ticketPaste').addEventListener('input', () => { if (($('ticketPaste').innerText || '').includes('\t'))
    fillTicketFromSheet(); });
$('ticketDemo').addEventListener('click', () => {
    $('ticketPaste').textContent = ['20', '엔투원/*국주', 'tn', 'NHIS', '*KB', '-3', '100', '1336.20', '1336.170', '1117', '1109', '1,500.0', '150,000', '0.0', '0', '17-Nov-2026', '18-Nov-2026', '', '', '150,000', '0'].join('\t');
    fillTicketFromSheet();
});
$('clearTicketPaste').addEventListener('click', () => { $('ticketPaste').innerHTML = ''; $('ticketStages').style.display = 'none'; ticketText = ''; $('ticketCfmOutput').textContent = '거래 행을 붙여넣으면 TO CFM 형식이 자동 생성됩니다.'; $('ticketCfmOutputOpposite').textContent = '반대편 TO CFM 형식이 여기에 표시됩니다.'; $('ticketParseStatus').textContent = 'STEP 1: 거래 한 행을 붙여넣어 주세요.'; });
$('ticketForm').addEventListener('submit', makeTicket);
$('ticketForm').addEventListener('input', () => { if ($('ticketStages').style.display !== 'none')
    makeTicket(); });
$('ticketForm').addEventListener('change', () => { if ($('ticketStages').style.display !== 'none')
    makeTicket(); });
$('copyTicket').addEventListener('click', () => void copy('ticketOutput'));
$('copyTicketOpposite').addEventListener('click', () => void copy('ticketOutputOpposite'));
$('copyTicketCfm').addEventListener('click', () => void copy('ticketCfmOutput'));
$('copyTicketCfmOpposite').addEventListener('click', () => void copy('ticketCfmOutputOpposite'));
$('resetTicket').addEventListener('click', () => {
    for (const [id, v] of Object.entries({
        tTenor: 'TN',
        tPoint: '-3',
        tA: 'NHIS',
        tB: 'KOOKMIN',
        tSide: 'S/B',
        tAmount: '100',
        tNear: '1336.20',
        tFar: '1336.17',
        tFee: '150000',
        tOppositeFee: '150000',
        tFeeCurrency: 'KRW',
        tOppositeFeeCurrency: 'KRW',
    }))
        $(id).value = v;
    ticketText = '';
    $('ticketOutput').textContent = '체결 정보를 입력한 뒤 메시지를 생성하세요.';
    $('ticketCfmOutput').textContent = '체결 정보를 입력한 뒤 TO CFM 메시지를 생성하세요.';
    $('ticketCfmOutputOpposite').textContent = '체결 정보를 입력한 뒤 반대편 TO CFM 메시지를 생성하세요.';
});
function normalizeTraining(s) { return s.replace(/\r/g, '').trim().replace(/[ \t]+/g, ' ').replace(/\n+/g, '\n'); }
function trainingExamples() { try {
    return JSON.parse(localStorage.getItem('fx_quote_examples_v1') || '[]');
}
catch {
    return [];
} }
function quotePasteSignature() { return normalizeTraining($('paste').innerText || $('paste').textContent || ''); }
function renderTrainingExamples() {
    const data = trainingExamples();
    $('exampleList').innerHTML = '';
}
$('saveExample').addEventListener('click', () => {
    const source = normalizeTraining(sheetEditorText($('exampleSheet')));
    const answer = ($('exampleAnswer').innerText || $('exampleAnswer').textContent || '').trim();
    if (!source || !answer) {
        $('exampleStatus').textContent = '왼쪽 시트와 오른쪽 정답 메시지를 모두 입력하세요.';
        return;
    }
    const list = trainingExamples().filter(x => x.source !== source);
    list.unshift({ source, answer, saved: new Date().toLocaleString('ko-KR') });
    localStorage.setItem('fx_quote_examples_v1', JSON.stringify(list.slice(0, 30)));
    $('exampleStatus').textContent = '저장 완료. 동일한 시트를 Quote Board에 붙여넣으면 정답 메시지를 우선 사용합니다.';
    const existing = readManual();
    for (const rule of inferManual(source, answer)) {
        if (!existing.some(x => x.id === rule.id))
            existing.push(rule);
    }
    writeManual(existing);
    renderManual();
    renderTrainingExamples();
    renderQuotes();
});
$('exampleList').addEventListener('click', e => {
    const button = e.target.closest('[data-example-delete]');
    if (!button)
        return;
    const list = trainingExamples();
    list.splice(Number(button.dataset.exampleDelete), 1);
    localStorage.setItem('fx_quote_examples_v1', JSON.stringify(list));
    renderTrainingExamples();
    renderQuotes();
});
renderTrainingExamples();
const defaultManual = [{ id: 'nonstandard-order', category: '메시지 순서', title: '비표준일물 우선 배치', detail: '비표준일물 거래는 (날짜) val on/off 형식으로 표기하고 표준일물 거래보다 위에 배치', enabled: false }];
function readManual() { try {
    const raw = JSON.parse(localStorage.getItem('fx_manual_v1') || 'null');
    return Array.isArray(raw) ? raw : defaultManual;
}
catch {
    return defaultManual;
} }
function writeManual(v) { localStorage.setItem('fx_manual_v1', JSON.stringify(v)); }
function inferManual(source, answer) {
    const rules = [];
    const lines = answer.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (lines.some(s => /\bval\s+(?:on|off)\b/i.test(s)))
        rules.push({ id: 'nonstandard-order', category: '메시지 순서', title: '비표준일물 우선 배치', detail: '(날짜) val on/off 형식을 사용하고 표준일물보다 위에 배치', enabled: false });
    if (lines.some(s => /\(bid s\)/i.test(s)))
        rules.push({ id: 'bid-small', category: '수량 표기', title: 'Bid만 Small일 때', detail: 'Bid만 small이면 (bid s)로 표시', enabled: false });
    if (lines.some(s => /\(ofr s\)/i.test(s)))
        rules.push({ id: 'offer-small', category: '수량 표기', title: 'Offer만 Small일 때', detail: 'Offer만 small이면 (ofr s)로 표시', enabled: false });
    if (lines.some(s => /\(s\/s\)/i.test(s)))
        rules.push({ id: 'both-small', category: '수량 표기', title: '양쪽 모두 Small일 때', detail: 'Bid와 Offer 모두 small이면 (s/s)로 표시', enabled: false });
    if (lines.some(s => /\b\d+\/\d+\b/.test(s)))
        rules.push({ id: 'quantity-pair', category: '수량 표기', title: 'Bid/Offer 수량 표기', detail: 'Bid 수량/Offer 수량 순서로 괄호 안에 표시', enabled: false });
    return rules;
}
function renderManual() {
    const rules = readManual();
    $('manualCount').textContent = rules.length + '개 매뉴얼 · 제안 규칙은 검토 후 승인';
    $('manualList').innerHTML = rules.map((r, i) => '<article class="manual-card"><div class="flex"><span class="muted">' + esc(r.category) + ' · ' + (r.enabled ? '승인됨' : '검토 필요') + '</span><div><button data-manual-toggle="' + i + '">' + (r.enabled ? '승인 취소' : '규칙 승인') + '</button><button data-manual-delete="' + i + '">삭제</button></div></div><strong>' + esc(r.title) + '</strong><p>' + esc(r.detail) + '</p></article>').join('');
}
$('manualList').addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button)
        return;
    const rules = readManual();
    if (button.dataset.manualToggle !== undefined) {
        const r = rules[Number(button.dataset.manualToggle)];
        if (r)
            r.enabled = !r.enabled;
    }
    if (button.dataset.manualDelete !== undefined)
        rules.splice(Number(button.dataset.manualDelete), 1);
    writeManual(rules);
    renderManual();
});
$('addManual').addEventListener('click', () => {
    const category = $('manualCategory').value, title = $('manualTitle').value.trim(), detail = $('manualDetail').value.trim();
    if (!title || !detail) {
        toast('제목과 내용을 입력해 주세요');
        return;
    }
    const rules = readManual();
    rules.push({ id: 'custom-' + Date.now(), category, title, detail, enabled: true });
    writeManual(rules);
    renderManual();
    $('manualTitle').value = '';
    $('manualDetail').value = '';
});
function sheetEditorText(root) { const table = root.querySelector('table'); if (table)
    return Array.from(table.querySelectorAll('tr')).map(tr => Array.from(tr.querySelectorAll('td,th')).map(c => (c.textContent || '').trim()).join('\t')).join('\n'); return root.innerText || root.textContent || ''; }
function pasteSheetRich(e) {
    const html = e.clipboardData?.getData('text/html') || '', plain = e.clipboardData?.getData('text/plain') || '';
    if (!html && !plain)
        return;
    e.preventDefault();
    const root = $('exampleSheet');
    if (html && /<table[\s>]/i.test(html)) {
        const doc = new DOMParser().parseFromString(html, 'text/html'), table = doc.querySelector('table');
        if (table) {
            table.querySelectorAll('script,style,iframe,object,svg,img,a').forEach(n => n.remove());
            table.querySelectorAll('*').forEach(n => { for (const attr of Array.from(n.attributes))
                if (attr.name.startsWith('on') || !['colspan', 'rowspan', 'style'].includes(attr.name))
                    n.removeAttribute(attr.name); if (n.hasAttribute('style')) {
                const style = n.getAttribute('style') || '';
                n.setAttribute('style', /line-through/i.test(style) ? 'text-decoration:line-through' : '');
            } });
            root.innerHTML = '';
            root.appendChild(table);
            return;
        }
    }
    root.textContent = plain;
}
// Match Quote Board native Google Sheets HTML paste behavior exactly.
// Preserve rich clipboard tables rather than replacing them with plain text.
renderManual();
const today = new Date();
const date = new Date(today.getTime() + 86400000);
const iso = (d) => d.toISOString().slice(0, 10);
$('tStart').value = iso(today);
$('tEnd').value = iso(date);

const spotMarDealerGroups = {
    "ANZ": "안임 안도 안정 안민 안지 안암",
    "BNP": "벤식 벤하 벤종 벤유 벤문 벤장 벤홍",
    "BOA": "보아현 보아최 보아황",
    "BONY": "보니정 보니박 보니종",
    "CA CIB": "깔연 깔준 깔록 깔정 깔민 깔지 깔류",
    "CCB": "건설훈 건설현 건설정 건설권 건설남 건설한",
    "CHASE": "체노 체연",
    "CITI": "씨조 씨한 씨티빈 씨훈 씨현 씨빈 씨민",
    "UBS": "UBS박 UBS최 UBS임",
    "IM뱅크": "IM용 IM환",
    "DAISHIN": "대신김 대신열 대신황",
    "DBS": "딥박 딥조",
    "DEUTSCHE": "도한 도연 도훈 도혁 도황 도수 도빈",
    "HANA": "하나유 하나남 하나윤 하나최 하나권 하나전 하나원 하나근 하나선",
    "HSBC": "홍샹박 홍샹엽 홍샹강 홍샹권 홍샹배 홍샹김",
    "IBK": "기머 기정 기춘 기수 기김 기현",
    "ICBC": "공상오 공상연 공상유 공상김 공상조 공상문 공상권 공상정 공상수",
    "ING": "잉준 잉박 잉배 잉선 잉유 잉창",
    "KB": "국머조 국머안 국만 국주 국윤 국찬 국지 국현 국빛 국진",
    "KB증권": "케증직 케증정 케증황 케증윤 케증심",
    "KDB": "산업고 산업용 산업준 산업임 산업회 산업김 산업염",
    "키움": "키움형 키움장 키움엽 키움박 키움노",
    "KYOBO": "교보곽 교보수 교보최",
    "MERITZ": "메리츠구 메리츠루 메리츠임 메리츠광 메리츠하 메리츠정 메리츠이 메리츠오 메리츠연 메리츠한",
    "MIRAE": "미래우 미래현 미래창 미래신 미래노",
    "MIZUHO": "미규 미조 미김",
    "MS": "모건이 모건엄",
    "MUFG": "동경송 동경임 동경하 동경준",
    "NHB": "농협고 농협최 농협진 농협완 농협오 농협배 농협전 농협됨 농머",
    "NHIS": "엔투윤 엔투조 엔투훈 엔투석 엔투욱",
    "NOMURA": "놈민 놈윤",
    "전북은행": "전북평 전북연",
    "OCBC": "오씨진 오씨잭 오씨승",
    "SCB": "스탠차김 스탠차정 스탠차철",
    "SHINHAN": "신헌 신송 신율 신석 신태 신박 신가 신권 신머 신은 신진",
    "SOCGEN": "속허 속규 속변 속백 속슬",
    "SSBT": "왕 문 조 현",
    "SUHYUP": "수협노 수협송",
    "UOB": "유오백 유오창 유오석 유오민",
    "WOORI": "우리김 우리용 우리동 우리진 우머",
    "유안타": "유안타홍 유안타용 유안타임 유안타석 유안타최 유안타전",
    "삼성": "삼증김 삼증박 삼증현 삼증동",
    "신금투": "신금투최 신금투진 신금투란 신금투박 신금투준",
    "신영": "신영정 신영권 신영김 신영준",
    "유진": "유진",
    "하나금투": "하금투변 하금투김",
    "한국투자": "한투정 한투목 한투근 한투홍",
    "한화": "한화홍 한화김 한화박 한화석 한화봄",
    "IBK증권": "기증김",
    "BUSAN": "부산복 부산민 부산한 부산윤 부산완 부산철 부산회 부산열",
    "BOC": "비오씨최 비오씨머 비오씨규 비오씨김",
    "하나머니": "하머",
    "SK증권": "SK김",
    "EXIM": "수출입희 수출입훈 수출입윤 수출입장 수출입하 수출입민",
    "DBFI": "동부진 동부현",
    "SUMITOMO": "스미한 스미상 스미강",
    "현대차증권": "현차정",
    "KSFC": "증권조 증권김 증권임 증권배 증권문"
};

const spotMarDealerMap = new Map(Object.entries(spotMarDealerGroups).flatMap(([bank,names]) => names.split(/\s+/).map(name => [name.toUpperCase(),bank])));
// SPOT MAR fee per USD 1 MIO, keyed by original institution.
const spotMarFeeRates = new Map([
    ['BNP', [3000, 'WON']], ['HSBC', [4000, 'WON']],
    ['MS', [4000, 'WON']], ['SCB', [5000, 'WON']],
    ['SSBT', [5.5, 'USD']]
]);
function spotMarFee(bank, amount, waived = false) {
    if (waived) return '0 WON';
    const [unit, currency] = spotMarFeeRates.get(bank) || [6000, 'WON'];
    return (amount * unit).toLocaleString('en-US', {maximumFractionDigits: 8}) + ' ' + currency;
}
function resetSpotMarOutput(msg) {
    ['smBuyer','smSeller','smPoint','smAmount','smFinalRate','smBuyFee','smSellFee'].forEach(id => $(id).value = '');
    ['smBuyOutput','smSellOutput','smBuyCfmOutput','smSellCfmOutput','smStatus'].forEach(id => $(id).textContent = msg);
}
function makeSpotMar() {
    const parts = value('smPaste').split(/\s+/);
    if (parts.length !== 4) return resetSpotMarOutput('BUY 기관 / 포인트 / 수량 / SELL 기관 순서로 입력하세요.');
    const [a,p,q,b] = parts;
    const waived = name => /^\*|\*$/.test(name);
    const clean = name => name.replace(/^\*+|\*+$/g, '').toUpperCase();
    const buyer = spotMarDealerMap.get(clean(a)), seller = spotMarDealerMap.get(clean(b));
    if (!buyer || !seller) return resetSpotMarOutput('미등록 딜러명: '+[!buyer?a:'',!seller?b:''].filter(Boolean).join(', '));
    const point = /^PAR$/i.test(p)?0:Number(p), amount = Number(q.replace(/,/g,''));
    if (!Number.isFinite(point)||!Number.isFinite(amount)||amount<=0) return resetSpotMarOutput('포인트와 수량을 확인하세요.');
    const A=messageInstitution(buyer), B=messageInstitution(seller), pt=point===0?'PAR':point>0?'+'+point:String(point);
    $('smBuyer').value=A; $('smSeller').value=B; $('smPoint').value=pt; $('smAmount').value=amount;
    const buyFee=spotMarFee(buyer,amount,waived(a)), sellFee=spotMarFee(seller,amount,waived(b));
    $('smBuyFee').value=buyFee; $('smSellFee').value=sellFee;
    const base=Number(value('smBaseRate')), rate=base+point/100;
    if (!value('smBaseRate')||!Number.isFinite(rate)||base<=0||rate<=0) {
        $('smFinalRate').value='';
        ['smBuyOutput','smSellOutput','smBuyCfmOutput','smSellCfmOutput','smStatus'].forEach(id=>$(id).textContent='기준 환율을 확인하세요.'); return;
    }
    const valDate = value('smValueDate');
    if (!valDate || !$('smValueDate').checkValidity()) {
        $('smFinalRate').value='';
        ['smBuyOutput','smSellOutput','smBuyCfmOutput','smSellCfmOutput','smStatus'].forEach(id=>$(id).textContent='Value Date를 확인하세요.'); return;
    }
    const prefix = 'SPOT MAR (VAL ' + md(valDate) + ') ';
    const r=formatFarRate(rate); $('smFinalRate').value=r;
    const build=(who,side,other,fee)=>prefix+who+' '+side+' USD '+amount+' MIO WITH '+other+' AT '+r+' (@'+pt+')\n\nFEE '+fee;
    $('smBuyOutput').textContent=build(A,'BUY',B,buyFee); $('smSellOutput').textContent=build(B,'SELL',A,sellFee);
    const [year, month, day] = valDate.split('-');
    const cfmDate = day + ' ' + cfmMonthNames[Number(month)-1] + ' ' + year;
    const cfmA = cfmInstitution(buyer), cfmB = cfmInstitution(seller);
    const cfmBuild = (who, side, other) => 'HIHI\nTO CFM\n\n' + who + ' ' + side + ' USD ' + amount + ' MIO AGST KRW ' + other + '\nAT ' + r + '\nVAL ' + cfmDate + '\n\nTHK VM';
    $('smBuyCfmOutput').textContent = cfmBuild(cfmA, 'BUYS', 'FROM ' + cfmB);
    $('smSellCfmOutput').textContent = cfmBuild(cfmB, 'SELLS', 'TO ' + cfmA);
    $('smStatus').textContent='양방향 메시지 생성 완료 · 거래 방향 및 환율을 확인하세요.';
}
// KR public holidays for Spot Mar only; no external requests or API key.
// Sources: KASI 2026 calendar; KASA 2027 almanac (2026-06-29); 2026 public holiday amendments.
// Update this table when additional official holidays are announced.
const spotMarKrHolidaysByYear = {
    '2026': [
        '01-01','02-16','02-17','02-18','03-01','03-02','05-01','05-05',
        '05-24','05-25','06-03','06-06','07-17','08-15','08-17',
        '09-24','09-25','09-26','10-03','10-05','10-09','12-25'
    ],
    '2027': [
        '01-01','02-06','02-07','02-08','02-09','03-01','05-01','05-03','05-05',
        '05-13','06-06','07-17','07-19','08-15','08-16','09-14','09-15','09-16',
        '10-03','10-04','10-09','10-11','12-25','12-27'
    ]
};
const spotMarKrHolidayDates = new Set(Object.entries(spotMarKrHolidaysByYear)
    .flatMap(([year, dates]) => dates.map(date => year + '-' + date)));
function spotMarKrBusinessDayShift(date, days) {
    const dt = new Date(date + 'T12:00:00Z');
    if (!Number.isFinite(dt.getTime()) || !Number.isInteger(days)) return null;
    let remaining = Math.abs(days);
    while (remaining > 0) {
        dt.setUTCDate(dt.getUTCDate() + (days < 0 ? -1 : 1));
        const key = dt.toISOString().slice(0, 10);
        if (!Object.hasOwn(spotMarKrHolidaysByYear, key.slice(0, 4))) return null;
        if (dt.getUTCDay() !== 0 && dt.getUTCDay() !== 6 && !spotMarKrHolidayDates.has(key)) remaining--;
    }
    return dt.toISOString().slice(0, 10);
}
const spotMarDateHint = Array.from(document.querySelectorAll('#spotMar .hint'))
    .find(el => el.textContent.includes('한국 시간 기준 T+2'));
function updateSpotMarDateHint() {
    if (!spotMarDateHint) return;
    const date = value('smValueDate');
    const supported = date && Object.hasOwn(spotMarKrHolidaysByYear, date.slice(0,4));
    const weekday = date ? new Date(date + 'T12:00:00Z').getUTCDay() : null;
    const warning = !date
        ? '자동 계산 범위(2026~2027년)를 벗어났거나 날짜가 비어 있습니다. 결제일을 직접 입력하세요.'
        : !supported
            ? '이 연도의 공휴일 데이터가 없습니다. 결제일을 직접 확인하세요.'
            : spotMarKrHolidayDates.has(date) || weekday === 0 || weekday === 6
                ? '주의: 선택한 결제일은 한국 공휴일 또는 주말입니다. 결제일을 확인하세요.'
                : '';
    spotMarDateHint.textContent = '한국 시간 매일 07:00 갱신 · 기준일 ' + spotMarRefreshDay() + ' · T+2 (주말 및 한국 공휴일 제외, 2026~2027년 데이터). 오전 7시 전에는 전날 기준이며, 직접 지정한 날짜는 다음 갱신 시 초기화됩니다. 미국 휴일·추가 지정 휴일 및 금융기관 별도 휴무일은 직접 확인하세요.' + (warning ? ' ' + warning : '');
}
// The Spot Mar operating day rolls at 07:00 KST, not at midnight.
// KST = UTC+09:00; shifting UTC by two hours makes midnight correspond to 07:00 KST.
const spotMarDayMs = 24 * 60 * 60 * 1000;
function spotMarRefreshDay(nowMs = Date.now()) {
    return new Date(nowMs + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
function nextSpotMarRefreshMs(nowMs = Date.now()) {
    const dayStart = Date.parse(spotMarRefreshDay(nowMs) + 'T07:00:00+09:00');
    return dayStart + spotMarDayMs;
}
function resetSpotMarDate(day = spotMarRefreshDay()) {
    $('smValueDate').value = spotMarKrBusinessDayShift(day, 2) || '';
    updateSpotMarDateHint();
}
let spotMarLastRefreshDay = spotMarRefreshDay();
let spotMarRefreshTimer;
resetSpotMarDate(spotMarLastRefreshDay);

function checkSpotMarDailyRefresh() {
    const currentDay = spotMarRefreshDay();
    if (currentDay === spotMarLastRefreshDay) return false;
    spotMarLastRefreshDay = currentDay;
    resetSpotMarDate(currentDay);
    // Keep typed trade inputs, but invalidate old messages so a previous-day
    // trade cannot be copied with a newly updated settlement date by accident.
    resetSpotMarOutput(value('smValueDate')
        ? '07:00 KST 결제일 자동 갱신 완료. 거래 내용을 다시 확인한 뒤 메시지를 생성하세요.'
        : '07:00 KST 갱신: 해당 연도 공휴일 데이터가 없습니다. 결제일을 직접 입력하세요.');
    return true;
}
function scheduleSpotMarDailyRefresh() {
    clearTimeout(spotMarRefreshTimer);
    checkSpotMarDailyRefresh();
    const delay = Math.max(50, nextSpotMarRefreshMs() - Date.now());
    spotMarRefreshTimer = setTimeout(scheduleSpotMarDailyRefresh, delay);
}
scheduleSpotMarDailyRefresh();
window.addEventListener('focus', scheduleSpotMarDailyRefresh);
window.addEventListener('pageshow', scheduleSpotMarDailyRefresh);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleSpotMarDailyRefresh();
});
$('smResetDate').addEventListener('click',()=>{resetSpotMarDate();makeSpotMar();});
['smPaste','smBaseRate','smValueDate'].forEach(id=>$(id).addEventListener('input',makeSpotMar));
$('smValueDate').addEventListener('input', updateSpotMarDateHint);
$('smGenerate').addEventListener('click',makeSpotMar);
$('smCopyBuy').addEventListener('click',()=>{if($('smFinalRate').value)copy('smBuyOutput');});
$('smCopySell').addEventListener('click',()=>{if($('smFinalRate').value)copy('smSellOutput');});
$('smClear').addEventListener('click',()=>{$('smPaste').value='';resetSpotMarOutput('새로운 거래 행을 입력하세요.');$('smPaste').focus();});

$('smCopyBuyCfm').addEventListener('click',()=>{if($('smFinalRate').value)copy('smBuyCfmOutput');});
$('smCopySellCfm').addEventListener('click',()=>{if($('smFinalRate').value)copy('smSellCfmOutput');});
