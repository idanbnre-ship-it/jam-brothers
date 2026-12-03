// The session in progress ("ג׳אם חי"): a draft kept in kv until it's saved.
// Shared by the live jam screen and the "new session" form.
import * as db from './db.js';
import { todayISO } from './store.js';

const DRAFT_KEY = 'sessionDraft';
export const hasContent = (d) => !!d && (d.ses.entries.length > 0 || d.media.length > 0 || !!d.ses.location.trim() || !!d.ses.notes.trim());

export async function loadDraft() {
  const d = await db.kvGet(DRAFT_KEY, null);
  if (d && d.ses) { d.media = d.media || []; return d; }
  return { ses: { id: db.uid(), date: todayISO(), location: '', notes: '', entries: [], createdAt: new Date().toISOString() }, media: [] };
}
export async function saveDraft(d) {
  if (!d.ses.startedAt && hasContent(d)) d.ses.startedAt = new Date().toISOString();
  return hasContent(d) ? db.kvSet(DRAFT_KEY, d) : db.del('kv', DRAFT_KEY);
}
export const discardDraft = () => db.del('kv', DRAFT_KEY);
/** Writes the draft as a real session (+ its media). Returns the session id. */
export async function commitDraft(d) {
  await db.put('sessions', d.ses);
  for (const m of d.media) await db.put('media', { ...m, sessionId: d.ses.id });
  await db.del('kv', DRAFT_KEY);
  return d.ses.id;
}
