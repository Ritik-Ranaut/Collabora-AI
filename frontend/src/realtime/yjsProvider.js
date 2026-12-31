import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { useAuthStore } from '../stores/authStore.js';
import { connectRealtime } from './socket.js';

function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const CURSOR_PALETTE = ['#0f766e', '#2563eb', '#d97706', '#be123c', '#7c3aed', '#0891b2'];

function colorForUser(userId = '') {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return CURSOR_PALETTE[hash % CURSOR_PALETTE.length];
}

/**
 * Synchronizes a Yjs CRDT document over authenticated Socket.IO transport
 * with automatic state-vector catch-up on reconnect and collaborator awareness.
 */
export function useYjsDoc({ workspaceId, problemId, docKey, readOnly = false }) {
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);

  const docRef = useRef(null);
  const socketRef = useRef(null);
  const [syncState, setSyncState] = useState('connecting'); // connecting | synced | reconnecting | error
  const [collaborators, setCollaborators] = useState({});
  const [docReady, setDocReady] = useState(false);

  if (!docRef.current) {
    docRef.current = new Y.Doc();
  }

  useEffect(() => {
    if (!workspaceId || !problemId || !docKey || !accessToken) {
      return undefined;
    }

    const ydoc = new Y.Doc();
    docRef.current = ydoc;
    setDocReady(false);
    setSyncState('connecting');

    const socket = connectRealtime(accessToken);
    socketRef.current = socket;

    const performSync = () => {
      const stateVector = uint8ToBase64(Y.encodeStateVector(ydoc));
      socket.emit('yjs:join', { workspaceId, problemId, docKey, stateVector }, (ack) => {
        if (!ack?.ok) {
          setSyncState('error');
          return;
        }

        // 1. Apply any updates the client missed while offline.
        if (ack.update) {
          const remoteBytes = base64ToUint8(ack.update);
          if (remoteBytes.length > 0) {
            Y.applyUpdate(ydoc, remoteBytes, 'remote');
          }
        }

        // 2. Push back any local CRDT edits made while offline (bidirectional sync).
        if (!readOnly && ack.stateVector) {
          const serverVector = base64ToUint8(ack.stateVector);
          const missingOnServer = Y.encodeStateAsUpdate(ydoc, serverVector);
          // Empty Yjs updates are 2 bytes ([0, 0]); only emit when actual ops exist.
          if (missingOnServer.length > 2) {
            socket.emit(
              'yjs:update',
              {
                workspaceId,
                problemId,
                docKey,
                update: uint8ToBase64(missingOnServer),
                eventId: crypto.randomUUID(),
              },
              (upAck) => {
                if (upAck?.ok) {
                  setSyncState('synced');
                }
              },
            );
          }
        }

        setDocReady(true);
        setSyncState('synced');
      });
    };

    const handleLocalUpdate = (updateBytes, origin) => {
      if (origin === 'remote' || readOnly) {
        return;
      }

      if (!socket.connected) {
        setSyncState('reconnecting');
        return;
      }

      const update = uint8ToBase64(updateBytes);
      const eventId = crypto.randomUUID();
      socket.emit(
        'yjs:update',
        { workspaceId, problemId, docKey, update, eventId },
        (ack) => {
          if (ack?.ok) {
            setSyncState('synced');
          }
        },
      );
    };

    const handleRemoteUpdate = (payload) => {
      if (
        payload?.docKey !== docKey ||
        payload?.problemId !== problemId ||
        !payload?.update
      ) {
        return;
      }
      const bytes = base64ToUint8(payload.update);
      Y.applyUpdate(ydoc, bytes, 'remote');
      setSyncState('synced');
    };

    const handleAwareness = (payload) => {
      if (payload?.docKey && payload.docKey !== docKey) return;
      if (payload?.problemId && payload.problemId !== problemId) return;

      setCollaborators((prev) => {
        const next = { ...prev };
        if (payload.removed) {
          delete next[payload.socketId];
        } else if (payload.socketId && payload.userId !== user?.id) {
          next[payload.socketId] = {
            socketId: payload.socketId,
            userId: payload.userId,
            fullName: payload.fullName || 'Collaborator',
            color: payload.state?.color || colorForUser(payload.userId),
            state: payload.state || {},
          };
        }
        return next;
      });
    };

    const handleDisconnect = () => {
      setSyncState('reconnecting');
      setCollaborators({});
    };

    ydoc.on('update', handleLocalUpdate);
    socket.on('connect', performSync);
    socket.on('disconnect', handleDisconnect);
    socket.on('yjs:update', handleRemoteUpdate);
    socket.on('yjs:awareness', handleAwareness);

    return () => {
      ydoc.off('update', handleLocalUpdate);
      socket.emit('yjs:leave', { workspaceId, problemId, docKey });
      socket.disconnect();
      socketRef.current = null;
      ydoc.destroy();
    };
  }, [workspaceId, problemId, docKey, accessToken, readOnly, user?.id]);

  const sendAwareness = useCallback(
    (state) => {
      if (!socketRef.current?.connected || !workspaceId || !problemId || !docKey) {
        return;
      }
      socketRef.current.emit('yjs:awareness', {
        workspaceId,
        problemId,
        docKey,
        state: {
          ...state,
          color: colorForUser(user?.id || ''),
        },
      });
    },
    [workspaceId, problemId, docKey, user?.id],
  );

  return {
    ydoc: docRef.current,
    docReady,
    syncState,
    collaborators: Object.values(collaborators),
    sendAwareness,
  };
}
