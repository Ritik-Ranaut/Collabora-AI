import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useAuthStore } from '../stores/authStore.js';

export function connectRealtime(token = null) {
  const url = import.meta.env.VITE_SOCKET_URL || window.location.origin;

  return io(url, {
    autoConnect: true,
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
    transports: ['websocket', 'polling'],
    // Always pull the latest rotated in-memory access token on reconnect.
    auth: (callback) => {
      const liveToken = token ? useAuthStore.getState().accessToken || token : null;
      callback(liveToken ? { token: liveToken } : {});
    },
  });
}

/**
 * Listens for personal real-time notifications pushed directly to user:<id>.
 */
export function useNotificationRealtime() {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((state) => state.accessToken);
  const status = useAuthStore((state) => state.status);

  useEffect(() => {
    if (status !== 'authenticated' || !accessToken) {
      return undefined;
    }

    const socket = connectRealtime(accessToken);

    const handleNotification = () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    socket.on('notification:created', handleNotification);

    return () => {
      socket.off('notification:created', handleNotification);
      socket.disconnect();
    };
  }, [status, accessToken, queryClient]);
}

/**
 * Joins a workspace room for live presence, typing indicators, discussion events,
 * and cache-invalidation hints. Automatically rejoins on reconnect.
 */
export function useWorkspaceRealtime(workspaceId, problemId = null) {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((state) => state.accessToken);
  const socketRef = useRef(null);

  const [connected, setConnected] = useState(false);
  const [onlineMembers, setOnlineMembers] = useState([]);
  const [typingByUserId, setTypingByUserId] = useState({});

  useEffect(() => {
    if (!workspaceId || !accessToken) {
      setConnected(false);
      setOnlineMembers([]);
      setTypingByUserId({});
      return undefined;
    }

    const socket = connectRealtime(accessToken);
    socketRef.current = socket;

    const joinWorkspace = () => {
      socket.emit('workspace:join', { workspaceId }, (ack) => {
        if (ack?.ok) {
          setConnected(true);
          if (Array.isArray(ack.online)) {
            setOnlineMembers(ack.online);
          }
          if (problemId) {
            socket.emit('problem:focus', { workspaceId, problemId });
          }
        } else {
          setConnected(false);
        }
      });
    };

    const onDisconnect = () => {
      setConnected(false);
      setTypingByUserId({});
    };

    const onPresenceUpdate = (payload) => {
      if (payload?.workspaceId === workspaceId && Array.isArray(payload.online)) {
        setOnlineMembers(payload.online);
      }
    };

    const onTypingUpdate = (payload) => {
      if (payload?.workspaceId !== workspaceId) return;
      if (problemId && payload.problemId !== problemId) return;

      setTypingByUserId((prev) => {
        const next = { ...prev };
        if (payload.isTyping) {
          next[payload.userId] = {
            userId: payload.userId,
            fullName: payload.fullName,
            problemId: payload.problemId,
          };
        } else {
          delete next[payload.userId];
        }
        return next;
      });
    };

    const invalidateWorkspace = () => {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    };

    const invalidateProblem = (payload) => {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'problems'] });
      if (payload?.problemId) {
        queryClient.invalidateQueries({
          queryKey: ['problem', workspaceId, payload.problemId],
        });
      }
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['explore', 'problems'] });
    };

    const invalidateEvidence = (payload) => {
      if (payload?.problemId) {
        queryClient.invalidateQueries({
          queryKey: ['problem', workspaceId, payload.problemId, 'evidence'],
        });
        queryClient.invalidateQueries({
          queryKey: ['problem', workspaceId, payload.problemId],
        });
      }
      queryClient.invalidateQueries({ queryKey: ['knowledge', 'evidence'] });
    };

    const invalidateComments = (payload) => {
      if (payload?.problemId) {
        queryClient.invalidateQueries({
          queryKey: ['problem', workspaceId, payload.problemId, 'comments'],
        });
        queryClient.invalidateQueries({
          queryKey: ['problem', workspaceId, payload.problemId],
        });
      }
    };

    const invalidateActivity = () => {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'activity'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    const invalidateOperational = () => {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    socket.on('connect', joinWorkspace);
    socket.on('disconnect', onDisconnect);
    socket.on('presence:update', onPresenceUpdate);
    socket.on('typing:update', onTypingUpdate);
    socket.on('workspace:updated', invalidateWorkspace);
    socket.on('problem:updated', invalidateProblem);
    socket.on('evidence:updated', invalidateEvidence);
    socket.on('comment:created', invalidateComments);
    socket.on('activity:created', invalidateActivity);
    socket.on('solution:updated', invalidateOperational);
    socket.on('approval:updated', invalidateOperational);
    socket.on('task:updated', invalidateOperational);
    socket.on('agent:event', invalidateOperational);

    return () => {
      if (problemId) {
        socket.emit('problem:blur', { workspaceId, problemId });
      }
      socket.emit('workspace:leave', { workspaceId });
      socket.disconnect();
      socketRef.current = null;
      setConnected(false);
    };
  }, [workspaceId, problemId, accessToken, queryClient]);

  const emitTypingStart = useCallback(() => {
    if (!socketRef.current || !workspaceId || !problemId) return;
    socketRef.current.emit('typing:start', { workspaceId, problemId });
  }, [workspaceId, problemId]);

  const emitTypingStop = useCallback(() => {
    if (!socketRef.current || !workspaceId || !problemId) return;
    socketRef.current.emit('typing:stop', { workspaceId, problemId });
  }, [workspaceId, problemId]);

  const sendSocketComment = useCallback(
    (payload) =>
      new Promise((resolve, reject) => {
        if (!socketRef.current || !socketRef.current.connected) {
          reject(new Error('Realtime socket disconnected'));
          return;
        }
        socketRef.current.emit(
          'comment:send',
          {
            workspaceId,
            problemId,
            ...payload,
            clientEventId: payload.clientEventId || crypto.randomUUID(),
          },
          (ack) => {
            if (ack?.ok) resolve(ack);
            else
              reject(new Error(ack?.message || ack?.error || 'Could not post comment'));
          },
        );
      }),
    [workspaceId, problemId],
  );

  return {
    connected,
    onlineMembers,
    typingUsers: Object.values(typingByUserId),
    emitTypingStart,
    emitTypingStop,
    sendSocketComment,
  };
}

/**
 * Monitors a single multi-agent workflow run with live Socket.IO updates,
 * deduplicated event sequencing, and automatic cursor-based replay on reconnect.
 */
export function useWorkflowRealtime(workspaceId, workflowId) {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((state) => state.accessToken);
  const lastSeqRef = useRef(0);
  const [connected, setConnected] = useState(false);
  const [replayedCount, setReplayedCount] = useState(0);
  const [events, setEvents] = useState([]);

  useEffect(() => {
    lastSeqRef.current = 0;
    setEvents([]);
    setReplayedCount(0);

    if (!workspaceId || !workflowId || !accessToken) {
      setConnected(false);
      return undefined;
    }

    const socket = connectRealtime(accessToken);

    const mergeEvents = (incoming, { fromReplay = false } = {}) => {
      if (!Array.isArray(incoming) || incoming.length === 0) return;
      setEvents((prev) => {
        const byId = new Map(prev.map((item) => [item.eventId, item]));
        let added = 0;
        for (const evt of incoming) {
          if (!evt?.eventId) continue;
          if (!byId.has(evt.eventId)) {
            byId.set(evt.eventId, evt);
            added += 1;
          }
          if (typeof evt.seq === 'number' && evt.seq > lastSeqRef.current) {
            lastSeqRef.current = evt.seq;
          }
        }
        if (fromReplay && added > 0) {
          setReplayedCount((c) => c + added);
        }
        return Array.from(byId.values()).sort((a, b) => (a.seq || 0) - (b.seq || 0));
      });
    };

    const joinAndReplay = () => {
      socket.emit(
        'workflow:join',
        { workspaceId, workflowId, afterSeq: lastSeqRef.current },
        (ack) => {
          if (ack?.ok) {
            setConnected(true);
            if (Array.isArray(ack.events) && ack.events.length > 0) {
              mergeEvents(ack.events, { fromReplay: lastSeqRef.current > 0 });
            }
            queryClient.invalidateQueries({
              queryKey: ['workflow', workspaceId, workflowId],
            });
          } else {
            setConnected(false);
          }
        },
      );
    };

    const onDisconnect = () => setConnected(false);

    const onWorkflowEvent = (evt) => {
      if (evt?.workflowId !== workflowId) return;
      mergeEvents([evt]);
      queryClient.invalidateQueries({
        queryKey: ['workflow', workspaceId, workflowId],
      });
    };

    const onWorkflowUpdated = (payload) => {
      if (payload?.workflowId === workflowId) {
        queryClient.invalidateQueries({
          queryKey: ['workflow', workspaceId, workflowId],
        });
      }
      queryClient.invalidateQueries({ queryKey: ['workflows', workspaceId] });
    };

    socket.on('connect', joinAndReplay);
    socket.on('disconnect', onDisconnect);
    socket.on('workflow:event', onWorkflowEvent);
    socket.on('workflow:updated', onWorkflowUpdated);

    return () => {
      socket.emit('workflow:leave', { workspaceId, workflowId });
      socket.disconnect();
      setConnected(false);
    };
  }, [workspaceId, workflowId, accessToken, queryClient]);

  return {
    connected,
    events,
    replayedCount,
    lastSeq: lastSeqRef.current,
  };
}
