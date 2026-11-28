document.addEventListener('DOMContentLoaded', function () {

    // Translate a UI string built here; falls back to English when i18n.js is absent
    const T = function (key, en, vars) {
        return window.i18nT ? window.i18nT(key, en, vars)
            : en.replace(/\{(\w+)\}/g, function (all, k) { return vars && k in vars ? vars[k] : all; });
    };

    /* ── Theme Toggle ── */
    // Phones have no top bar (hidden in CSS), so no toggle: always dark there
    const mobileQuery = window.matchMedia('(max-width: 767px)');
    const themeToggle = document.getElementById('theme-toggle');
    if (themeToggle) {
        const savedTheme = localStorage.getItem('theme') || 'dark';
        if (savedTheme === 'dark' || mobileQuery.matches) {
            document.body.classList.add('dark-theme');
            themeToggle.checked = true;
        } else {
            document.body.classList.remove('dark-theme');
            themeToggle.checked = false;
        }

        themeToggle.addEventListener('change', function () {
            if (this.checked) {
                document.body.classList.add('dark-theme');
                localStorage.setItem('theme', 'dark');
            } else {
                document.body.classList.remove('dark-theme');
                localStorage.setItem('theme', 'light');
            }
        });

        // Resizing down to phone width forces dark; back up restores the saved choice
        mobileQuery.addEventListener('change', function (e) {
            const dark = e.matches || localStorage.getItem('theme') !== 'light';
            document.body.classList.toggle('dark-theme', dark);
            themeToggle.checked = dark;
        });
    }

    /* ── Mobile Menu ── */
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const mobileMenu = document.getElementById('mobile-menu');
    if (mobileMenuBtn && mobileMenu) {
        mobileMenuBtn.addEventListener('click', function () {
            mobileMenu.classList.toggle('hidden');
        });
    }

    /* ── Active Nav Link on Scroll ── */
    const navLinks = document.querySelectorAll('.nav-link');

    function updateActiveNavLink() {
        const sections = document.querySelectorAll('section[id]');
        const scrollPos = window.scrollY + 120;

        sections.forEach(function (section) {
            const top = section.offsetTop;
            const height = section.offsetHeight;
            const id = section.getAttribute('id');
            if (scrollPos >= top && scrollPos < top + height) {
                navLinks.forEach(function (link) {
                    link.classList.remove('active');
                    if (link.getAttribute('data-section') === id) {
                        link.classList.add('active');
                    }
                });
            }
        });
    }

    window.addEventListener('scroll', debounce(updateActiveNavLink, 12));
    updateActiveNavLink();

    /* ── Smooth Scroll on Nav Click ── */
    navLinks.forEach(function (link) {
        link.addEventListener('click', function (e) {
            e.preventDefault();
            const targetId = this.getAttribute('href');
            const target = document.querySelector(targetId);
            if (target) {
                window.scrollTo({ top: target.offsetTop - 72, behavior: 'smooth' });
            }
            // Close mobile menu if open
            if (mobileMenu) mobileMenu.classList.add('hidden');
        });
    });

    /* ── Navbar: tighten on scroll ── */
    const navbar = document.querySelector('nav');
    window.addEventListener('scroll', function () {
        if (window.scrollY > 40) {
            navbar.classList.add('scrolled');
        } else {
            navbar.classList.remove('scrolled');
        }
    });

    /* ── Section title visibility observer ── */
    const titleObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (entry.isIntersecting) {
                entry.target.classList.add('visible');
            }
        });
    }, { threshold: 0.25 });

    document.querySelectorAll('.section-title').forEach(function (el) {
        titleObserver.observe(el);
    });

    /* ── Scroll-reveal for cards ── */
    const revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (entry.isIntersecting) {
                entry.target.classList.add('visible');
                revealObserver.unobserve(entry.target);
            }
        });
    }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });

    document.querySelectorAll('.reveal').forEach(function (el) {
        revealObserver.observe(el);
    });

    /* ── Parallax shapes (subtle) ── */
    const parallaxShapes = debounce(function () {
        const scrolled = window.pageYOffset;
        document.querySelectorAll('.shape').forEach(function (shape, i) {
            const speed = 0.06 + i * 0.025;
            shape.style.transform = 'translateY(' + (-scrolled * speed) + 'px)';
        });
    }, 16);

    window.addEventListener('scroll', parallaxShapes);

    /* ── Navbar-brand scroll to top ── */
    document.getElementById('navbar-brand')?.addEventListener('click', function (e) {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    /* ── Footer year ── */
    const yearEl = document.getElementById('current-year');
    if (yearEl) yearEl.textContent = new Date().getFullYear();

    /* ── Email handler ── */
    window.tryMailto = function (mailtoUrl) {
        const emailWindow = window.open(mailtoUrl, '_blank');
        setTimeout(function () {
            if (!emailWindow || emailWindow.closed) {
                const params = mailtoUrl.split('?')[1] || '';
                const subject = (params.match(/subject=([^&]*)/) || [])[1] || '';
                const body = (params.match(/body=([^&]*)/) || [])[1] || '';
                const to = mailtoUrl.split('?')[0].replace('mailto:', '');
                window.location.href = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + to + '&su=' + subject + '&body=' + body;
            } else {
                emailWindow.close();
            }
        }, 500);
    };

    /* ── PDF Viewer ── */
    function initPDFViewer() {
        if (typeof pdfjsLib !== 'undefined') {
            pdfjsLib.GlobalWorkerOptions.workerSrc =
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
            document.querySelectorAll('.pdf-viewer-container[data-pdf]').forEach(setupPDF);
        }
    }

    // One viewer per paper: each container names its PDF in data-pdf and
    // holds its own canvas and page indicator. Click to turn the page.
    function setupPDF(container) {
        const url = container.getAttribute('data-pdf');
        const canvas = container.querySelector('.pdf-canvas');
        const indicator = container.querySelector('.pdf-page-indicator');

        if (!url || !canvas || !indicator) return;

        const ctx = canvas.getContext('2d');
        let pdfDoc = null;
        let currentPage = 1;
        let totalPages = 0;
        let rendering = false;

        function renderPage(pageNum) {
            if (rendering || !pdfDoc) return;
            rendering = true;
            canvas.style.opacity = '0.35';

            pdfDoc.getPage(pageNum).then(function (page) {
                const rotation = page.rotate;
                const viewport = page.getViewport({ scale: 3.0, rotation: rotation });

                canvas.width = viewport.width;
                canvas.height = viewport.height;
                canvas.style.width = '100%';
                canvas.style.height = 'auto';

                page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function () {
                    canvas.style.opacity = '1';
                    indicator.textContent = pageNum + ' / ' + totalPages;
                    rendering = false;
                });
            });
        }

        function nextPage() {
            if (!pdfDoc || rendering) return;
            currentPage = (currentPage >= totalPages) ? 1 : currentPage + 1;
            renderPage(currentPage);
        }

        pdfjsLib.getDocument(url).promise.then(function (pdf) {
            pdfDoc = pdf;
            totalPages = pdf.numPages;
            renderPage(currentPage);
        }).catch(function (err) {
            // A 404 means the paper's PDF has not been added yet
            const missing = err && err.name === 'MissingPDFException';
            if (!missing) console.warn('PDF load error:', err);
            const showError = function () {
                indicator.textContent = missing ? T('js.pdf_soon', 'PDF coming soon') : T('js.pdf_unavailable', 'PDF unavailable');
            };
            showError();
            document.addEventListener('i18n:change', showError);
            container.classList.add('pdf-missing');
        });

        container.addEventListener('click', nextPage);
    }

    // Init PDF after a short delay to let pdf.js finish loading
    setTimeout(initPDFViewer, 300);

    /* ── Role durations in the hero's experience card ──
       data-start / data-end are "YYYY-MM"; no end means the role is current.
       Counted inclusively, as LinkedIn does: Jan to Jun is 6 months. */
    function renderDurations() {
    document.querySelectorAll('.tip-duration[data-start]').forEach(function (el) {
        const parse = function (s) {
            const parts = s.split('-');
            return Number(parts[0]) * 12 + Number(parts[1]) - 1;
        };
        const now = new Date();
        const start = parse(el.getAttribute('data-start'));
        const endAttr = el.getAttribute('data-end');
        const end = endAttr ? parse(endAttr) : now.getFullYear() * 12 + now.getMonth();
        const months = Math.max(1, end - start + 1);
        const y = Math.floor(months / 12);
        const m = months % 12;
        const out = [];
        if (y) out.push(y === 1 ? T('js.yr_one', '{n} yr', { n: y }) : T('js.yr_other', '{n} yrs', { n: y }));
        if (m) out.push(m === 1 ? T('js.mo_one', '{n} mo', { n: m }) : T('js.mo_other', '{n} mos', { n: m }));
        el.textContent = out.join(T('js.duration_sep', ' '));
    });
    }
    renderDurations();
    document.addEventListener('i18n:change', renderDurations);


    /* ── Degree progress bar in Education ──
       data-start / data-end are "YYYY-MM"; fills by how much of the degree has elapsed. */
    function renderProgress() {
    document.querySelectorAll('.edu-progress[data-start][data-end]').forEach(function (el) {
        const parse = function (s) {
            const parts = s.split('-');
            return new Date(Number(parts[0]), Number(parts[1]) - 1, 1).getTime();
        };
        const start = parse(el.getAttribute('data-start'));
        const end = parse(el.getAttribute('data-end'));
        const pct = Math.min(100, Math.max(0, ((Date.now() - start) / (end - start)) * 100));
        const fill = el.querySelector('.edu-progress-fill');
        const now = el.querySelector('.edu-progress-now');
        if (fill) fill.style.width = pct.toFixed(1) + '%';
        if (now) now.textContent = pct >= 100 ? T('js.graduated', 'Graduated') : T('js.pct_complete', '{n}% complete', { n: Math.round(pct) });
    });
    }
    renderProgress();
    document.addEventListener('i18n:change', renderProgress);


    /* ── Phone language pill ──
       Tapping the dimmed backdrop closes the sheet (the button toggles it in js/i18n.js).
       The pill tucks away while scrolling down and returns on scroll up or near the top. */
    const mobileLang = document.querySelector('.lang-switch--mobile');
    if (mobileLang) {
        const langBtn = mobileLang.querySelector('.lang-btn');
        const langMenu = mobileLang.querySelector('.lang-menu');
        mobileLang.querySelector('.lang-backdrop').addEventListener('click', function () {
            if (langMenu.classList.contains('open')) langBtn.click();
        });

        let lastY = window.scrollY;
        window.addEventListener('scroll', function () {
            const y = window.scrollY;
            if (Math.abs(y - lastY) < 8) return;
            const tuck = y > lastY && y > 200 && !langMenu.classList.contains('open');
            mobileLang.classList.toggle('is-tucked', tuck);
            lastY = y;
        }, { passive: true });
    }

});

/* ── Debounce utility ── */
function debounce(func, wait) {
    let timeout;
    return function (...args) {
        clearTimeout(timeout);
        timeout = setTimeout(function () { func(...args); }, wait);
    };
}
