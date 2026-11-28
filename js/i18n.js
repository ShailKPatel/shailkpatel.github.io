/*
 * In-place language switching. No reload, no redirect.
 *
 * English lives in the HTML itself; other languages are flat JSON files in /i18n/<code>.json
 * mapping key -> string. Missing keys fall back to the English already on the page,
 * so a partial translation is safe to ship.
 *
 * Markup:
 *   data-i18n="nav.home"                       -> sets textContent
 *   data-i18n-html="hero.bio"                  -> sets innerHTML (our own trusted files only)
 *   data-i18n-attr="aria-label:x.y,title:x.z"  -> sets attributes
 *   data-i18n-tpl="hero.tagline"               -> sentence template; child elements marked
 *       data-slot="name" are kept (with their listeners) and placed at {name}, so each
 *       language can reorder them: "{stack}. Shipped {work} and {papers} before {grad}."
 *
 * Strings built in JS: window.i18nT(key, englishFallback, { n: 3 }) fills {n} placeholders;
 * listen for the 'i18n:change' event to re-render them.
 *
 * Language list + boot-time detection live in the inline script in <head> (window.I18N).
 */
(function () {
    'use strict';

    var cfg = window.I18N;
    if (!cfg) return;

    var root = document.documentElement;
    var readyLangs = cfg.langs.filter(function (l) { return l.ready; });
    var cache = {};       // code -> Promise<dict>
    var nodes = null;     // [{ el, text?, html?, attrs? }] English snapshot, taken lazily
    var current = 'en';
    var currentDict = null;

    if (cfg.dict) cache[cfg.lang] = cfg.dict;

    function isReady(code) {
        return readyLangs.some(function (l) { return l.code === code; });
    }

    function load(code) {
        // No translation yet: show the English already in the page, no network request
        if (code === 'en' || !isReady(code)) return Promise.resolve(null);
        if (!cache[code]) {
            cache[code] = fetch('i18n/' + code + '.json?v=' + cfg.v).then(function (r) {
                if (!r.ok) throw new Error('i18n ' + code + ': HTTP ' + r.status);
                return r.json();
            });
        }
        // Drop failed loads so a later attempt can retry
        cache[code].catch(function () { delete cache[code]; });
        return cache[code];
    }

    function parseAttrs(spec) {
        return spec.split(',').map(function (pair) {
            var i = pair.indexOf(':');
            return { name: pair.slice(0, i).trim(), key: pair.slice(i + 1).trim() };
        });
    }

    // Remember the English for every tagged element so switching back needs no fetch
    function snapshot() {
        if (nodes) return nodes;
        nodes = [];
        document.querySelectorAll('[data-i18n],[data-i18n-html],[data-i18n-attr],[data-i18n-tpl]').forEach(function (el) {
            var n = { el: el };
            if (el.hasAttribute('data-i18n')) n.text = { key: el.getAttribute('data-i18n'), en: el.textContent };
            if (el.hasAttribute('data-i18n-html')) n.html = { key: el.getAttribute('data-i18n-html'), en: el.innerHTML };
            if (el.hasAttribute('data-i18n-attr')) {
                n.attrs = parseAttrs(el.getAttribute('data-i18n-attr')).map(function (a) {
                    return { name: a.name, key: a.key, en: el.getAttribute(a.name) };
                });
            }
            if (el.hasAttribute('data-i18n-tpl')) {
                n.tpl = { key: el.getAttribute('data-i18n-tpl'), en: Array.prototype.slice.call(el.childNodes), slots: {} };
                el.querySelectorAll(':scope > [data-slot]').forEach(function (c) {
                    n.tpl.slots[c.getAttribute('data-slot')] = c;
                });
            }
            nodes.push(n);
        });
        return nodes;
    }

    function apply(dict) {
        function pick(key, en) {
            return dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : en;
        }
        snapshot().forEach(function (n) {
            if (n.text) n.el.textContent = pick(n.text.key, n.text.en);
            if (n.html) n.el.innerHTML = pick(n.html.key, n.html.en);
            if (n.tpl) fillTemplate(n.el, n.tpl, dict && dict[n.tpl.key]);
            if (n.attrs) n.attrs.forEach(function (a) {
                var v = pick(a.key, a.en);
                if (v == null) n.el.removeAttribute(a.name); else n.el.setAttribute(a.name, v);
            });
        });
    }

    // Rebuild a template element: text parts become text nodes, {slot} reuses the original child
    function fillTemplate(el, tpl, str) {
        var parts = typeof str === 'string' ? str.split(/(\{[a-z0-9_]+\})/i) : null;
        while (el.firstChild) el.removeChild(el.firstChild);
        if (!parts) {
            tpl.en.forEach(function (node) { el.appendChild(node); });
            return;
        }
        parts.forEach(function (part) {
            var m = /^\{([a-z0-9_]+)\}$/i.exec(part);
            if (m && tpl.slots[m[1]]) el.appendChild(tpl.slots[m[1]]);
            else if (part) el.appendChild(document.createTextNode(part));
        });
    }

    function t(key, en, vars) {
        var str = currentDict && Object.prototype.hasOwnProperty.call(currentDict, key) ? currentDict[key] : en;
        return String(str).replace(/\{([a-z0-9_]+)\}/gi, function (all, name) {
            return vars && name in vars ? vars[name] : all;
        });
    }
    window.i18nT = t;

    function nameOf(code) {
        for (var i = 0; i < cfg.langs.length; i++) if (cfg.langs[i].code === code) return cfg.langs[i].name;
        return code;
    }

    function syncSelects(code) {
        document.querySelectorAll('.lang-switch').forEach(function (sw) {
            sw.querySelector('.lang-btn-code').textContent = code.toUpperCase();
            sw.querySelector('.lang-btn').setAttribute('aria-label', 'Language: ' + nameOf(code));
            sw.querySelectorAll('.lang-opt').forEach(function (o) {
                o.setAttribute('aria-selected', String(o.getAttribute('data-value') === code));
            });
        });
    }

    function setLang(code, persist) {
        return load(code).then(function (dict) {
            currentDict = dict;
            apply(dict);
            current = code;
            // lang attribute describes the text actually shown (screen readers, fonts)
            root.lang = isReady(code) ? code : 'en';
            syncSelects(code);
            if (persist) {
                try { localStorage.setItem('lang', code); } catch (e) {}
                // Keep a shared ?lang= link consistent with what is on screen
                try {
                    var url = new URL(location.href);
                    if (url.searchParams.has('lang')) {
                        url.searchParams.set('lang', code);
                        history.replaceState(history.state, '', url);
                    }
                } catch (e) {}
            }
            document.dispatchEvent(new CustomEvent('i18n:change', { detail: { lang: code, dict: dict } }));
        }).catch(function (err) {
            console.warn(err);
            syncSelects(current); // revert the dropdown, keep current text
        }).then(function () {
            root.classList.remove('i18n-pending');
        });
    }

    function prefetchAll() {
        readyLangs.forEach(function (l) { if (l.code !== current) load(l.code); });
    }

    // Custom listbox: native <select> popups can't be themed on every platform
    function initSwitch(sw, idx) {
        var btn = sw.querySelector('.lang-btn');
        var menu = sw.querySelector('.lang-menu');
        var opts = [];
        var active = -1;

        menu.innerHTML = '';
        cfg.langs.forEach(function (l, i) {
            var li = document.createElement('li');
            li.className = 'lang-opt';
            li.id = 'lang-opt-' + idx + '-' + l.code;
            li.setAttribute('role', 'option');
            li.setAttribute('data-value', l.code);
            li.setAttribute('aria-selected', String(l.code === current));
            li.innerHTML = '<span class="lang-opt-code"></span><span class="lang-opt-name"></span>';
            li.firstChild.textContent = l.code.toUpperCase();
            li.lastChild.textContent = l.name;
            li.lastChild.lang = l.code;
            li.addEventListener('mousemove', function () { setActive(i); });
            li.addEventListener('click', function () { choose(i); });
            menu.appendChild(li);
            opts.push(li);
        });

        function isOpen() { return menu.classList.contains('open'); }

        function setActive(i) {
            if (active >= 0) opts[active].classList.remove('active');
            active = (i + opts.length) % opts.length;
            opts[active].classList.add('active');
            menu.setAttribute('aria-activedescendant', opts[active].id);
            opts[active].scrollIntoView({ block: 'nearest' });
        }

        function open() {
            prefetchAll();
            menu.classList.add('open');
            btn.setAttribute('aria-expanded', 'true');
            var sel = 0;
            opts.forEach(function (o, i) { if (o.getAttribute('data-value') === current) sel = i; });
            setActive(sel);
            menu.focus({ preventScroll: true });
        }

        function close(refocus) {
            if (!isOpen()) return;
            menu.classList.remove('open');
            btn.setAttribute('aria-expanded', 'false');
            if (refocus) btn.focus({ preventScroll: true });
        }

        function choose(i) {
            close(true);
            var code = opts[i].getAttribute('data-value');
            if (code !== current) setLang(code, true);
        }

        btn.addEventListener('click', function () { isOpen() ? close(true) : open(); });
        btn.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
        });
        btn.addEventListener('pointerenter', prefetchAll, { once: true });

        menu.addEventListener('keydown', function (e) {
            switch (e.key) {
                case 'ArrowDown': e.preventDefault(); setActive(active + 1); break;
                case 'ArrowUp': e.preventDefault(); setActive(active - 1); break;
                case 'Home': e.preventDefault(); setActive(0); break;
                case 'End': e.preventDefault(); setActive(opts.length - 1); break;
                case 'Enter': case ' ': e.preventDefault(); choose(active); break;
                case 'Escape': e.preventDefault(); close(true); break;
                case 'Tab': close(false); break;
                default:
                    // Type-ahead on code or native name
                    if (e.key.length === 1) {
                        var k = e.key.toLowerCase();
                        for (var n = 1; n <= opts.length; n++) {
                            var j = (active + n) % opts.length;
                            var o = opts[j];
                            if (o.getAttribute('data-value')[0] === k || o.textContent.slice(2).toLowerCase()[0] === k) { setActive(j); break; }
                        }
                    }
            }
        });

        document.addEventListener('pointerdown', function (e) { if (!sw.contains(e.target)) close(false); });
        menu.addEventListener('focusout', function (e) {
            if (!sw.contains(e.relatedTarget)) close(false);
        });
    }

    function initSelects() {
        document.querySelectorAll('.lang-switch').forEach(initSwitch);
        syncSelects(current);
    }

    function init() {
        initSelects();
        // Sync dropdowns for a saved/linked choice; only ready languages actually swap text
        if (cfg.lang !== 'en') setLang(cfg.lang, false);
    }

    window.setLang = function (code) { return setLang(code, true); };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
