import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useAuthStore } from '../stores/authStore.js';

export function connectRealtime(token = null) {
  const url = import.meta.env.VITE_SOCKET_URL || window.location.origin;

  return io(url, {
    autoConnect: true,
    transports: ['websocket', 'polling'],
    auth: token ? { token } : undefined,
  });
}

/**
 * Joins a workspace room to receive cache-invalidation hints.
 * MongoDB via /api/v1 remains the sole source of truth.
 */
export function useWorkspaceRealtime(workspaceId) {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((state) => state.accessToken);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!workspaceId || !accessToken) {
      setConnected(false);
      return undefined;
    }

    const socket = connectRealtime(accessToken);

    const onConnect = () => {
      socket.emit('workspace:join', workspaceId, (ack) => {
        setConnected(Boolean(ack?.ok));
      });
    };

    const onDisconnect = () => setConnected(false);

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

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('workspace:updated', invalidateWorkspace);
    socket.on('problem:updated', invalidateProblem);
    socket.on('evidence:updated', invalidateEvidence);
    socket.on('comment:created', invalidateComments);
    socket.on('activity:created', invalidateActivity);

    return () => {
      socket.emit('workspace:leave', workspaceId);
      socket.disconnect();
      setConnected(false);
    };
  }, [workspaceId, accessToken, queryClient]);

  return connected;
}
