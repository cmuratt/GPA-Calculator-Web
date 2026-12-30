/* ============================================
   GPA Calculator Mobile PWA — Application Logic
   Converted from Java Swing by Murat Can IŞIK
   ============================================ */

// ── Letter Grade Definitions ──
// The chosen scale only fills the grade selects. A name used by several scales
// must have the same value in each built-in scale, so saved grades keep their value in any of them.
const GRADE_SCALES = {
    double: { AA: 4.0, BA: 3.5, BB: 3.0, CB: 2.5, CC: 2.0, DC: 1.5, DD: 1.0, FD: 0.5, FF: 0.0 },
    doubleplus: {
        'AA': 4.0, 'BA+': 3.75, 'BA': 3.5, 'BB+': 3.25, 'BB': 3.0, 'CB+': 2.75, 'CB': 2.5, 'CC+': 2.25,
        'CC': 2.0, 'DC+': 1.75, 'DC': 1.5, 'DD+': 1.25, 'DD': 1.0, 'FF': 0.0, 'VF': 0.0
    },
    plusminus: {
        'A': 4.0, 'A-': 3.7, 'B+': 3.3, 'B': 3.0, 'B-': 2.7, 'C+': 2.3,
        'C': 2.0, 'C-': 1.7, 'D+': 1.3, 'D': 1.0, 'F': 0.0
    }
};
// A transcript can add GRADE_SCALES.custom. There a letter may have another value (B = 3.5),
// so the chosen scale has the last word.
const LETTER_GRADES = {};

function updateLetterGrades(scale) {
    for (const name of Object.keys(LETTER_GRADES)) delete LETTER_GRADES[name];
    Object.assign(LETTER_GRADES, GRADE_SCALES.custom, GRADE_SCALES.double, GRADE_SCALES.doubleplus,
        GRADE_SCALES.plusminus, GRADE_SCALES[scale]);
}
updateLetterGrades('double');

// { letter: value } from storage, a backup or a transcript; null when it is not a usable scale
function validScale(scale) {
    if (typeof scale !== 'object' || scale === null || Array.isArray(scale)) return null;
    const entries = Object.entries(scale);
    const ok = entries.length > 0 && entries.every(([name, value]) =>
        /^\p{Lu}{1,2}[+-]?\d?$/u.test(name) && typeof value === 'number' && value >= 0 && value <= 4);
    return ok ? Object.fromEntries(entries) : null;
}

// 3.5 → "3.5", 3.75 → "3.75"
function formatGradeValue(name) {
    const value = LETTER_GRADES[name] ?? 0;
    return value.toFixed(Number.isInteger(value * 10) ? 1 : 2);
}

// ── Course Model ──
class Course {
    constructor(code, credit, letterGrade, retaken = false) {
        this.code = code;
        this.credit = credit;
        this.letterGrade = letterGrade;
        this.retaken = retaken;  // replaced by a later attempt; excluded from GPA and credits
    }

    getValue() {
        return LETTER_GRADES[this.letterGrade] ?? 0;
    }
}

// "BİL 123", "bil123" and "BIL 123" are the same course: ignore case, spaces and Turkish letters
function courseKey(code) {
    return code.replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f\s]/g, '').toUpperCase();
}

// ── GPA Manager (Business Logic) ──
class GPAManager {
    constructor() {
        this.semesterMap = new Map();  // semesterName -> [Course, ...] (Map keeps insertion order, even for names like "1")
        this.loadData();
    }

    // ── Semester Operations ──
    addSemester(name) {
        if (name && !this.semesterMap.has(name)) {
            this.semesterMap.set(name, []);
            this.saveData();
            return true;
        }
        return false;
    }

    removeSemester(name) {
        if (this.semesterMap.has(name)) {
            this.semesterMap.delete(name);
            this.reconcileRetakes();
            this.saveData();
            return true;
        }
        return false;
    }

    renameSemester(oldName, newName) {
        if (this.semesterMap.has(oldName) &&
            !this.semesterMap.has(newName) &&
            newName && newName.trim()) {
            const newMap = new Map();
            for (const [key, value] of this.semesterMap) {
                newMap.set(key === oldName ? newName : key, value);
            }
            this.semesterMap = newMap;
            this.saveData();
            return true;
        }
        return false;
    }

    getSemesterNames() {
        return [...this.semesterMap.keys()];
    }

    getCourses(semesterName) {
        return this.semesterMap.get(semesterName) || [];
    }

    // ── Course Operations ──
    // `replaced` is a findAttempts() result: those attempts stop counting
    addCourse(semesterName, course, replaced = []) {
        if (this.semesterMap.has(semesterName)) {
            replaced.forEach(r => { r.course.retaken = true; });
            this.semesterMap.get(semesterName).push(course);
            this.saveData();
        }
    }

    // Returns the attempts that count again because of the removal
    removeCourse(semesterName, index) {
        if (!this.semesterMap.has(semesterName)) return [];
        this.semesterMap.get(semesterName).splice(index, 1);
        const reactivated = this.reconcileRetakes();
        this.saveData();
        return reactivated;
    }

    updateCourse(semesterName, index, newCode, newCredit, newGrade, replaced = []) {
        const course = this.getCourses(semesterName)[index];
        if (!course) return;
        replaced.forEach(r => { r.course.retaken = true; });
        course.code = newCode;
        course.credit = newCredit;
        course.letterGrade = newGrade;
        this.reconcileRetakes();
        this.saveData();
    }

    // ── Retaken Courses ──
    // Counting attempts of the same course: [{ semester, course }], oldest semester first
    findAttempts(code, except = null) {
        const key = courseKey(code);
        const found = [];
        for (const [semester, courses] of this.semesterMap) {
            for (const course of courses) {
                if (course !== except && !course.retaken && courseKey(course.code) === key) {
                    found.push({ semester, course });
                }
            }
        }
        return found;
    }

    // If the attempt that replaced a course is gone, the latest remaining one counts again
    reconcileRetakes() {
        const active = new Set();
        const latestRetaken = new Map();
        for (const [semester, courses] of this.semesterMap) {
            for (const course of courses) {
                const key = courseKey(course.code);
                if (course.retaken) latestRetaken.set(key, { semester, course });
                else active.add(key);
            }
        }
        const reactivated = [];
        for (const [key, entry] of latestRetaken) {
            if (!active.has(key)) {
                entry.course.retaken = false;
                reactivated.push(entry);
            }
        }
        return reactivated;
    }

    // ── GPA Calculations ──
    calculateSemesterGPA(semesterName) {
        return this._totals(this.getCourses(semesterName)).gpa;
    }

    calculateSemesterCredits(semesterName) {
        return this._totals(this.getCourses(semesterName)).credits;
    }

    calculateTotalCGPA() {
        return this._totals([...this.semesterMap.values()].flat()).gpa;
    }

    calculateTotalCredits() {
        return this._totals([...this.semesterMap.values()].flat()).credits;
    }

    // A course with an oldGrade is a retake: its old attempt is taken out of the current totals.
    // Returns null when those old attempts cannot be part of the given CGPA and credits.
    calculateProjectedCGPA(currentGPA, currentTotalCredits, newCourses) {
        let points = currentGPA * currentTotalCredits;
        let credits = currentTotalCredits;
        for (const c of newCourses) {
            if (!c.oldGrade) continue;
            points -= c.credit * LETTER_GRADES[c.oldGrade];
            credits -= c.credit;
        }
        const rounding = currentTotalCredits * 0.005 + 1e-9;  // the CGPA is typed with 2 decimals
        if (credits < 0 || points < -rounding || points > credits * 4 + rounding) return null;
        points = Math.min(Math.max(points, 0), credits * 4);
        return this._totals(newCourses, points, credits).gpa;
    }

    // One entry per semester that has credits: term GPA and overall GPA up to that semester
    getHistory() {
        const history = [];
        let points = 0;
        let credits = 0;
        for (const [name, courses] of this.semesterMap) {
            const term = this._totals(courses);
            if (term.credits === 0) continue;
            points += term.points;
            credits += term.credits;
            history.push({ name, term: term.gpa, overall: points / credits });
        }
        return history;
    }

    _totals(courses, points = 0, credits = 0) {
        for (const c of courses) {
            if (c.retaken) continue;
            points += c.credit * (LETTER_GRADES[c.letterGrade] ?? 0);
            credits += c.credit;
        }
        credits = Math.round(credits * 100) / 100;  // 0.1 + 0.2
        return { points, credits, gpa: credits > 0 ? points / credits : 0 };
    }

    // ── Persistence ──
    saveData() {
        try {
            const data = {};
            for (const [name, courses] of this.semesterMap) {
                data[name] = courses.map(c => ({
                    code: c.code,
                    credit: c.credit,
                    letterGrade: c.letterGrade,
                    retaken: c.retaken
                }));
            }
            localStorage.setItem('gpa_data', JSON.stringify(data));
            // JSON objects move integer-like keys to the front, so order is stored separately
            localStorage.setItem('gpa_semester_order', JSON.stringify(this.getSemesterNames()));
            return true;
        } catch (e) {
            console.error('Error saving data:', e);
            return false;
        }
    }

    loadData() {
        try {
            const raw = localStorage.getItem('gpa_data');
            if (raw) {
                const data = JSON.parse(raw);
                this.semesterMap = new Map();
                for (const name of this._orderedNames(data)) {
                    this.semesterMap.set(name, data[name].map(c =>
                        new Course(c.code, c.credit, c.letterGrade, c.retaken === true)
                    ));
                }
            }
        } catch (e) {
            console.error('Error loading data:', e);
            this.semesterMap = new Map();
        }
    }

    // Saved order first, then any semester missing from it (data saved by older versions)
    _orderedNames(data) {
        const names = Object.keys(data);
        let order = [];
        try {
            const saved = JSON.parse(localStorage.getItem('gpa_semester_order'));
            if (Array.isArray(saved)) order = saved.filter(name => names.includes(name));
        } catch (e) {
            console.error('Error loading semester order:', e);
        }
        return [...new Set([...order, ...names])];
    }

    // ── Backup ──
    exportBackup(gradeScale) {
        return JSON.stringify({
            app: 'gpa-calculator',
            version: 1,
            exportedAt: new Date().toISOString(),
            gradeScale,
            customScale: GRADE_SCALES.custom,
            semesters: [...this.semesterMap].map(([name, courses]) => ({ name, courses }))
        }, null, 2);
    }

    // Returns a validated Map, or throws. Does not touch current data.
    parseBackup(text) {
        const backup = JSON.parse(text);
        if (backup?.app !== 'gpa-calculator' || backup.version !== 1 || !Array.isArray(backup.semesters)) {
            throw new Error('Not a GPA Calculator backup');
        }
        const customScale = validScale(backup.customScale);
        const known = { ...LETTER_GRADES, ...customScale };
        const map = new Map();
        for (const { name, courses } of backup.semesters) {
            if (typeof name !== 'string' || !name || map.has(name) || !Array.isArray(courses)) {
                throw new Error('Invalid semester in backup');
            }
            map.set(name, courses.map(c => {
                if (typeof c.code !== 'string' || !Number.isFinite(c.credit) || c.credit < 0 ||
                    !Object.hasOwn(known, c.letterGrade)) {
                    throw new Error('Invalid course in backup');
                }
                return new Course(c.code, c.credit, c.letterGrade, c.retaken === true);
            }));
        }
        const gradeScale = backup.gradeScale === 'custom' && !customScale ? undefined : backup.gradeScale;
        return { semesters: map, gradeScale, customScale };
    }

    // ── Deep Clone for Scenario Mode ──
    getSnapshot() {
        const snapshot = new Map();
        for (const [name, courses] of this.semesterMap) {
            snapshot.set(name, courses.map(c => new Course(c.code, c.credit, c.letterGrade, c.retaken)));
        }
        return snapshot;
    }

    restoreSnapshot(snapshot) {
        this.semesterMap = new Map();
        for (const [name, courses] of snapshot) {
            this.semesterMap.set(name, courses.map(c => new Course(c.code, c.credit, c.letterGrade, c.retaken)));
        }
    }
}

// ── Application Controller ──
class App {
    constructor() {
        this.manager = new GPAManager();
        this.currentSemester = null;
        this.selectedProfileRow = -1;
        this.selectedGuestRow = -1;
        this.guestCourses = [];
        this.modalCallback = null;

        // Scenario mode
        this.scenarioActive = false;
        this.scenarioSnapshot = null;
        this._originalSaveData = this.manager.saveData.bind(this.manager);

        // Settings
        this.settingsOpen = false;

        this._bindGuestEvents();
        ['profile-code', 'profile-credit', 'guest-code', 'guest-credit'].forEach(id =>
            document.getElementById(id).addEventListener('input', () => this._updateActionButtons()));
        this._updateActionButtons();  // the browser may have restored typed text
        this._loadSettings();
        this._protectStorage();
    }

    // ── Settings ──
    toggleSettings() {
        this.settingsOpen = !this.settingsOpen;
        const panel = document.getElementById('settings-panel');
        const btn = document.getElementById('btn-settings');
        panel.classList.toggle('active', this.settingsOpen);
        btn.classList.toggle('active', this.settingsOpen);
    }

    _closeSettings() {
        this.settingsOpen = false;
        document.getElementById('settings-panel').classList.remove('active');
        document.getElementById('btn-settings').classList.remove('active');
    }

    toggleTheme() {
        const body = document.body;
        body.classList.toggle('light-theme');
        const isLight = body.classList.contains('light-theme');
        localStorage.setItem('gpa_theme', isLight ? 'light' : 'dark');
        this._updateSystemBarColor();
    }

    // Android paints its system bars with theme-color: use the page background, not the accent
    _updateSystemBarColor() {
        document.querySelector('meta[name="theme-color"]').content =
            getComputedStyle(document.body).getPropertyValue('--bg-dark').trim();
    }

    setAccentColor(color) {
        document.documentElement.style.setProperty('--accent', color);

        // Glow and soft variants are derived from --accent-rgb in style.css, per theme
        const r = parseInt(color.slice(1,3), 16);
        const g = parseInt(color.slice(3,5), 16);
        const b = parseInt(color.slice(5,7), 16);
        document.documentElement.style.setProperty('--accent-rgb', `${r}, ${g}, ${b}`);
        document.documentElement.style.setProperty('--accent-hover', color);

        // Update active dot
        document.querySelectorAll('.color-dot').forEach(dot => {
            dot.classList.toggle('active', dot.dataset.color === color);
        });

        localStorage.setItem('gpa_accent', color);
    }

    // The scale read from a transcript, or null to remove it
    _setCustomScale(scale) {
        if (scale) {
            GRADE_SCALES.custom = scale;
            localStorage.setItem('gpa_custom_scale', JSON.stringify(scale));
        } else {
            delete GRADE_SCALES.custom;
            localStorage.removeItem('gpa_custom_scale');
        }
        document.querySelector('[data-scale="custom"]').hidden = !scale;
    }

    setGradeScale(scale) {
        this.gradeScale = scale;
        updateLetterGrades(scale);
        document.querySelectorAll('.grade-scale button').forEach(btn => {
            btn.setAttribute('aria-pressed', btn.dataset.scale === scale);
        });
        this._populateGradeSelects();
        localStorage.setItem('gpa_grade_scale', scale);
        this._renderChart();
    }

    _loadSettings() {
        // Grade scale
        let custom = null;
        try {
            custom = validScale(JSON.parse(localStorage.getItem('gpa_custom_scale')));
        } catch (e) {
            console.error('Error reading the custom scale:', e);
        }
        this._setCustomScale(custom);
        const scale = localStorage.getItem('gpa_grade_scale');
        this.setGradeScale(Object.hasOwn(GRADE_SCALES, scale) ? scale : 'double');

        // Theme
        const theme = localStorage.getItem('gpa_theme');
        if (theme === 'light') {
            document.body.classList.add('light-theme');
        }
        this._updateSystemBarColor();

        // Accent color
        const accent = localStorage.getItem('gpa_accent');
        if (accent) {
            this.setAccentColor(accent);
        }
    }

    // ── Data Safety ──
    _isIOS() {
        return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);  // iPadOS
    }

    _protectStorage() {
        // Ask the browser not to evict our data; it may refuse
        navigator.storage?.persist?.().catch(() => {});

        // Safari deletes site data after 7 days of browser use without a visit;
        // Home Screen apps have their own counter, so point iOS users there
        const standalone = navigator.standalone === true ||
            window.matchMedia('(display-mode: standalone)').matches;
        if (this._isIOS() && !standalone) {
            document.getElementById('ios-notice').classList.add('visible');
        }
    }

    async backupData() {
        if (this.manager.getSemesterNames().length === 0) {
            this._showToast('Nothing to back up yet!', 'error');
            return;
        }
        const name = `gpa-backup-${new Date().toISOString().slice(0, 10)}.json`;
        const file = new File([this.manager.exportBackup(this.gradeScale)], name, { type: 'application/json' });

        // Downloads are unreliable in iOS Home Screen apps; the share sheet offers "Save to Files"
        if (this._isIOS() && navigator.canShare?.({ files: [file] })) {
            try {
                await navigator.share({ files: [file] });
                return;
            } catch (e) {
                if (e.name === 'AbortError') return;  // user closed the share sheet
            }
        }

        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        this._showToast('Backup file created', 'success');
    }

    async restoreData(input) {
        const file = input.files[0];
        if (!file) return;

        let backup;
        try {
            backup = this.manager.parseBackup(await file.text());
        } catch (e) {
            console.error('Error reading backup:', e);
            this._showToast('Not a valid backup file!', 'error');
            return;
        } finally {
            input.value = '';  // allow picking the same file again
        }

        const apply = () => {
            const previous = this.manager.getSnapshot();
            this.manager.restoreSnapshot(backup.semesters);
            this.manager.reconcileRetakes();
            if (!this.manager.saveData()) {
                this.manager.restoreSnapshot(previous);
                this._showToast('Could not save the backup!', 'error');
                return;
            }
            this.currentSemester = null;
            this._closeSettings();
            // Older backups have no scale: keep the current one
            if (backup.customScale) this._setCustomScale(backup.customScale);
            this.setGradeScale(Object.hasOwn(GRADE_SCALES, backup.gradeScale) ? backup.gradeScale : this.gradeScale);
            this._showToast('Backup restored', 'success');
        };

        if (this.manager.getSemesterNames().length === 0) {
            apply();
            return;
        }
        this._openModal('Restore Backup', 'Type "RESTORE" to replace current data', '', (text) => {
            if (text.trim().toUpperCase() === 'RESTORE') {
                apply();
            } else {
                this._showToast('Restore cancelled', 'error');
            }
        });
    }

    // ── Transcript Import ──
    async importTranscript(input) {
        const file = input.files[0];
        if (!file) return;

        this._closeSettings();
        const btn = document.getElementById('btn-import');
        btn.disabled = true;
        this._showToast('Reading transcript...');
        let transcript;
        try {
            transcript = await readTranscript(file);
        } catch (e) {
            console.error('Error reading transcript:', e);
            this._showToast('Import failed', 'error');
            this._openConfirm('Import Failed', e instanceof TranscriptError
                ? e.message : 'Something went wrong while reading this PDF.', () => {});
            return;
        } finally {
            btn.disabled = false;
            input.value = '';  // allow picking the same file again
        }

        const courses = transcript.semesters.reduce((sum, s) => sum + s.courses.length, 0);
        const notes = [`Found ${courses} courses in ${transcript.semesters.length} semesters.`];
        if (!transcript.verified) {
            notes.push('The GPA could not be confirmed with the one on the transcript, so please check the courses afterwards.');
        }
        const hasData = this.manager.getSemesterNames().length > 0;
        if (hasData) notes.push('They will replace your current semesters.');

        this._dismissUndo();
        if (transcript.verified && !hasData) {
            this._applyTranscript(transcript, courses);
        } else {
            this._openConfirm('Import Transcript?', notes.join(' '), () => this._applyTranscript(transcript, courses));
        }
    }

    _applyTranscript(transcript, count) {
        const undoCourses = this._createUndo();
        const previous = this.manager.getSnapshot();
        const previousScale = this.gradeScale;
        const previousCustom = GRADE_SCALES.custom ?? null;

        // Only the last attempt of a course counts
        const semesters = new Map();
        const latest = new Map();
        for (const { name, courses } of transcript.semesters) {
            semesters.set(name, courses.map(({ code, credit, letterGrade }) => {
                const course = new Course(code, credit, letterGrade);
                const earlier = latest.get(courseKey(code));
                if (earlier) earlier.retaken = true;
                latest.set(courseKey(code), course);
                return course;
            }));
        }
        this.manager.restoreSnapshot(semesters);
        if (!this.manager.saveData()) {
            this.manager.restoreSnapshot(previous);
            this._showToast('Could not save the courses!', 'error');
            return;
        }
        if (transcript.customScale) this._setCustomScale(transcript.customScale);
        this.setGradeScale(transcript.scale);

        this.currentSemester = [...semesters.keys()].pop();
        this.showProfileScreen();
        const gpa = this.manager.calculateTotalCGPA().toFixed(2);
        this._showToast(`${count} courses added, GPA ${gpa}`, 'success', () => {
            this._setCustomScale(previousCustom);
            this.setGradeScale(previousScale);
            undoCourses();
        });
    }

    // ── Scenario Mode ──
    toggleScenario() {
        const checkbox = document.getElementById('scenario-checkbox');
        const banner = document.getElementById('scenario-banner');

        if (!this.scenarioActive) {
            // Activate scenario mode — snapshot current data
            this.scenarioActive = true;
            checkbox.checked = true;
            banner.classList.add('active');
            this.scenarioSnapshot = this.manager.getSnapshot();

            // Override saveData to be a no-op in scenario mode
            this.manager.saveData = () => {};

            this._showToast('Scenario mode ON — changes are temporary', 'success');
        } else {
            // Deactivate scenario mode — restore original data
            this.scenarioActive = false;
            checkbox.checked = false;
            banner.classList.remove('active');

            // Restore original saveData function
            this.manager.saveData = this._originalSaveData;

            // Restore snapshot
            if (this.scenarioSnapshot) {
                this.manager.restoreSnapshot(this.scenarioSnapshot);
                this.scenarioSnapshot = null;
            }

            // Refresh UI
            this._renderSemesterTabs();
            this._openCurrentSemester();
            this._updateOverallGPA();

            this._showToast('Scenario mode OFF — restored original data', 'success');
        }
    }

    // ── Screen Navigation ──
    showStartScreen() {
        // If scenario mode is active, deactivate when leaving profile
        if (this.scenarioActive) {
            this.toggleScenario();
        }
        this._closeSettings();
        this._switchScreen('start-screen');
        this._renderChart();
    }

    showProfileScreen() {
        this._closeSettings();
        this._switchScreen('profile-screen');
        this._renderSemesterTabs();
        this._updateOverallGPA();

        this._openCurrentSemester();
    }

    // Current semester, else the last viewed one, else the newest
    _openCurrentSemester() {
        const names = this.manager.getSemesterNames();
        const name = [this.currentSemester, localStorage.getItem('gpa_last_semester')]
            .find(n => names.includes(n)) ?? names[names.length - 1];
        if (name !== undefined) {
            this._selectSemesterTab(name);
        } else {
            this.currentSemester = null;
            this.selectedProfileRow = -1;
            this._clearProfileInputs();
            this._renderProfileTable();
            this._updateTermGPA();
        }
    }

    showGuestScreen() {
        this._closeSettings();
        this._switchScreen('guest-screen');
        this._renderGuestTable();
        this._updateProjectedGPA();
    }

    _switchScreen(screenId) {
        this._dismissUndo();
        document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
        document.getElementById(screenId).classList.add('active');
        this.selectedProfileRow = -1;
        this.selectedGuestRow = -1;
        this._clearProfileInputs();
        this._clearGuestInputs();
    }

    // ── Semester Management ──
    addSemester() {
        this._openModal('Add Semester', 'Semester Name', '', (name) => {
            if (name && name.trim()) {
                if (this.manager.addSemester(name.trim())) {
                    this.currentSemester = name.trim();
                    this._renderSemesterTabs();
                    this._selectSemesterTab(name.trim());
                    this._updateOverallGPA();
                    this._showToast('Semester added', 'success');
                } else {
                    this._showToast('Semester already exists!', 'error');
                }
            }
        });
    }

    renameSemester() {
        if (!this.currentSemester) {
            this._showToast('No semester selected!', 'error');
            return;
        }
        this._openModal('Rename Semester', 'New Name', this.currentSemester, (newName) => {
            if (newName && newName.trim() && newName.trim() !== this.currentSemester) {
                if (this.manager.renameSemester(this.currentSemester, newName.trim())) {
                    this.currentSemester = newName.trim();
                    this._renderSemesterTabs();
                    this._selectSemesterTab(newName.trim());
                    this._showToast('Semester renamed', 'success');
                } else {
                    this._showToast('Name invalid or already exists!', 'error');
                }
            }
        });
    }

    deleteSemester() {
        if (!this.currentSemester) {
            this._showToast('No semester selected!', 'error');
            return;
        }
        this._openModal('Delete Semester', `Type "DELETE" to confirm deletion of "${this.currentSemester}"`, '', (input) => {
            if (input === 'DELETE') {
                const undo = this._createUndo();
                this.manager.removeSemester(this.currentSemester);
                this._renderSemesterTabs();
                this._openCurrentSemester();
                this._updateOverallGPA();
                this._showToast('Semester deleted', 'success', undo);
            } else {
                this._showToast('Deletion cancelled', 'error');
            }
        });
    }

    _renderSemesterTabs() {
        const container = document.getElementById('tabs-scroll');
        container.innerHTML = '';
        const names = this.manager.getSemesterNames().reverse();  // newest first

        names.forEach(name => {
            const btn = document.createElement('button');
            btn.className = 'tab-btn';
            btn.textContent = name;
            btn.dataset.semester = name;
            btn.addEventListener('click', () => {
                this.currentSemester = name;
                this._selectSemesterTab(name);
            });
            container.appendChild(btn);
        });
    }

    _selectSemesterTab(name) {
        this.currentSemester = name;
        localStorage.setItem('gpa_last_semester', name);
        this.selectedProfileRow = -1;
        this._clearProfileInputs();

        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.semester === name);
        });

        const activeTab = document.querySelector('.tab-btn.active');
        if (activeTab) {
            activeTab.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }

        this._renderProfileTable();
        this._updateTermGPA();
    }

    // ── Profile Course Operations ──
    addCourseToProfile() {
        if (!this.currentSemester) {
            this._showToast('Create a semester first!', 'error');
            return;
        }

        const code = document.getElementById('profile-code').value.toUpperCase().trim();
        const creditStr = document.getElementById('profile-credit').value;
        const grade = document.getElementById('profile-grade').value;

        if (!code) { this._showToast('Enter a course code!', 'error'); return; }
        const credit = this._parseCredit(creditStr);
        if (credit === null) { this._showToast('Credit must be 0 or more!', 'error'); return; }

        const replaced = this.manager.findAttempts(code);
        this._confirmRetake(code, grade, replaced, () => {
            this.manager.addCourse(this.currentSemester, new Course(code, credit, grade), replaced);

            this._renderProfileTable();
            this._updateTermGPA();
            this._updateOverallGPA();
            this._clearProfileInputs();
            this._showToast(`${code} added`, 'success');
        });
    }

    // Runs onConfirm directly when the course was not taken before
    _confirmRetake(code, grade, replaced, onConfirm) {
        if (replaced.length === 0) {
            onConfirm();
            return;
        }
        const list = replaced
            .map(({ semester, course }) => `${course.code} (${course.letterGrade}, ${course.credit} cr) in "${semester}"`)
            .join(' and ');
        this._openConfirm('Retaken Course?',
            `${code} (${grade}) will count instead of ${list}. Are you sure?`, onConfirm);
    }

    updateCourseInProfile() {
        if (this.selectedProfileRow === -1) {
            this._showToast('Select a course to update!', 'error');
            return;
        }

        const code = document.getElementById('profile-code').value.toUpperCase().trim();
        const creditStr = document.getElementById('profile-credit').value;
        const grade = document.getElementById('profile-grade').value;

        if (!code) { this._showToast('Enter a course code!', 'error'); return; }
        const credit = this._parseCredit(creditStr);
        if (credit === null) { this._showToast('Credit must be 0 or more!', 'error'); return; }

        const index = this.selectedProfileRow;
        const course = this.manager.getCourses(this.currentSemester)[index];

        // A replaced attempt stays replaced. If the code is unchanged, only earlier
        // semesters can be replaced (duplicates entered before retakes were supported).
        let replaced = course.retaken ? [] : this.manager.findAttempts(code, course);
        if (courseKey(course.code) === courseKey(code)) {
            const names = this.manager.getSemesterNames();
            const current = names.indexOf(this.currentSemester);
            replaced = replaced.filter(r => names.indexOf(r.semester) < current);
        }

        this._confirmRetake(code, grade, replaced, () => {
            this.manager.updateCourse(this.currentSemester, index, code, credit, grade, replaced);

            this.selectedProfileRow = -1;
            this._renderProfileTable();
            this._updateTermGPA();
            this._updateOverallGPA();
            this._clearProfileInputs();
            this._showToast(`${code} updated`, 'success');
        });
    }

    deleteCourseFromProfile() {
        if (this.selectedProfileRow === -1) {
            this._showToast('Select a course to delete!', 'error');
            return;
        }

        const courses = this.manager.getCourses(this.currentSemester);
        const code = courses[this.selectedProfileRow]?.code || '';
        const undo = this._createUndo();
        const [reactivated] = this.manager.removeCourse(this.currentSemester, this.selectedProfileRow);

        this.selectedProfileRow = -1;
        this._renderProfileTable();
        this._updateTermGPA();
        this._updateOverallGPA();
        this._clearProfileInputs();
        this._showToast(reactivated
            ? `${code} deleted, the one in "${reactivated.semester}" counts again`
            : `${code} deleted`, 'success', undo);
    }

    // Call before a change. Safe as a full snapshot: any later change shows a new
    // toast, which removes the Undo button.
    _createUndo() {
        const snapshot = this.manager.getSnapshot();
        const semester = this.currentSemester;
        return () => {
            this.manager.restoreSnapshot(snapshot);
            this.manager.saveData();
            this.currentSemester = semester;
            this._renderSemesterTabs();
            this._openCurrentSemester();
            this._updateOverallGPA();
        };
    }

    _renderProfileTable() {
        const tbody = document.getElementById('profile-table-body');
        const emptyEl = document.getElementById('profile-empty');
        tbody.innerHTML = '';

        if (!this.currentSemester) {
            emptyEl.querySelector('p').textContent = 'Create a semester to get started.';
            emptyEl.classList.add('visible');
            return;
        }

        const courses = this.manager.getCourses(this.currentSemester);

        if (courses.length === 0) {
            emptyEl.querySelector('p').textContent = 'No courses yet. Add your first course below.';
            emptyEl.classList.add('visible');
        } else {
            emptyEl.classList.remove('visible');
        }

        courses.forEach((course, index) => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${this._escapeHtml(course.code)}</td>
                <td>${course.retaken ? this._retakenBadge(course) : course.credit}</td>
                <td>${course.letterGrade}</td>
                <td>${formatGradeValue(course.letterGrade)}</td>
            `;
            tr.classList.toggle('retaken', course.retaken);

            if (index === this.selectedProfileRow) {
                tr.classList.add('selected');
            }

            tr.addEventListener('click', () => {
                this._selectProfileRow(index, course);
            });

            tbody.appendChild(tr);
        });
    }

    // Shown in place of the credit: this attempt no longer counts
    _retakenBadge(course) {
        const [counting] = this.manager.findAttempts(course.code);
        const where = counting ? `<small>${this._escapeHtml(counting.semester)}</small>` : '';
        return `<span class="retaken-badge">Retaken</span>${where}`;
    }

    _selectProfileRow(index, course) {
        if (this.selectedProfileRow === index) {
            this.selectedProfileRow = -1;
            this._clearProfileInputs();
        } else {
            this.selectedProfileRow = index;
            document.getElementById('profile-code').value = course.code;
            document.getElementById('profile-credit').value = course.credit;
            this._setGradeSelect('profile-grade', course.letterGrade);
        }

        document.querySelectorAll('#profile-table-body tr').forEach((tr, i) => {
            tr.classList.toggle('selected', i === this.selectedProfileRow);
        });
        this._updateActionButtons();
    }

    _clearProfileInputs() {
        document.getElementById('profile-code').value = '';
        document.getElementById('profile-credit').value = '';
        this._setGradeSelect('profile-grade');
        this._updateActionButtons();
    }

    // Add needs something typed, Update and Delete need a selected course.
    // While a course is selected the inputs hold its values, so only Update applies.
    _updateActionButtons() {
        const refresh = (screen, selectedRow, addId, updateId, deleteId) => {
            const selected = selectedRow !== -1;
            const typed = ['code', 'credit'].some(field => {
                const input = document.getElementById(`${screen}-${field}`);
                return input.value.trim() !== '' || input.validity.badInput;
            });
            document.getElementById(addId).disabled = selected || !typed;
            document.getElementById(updateId).disabled = !selected;
            document.getElementById(deleteId).disabled = !selected;
        };
        refresh('profile', this.selectedProfileRow, 'btn-add-course', 'btn-update-course', 'btn-delete-course');
        refresh('guest', this.selectedGuestRow, 'btn-guest-add', 'btn-guest-update', 'btn-guest-delete');
    }

    _updateTermGPA() {
        const val = this.currentSemester
            ? this.manager.calculateSemesterGPA(this.currentSemester)
            : 0;
        document.getElementById('term-gpa-value').textContent = val.toFixed(2);
        document.getElementById('term-credits').textContent =
            `${this.manager.calculateSemesterCredits(this.currentSemester)} credits`;
    }

    _updateOverallGPA() {
        const val = this.manager.calculateTotalCGPA();
        document.getElementById('overall-gpa-value').textContent = val.toFixed(2);
        document.getElementById('overall-credits').textContent = `${this.manager.calculateTotalCredits()} credits`;
    }

    // ── GPA Chart (start screen) ──
    _renderChart() {
        const history = this.manager.getHistory();
        document.getElementById('start-screen').classList.toggle('has-chart', history.length > 0);
        if (history.length === 0) return;

        document.getElementById('chart-gpa-value').textContent = this.manager.calculateTotalCGPA().toFixed(2);
        document.getElementById('chart-credits').textContent = `${this.manager.calculateTotalCredits()} credits`;

        const W = 320, H = 120, LEFT = 22, RIGHT = 12, TOP = 10, BOTTOM = 10;
        const min = Math.min(3, Math.floor(Math.min(...history.map(p => p.overall))));
        const last = history.length - 1;
        const x = i => last === 0 ? (LEFT + W - RIGHT) / 2 : LEFT + i * (W - LEFT - RIGHT) / last;
        const y = v => TOP + (4 - v) * (H - TOP - BOTTOM) / (4 - min);

        const svg = document.getElementById('gpa-chart');
        svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
        svg.setAttribute('aria-label', 'GPA by semester. ' + history
            .map(p => `${p.name}: term ${p.term.toFixed(2)}, overall ${p.overall.toFixed(2)}`).join('; '));
        svg.replaceChildren();
        const add = (tag, className, attrs) => {
            const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
            el.setAttribute('class', className);
            for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
            svg.appendChild(el);
            return el;
        };

        for (let v = min; v <= 4; v++) {
            add('line', 'chart-grid', { x1: LEFT, x2: W - RIGHT, y1: y(v), y2: y(v) });
            add('text', 'chart-tick', { x: LEFT - 8, y: y(v) + 3 }).textContent = v;
        }
        const cursor = add('line', 'chart-cursor', { y1: TOP, y2: H - BOTTOM });
        add('path', 'chart-overall', { d: this._smoothPath(history.map((p, i) => [x(i), y(p.overall)])) });
        history.forEach((p, i) => add('circle', 'chart-overall-dot', { cx: x(i), cy: y(p.overall), r: 4 }));
        const ring = add('circle', 'chart-ring', { r: 7.5 });

        const select = (i) => {
            this._chartIndex = i;
            const p = history[i];
            cursor.setAttribute('x1', x(i));
            cursor.setAttribute('x2', x(i));
            ring.setAttribute('cx', x(i));
            ring.setAttribute('cy', y(p.overall));
            document.getElementById('chart-semester').textContent = p.name;
            document.getElementById('chart-overall-text').textContent = `Overall ${p.overall.toFixed(2)}`;
            document.getElementById('chart-term-text').textContent = `Term ${p.term.toFixed(2)}`;
        };
        select(last);

        // Tap, drag or hover anywhere: nearest semester
        svg.onpointerdown = svg.onpointermove = (e) => {
            const box = svg.getBoundingClientRect();
            const px = (e.clientX - box.left) * W / box.width;
            const i = last === 0 ? 0 : Math.round((px - LEFT) * last / (W - LEFT - RIGHT));
            select(Math.max(0, Math.min(last, i)));
        };
        svg.onkeydown = (e) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (step) select(Math.max(0, Math.min(last, this._chartIndex + step)));
        };
    }

    // Monotone cubic through evenly spaced points: curved, but never above or below the real values
    _smoothPath(points) {
        const n = points.length;
        let d = `M${points[0]}`;
        if (n < 2) return d;
        const step = (points[1][0] - points[0][0]) / 3;
        const delta = points.slice(1).map((p, i) => p[1] - points[i][1]);
        const slope = points.map((_, i) => {
            const a = delta[i - 1], b = delta[i];
            return a * b > 0 ? 2 * a * b / (a + b) : 0;
        });
        slope[0] = n === 2 ? delta[0] : (3 * delta[0] - slope[1]) / 2;
        slope[n - 1] = n === 2 ? delta[0] : (3 * delta[n - 2] - slope[n - 2]) / 2;
        for (let i = 1; i < n; i++) {
            const [x0, y0] = points[i - 1], [x1, y1] = points[i];
            d += `C${x0 + step},${y0 + slope[i - 1] / 3} ${x1 - step},${y1 - slope[i] / 3} ${x1},${y1}`;
        }
        return d;
    }

    // ── Guest Mode ──
    addCourseToGuest() {
        const course = this._readGuestInputs();
        if (!course) return;

        this.guestCourses.push(course);
        this._refreshGuest();
        this._showToast(`${course.code} added`, 'success');
    }

    updateCourseInGuest() {
        if (this.selectedGuestRow === -1) {
            this._showToast('Select a course to update!', 'error');
            return;
        }
        const course = this._readGuestInputs();
        if (!course) return;

        this.guestCourses[this.selectedGuestRow] = course;
        this._refreshGuest();
        this._showToast(`${course.code} updated`, 'success');
    }

    // Courses, current status and half-typed inputs
    clearGuest() {
        const gpaInput = document.getElementById('guest-current-gpa');
        const creditsInput = document.getElementById('guest-current-credits');
        const courses = this.guestCourses;
        const gpa = gpaInput.value;
        const credits = creditsInput.value;

        this.guestCourses = [];
        gpaInput.value = gpaInput.defaultValue;
        creditsInput.value = creditsInput.defaultValue;
        this._refreshGuest();
        this._showToast('All cleared', 'success', () => {
            this.guestCourses = courses;
            gpaInput.value = gpa;
            creditsInput.value = credits;
            this._refreshGuest();
        });
    }

    // Course from the guest inputs, or null (with a message) when the credit is invalid
    _readGuestInputs() {
        const code = document.getElementById('guest-code').value.toUpperCase().trim() || 'NEW';
        const credit = this._parseCredit(document.getElementById('guest-credit').value);
        if (credit === null) {
            this._showToast('Credit must be 0 or more!', 'error');
            return null;
        }
        const course = new Course(code, credit, document.getElementById('guest-grade').value);
        course.oldGrade = document.getElementById('guest-old-grade').value;  // '' = not a retake
        return course;
    }

    // Call after guestCourses changes
    _refreshGuest() {
        this.selectedGuestRow = -1;
        this._clearGuestInputs();
        this._renderGuestTable();
        this._updateProjectedGPA();
    }

    _clearGuestInputs() {
        document.getElementById('guest-code').value = '';
        document.getElementById('guest-credit').value = '';
        this._setGradeSelect('guest-grade');
        this._setGradeSelect('guest-old-grade');
        this._updateActionButtons();
    }

    _selectGuestRow(index, course) {
        if (this.selectedGuestRow === index) {
            this.selectedGuestRow = -1;
            this._clearGuestInputs();
        } else {
            this.selectedGuestRow = index;
            document.getElementById('guest-code').value = course.code;
            document.getElementById('guest-credit').value = course.credit;
            this._setGradeSelect('guest-grade', course.letterGrade);
            this._setGradeSelect('guest-old-grade', course.oldGrade);
        }

        document.querySelectorAll('#guest-table-body tr').forEach((tr, i) => {
            tr.classList.toggle('selected', i === this.selectedGuestRow);
        });
        this._updateActionButtons();
    }

    deleteCourseFromGuest() {
        if (this.selectedGuestRow === -1) {
            this._showToast('Select a course to delete!', 'error');
            return;
        }

        const index = this.selectedGuestRow;
        const [removed] = this.guestCourses.splice(index, 1);
        this._refreshGuest();
        this._showToast(`${removed.code} deleted`, 'success', () => {
            this.guestCourses.splice(index, 0, removed);
            this._refreshGuest();
        });
    }

    _renderGuestTable() {
        const tbody = document.getElementById('guest-table-body');
        const emptyEl = document.getElementById('guest-empty');
        tbody.innerHTML = '';

        if (this.guestCourses.length === 0) {
            emptyEl.classList.add('visible');
        } else {
            emptyEl.classList.remove('visible');
        }

        this.guestCourses.forEach((course, index) => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${this._escapeHtml(course.code)}</td>
                <td>${course.credit}</td>
                <td>${course.oldGrade ? `${course.oldGrade} → ` : ''}${course.letterGrade}</td>
                <td>${formatGradeValue(course.letterGrade)}</td>
            `;

            if (index === this.selectedGuestRow) {
                tr.classList.add('selected');
            }

            tr.addEventListener('click', () => {
                this._selectGuestRow(index, course);
            });

            tbody.appendChild(tr);
        });
    }

    _updateProjectedGPA() {
        const beforeEl = document.getElementById('projected-gpa-before');
        const changeEl = document.getElementById('projected-gpa-change');
        beforeEl.textContent = '';
        changeEl.textContent = '';

        const gpaInput = document.getElementById('guest-current-gpa');
        const creditsInput = document.getElementById('guest-current-credits');
        const errorEl = document.getElementById('guest-status-error');

        const currentGPA = Number(gpaInput.value.replace(',', '.'));  // empty counts as 0
        const currentCredits = Number(creditsInput.value);
        const gpaValid = currentGPA >= 0 && currentGPA <= 4;
        // A number input reports unreadable text as '', badInput tells it apart from empty
        const creditsValid = currentCredits >= 0 && !creditsInput.validity.badInput;

        gpaInput.setAttribute('aria-invalid', !gpaValid);
        creditsInput.setAttribute('aria-invalid', !creditsValid);
        errorEl.textContent = !gpaValid ? 'CGPA must be between 0.00 and 4.00'
            : !creditsValid ? 'Credits must be 0 or more' : '';
        if (!gpaValid || !creditsValid) {
            document.getElementById('projected-gpa-value').textContent = '–';
            return;
        }

        const projected = this.manager.calculateProjectedCGPA(currentGPA, currentCredits, this.guestCourses);
        if (projected === null) {
            errorEl.textContent = 'Retaken courses do not fit this CGPA and total credits';
            document.getElementById('projected-gpa-value').textContent = '–';
            return;
        }
        document.getElementById('projected-gpa-value').textContent = projected.toFixed(2);
        if (currentCredits > 0 && this.guestCourses.length > 0) {
            // Difference of the rounded values, so it matches what is shown
            const change = Math.round(projected.toFixed(2) * 100 - currentGPA.toFixed(2) * 100) / 100;
            beforeEl.textContent = `${currentGPA.toFixed(2)} →`;
            changeEl.textContent = `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change).toFixed(2)}`;
            changeEl.classList.toggle('up', change > 0);
            changeEl.classList.toggle('down', change < 0);
        }
    }

    _bindGuestEvents() {
        const gpaInput = document.getElementById('guest-current-gpa');
        const creditsInput = document.getElementById('guest-current-credits');

        [gpaInput, creditsInput].forEach(input => input.addEventListener('input', () => {
            this._dismissUndo();  // undoing "Clear All" would overwrite what is being typed
            this._updateProjectedGPA();
        }));
    }

    // ── Modal ──
    _openModal(title, placeholder, defaultValue, callback) {
        this._dismissUndo();
        const overlay = document.getElementById('modal-overlay');
        const titleEl = document.getElementById('modal-title');
        const inputEl = document.getElementById('modal-input');

        titleEl.textContent = title;
        document.getElementById('modal-message').hidden = true;
        inputEl.hidden = false;
        inputEl.placeholder = placeholder;
        inputEl.value = defaultValue;
        this.modalCallback = callback;

        overlay.classList.add('active');
        setTimeout(() => inputEl.focus(), 300);
    }

    // Yes/no question, no text input
    _openConfirm(title, message, callback) {
        this._dismissUndo();
        const messageEl = document.getElementById('modal-message');
        document.getElementById('modal-title').textContent = title;
        messageEl.textContent = message;
        messageEl.hidden = false;
        document.getElementById('modal-input').hidden = true;
        this.modalCallback = callback;

        document.activeElement?.blur();  // hide the phone keyboard
        document.getElementById('modal-overlay').classList.add('active');
    }

    closeModal() {
        const overlay = document.getElementById('modal-overlay');
        overlay.classList.remove('active');
        this.modalCallback = null;
    }

    confirmModal() {
        const inputEl = document.getElementById('modal-input');
        const value = inputEl.value;
        if (this.modalCallback) {
            this.modalCallback(value);
        }
        this.closeModal();
    }

    // ── Toast Notification ──
    _showToast(message, type = '', onUndo = null) {
        const toast = document.getElementById('toast');
        toast.textContent = message;
        toast.className = 'toast visible ' + type;

        if (onUndo) {
            const btn = document.createElement('button');
            btn.className = 'toast-undo';
            btn.textContent = 'Undo';
            btn.addEventListener('click', () => {
                onUndo();
                this._showToast('Restored', 'success');
            });
            toast.appendChild(btn);
            toast.classList.add('has-undo');
        }

        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            toast.classList.remove('visible');
        }, onUndo ? 6000 : 2200);
    }

    _dismissUndo() {
        const toast = document.getElementById('toast');
        if (toast.classList.contains('has-undo')) toast.classList.remove('visible');
    }

    // ── Utilities ──
    // 0 is valid on purpose: it lets users exclude a course's effect (e.g. in scenario mode)
    _parseCredit(text) {
        const credit = text.trim() === '' ? NaN : Number(text.replace(',', '.'));
        return credit >= 0 && credit < Infinity ? credit : null;
    }

    _populateGradeSelects() {
        const selects = [
            document.getElementById('profile-grade'),
            document.getElementById('guest-grade'),
            document.getElementById('guest-old-grade')
        ];

        selects.forEach(select => {
            select.innerHTML = '';
            for (const name of Object.keys(GRADE_SCALES[this.gradeScale])) {
                select.appendChild(this._gradeOption(name));
            }
        });
        document.getElementById('guest-old-grade').prepend(new Option('Not a retake', '', true, true));
    }

    _gradeOption(name) {
        return new Option(`${name} / ${formatGradeValue(name)}`, name);
    }

    // Without a grade: back to the first option. A saved grade of the other scale
    // gets a temporary option, so updating the course does not lose it.
    _setGradeSelect(id, grade = null) {
        const select = document.getElementById(id);
        select.querySelector('.other-scale')?.remove();
        if (grade === null) {
            select.selectedIndex = 0;
            return;
        }
        if (grade !== '' && !Object.hasOwn(GRADE_SCALES[this.gradeScale], grade)) {
            const option = this._gradeOption(grade);
            option.className = 'other-scale';
            select.appendChild(option);
        }
        select.value = grade;
    }

    _escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// ── Handle Enter key in modal ──
document.getElementById('modal-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        e.preventDefault();
        app.confirmModal();
    }
});

// ── Handle Enter key in profile inputs ──
['profile-code', 'profile-credit'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (app.selectedProfileRow !== -1) {
                    app.updateCourseInProfile();
                } else {
                    app.addCourseToProfile();
                }
            }
        });
    }
});

// ── Handle Enter key in guest inputs ──
['guest-code', 'guest-credit'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
        el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (app.selectedGuestRow !== -1) {
                    app.updateCourseInGuest();
                } else {
                    app.addCourseToGuest();
                }
            }
        });
    }
});

// ── Close settings when clicking outside ──
document.addEventListener('click', (e) => {
    if (app && app.settingsOpen) {
        const panel = document.getElementById('settings-panel');
        const btn = document.getElementById('btn-settings');
        if (!panel.contains(e.target) && !btn.contains(e.target)) {
            app._closeSettings();
        }
    }
});

// ── Initialize ──
const app = new App();

// ── Register Service Worker ──
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js')
            .then(reg => console.log('SW registered:', reg.scope))
            .catch(err => console.log('SW registration failed:', err));
    });
}
