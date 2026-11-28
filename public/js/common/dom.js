/**
 * Minimal hyperscript helper: h('div.panel#id', { onclick, style, ... }, children...)
 */
export function h(sel, attrs, ...children) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs != null) children.unshift(attrs);
    attrs = {};
  }
  const m = sel.match(/^([a-z0-9-]*)/i);
  const el = document.createElement(m[1] || 'div');
  for (const part of sel.slice(m[1].length).match(/[.#][^.#]+/g) || []) {
    // "div.a b" is accepted as well (class lists passed in as strings with spaces)
    if (part[0] === '.') el.classList.add(...part.slice(1).split(/\s+/).filter(Boolean));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) el.style.setProperty(sk, sv);
        else el.style[sk] = sv;
      }
    }
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

export function toast(text, { icon = null, cls = '', ms = 3500, root = document.body } = {}) {
  let box = document.getElementById('toasts');
  if (!box) {
    box = h('div#toasts');
    root.append(box);
  }
  const el = h(`div.toast${cls ? `.${cls}` : ''}`, icon, h('span', text));
  box.append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
  return el;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
