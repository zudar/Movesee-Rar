/* 界面翻译：把 DOM 里的中文原文替换成目标语言。
 * 源文案就是中文，所以 zh 不需要翻译；切回中文时用 WeakMap 里记录的原文还原。
 * 用 MutationObserver 兜住动态插入的对话框、提示条、列表行等。 */
(function () {
  const PACK = window.DBZ_LOCALES || { en: {}, rules: [] };
  const ATTRS = ['title', 'placeholder', 'data-tip', 'alt'];
  const origText = new WeakMap();  // textNode -> 原始文本
  const origAttr = new WeakMap();  // element -> { attr: 原始值 }
  let lang = 'zh-CN';
  let mo = null;
  let busy = false;

  const isEn = () => !/^zh/i.test(lang);

  function translateText(s) {
    if (!isEn()) return s;
    const core = s.trim();
    if (!core) return s;
    if (!/[\u4e00-\u9fff]/.test(core)) return s;
    let out = PACK.en[core];
    if (!out) {
      for (const [re, to] of PACK.rules) {
        if (re.test(core)) { out = core.replace(re, to); break; }
      }
    }
    if (!out || out === core) return s;
    return s.replace(core, out);
  }

  function walkText(root, fn) {
    if (root.nodeType === 3) { fn(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    const tag = root.nodeType === 1 ? root.tagName : '';
    if (tag === 'SCRIPT' || tag === 'STYLE') return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = walker.nextNode())) fn(n);
  }

  function doNode(n) {
    if (!n.nodeValue || !n.nodeValue.trim()) return;
    if (!origText.has(n)) origText.set(n, n.nodeValue);
    const src = origText.get(n);
    const next = isEn() ? translateText(src) : src;
    if (n.nodeValue !== next) n.nodeValue = next;
  }

  function doAttr(el) {
    if (!el.getAttribute) return;
    let rec = origAttr.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      if (!rec) { rec = {}; origAttr.set(el, rec); }
      if (!(a in rec)) rec[a] = el.getAttribute(a);
      const src = rec[a];
      if (!src || !/[\u4e00-\u9fff]/.test(src)) continue;
      const next = isEn() ? translateText(src) : src;
      if (el.getAttribute(a) !== next) el.setAttribute(a, next);
    }
  }

  function translateTree(root) {
    if (!root) return;
    if (root.nodeType === 1) doAttr(root);
    walkText(root, doNode);
    if (root.querySelectorAll) {
      root.querySelectorAll('[title],[placeholder],[data-tip],[alt]').forEach(doAttr);
    }
  }

  function apply(l) {
    lang = l || 'zh-CN';
    document.documentElement.lang = isEn() ? 'en' : 'zh-CN';
    busy = true;
    try { translateTree(document.body); } finally { busy = false; }
    if (window.render) { try { window.render(); } catch (_) {} }
  }

  function startObserver() {
    if (mo) return;
    mo = new MutationObserver((list) => {
      if (busy || !isEn()) return;
      busy = true;
      try {
        for (const m of list) {
          if (m.type === 'characterData') { if (m.target.nodeValue && /[\u4e00-\u9fff]/.test(m.target.nodeValue)) doNode(m.target); }
          else m.addedNodes.forEach((n) => translateTree(n));
        }
      } finally { busy = false; }
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  window.I18N = {
    get lang() { return lang; },
    isEn,
    setLang: apply,
    t: (s) => (isEn() ? translateText(s) : s),
    appName: () => (isEn() ? 'MoveSee Rar' : 'MoveSee Rar'),
    /* 调试用：列出当前没被翻译的中文文本，方便补字典 */
    untranslated() {
      const out = new Set();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      let n;
      while ((n = walker.nextNode())) {
        const v = (n.nodeValue || '').trim();
        if (v && /[\u4e00-\u9fff]/.test(v)) out.add(v.slice(0, 80));
      }
      document.querySelectorAll('[title],[placeholder],[data-tip]').forEach((el) => {
        ATTRS.forEach((a) => {
          const v = el.getAttribute(a);
          if (v && /[\u4e00-\u9fff]/.test(v)) out.add('@' + a + ': ' + v.slice(0, 80));
        });
      });
      return [...out];
    },
  };

  document.addEventListener('DOMContentLoaded', () => {
    startObserver();
    if (isEn()) apply(lang);
  });
})();
