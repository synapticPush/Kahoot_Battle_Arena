import { io, type Socket } from 'socket.io-client';
import type { RttPingPayload, SocketCommandAck } from '@ps04/contracts';
import { getStoredAuthToken } from './api';

const SOCKET_ORIGIN = (import.meta.env.VITE_SOCKET_URL ?? import.meta.env.VITE_API_URL ?? '')
  .trim()
  .replace(/\/+$/, '');

export function createArenaSocket(): Socket {
  const token = getStoredAuthToken();
  const options = {
    path: '/socket.io',
    withCredentials: true,
    autoConnect: false,
    transports: ['websocket', 'polling'] as string[],
    ...(token ? { auth: { token } } : {}),
  };
  const socket = SOCKET_ORIGIN ? io(SOCKET_ORIGIN, options) : io(options);

  socket.on('rtt:ping', (payload: RttPingPayload) => {
    if (payload && typeof payload.probeId === 'string') {
      socket.emit('rtt:pong', { probeId: payload.probeId });
    }
  });

  return socket;
}

export function emitWithAck<TRes = SocketCommandAck>(
  socket: Socket,
  event: string,
  payload: unknown,
  timeoutMs = 8000,
): Promise<TRes> {
  return new Promise<TRes>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`Socket command "${event}" timed out`));
    }, timeoutMs);

    socket.emit(event, payload, (response: TRes) => {
      window.clearTimeout(timer);
      resolve(response);
    });
  });
}
