import { h } from './dom.js';

/**
 * Text entry for phones: input (or textarea) + send button + character counter.
 * The server cleans and filters the text (server/text.js); this only keeps it within limits.
 * onSubmit(text) may return false (or a Promise of false) to keep the field editable.
 */
export function textEntry({ placeholder = '', max = 60, multiline = false, sendLabel = 'OK', onSubmit, vibrate = () => {}, autocapitalize = 'sentences', keepAfterSend = false } = {}) {
  const input = multiline
    ? h('textarea.input', { placeholder, maxlength: String(max), rows: '2', autocomplete: 'off', spellcheck: 'true', autocapitalize, enterkeyhint: 'send' })
    : h('input.input', { placeholder, maxlength: String(max), autocomplete: 'off', spellcheck: 'false', autocapitalize, enterkeyhint: 'send' });
  const btn = h('button.btn.yellow', { type: 'submit' }, sendLabel);
  const count = h('div.te-count');
  const err = h('div.te-err');
  const form = h('form.text-entry', input, h('div.te-row', count, btn), err);
  const update = () => {
    const n = [...input.value].length;
    count.textContent = `${n}/${max}`;
    count.classList.toggle('warn', n > max * 0.85);
    btn.disabled = input.disabled || !input.value.trim();
  };
  const submit = async (e) => {
    e?.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text || input.disabled) return;
    vibrate(15);
    err.textContent = '';
    const r = await onSubmit?.(text);
    if (r === false) return;
    if (!keepAfterSend) input.value = '';
    update();
  };
  form.addEventListener('submit', submit);
  input.addEventListener('input', update);
  if (multiline) input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) submit(e); });
  update();
  return {
    el: form,
    input,
    focus: () => setTimeout(() => input.focus(), 60),
    value: () => input.value,
    set(v) { input.value = v; update(); },
    setError(msg) { err.textContent = msg || ''; },
    setDisabled(d) { input.disabled = d; update(); },
  };
}
