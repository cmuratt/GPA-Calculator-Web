// ============================================
// Guided tour (? button): blurs the page, highlights one area at a time and explains it
// ============================================

const TOUR_STEPS = [
    { screen: 'start', target: '.chart-panel', title: 'Your progress', text: 'Your overall GPA after each semester. Tap a semester to see its values.' },
    { screen: 'start', target: '#btn-saved-profile', title: 'Saved Profile', text: 'Your own semesters and courses. Everything is stored only on this device.' },
    { screen: 'start', target: '#btn-guest-mode', title: 'Guest Mode', text: 'A quick calculation for someone else: enter a GPA and credits, then add courses. Nothing is saved.' },
    { screen: 'start', target: '#btn-import', title: 'Import transcript', text: 'Pick your transcript PDF and your semesters, courses and grade scale are filled in. The file never leaves your device.' },
    { screen: 'start', target: '#btn-settings', title: 'Settings', text: 'Theme, color and your university\'s grade scale. Back up your courses here from time to time.' },
    { screen: 'profile', target: '.semester-actions', title: 'Semesters', text: 'Start by adding a semester. The newest one comes first in the tabs below.' },
    { screen: 'profile', target: '#profile-input-bar', title: 'Courses', text: 'Type a code and credit, choose the grade and press Add. To change or delete a course, tap it in the list first. Adding a course you took before replaces its old grade.' },
    { screen: 'profile', target: '#overall-gpa', title: 'Overall GPA', text: 'Calculated from all your semesters. A retaken course counts once, with its latest grade.' },
    { screen: 'profile', target: '#scenario-toggle', title: 'Scenario', text: 'What if you got an AA? Turn this on and change anything. Your real courses come back when you turn it off.' },
    { screen: 'guest', target: '.status-card', title: 'Current status', text: 'In Guest Mode, start with the current CGPA and total credits, failed courses included.' },
    { screen: 'guest', target: '#guest-input-bar', title: 'New and retaken courses', text: 'Add the courses you expect. For a retaken course also choose its old grade.' },
    { screen: 'guest', target: '#projected-gpa-banner', title: 'Projected GPA', text: 'The result: old GPA, new GPA and the difference.' }
];

class Tour {
    constructor() {
        this.root = document.getElementById('tour');
        this.onKey = e => {
            if (e.key === 'Escape') this.stop();
            else if (e.key === 'ArrowRight') this.go(1);
            else if (e.key === 'ArrowLeft') this.go(-1);
        };
        this.onResize = () => this._place();
    }

    start() {
        app._closeSettings();
        app._dismissUndo();
        this.screen = 'start';
        // Skip what is not on the page, like the chart before there are courses
        this.steps = TOUR_STEPS.filter(s => s.screen !== 'start' || document.querySelector(s.target).offsetParent);
        this.index = 0;
        document.querySelectorAll('.screen').forEach(s => { s.inert = true; });
        document.addEventListener('keydown', this.onKey);
        window.addEventListener('resize', this.onResize);
        this.root.hidden = false;
        this._show();
    }

    stop() {
        clearTimeout(this.timer);
        document.removeEventListener('keydown', this.onKey);
        window.removeEventListener('resize', this.onResize);
        document.querySelectorAll('.screen').forEach(s => { s.inert = false; });
        this.root.hidden = true;
        if (this.screen !== 'start') app.showStartScreen();
        document.getElementById('btn-help').focus({ preventScroll: true });
    }

    go(step) {
        const next = this.index + step;
        if (next < 0) return;
        if (next >= this.steps.length) {
            this.stop();
            return;
        }
        this.index = next;
        this._show();
    }

    _show() {
        const step = this.steps[this.index];
        if (step.screen !== this.screen) {
            this.screen = step.screen;
            if (step.screen === 'profile') app.showProfileScreen();
            else if (step.screen === 'guest') app.showGuestScreen();
            else app.showStartScreen();
        }
        document.getElementById('tour-count').textContent = `${this.index + 1} / ${this.steps.length}`;
        document.getElementById('tour-title').textContent = step.title;
        document.getElementById('tour-text').textContent = step.text;
        document.getElementById('tour-back').disabled = this.index === 0;
        const next = document.getElementById('tour-next');
        next.textContent = this.index === this.steps.length - 1 ? 'Done' : 'Next';
        next.focus({ preventScroll: true });

        document.querySelector(step.target).scrollIntoView({ block: 'nearest', inline: 'nearest' });
        this._place();
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this._place(), 400);  // screens slide in for 350ms
    }

    // Four blurred panels leave a hole around the target; the card goes where there is room
    _place() {
        const box = document.querySelector(this.steps[this.index].target).getBoundingClientRect();
        const pad = 6;
        const W = window.innerWidth;
        const H = window.innerHeight;
        const top = Math.max(0, box.top - pad);
        const left = Math.max(0, box.left - pad);
        const right = Math.min(W, box.right + pad);
        const bottom = Math.min(H, box.bottom + pad);
        const set = (el, x, y, w, h) => Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });

        const [above, below, before, after] = this.root.querySelectorAll('.tour-blur');
        set(above, 0, 0, W, top);
        set(below, 0, bottom, W, H - bottom);
        set(before, 0, top, left, bottom - top);
        set(after, right, top, W - right, bottom - top);
        set(this.root.querySelector('.tour-ring'), left, top, right - left, bottom - top);

        const card = this.root.querySelector('.tour-card');
        const gap = 14;
        const x = Math.min(Math.max(12, (left + right - card.offsetWidth) / 2), W - card.offsetWidth - 12);
        const fitsBelow = bottom + gap + card.offsetHeight <= H - 12;
        const y = fitsBelow ? bottom + gap : Math.max(12, top - gap - card.offsetHeight);
        card.style.left = `${x}px`;
        card.style.top = `${y}px`;
    }
}

const tour = new Tour();
