import { h } from './dom.js';

/**
 * Text entry for phones: input (or textarea) + send button + character counter.
 * The server cleans and filters the text (server/text.ts); this only keeps it within limits.
 * onSubmit(text) may return false (or a Promise of false) to keep the field editable.
 */
export interface TextEntryOptions {
  placeholder?: string;
  max?: number;
  multiline?: boolean;
  sendLabel?: string;
  /** may return false (or a Promise of false) to keep the text */
  onSubmit?: (text: string) => unknown;
  vibrate?: (ms: number) => void;
  autocapitalize?: string;
  keepAfterSend?: boolean;
}

export interface TextEntry {
  el: HTMLFormElement;
  input: HTMLInputElement | HTMLTextAreaElement;
  focus(): void;
  value(): string;
  set(v: string): void;
  setError(msg: string | null | undefined): void;
  setDisabled(d: boolean): void;
}

export function textEntry({ placeholder = '', max = 60, multiline = false, sendLabel = 'OK', onSubmit, vibrate = () => {}, autocapitalize = 'sentences', keepAfterSend = false }: TextEntryOptions = {}): TextEntry {
  const input: HTMLInputElement | HTMLTextAreaElement = multiline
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
  const submit = async (e?: Event) => {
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
  if (multiline) input.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter' && !(e as KeyboardEvent).shiftKey) submit(e); });
  update();
  return {
    el: form,
    input,
    focus: () => setTimeout(() => input.focus(), 60),
    value: () => input.value,
    set(v: string) { input.value = v; update(); },
    setError(msg: string | null | undefined) { err.textContent = msg || ''; },
    setDisabled(d: boolean) { input.disabled = d; update(); },
  };
}
