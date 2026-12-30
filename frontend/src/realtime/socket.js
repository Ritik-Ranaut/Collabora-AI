import { io } from 'socket.io-client';

export function connectRealtime() {
  const url = import.meta.env.VITE_SOCKET_URL || window.location.origin;

  return io(url, {
    autoConnect: true,
    transports: ['websocket', 'polling'],
  });
}
