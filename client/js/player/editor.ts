import { t } from '../common/i18n.js';
import { stickerEditor } from '../common/sticker-editor.js';

/**
 * The selfie editor: the shared sticker editor (client/js/common/sticker-editor.ts), starting with
 * the oval around the face. Resolves with a 256×256 PNG cut down to the face (transparent around
 * it), or null if cancelled.
 */
export async function cutoutEditor(file: Blob): Promise<Blob | null> {
  const r = await stickerEditor({
    source: file,
    title: t('editor.title'),
    outSize: 256,
    // the head of an avatar is 40 art pixels
    previewSize: 40,
    tool: 'oval',
    trim: true,
  });
  return r?.blob ?? null;
}
