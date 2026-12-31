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
