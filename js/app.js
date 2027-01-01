'use strict';

(function () {
  const DATA_URL = 'data/lessons.json';
  const THEME_STORAGE_KEY = 'english-lessons-theme';

  const ROLE_LABELS = {
    subject: 'Подлежащее',
    aux: 'Вспомогательный глагол',
    verb: 'Глагол',
    object: 'Дополнение',
    modifier: 'Обстоятельство',
    particle: 'Частица / предлог',
    condition: 'Условие',
    result: 'Результат',
    other: 'Прочее',
  };

  const KIND_LABELS = {
    preposition: 'Управление предлогами',
    collocation: 'Сочетания слов',
    expression: 'Устойчивые выражения',
    phrasal: 'Фразовые глаголы',
  };

  const SECTIONS = [
    { key: 'rules', label: 'Правила' },
    { key: 'vocabulary', label: 'Лексика' },
    { key: 'exceptions', label: 'Исключения' },
    { key: 'prepositions', label: 'Предлоги и выражения' },
  ];

  const LEVELS = [
    { label: 'A0', start: 1, end: 50 },
    { label: 'A1', start: 51, end: 100 },
    { label: 'A2', start: 101, end: 150 },
    { label: 'B1', start: 151, end: 200 },
    { label: 'B2', start: 201, end: 250 },
    { label: 'C1', start: 251, end: 300 },
  ];

  const state = {
    lessons: [],
    byId: new Map(),
    index: [],
    currentId: null,
    pendingAnchor: null,
  };

  const $ = (sel, root = document) => root.querySelector(sel);

  /* ---------- DOM helpers (никакого innerHTML: данные из JSON всегда текст) ---------- */

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  // **жирный** → <strong>
  function rich(text) {
    const frag = document.createDocumentFragment();
    String(text ?? '').split(/(\*\*.+?\*\*)/g).forEach((part) => {
      if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
        frag.append(h('strong', null, part.slice(2, -2)));
      } else if (part) {
        frag.append(part);
      }
    });
    return frag;
  }

  const stripRich = (t) => String(t ?? '').replace(/\*\*/g, '');
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const norm = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е');

  // Если в тексте нет ручной разметки **…**, подсвечиваем само слово (с окончанием).
  function withWord(text, word) {
    text = String(text ?? '');
    if (text.includes('**') || !word) return rich(text);
    const m = new RegExp('\\b' + escapeRe(word) + '\\w*', 'i').exec(text);
    if (!m) return document.createTextNode(text);
    const frag = document.createDocumentFragment();
    frag.append(text.slice(0, m.index), h('strong', null, m[0]), text.slice(m.index + m[0].length));
    return frag;
  }

  /* ---------- Загрузка ---------- */

  async function init() {
    try {
      const res = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      state.lessons = (json.lessons || [])
        .map((l) => ({ ...l, id: String(l.id) }))
        .sort((a, b) => a.number - b.number);
      state.byId = new Map(state.lessons.map((l) => [l.id, l]));
    } catch (err) {
      showError(err);
      return;
    }
    buildIndex();
    renderSidebar();
    bindEvents();
    route();
  }

  function showError(err) {
    const onFile = location.protocol === 'file:';
    $('#view').replaceChildren(
      h('div', { class: 'error' },
        h('h2', null, 'Не удалось загрузить data/lessons.json'),
        h('p', null, String(err && err.message ? err.message : err)),
        onFile
          ? h('p', null,
              'Страница открыта через file://, браузер блокирует fetch для локальных файлов. ',
              'Запустите в папке проекта ', h('code', null, 'python3 -m http.server'),
              ' и откройте ', h('code', null, 'http://localhost:8000'), '.')
          : h('p', null, 'Проверьте, что файл существует и содержит корректный JSON.'))
    );
  }

  /* ---------- Роутинг: главная и #/lesson/<id> ---------- */

  function route() {
    const m = location.hash.match(/^#\/lesson\/(.+)$/);
    let id = null;
    if (m) {
      try {
        id = decodeURIComponent(m[1]);
      } catch {
        id = null;
      }
    }

    if (!location.hash || location.hash === '#/' || location.hash === '#/home') {
      renderHome();
      return;
    }
    if (!id || !state.byId.has(id)) {
      history.replaceState(null, '', '#/');
      renderHome();
      return;
    }

    state.currentId = id;
    const lesson = state.byId.get(id);
    renderLesson(lesson);

    document.title = `Урок ${lesson.number}: ${lesson.title}`;
    document.querySelectorAll('#lesson-list a').forEach((a) =>
      a.toggleAttribute('aria-current', a.dataset.id === id)
    );
    const active = $('#lesson-list a[aria-current]');
    if (active) {
      active.setAttribute('aria-current', 'page');
      const activeLevel = active.closest('details');
      if (activeLevel) activeLevel.open = true;
    }
    closeSidebar();

    if (state.pendingAnchor) {
      const anchor = state.pendingAnchor;
      state.pendingAnchor = null;
      requestAnimationFrame(() => scrollToAnchor(anchor));
    } else {
      window.scrollTo(0, 0);
    }
  }

  function renderHome() {
    state.currentId = null;
    state.pendingAnchor = null;
    document.title = 'English Lessons — английский по шагам';
    document.querySelectorAll('#lesson-list a[aria-current]').forEach((a) => a.removeAttribute('aria-current'));
    closeSidebar();

    const first = state.lessons[0];
    const recent = state.lessons.slice(-3).reverse();
    const topics = new Set(state.lessons.map((lesson) => lesson.topic).filter(Boolean));
    const vocabularyCount = state.lessons.reduce((count, lesson) => count + (lesson.vocabulary || []).length, 0);

    $('#view').replaceChildren(
      h('div', { class: 'home' },
        h('section', { class: 'home-hero', 'aria-labelledby': 'home-title' },
          h('div', { class: 'home-copy' },
            h('p', { class: 'home-eyebrow' }, 'Понятный английский — шаг за шагом'),
            h('h1', { id: 'home-title' }, 'Английская грамматика без хаоса'),
            h('p', { class: 'home-lead' },
              'Разбирайте правила на наглядных схемах, закрепляйте их примерами из видео и находите нужное через поиск.'),
            h('div', { class: 'home-actions' },
              first && h('a', { class: 'btn primary', href: '#/lesson/' + encodeURIComponent(first.id) },
                `Начать с урока ${first.number} →`),
              h('button', {
                class: 'btn home-search-btn',
                type: 'button',
                onclick: () => { $('#search').focus(); },
              }, 'Найти тему')),
          ),
          h('div', { class: 'home-visual', 'aria-hidden': 'true' },
            h('div', { class: 'home-visual-label' }, 'СОБЕРИ ПРЕДЛОЖЕНИЕ'),
            h('div', { class: 'home-formula' },
              h('span', { class: 'home-token subject' }, 'КТО?'),
              h('span', { class: 'home-plus' }, '+'),
              h('span', { class: 'home-token verb' }, 'ДЕЙСТВИЕ'),
              h('span', { class: 'home-plus' }, '+'),
              h('span', { class: 'home-token object' }, 'ЧТО?')),
            h('div', { class: 'home-visual-example' }, 'I learn English every day.'),
            h('div', { class: 'home-visual-caption' }, 'простые схемы · живые примеры')),
          h('div', { class: 'home-stats', 'aria-label': 'О курсе' },
            h('div', { class: 'home-stat' },
              h('strong', null, String(state.lessons.length)),
              h('span', null, 'уроков')),
            h('div', { class: 'home-stat' },
              h('strong', null, String(topics.size)),
              h('span', null, 'тем')),
            h('div', { class: 'home-stat' },
              h('strong', null, String(vocabularyCount)),
              h('span', null, 'слов и выражений')))),
        h('section', { class: 'home-lessons', 'aria-labelledby': 'home-lessons-title' },
          h('div', { class: 'home-section-head' },
            h('div', null,
              h('p', { class: 'home-eyebrow' }, 'Программа курса'),
              h('h2', { id: 'home-lessons-title' }, 'Последние уроки')),
            h('p', { class: 'home-section-hint' }, 'Выберите урок или начните с самого первого')),
          recent.length
            ? h('div', { class: 'home-lesson-grid' },
                recent.map((lesson) =>
                  h('a', {
                    class: 'home-lesson-card',
                    href: '#/lesson/' + encodeURIComponent(lesson.id),
                    'aria-label': `Урок ${lesson.number}: ${lesson.title}`,
                  },
                  h('span', { class: 'home-lesson-number' }, String(lesson.number).padStart(2, '0')),
                  h('span', { class: 'home-lesson-topic' }, lesson.topic || 'Урок английского'),
                  h('span', { class: 'home-lesson-title' }, lesson.title),
                  h('span', { class: 'home-lesson-arrow', 'aria-hidden': 'true' }, '↗')))
              )
            : h('p', { class: 'muted' }, 'Уроки скоро появятся.')),
        h('section', { class: 'home-benefits', 'aria-label': 'Как устроены уроки' },
          h('article', { class: 'home-benefit' },
            h('span', { class: 'home-benefit-icon', 'aria-hidden': 'true' }, '01'),
            h('h3', null, 'Сначала структура'),
            h('p', null, 'Правила показаны формулами и схемами, а не длинными объяснениями.')),
          h('article', { class: 'home-benefit' },
            h('span', { class: 'home-benefit-icon', 'aria-hidden': 'true' }, '02'),
            h('h3', null, 'Затем примеры'),
            h('p', null, 'Английские фразы с переводом помогают увидеть правило в контексте.')),
          h('article', { class: 'home-benefit' },
            h('span', { class: 'home-benefit-icon', 'aria-hidden': 'true' }, '03'),
            h('h3', null, 'Нужное — через поиск'),
            h('p', null, 'Ищите по слову, правилу, тегу или номеру урока в строке сверху.'))))
    );
    window.scrollTo(0, 0);
  }

  function scrollToAnchor(anchor) {
    if (!anchor || anchor === 'top') {
      window.scrollTo({ top: 0 });
      return;
    }
    const el = document.getElementById(anchor);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }

  function goTo(entry) {
    hideResults();
    if (state.currentId === entry.lessonId) {
      scrollToAnchor(entry.anchor);
    } else {
      state.pendingAnchor = entry.anchor;
      location.hash = '#/lesson/' + encodeURIComponent(entry.lessonId);
    }
  }

  function step(delta) {
    if (!state.currentId || location.hash !== '#/lesson/' + encodeURIComponent(state.currentId)) return;
    const i = state.lessons.findIndex((l) => l.id === state.currentId);
    const target = state.lessons[i + delta];
    if (target) location.hash = '#/lesson/' + encodeURIComponent(target.id);
  }

  /* ---------- Сайдбар ---------- */

  function renderSidebar() {
    $('#lesson-list').replaceChildren(
      ...LEVELS.map((level) => {
        const lessons = state.lessons.filter(
          (lesson) => lesson.number >= level.start && lesson.number <= level.end
        );
        const lessonLinks = lessons.length
          ? lessons.map((lesson) =>
              h('li', null,
                h('a', { href: '#/lesson/' + encodeURIComponent(lesson.id), 'data-id': lesson.id },
                  h('span', { class: 'n' }, String(lesson.number)),
                  h('span', null, lesson.title))))
          : [h('li', { class: 'level-empty' }, 'Уроки появятся позже')];

        return h('li', { class: 'level-group' },
          h('details', { class: 'level-details' },
            h('summary', { class: 'level-heading' },
              h('span', { class: 'level-name' }, level.label),
              h('span', { class: 'level-count' }, lessons.length ? `${lessons.length} уроков` : 'Скоро')),
            h('ol', { class: 'level-lessons', 'aria-label': `Уроки уровня ${level.label}` }, lessonLinks)));
      })
    );
  }

  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#sidebar-backdrop').classList.remove('visible');
    $('#menu-btn').setAttribute('aria-expanded', 'false');
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const themeColor = $('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'dark' ? '#11131b' : '#f5f6fb';
    const button = $('#theme-toggle');
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    const label = `Включить ${nextTheme === 'dark' ? 'тёмную' : 'светлую'} тему`;
    button.textContent = theme === 'dark' ? '☀' : '☾';
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  function initTheme() {
    let savedTheme = null;
    try {
      savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    } catch (err) {
      console.warn('Не удалось прочитать сохранённую тему.', err);
    }

    const systemTheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    applyTheme(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : systemTheme);
  }

  /* ---------- Рендер урока ---------- */

  function renderLesson(l) {
    const sections = SECTIONS.filter((s) => (l[s.key] || []).length);
    const renderers = {
      rules: renderRules,
      vocabulary: renderVocabulary,
      exceptions: renderExceptions,
      prepositions: renderPrepositions,
    };

    $('#view').replaceChildren(
      renderHead(l),
      h('nav', { class: 'section-nav', 'aria-label': 'Разделы урока' },
        sections.map((s) =>
          h('button', {
            type: 'button',
            onclick: () => document.getElementById('sec-' + s.key).scrollIntoView({ block: 'start' }),
          }, s.label))),
      ...sections.map((s) => renderers[s.key](l)),
      renderPager()
    );
  }

  function renderHead(l) {
    return h('header', { class: 'lesson-head', id: 'top' },
      h('div', { class: 'lesson-num', 'aria-hidden': 'true' }, String(l.number).padStart(2, '0')),
      h('div', null,
        h('h1', null, l.title),
        l.topic && h('p', { class: 'topic' }, l.topic)),
      h('div', { class: 'head-actions' },
        (l.tags || []).map((t) =>
          h('button', { class: 'chip', type: 'button', onclick: () => searchFor(t) }, '#' + t)))
    );
  }

  function renderPager() {
    const i = state.lessons.findIndex((l) => l.id === state.currentId);
    const prev = state.lessons[i - 1];
    const next = state.lessons[i + 1];
    const link = (l, label) =>
      h('a', { class: 'btn', href: '#/lesson/' + encodeURIComponent(l.id) }, label);
    return h('nav', { class: 'pager', 'aria-label': 'Соседние уроки' },
      prev ? link(prev, `← ${prev.number}. ${prev.title}`) : h('span'),
      next ? link(next, `${next.number}. ${next.title} →`) : h('span'));
  }

  /* --- Правила --- */

  function renderRules(l) {
    const sec = h('section', { class: 'section', id: 'sec-rules' }, h('h2', null, 'Правила'));
    const info = { roles: new Set(), optional: false };
    scanRoles(l.rules, info);
    if (info.roles.size || info.optional) sec.append(renderLegend(info));

    l.rules.forEach((r, i) => {
      sec.append(
        h('article', { class: 'rule item', id: 'rule-' + i },
          h('h3', null, r.title),
          r.note && h('p', { class: 'note' }, rich(r.note)),
          (r.diagrams || []).map(renderDiagram))
      );
    });
    return sec;
  }

  function scanRoles(node, info) {
    if (Array.isArray(node)) {
      node.forEach((n) => scanRoles(n, info));
    } else if (node && typeof node === 'object') {
      if (typeof node.role === 'string') info.roles.add(node.role);
      if (node.optional === true) info.optional = true;
      Object.values(node).forEach((v) => scanRoles(v, info));
    }
  }

  function renderLegend(info) {
    const roles = Object.keys(ROLE_LABELS).filter((r) => info.roles.has(r));
    return h('div', { class: 'legend', 'aria-label': 'Обозначения' },
      roles.map((r) => h('span', null, h('i', { class: 'swatch', 'data-role': r }), ROLE_LABELS[r])),
      info.optional && h('span', null, h('i', { class: 'swatch dashed' }), 'необязательный элемент'));
  }

  function renderExample(ex) {
    return h('div', { class: 'example' },
      h('p', { class: 'en', lang: 'en' }, rich(ex.en)),
      ex.ru && h('p', { class: 'ru' }, rich(ex.ru)));
  }

  function renderDiagram(d) {
    const body = {
      formula: renderFormula,
      branch: renderBranch,
      flow: renderFlow,
    }[d.type];
    return h('figure', { class: 'diagram' },
      d.title && h('figcaption', null, d.title),
      body ? body(d) : h('p', { class: 'muted' }, 'Неизвестный тип схемы: ' + d.type));
  }

  // formula: ряды из цветных блоков, соединённых «+»
  function renderFormula(d) {
    return h('div', { class: 'formula' },
      (d.rows || []).map((row) => {
        const blocks = h('div', { class: 'formula-blocks' });
        (row.parts || []).forEach((p, i) => {
          if (i > 0) {
            const op = p.op ?? '+';
            if (op !== '') blocks.append(h('span', { class: 'op', 'aria-hidden': 'true' }, op));
          }
          blocks.append(
            h('div', {
              class: 'block' + (p.optional ? ' optional' : ''),
              'data-role': p.role || 'other',
              title: p.optional ? 'необязательный элемент' : null,
            }, p.text, p.hint && h('small', null, p.hint))
          );
        });
        return h('div', { class: 'formula-row' },
          row.label && h('div', { class: 'formula-label' }, row.label),
          blocks,
          row.note && h('p', { class: 'note' }, rich(row.note)),
          (row.examples || []).map(renderExample));
      }));
  }

  // branch: дерево «условие → ветка → подветка»
  function renderBranch(d) {
    return h('div', { class: 'tree-wrap' },
      d.root && h('div', { class: 'tree-root' }, rich(d.root)),
      branchList(d.branches || []));
  }

  function branchList(nodes) {
    if (!nodes.length) return null;
    return h('ul', { class: 'tree' }, nodes.map(branchItem));
  }

  function branchItem(n) {
    return h('li', { class: 'tree-item' },
      h('div', { class: 'tree-card' },
        h('div', { class: 'tree-head' },
          n.label && h('span', { class: 'tree-label' }, rich(n.label)),
          n.badge && h('span', { class: 'badge' }, n.badge)),
        n.formula && h('div', { class: 'tree-formula' }, n.formula),
        n.note && h('p', { class: 'note' }, rich(n.note)),
        n.example && renderExample(n.example)),
      branchList(n.children || []));
  }

  // flow: шаги со стрелками (порядок слов, сдвиг времён, алгоритм выбора)
  function renderFlow(d) {
    const steps = h('div', { class: 'flow' });
    (d.steps || []).forEach((s, i) => {
      if (i > 0) steps.append(h('span', { class: 'flow-arrow', 'aria-hidden': 'true' }, '→'));
      steps.append(
        h('div', { class: 'flow-step', 'data-role': s.role || null },
          h('div', { class: 'flow-n' }, String(i + 1)),
          s.label && h('div', { class: 'flow-label' }, rich(s.label)),
          s.text && h('div', { class: 'flow-text' }, rich(s.text)),
          s.hint && h('div', { class: 'hint' }, rich(s.hint)))
      );
    });
    return h('div', { class: 'flow-wrap' },
      steps,
      d.note && h('p', { class: 'note' }, rich(d.note)),
      (d.examples || []).map(renderExample));
  }

  /* --- Лексика --- */

  function renderVocabulary(l) {
    const n = l.vocabulary.length;
    return h('section', { class: 'section', id: 'sec-vocabulary' },
      h('h2', null, 'Лексика'),
      h('p', { class: 'section-lead' }, `Редких слов: ${n}`),
      h('div', { class: 'rows' },
        l.vocabulary.map((v, i) =>
          h('div', { class: 'row item', id: 'vocab-' + i },
            h('div', { class: 'row-key' },
              h('div', { class: 'v-word', lang: 'en' }, v.word),
              (v.pos || v.ipa) && h('div', { class: 'v-meta' }, [v.pos, v.ipa].filter(Boolean).join('  '))),
            h('div', { class: 'row-body' },
              h('div', { class: 'v-tr' }, v.translation),
              v.context && h('div', { class: 'example' },
                h('p', { class: 'en', lang: 'en' }, withWord(v.context.en, v.word)),
                v.context.ru && h('p', { class: 'ru' }, rich(v.context.ru))),
              v.note && h('p', { class: 'note' }, rich(v.note)))))));
  }

  /* --- Исключения --- */

  function renderExceptions(l) {
    return h('section', { class: 'section', id: 'sec-exceptions' },
      h('h2', null, 'Исключения'),
      l.exceptions.map((e, i) =>
        h('article', { class: 'exc item', id: 'exc-' + i },
          h('h3', null, e.title),
          e.explanation && h('p', { class: 'note' }, rich(e.explanation)),
          e.right && h('div', { class: 'pair', lang: 'en' },
            h('div', { class: 'right' }, rich(e.right))),
          (e.examples || []).map(renderExample),
          e.note && h('p', { class: 'aside' }, rich(e.note)))));
  }

  /* --- Предлоги и выражения --- */

  function renderPrepositions(l) {
    const groups = new Map();
    l.prepositions.forEach((p, i) => {
      const kind = p.kind || 'expression';
      if (!groups.has(kind)) groups.set(kind, []);
      groups.get(kind).push({ p, i });
    });

    return h('section', { class: 'section', id: 'sec-prepositions' },
      h('h2', null, 'Предлоги и выражения'),
      [...groups].map(([kind, items]) =>
        h('div', { class: 'group' },
          h('h3', null, KIND_LABELS[kind] || kind),
          h('div', { class: 'rows' },
            items.map(({ p, i }) =>
              h('div', { class: 'row item', id: 'prep-' + i },
                h('div', { class: 'row-key' }, h('div', { class: 'v-word', lang: 'en' }, p.phrase)),
                h('div', { class: 'row-body' },
                  h('div', { class: 'v-tr' }, p.translation),
                  p.example && renderExample(p.example),
                  p.note && h('p', { class: 'note' }, rich(p.note)))))))));
  }

  /* ---------- Поиск ---------- */

  function collectStrings(node, out) {
    const SKIP = new Set(['type', 'role', 'op', 'optional', 'url']);
    if (typeof node === 'string') out.push(node);
    else if (Array.isArray(node)) node.forEach((n) => collectStrings(n, out));
    else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) if (!SKIP.has(k)) collectStrings(v, out);
    }
    return out;
  }

  function buildIndex() {
    const idx = [];
    for (const l of state.lessons) {
      const add = (section, label, anchor, parts) => {
        const text = parts.flat().filter(Boolean).map(stripRich).join(' | ');
        if (text) idx.push({ lessonId: l.id, number: l.number, section, label: stripRich(label), anchor, text, norm: norm(text) });
      };

      add('Урок', l.title, 'top', [l.title, l.topic, (l.tags || []).join(' ')]);

      (l.rules || []).forEach((r, i) =>
        add('Правило', r.title, 'rule-' + i, [r.title, r.note, collectStrings(r.diagrams || [], [])]));

      (l.vocabulary || []).forEach((v, i) =>
        add('Слово', `${v.word} — ${v.translation}`, 'vocab-' + i,
          [v.word, v.translation, v.pos, v.context && v.context.en, v.context && v.context.ru, v.note]));

      (l.exceptions || []).forEach((e, i) =>
        add('Исключение', e.title, 'exc-' + i,
          [e.title, e.explanation, e.right, collectStrings(e.examples || [], []), e.note]));

      (l.prepositions || []).forEach((p, i) =>
        add('Предлог / выражение', `${p.phrase} — ${p.translation}`, 'prep-' + i,
          [p.phrase, p.translation, p.example && p.example.en, p.example && p.example.ru, p.note]));
    }
    state.index = idx;
  }

  function search(query) {
    const tokens = norm(query).split(/\s+/).filter(Boolean);
    if (!tokens.length) return { tokens, hits: [] };
    const hits = [];
    for (const e of state.index) {
      if (!tokens.every((t) => e.norm.includes(t))) continue;
      const label = norm(e.label);
      const score = tokens.reduce((s, t) => s + (label.includes(t) ? 2 : 0), 0) + (e.section === 'Слово' ? 1 : 0);
      hits.push({ e, score });
    }
    hits.sort((a, b) => b.score - a.score || a.e.number - b.e.number);
    return { tokens, hits: hits.slice(0, 40).map((x) => x.e) };
  }

  function highlight(text, tokens) {
    const n = norm(text);
    let ranges = [];
    tokens.forEach((t) => {
      let i = n.indexOf(t);
      while (i !== -1) {
        ranges.push([i, i + t.length]);
        i = n.indexOf(t, i + t.length);
      }
    });
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([...r]);
    }
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const [a, b] of merged) {
      frag.append(text.slice(pos, a), h('mark', null, text.slice(a, b)));
      pos = b;
    }
    frag.append(text.slice(pos));
    return frag;
  }

  function snippet(entry, tokens) {
    const n = entry.norm;
    const first = Math.min(...tokens.map((t) => { const i = n.indexOf(t); return i === -1 ? Infinity : i; }));
    const start = Math.max(0, (Number.isFinite(first) ? first : 0) - 35);
    const piece = entry.text.slice(start, start + 130);
    return (start > 0 ? '…' : '') + piece + (start + 130 < entry.text.length ? '…' : '');
  }

  function showResults(query) {
    const box = $('#results');
    const q = query.trim();
    if (!q) return hideResults();

    const { tokens, hits } = search(q);
    const nodes = [];

    if (/^\d+$/.test(q)) {
      const target = state.lessons.find((l) => String(l.number) === q);
      if (target) {
        nodes.push(
          h('button', { class: 'result jump', type: 'button', onclick: () => goTo({ lessonId: target.id, anchor: null }) },
            h('div', { class: 'r-label' }, `Перейти к уроку ${target.number}`),
            h('div', { class: 'r-snippet' }, target.title))
        );
      }
    }

    hits.forEach((e) => {
      nodes.push(
        h('button', { class: 'result', type: 'button', onclick: () => goTo(e) },
          h('div', { class: 'r-meta' }, `Урок ${e.number}, ${e.section.toLowerCase()}`),
          h('div', { class: 'r-label' }, highlight(e.label, tokens)),
          h('div', { class: 'r-snippet' }, highlight(snippet(e, tokens), tokens)))
      );
    });

    box.replaceChildren(
      nodes.length
        ? h('div', { class: 'results-head' }, `Найдено: ${nodes.length}`)
        : h('div', { class: 'results-empty' }, 'Ничего не найдено. Попробуйте другое слово или тег.'),
      ...nodes
    );
    box.hidden = false;
  }

  function hideResults() {
    $('#results').hidden = true;
  }

  function searchFor(text) {
    const input = $('#search');
    input.value = text;
    input.focus();
    showResults(text);
  }

  /* ---------- События ---------- */

  function bindEvents() {
    const input = $('#search');
    const box = $('#results');

    input.addEventListener('input', () => showResults(input.value));
    input.addEventListener('focus', () => { if (input.value.trim()) showResults(input.value); });
    input.addEventListener('keydown', (e) => {
      const first = box.querySelector('.result');
      if (e.key === 'Enter' && first) { e.preventDefault(); first.click(); input.blur(); }
      else if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
      else if (e.key === 'Escape') { input.value = ''; hideResults(); input.blur(); }
    });

    box.addEventListener('keydown', (e) => {
      const items = [...box.querySelectorAll('.result')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); (items[i + 1] || items[i]).focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? items[i - 1] : input).focus(); }
      else if (e.key === 'Escape') { hideResults(); input.focus(); }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search')) hideResults();
    });

    $('.brand').addEventListener('click', (e) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      state.currentId = null;
    });

    window.addEventListener('hashchange', route);

    $('#menu-btn').addEventListener('click', () => {
      const open = $('#sidebar').classList.toggle('open');
      $('#sidebar-backdrop').classList.toggle('visible', open);
      $('#menu-btn').setAttribute('aria-expanded', String(open));
    });
    $('#sidebar-backdrop').addEventListener('click', closeSidebar);
    $('#view').addEventListener('click', closeSidebar);
    $('#theme-toggle').addEventListener('click', () => {
      const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(theme);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
      } catch (err) {
        console.warn('Не удалось сохранить выбранную тему.', err);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (e.key === 'Escape' && $('#sidebar').classList.contains('open')) {
        closeSidebar();
        return;
      }
      if (t.closest('.results') || t.matches('input, textarea, select, [contenteditable]')) return;
      if (e.key === '/') { e.preventDefault(); input.focus(); input.select(); }
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
    });
  }

  initTheme();
  init();
})();
