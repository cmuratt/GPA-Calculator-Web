// ============================================
// Transcript import: reads a transcript PDF on the device, nothing is uploaded.
//
// There is no template per university. Course rows, semester headings and columns are
// found by shape and position. Which column is the credit and what each letter is worth
// is decided by trying the options and keeping the one that reproduces the GPAs
// printed on the transcript.
// ============================================

// Scales some universities use besides GRADE_SCALES. Chosen only when the printed GPAs confirm them.
const EXTRA_SCALES = [
    { A: 4, B: 3.5, C: 3, D: 2.5, E: 2, FX: 1.5, F: 0 },
    { A1: 4, A2: 3.75, A3: 3.5, B1: 3.25, B2: 3, B3: 2.75, C1: 2.5, C2: 2.25, C3: 2, D: 1.75, D1: 1.75, D2: 1.5, F1: 0, F2: 0, F3: 0 },
    { AA: 4, AB: 3.7, BA: 3.3, BB: 3, BC: 2.7, CB: 2.3, CC: 2, CD: 1.7, DC: 1.3, DD: 1, FF: 0 },
    { AA: 4, BA: 3.5, BB: 3, CB: 2.5, CC: 2, DC: 1.5, DD: 1, FD: 0, FF: 0 },
    { 'A+': 4, 'A': 4, 'A-': 3.7, 'B+': 3.3, 'B': 3, 'B-': 2.7, 'C+': 2.3, 'C': 2, 'C-': 1.7, 'D+': 1.3, 'D': 1, 'D-': 0.7, 'F': 0 },
    { 'A': 4, 'A-': 3.67, 'B+': 3.33, 'B': 3, 'B-': 2.67, 'C+': 2.33, 'C': 2, 'C-': 1.67, 'D+': 1.33, 'D': 1, 'D-': 0.67, 'F': 0 },
    { 'A': 4, 'A-': 3.75, 'B+': 3.25, 'B': 3, 'B-': 2.75, 'C+': 2.25, 'C': 2, 'C-': 1.75, 'D+': 1.25, 'D': 1, 'F': 0 }
];

// Failed without an exam (absent etc.): usually counts as 0
const ZERO_GRADES = ['NA', 'DZ', 'VF', 'FX', 'GR', 'DV', 'FG', 'F0'];

const SEASONS = [
    { name: 'Fall', order: 0, words: /\b(guz|fall|autumn)\b/ },
    { name: 'Winter', order: 1, words: /\b(kis|winter)\b/ },
    { name: 'Spring', order: 2, words: /\b(bahar|spring)\b/ },
    { name: 'Summer', order: 3, words: /\b(yaz|summer)\b/ }
];

// "AKTS 30" or "GNO 2021" is a summary or a date, not a course code
const NOT_A_SUBJECT = new RegExp('^(guz|fall|autumn|bahar|spring|yaz|summer|kis|winter|year|yil|ocak|subat|mart|nisan|mayis|' +
    'haziran|temmuz|agustos|eylul|ekim|kasim|aralik|january|february|march|april|may|june|july|august|september|october|' +
    'november|december|akts|ects|kredi|credits?|toplam|total|agno|gano|gno|ano|yano|dno|gpa|cgpa|sgpa|spa|cpa|gpts|' +
    'ortalama|average|sayfa|page|madde|no|tel|fax|semester|term|donem|yariyil)$');

class TranscriptError extends Error {}

// ── PDF → positioned text ──
async function readTranscript(file) {
    let pdfjs;
    try {
        pdfjs = await import('./vendor/pdfjs/pdf.min.js');
    } catch (e) {
        throw new TranscriptError('The PDF reader could not be loaded. Check your internet connection and try again.', { cause: e });
    }
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.js', document.baseURI).href;

    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, verbosity: 0 });
    try {
        const pdf = await task.promise;
        const pages = [];
        for (let i = 1; i <= Math.min(pdf.numPages, 40); i++) {
            pages.push(await readPage(pdfjs, await pdf.getPage(i)));
        }
        return parseTranscript(pages);
    } catch (e) {
        if (e instanceof TranscriptError) throw e;
        throw new TranscriptError(e?.name === 'PasswordException'
            ? 'This PDF is password protected.' : 'This file could not be read as a PDF.', { cause: e });
    } finally {
        task.destroy();
    }
}

async function readPage(pdfjs, page) {
    const viewport = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    return {
        width: viewport.width,
        items: items.filter(item => item.str?.trim()).map(item => {
            const m = pdfjs.Util.transform(viewport.transform, item.transform);
            return { str: item.str, x: m[4], y: m[5], w: item.width, h: Math.hypot(m[2], m[3]), tilted: Math.abs(m[1]) > Math.abs(m[0]) };
        }).filter(item => !item.tilted)
    };
}

// ── Text helpers ──
function foldText(text) {
    return text.replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function repairText(text) {
    const turkish = { 'Ý': 'İ', 'ý': 'ı', 'Þ': 'Ş', 'þ': 'ş', 'Ð': 'Ğ', 'ð': 'ğ' };  // wrong code page in old PDFs
    return text.normalize('NFC').replace(/[ÝýÞþÐð]/g, c => turkish[c])
        .replace(/[−–—]/g, '-').replace(/[\ue000-\uf8ff]/g, ' ');
}

// Words with their position, grouped into lines from top to bottom
function transcriptLines(page) {
    const words = [];
    for (const item of page.items) {
        const str = repairText(item.str);
        const charWidth = item.w / str.length;
        for (const m of str.matchAll(/\S+/g)) {
            words.push({ text: m[0], x: item.x + m.index * charWidth, end: item.x + (m.index + m[0].length) * charWidth, y: item.y, h: item.h });
        }
    }
    words.sort((a, b) => a.y - b.y);

    const lines = [];
    for (const word of words) {
        const line = lines[lines.length - 1];
        if (line && word.y - line.y <= 0.4 * word.h) line.words.push(word);
        else lines.push({ y: word.y, words: [word] });
    }
    for (const line of lines) {
        line.words.sort((a, b) => a.x - b.x);
        // Some PDFs place every letter separately
        line.words = line.words.reduce((merged, word) => {
            const last = merged[merged.length - 1];
            if (last && word.x - last.end < 0.08 * word.h) {
                last.text += word.text;
                last.end = word.end;
            } else {
                merged.push({ ...word });
            }
            return merged;
        }, []);
    }
    return lines;
}

const lineText = words => words.map(w => w.text).join(' ');
const center = word => (word.x + word.end) / 2;

// ── Recognizing pieces ──
// "MAT101E", "BLM-1010", "CS 101", "5702119". Returns { code, length } or null.
function courseCodeAt(words, i) {
    const text = words[i].text.replace(/^[*#(]+|[*#:);,]+$/g, '');
    if (/^\p{Lu}{2,7}[-._/]?\d{2,5}([-._]\d{1,3})?\p{Lu}{0,3}\d?$/u.test(text) || /^\d{6,10}$/.test(text)) {
        return { code: text, length: 1 };
    }
    const next = words[i + 1];
    // Letters and number may be separate columns ("MIM      106"), then nothing stands right before the letters
    const starts = i === 0 || words[i].x - words[i - 1].end > 2 * words[i].h;
    if (next && /^\p{Lu}{2,7}\.?$/u.test(text) && next.x - words[i].end < (starts ? 5 : 1.5) * next.h) {
        const number = next.text.replace(/[*#:);,]+$/, '');
        if (!NOT_A_SUBJECT.test(foldText(text)) && /^\d{2,5}([-.]\d{1,2})?\p{Lu}{0,3}$/u.test(number)) {
            return { code: `${text} ${number}`, length: 2 };
        }
    }
    return null;
}

// "2023-2024 Güz Yarıyılı", "Spring 2022", "Year 2020 Semester Autumn", "3. Yarıyıl"
function semesterHeading(text, context) {
    if (text.length > 160) return null;
    const folded = foldText(text).replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ');
    let year = null;
    let range = false;
    const span = folded.match(/\b((?:19|20)\d\d)\s*[-/]\s*((?:19|20)?\d\d)\b/);
    if (span && Number(span[2]) % 100 === (Number(span[1]) + 1) % 100) {
        year = Number(span[1]);
        range = true;
    } else {
        const single = folded.match(/\b((?:19|20)\d\d)\b/);
        if (single && !span) year = Number(single[1]);
    }

    const seasons = SEASONS.filter(s => s.words.test(folded));
    const word = '(?:yariyil|donem|semester|term)';
    const roman = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
    const counted = folded.match(new RegExp(`\\b(\\d{1,2}|[ivx]+)(?:st|nd|rd|th)?\\s*[.)]?\\s*${word}`)) ||
        folded.match(new RegExp(`\\b${word}\\w*\\s*[:.]?\\s*(\\d{1,2}|[ivx]+)\\b`));
    const number = counted ? roman[counted[1]] ?? Number(counted[1]) : null;

    let season = seasons.length === 1 ? seasons[0] : null;
    if (seasons.length > 1) return null;  // an explanation, not a heading
    if (!season && year && range && number >= 1 && number <= 3) season = [SEASONS[0], SEASONS[2], SEASONS[3]][number - 1];

    const short = folded.split(/\s+/).length <= 5;
    if (season && !year && short && context.year) {  // the year stood on its own line above
        ({ year, range } = context.year);
    }
    if (year && !season && short) context.year = { year, range };

    if (season && year) return { season, year, range };
    if (number >= 1 && number <= 14 && short) return { number };
    return null;
}

function headingName(h) {
    if (h.number) return `Semester ${h.number}`;
    return `${h.season.name} ${h.range ? `${h.year}-${h.year + 1}` : h.year}`;
}

// ── Layout ──
// Two semesters side by side: find where each column of course codes starts
function courseColumns(pages) {
    const starts = [];
    pages.forEach(({ lines }) => lines.forEach(({ words }) => {
        for (let i = 0; i < words.length; i++) {
            const found = courseCodeAt(words, i);
            if (!found) continue;
            const rest = words.slice(i + found.length);
            starts.push({ x: words[i].x, graded: rest.some(w => /^\p{Lu}{1,2}[+-]?\d?$/u.test(w.text)) });
            i += found.length - 1;
        }
    }));
    starts.sort((a, b) => a.x - b.x);

    const clusters = [];
    for (const start of starts) {
        const last = clusters[clusters.length - 1];
        if (last && start.x - last.max <= 12) {
            last.max = start.x;
            last.graded += start.graded;
        } else {
            clusters.push({ x: start.x, max: start.x, graded: Number(start.graded) });
        }
    }
    const most = Math.max(0, ...clusters.map(c => c.graded));
    const width = Math.max(...pages.map(p => p.width));
    return clusters.filter(c => c.graded >= Math.max(1, most * 0.15))
        .reduce((columns, c) => {
            if (columns.length === 0 || c.x - columns[columns.length - 1] > 0.25 * width) columns.push(c.x);
            return columns;
        }, []);
}

// Everything on the transcript as { heading } | { row } | { text }, per page and column
function transcriptEvents(pages, columns) {
    const context = {};
    return pages.map(({ lines }) => columns.map((start, column) => {
        const from = column === 0 ? -Infinity : start - 6;
        const to = columns[column + 1] === undefined ? Infinity : columns[column + 1] - 6;
        const events = [];
        for (const line of lines) {
            const words = line.words.filter(w => w.x >= from && w.x < to);
            if (words.length === 0) continue;
            const row = courseRow(words, start, column);
            if (row) {
                events.push({ row });
                const side = sideText(words);
                if (side) events.push({ text: side });
                continue;
            }
            const heading = semesterHeading(lineText(words), context);
            if (heading) events.push({ heading, y: line.y });
            events.push({ text: lineText(words), words, column });
        }
        return events;
    }));
}

// A summary box next to the courses shares their lines: "... 3,00 BA+     Term 20,00 68,75 3,44"
function sideText(words) {
    const grade = words.findIndex((w, i) => i > 0 && /^\p{Lu}{1,2}[+-]?\d?$/u.test(w.text) &&
        words[i + 1] && words[i + 1].x - w.end > 2 * w.h && /^\p{L}{3,}/u.test(words[i + 1].text));
    return grade === -1 ? '' : lineText(words.slice(grade + 1));
}

function courseRow(words, start, column) {
    for (let i = 0; i < Math.min(words.length, 4); i++) {
        const found = courseCodeAt(words, i);
        if (!found) continue;
        const row = { code: found.code, column, numbers: [], letters: [] };
        for (const word of words.slice(i + found.length)) {
            const letter = word.text.replace(/[*()'’†#]/g, '');
            if (/^\p{Lu}{1,2}[+-]?\d?$/u.test(letter)) {
                row.letters.push({ grade: letter, x: center(word) - start });
            } else if (/^[\d.,|/()+-]+$/.test(word.text) && !/^\d+[./-]\d+[./-]\d{4}$/.test(word.text)) {
                const charWidth = (word.end - word.x) / word.text.length;
                for (const m of word.text.matchAll(/\d+([.,]\d+)?/g)) {
                    const value = Number(m[0].replace(',', '.'));
                    if (value < 1000) row.numbers.push({ value, x: word.x + (m.index + m[0].length / 2) * charWidth - start });
                }
            }
        }
        return row.letters.length > 0 ? row : null;
    }
    return null;
}

// Rows and other text collected per semester, oldest first
function groupSemesters(pageEvents) {
    // Side by side semesters either read across (Fall | Spring) or down each column first
    const across = pageEvents.some(columns => {
        const [left, right] = columns.map(events => events.filter(e => e.heading));
        if (!left?.length || !right?.length) return false;
        if (left.length === 1) return Math.abs(left[0].y - right[0].y) < 20;
        return headingOrder(right[0].heading) < headingOrder(left[1].heading);
    });
    const flows = [];
    pageEvents.forEach(columns => columns.forEach((events, column) => {
        const flow = across ? column : 0;
        (flows[flow] ??= []).push(...events);
    }));

    const groups = new Map();
    for (const events of flows) {
        let current = null;
        for (const event of events) {
            if (event.heading) {
                const name = headingName(event.heading);
                if (!groups.has(name)) groups.set(name, { name, heading: event.heading, rows: [], text: '' });
                current = groups.get(name);
            } else if (event.row) {
                if (!current) {
                    if (!groups.has('Transcript')) groups.set('Transcript', { name: 'Transcript', heading: null, rows: [], text: '' });
                    current = groups.get('Transcript');
                }
                current.rows.push(event.row);
            } else if (current) {
                current.text += ` ${event.text}`;
                event.semester = current;
            }
        }
    }
    const semesters = [...groups.values()].filter(g => g.rows.length > 0);

    // "Spring 2021" can mean the calendar year or the academic year 2021-2022
    const single = semesters.filter(s => s.heading?.season && !s.heading.range);
    const academic = single.some((fall, i) => fall.heading.season.order === 0 &&
        single.some((spring, j) => j > i && spring.heading.season.order > 0 && spring.heading.year === fall.heading.year));
    const order = s => headingOrder(s.heading, academic);
    const untitled = semesters.filter(s => !s.heading);  // before the first heading, e.g. exemptions
    const titled = semesters.filter(s => s.heading);
    if (new Set(titled.map(s => Boolean(s.heading.number))).size === 1) {
        titled.sort((a, b) => order(a) - order(b));
    }
    return [...untitled, ...titled];
}

function headingOrder(h, academic = false) {
    if (h.number) return h.number;
    const year = h.range || academic || h.season.order === 0 ? h.year : h.year - 1;
    return year * 10 + h.season.order;
}

// ── Finding the grade and credit columns ──
function clusterPositions(points, gap) {
    const clusters = [];
    for (const p of [...points].sort((a, b) => a.x - b.x)) {
        const last = clusters[clusters.length - 1];
        if (last && p.x - last[last.length - 1].x <= gap) last.push(p);
        else clusters.push([p]);
    }
    return clusters.map(c => ({ x: c.reduce((sum, p) => sum + p.x, 0) / c.length, count: c.length }));
}

// Tables usually line up on the whole transcript, but each semester can also have its own widths
const TABLE_KEYS = [row => row.column, row => row.table];

function groupBy(rows, key) {
    const groups = new Map();
    for (const row of rows) {
        if (!groups.has(key(row))) groups.set(key(row), []);
        groups.get(key(row)).push(row);
    }
    return groups;
}

// Two guesses per table: the letters that look most like a grade column
function gradeReaders(rows, known) {
    const readers = TABLE_KEYS.flatMap(key => gradeColumnReaders(rows, known, key));
    readers.push(row => row.letters.filter(l => known.has(l.grade)).pop()?.grade ?? null);
    return readers;
}

function gradeColumnReaders(rows, known, key) {
    const ranked = new Map([...groupBy(rows, key)].map(([table, own]) => {
        const letters = own.flatMap(r => r.letters.filter(l => known.has(l.grade)));
        return [table, clusterPositions(letters, 7).sort((a, b) => b.count - a.count)];
    }));
    return [0, 1].map(rank => row => {
        const target = ranked.get(key(row))[rank];
        if (!target) return null;
        const near = row.letters.filter(l => Math.abs(l.x - target.x) <= 14)
            .sort((a, b) => Math.abs(a.x - target.x) - Math.abs(b.x - target.x));
        return near[0]?.grade ?? null;
    });
}

function creditReaders(rows, events) {
    const headers = events.filter(e => e.words).flatMap(e => e.words.map(w => ({ column: e.column, table: e.table, x: center(w), text: foldText(w.text) })));
    const readers = TABLE_KEYS.flatMap(key => creditColumnReaders(rows, key));
    readers.push(creditHeaderReader(rows, headers, events.starts, /^(kredi|kredisi|credits?|kr|cr|crd|uk|k)\.?$/, 0.1));
    readers.push(creditHeaderReader(rows, headers, events.starts, /^(akts|ects)$/, 0.07));
    for (let i = 0; i < 5; i++) {
        readers.push({ read: row => row.numbers[row.numbers.length - 1 - i]?.value ?? null, hint: 0 });
    }
    return readers;
}

// The number under a header like "Kredi", taken from the row's own table when it has headers
function creditHeaderReader(rows, headers, starts, pattern, hint) {
    const matching = headers.filter(h => pattern.test(h.text));
    const targets = new Map([...groupBy(rows, row => row.table)].map(([table, [{ column }]]) => {
        const inColumn = matching.filter(h => h.column === column);
        const own = inColumn.filter(h => h.table === table);
        return [table, (own.length ? own : inColumn).map(h => h.x - starts[column])];
    }));
    const read = row => {
        const distance = n => Math.min(...targets.get(row.table).map(x => Math.abs(n.x - x)));
        const near = row.numbers.filter(n => distance(n) <= 16).sort((a, b) => distance(a) - distance(b));
        return near[0]?.value ?? null;
    };
    return { read, hint };
}

function creditColumnReaders(rows, key) {
    const readers = [];
    const tables = groupBy(rows, key);
    const perTable = new Map([...tables].map(([table, own]) => {
        const clusters = clusterPositions(own.flatMap(r => r.numbers), 5).filter(c => c.count >= own.length * 0.5);
        return [table, clusters.sort((a, b) => a.x - b.x)];
    }));
    const most = Math.max(...[...perTable.values()].map(c => c.length));
    for (let i = 0; i < most; i++) {
        const read = row => {
            const target = perTable.get(key(row))[i];
            const near = target && row.numbers.filter(n => Math.abs(n.x - target.x) <= 8)
                .sort((a, b) => Math.abs(a.x - target.x) - Math.abs(b.x - target.x));
            return near?.[0]?.value ?? null;
        };
        readers.push({ read, hint: 0.02 });
    }
    return readers;
}

// ── Grade values ──
// A table like "AA 4.00 90-100" printed on the transcript
function legendScale(texts) {
    const scale = {};
    for (const text of texts) {
        for (const m of text.matchAll(/(?<![\p{L}\d])(\p{Lu}{1,2}[+-]?\d?)\s*[=:(]?\s*([0-4][.,]\d{1,2})(?!\d)/gu)) {
            scale[m[1]] ??= Number(m[2].replace(',', '.'));
        }
    }
    const values = Object.values(scale);
    return values.length >= 5 && Math.max(...values) === 4 && new Set(values).size >= 4 ? scale : null;
}

// Rows that also print the points (credit × value) or the value itself
function rowScale(entries, readOther) {
    for (const divide of [true, false]) {
        const scale = {};
        const fits = entries.every(({ row, grade, credit }) => {
            const other = readOther(row);
            if (other === null || !credit) return true;
            const value = Math.round((divide ? other / credit : other) * 100) / 100;
            if (value > 4) return false;
            scale[grade] ??= value;
            return Math.abs(scale[grade] - value) <= 0.02;
        });
        const values = Object.values(scale);
        if (fits && values.length >= 3 && new Set(values).size >= 3 &&
            entries.every(e => e.grade in scale || !e.credit)) return scale;
    }
    return null;
}

// ── Main ──
function parseTranscript(rawPages) {
    if (rawPages.every(p => p.items.length === 0)) {
        throw new TranscriptError('No text in this PDF. A scan or photo cannot be read, use the PDF from your university\'s system.');
    }
    const pages = rawPages.map(page => ({ width: page.width, lines: transcriptLines(page) }));
    const columns = courseColumns(pages);
    const pageEvents = columns.length ? transcriptEvents(pages, columns) : [];
    const events = pageEvents.flat(2);
    events.starts = columns;
    const semesters = groupSemesters(pageEvents);
    semesters.forEach((s, i) => s.rows.forEach(row => { row.table = `${i}/${row.column}`; }));
    events.forEach(e => { if (e.words && e.semester) e.table = `${semesters.indexOf(e.semester)}/${e.column}`; });
    const rows = semesters.flatMap(s => s.rows);

    const texts = events.filter(e => e.text).map(e => e.text);
    const printed = text => [...text.matchAll(/(?<![\d.,])[0-4][.,]\d{2,3}(?!\d|[.,]\d)/g)].map(m => Number(m[0].replace(',', '.')));
    const allPrinted = printed(texts.join(' '));
    const blockPrinted = new Map(semesters.map(s => [s, printed(s.text)]));
    const isIn = (values, gpa) => values.some(v => Math.abs(v - gpa) <= 0.0101);

    const legend = legendScale(texts);
    const builtIn = Object.entries(GRADE_SCALES).filter(([name]) => name !== 'custom');
    const known = new Set([...builtIn.map(([, s]) => s), ...EXTRA_SCALES, legend ?? {}].flatMap(s => Object.keys(s)).concat(ZERO_GRADES));

    let best = null;
    const credits = rows.length ? creditReaders(rows, events) : [];
    for (const readGrade of gradeReaders(rows, known)) {
        const grades = new Map(rows.map(row => [row, readGrade(row)]));
        for (const { read: readCredit, hint } of credits) {
            const entries = rows.map(row => ({ row, grade: grades.get(row), credit: readCredit(row) })).filter(e => known.has(e.grade));
            const complete = entries.filter(e => e.credit !== null);
            const total = complete.reduce((sum, e) => sum + e.credit, 0);
            if (total === 0 || total / complete.length > 20 || complete.some(e => e.credit > 60)) continue;

            const scales = builtIn.map(([name, scale]) => ({ name, scale, bonus: 0.02 }));
            if (legend) scales.push({ scale: legend, bonus: 0.015 });
            for (const other of credits) {
                const scale = other.read !== readCredit && rowScale(complete, other.read);
                if (scale) scales.push({ scale, bonus: 0.01 });
            }
            EXTRA_SCALES.forEach(scale => scales.push({ scale, bonus: 0, needsProof: true }));

            for (const { name, scale, bonus, needsProof } of scales) {
                for (const countZeros of [true, false]) {
                    const value = grade => scale[grade] ?? (countZeros && ZERO_GRADES.includes(grade) ? 0 : undefined);
                    const usable = complete.filter(e => value(e.grade) !== undefined);
                    const result = checkAgainstPrinted(semesters, usable, value, blockPrinted, allPrinted, isIn);
                    if (needsProof && !(result.overallFound && result.share > 0.4)) continue;
                    const conflicts = legend ? usable.filter(e => e.grade in legend && legend[e.grade] !== value(e.grade)).length : 0;
                    const score = result.share + (result.overallFound ? 0.5 : 0) + hint + bonus + (countZeros ? 0.001 : 0)
                        - (entries.length - usable.length) / Math.max(entries.length, 1)
                        - (rows.length - entries.length) / rows.length * 0.3 - (conflicts ? 0.3 : 0);
                    if (usable.length && (!best || score > best.score)) {
                        best = { score, name, scale, value, usable, ...result };
                    }
                }
            }
        }
    }
    if (!best) {
        throw new TranscriptError('No courses with a credit and letter grade were found in this PDF.');
    }
    return transcriptResult(semesters, best, rows.length);
}

// Share of the calculated term and cumulative GPAs that are printed on the transcript
function checkAgainstPrinted(semesters, usable, value, blockPrinted, allPrinted, isIn) {
    const bySemester = new Map(semesters.map(s => [s, []]));
    const owner = new Map(semesters.flatMap(s => s.rows.map(row => [row, s])));
    usable.forEach(e => bySemester.get(owner.get(e.row)).push(e));

    const average = entries => {
        const credits = entries.reduce((sum, e) => sum + e.credit, 0);
        return credits ? entries.reduce((sum, e) => sum + e.credit * value(e.grade), 0) / credits : null;
    };
    const latest = new Map();  // a retaken course counts once, with its last grade
    let found = 0;
    let checks = 0;
    let overall = null;
    for (const [semester, entries] of bySemester) {
        entries.forEach(e => latest.set(courseKey(e.row.code), e));
        const term = average(entries);
        if (term === null) continue;
        overall = average([...latest.values()]);
        for (const gpa of [term, overall]) {
            checks++;
            found += isIn(blockPrinted.get(semester), gpa) ? 1 : isIn(allPrinted, gpa) ? 0.3 : 0;
        }
    }
    return { share: checks ? found / checks : 0, overall, overallFound: overall !== null && isIn(allPrinted, overall), bySemester };
}

function transcriptResult(semesters, best, rowCount) {
    // Grades like NA or DZ become the failing grade of a built-in scale
    const failing = Object.keys(best.scale).filter(g => best.scale[g] === 0).pop();
    const custom = best.name ? null : Object.fromEntries(Object.entries(best.scale).sort((a, b) => b[1] - a[1]));
    const result = semesters.map(s => ({
        name: s.name,
        courses: best.bySemester.get(s).map(({ row, grade, credit }) => {
            let letterGrade = grade;
            if (!(grade in best.scale)) {
                if (custom) custom[grade] = 0;
                else letterGrade = failing;
            }
            return { code: row.code, credit, letterGrade };
        })
    })).filter(s => s.courses.length > 0);
    return {
        semesters: result,
        scale: best.name ?? 'custom',
        customScale: custom,
        verified: best.overallFound,
        skipped: rowCount - best.usable.length
    };
}
