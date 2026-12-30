import * as Y from 'yjs';
import { logger } from '../lib/logger.js';
import { CollaborativeDoc } from '../models/CollaborativeDoc.js';

const SAVE_DEBOUNCE_MS = 1000;
const docs = new Map();

function docId(workspaceId, problemId, docKey) {
  return `${workspaceId}:${problemId || 'workspace'}:${docKey}`;
}

function docTypeFromKey(docKey) {
  return docKey === 'ideas' ? 'idea_board' : 'notes';
}

export async function getOrLoadDoc({ workspaceId, problemId, docKey }) {
  const key = docId(workspaceId, problemId, docKey);
  const existing = docs.get(key);
  if (existing) {
    existing.lastAccessedAt = Date.now();
    return existing;
  }

  const ydoc = new Y.Doc();
  const stored = await CollaborativeDoc.findOne({
    workspaceId,
    problemId: problemId || null,
    docKey,
  });

  if (stored?.state && stored.state.length > 0) {
    Y.applyUpdate(ydoc, new Uint8Array(stored.state));
  }

  const entry = {
    key,
    workspaceId: String(workspaceId),
    problemId: problemId ? String(problemId) : null,
    docKey,
    docType: docTypeFromKey(docKey),
    ydoc,
    version: stored?.version || 1,
    dirty: false,
    lastEditedBy: stored?.lastEditedBy || null,
    saveTimer: null,
    lastAccessedAt: Date.now(),
  };

  docs.set(key, entry);
  return entry;
}

function scheduleSave(entry) {
  entry.dirty = true;
  if (entry.saveTimer) {
    clearTimeout(entry.saveTimer);
  }
  entry.saveTimer = setTimeout(() => {
    persistDoc(entry).catch((error) => {
      logger.error('Yjs doc save failed', { docKey: entry.key, message: error.message });
    });
  }, SAVE_DEBOUNCE_MS);
}

export async function persistDoc(entry) {
  if (entry.saveTimer) {
    clearTimeout(entry.saveTimer);
    entry.saveTimer = null;
  }

  if (!entry.dirty) {
    return;
  }

  const snapshot = Buffer.from(Y.encodeStateAsUpdate(entry.ydoc));
  const updated = await CollaborativeDoc.findOneAndUpdate(
    {
      workspaceId: entry.workspaceId,
      problemId: entry.problemId,
      docKey: entry.docKey,
    },
    {
      $set: {
        docType: entry.docType,
        state: snapshot,
        lastEditedBy: entry.lastEditedBy,
      },
      $inc: { version: 1 },
    },
    { upsert: true, new: true },
  );

  entry.version = updated.version;
  entry.dirty = false;
}

export async function syncDocForClient({
  workspaceId,
  problemId,
  docKey,
  clientStateVectorBase64,
}) {
  const entry = await getOrLoadDoc({ workspaceId, problemId, docKey });

  let diff;
  if (clientStateVectorBase64) {
    const clientVector = new Uint8Array(Buffer.from(clientStateVectorBase64, 'base64'));
    diff = Y.encodeStateAsUpdate(entry.ydoc, clientVector);
  } else {
    diff = Y.encodeStateAsUpdate(entry.ydoc);
  }

  return {
    update: Buffer.from(diff).toString('base64'),
    stateVector: Buffer.from(Y.encodeStateVector(entry.ydoc)).toString('base64'),
    version: entry.version,
  };
}

export async function applyClientUpdate({
  workspaceId,
  problemId,
  docKey,
  updateBase64,
  userId,
}) {
  const entry = await getOrLoadDoc({ workspaceId, problemId, docKey });
  const updateBytes = new Uint8Array(Buffer.from(updateBase64, 'base64'));

  Y.applyUpdate(entry.ydoc, updateBytes, 'remote');
  entry.lastEditedBy = userId;
  entry.lastAccessedAt = Date.now();
  scheduleSave(entry);

  return {
    version: entry.version,
  };
}

export async function flushDoc({ workspaceId, problemId, docKey }) {
  const key = docId(workspaceId, problemId, docKey);
  const entry = docs.get(key);
  if (entry) {
    await persistDoc(entry);
  }
}

export async function flushAllDocs() {
  const pending = [];
  for (const entry of docs.values()) {
    if (entry.dirty) {
      pending.push(
        persistDoc(entry).catch((error) => {
          logger.error('Yjs flush failed', { docKey: entry.key, message: error.message });
        }),
      );
    }
  }
  await Promise.all(pending);
}

export async function getDocSnapshotMeta({ workspaceId, problemId, docKey }) {
  const entry = await getOrLoadDoc({ workspaceId, problemId, docKey });
  return {
    workspaceId: entry.workspaceId,
    problemId: entry.problemId,
    docKey: entry.docKey,
    docType: entry.docType,
    version: entry.version,
    state: Buffer.from(Y.encodeStateAsUpdate(entry.ydoc)).toString('base64'),
    stateVector: Buffer.from(Y.encodeStateVector(entry.ydoc)).toString('base64'),
  };
}
