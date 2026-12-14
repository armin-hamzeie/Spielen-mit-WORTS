'use client';
import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || undefined;
    socket = io(url ?? '', {
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
      autoConnect: false,
      reconnectionDelay: 400,
      reconnectionDelayMax: 3000,
    });
  }
  return socket;
}

export function closeSocket() {
  socket?.disconnect();
  socket = null;
}

export interface Ack<T> {
  ok: boolean;
  data?: T;
  error?: { message: string; code?: string; [k: string]: unknown };
}

/** emit with acknowledgement, rejecting with the server's message on error/timeout. */
export function emitAck<T>(event: string, payload?: unknown, timeoutMs = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    getSocket()
      .timeout(timeoutMs)
      .emit(event, payload, (err: Error | null, res: Ack<T>) => {
        if (err) return reject(new Error('اتصال برقرار نیست، دوباره تلاش کنید'));
        if (!res?.ok) return reject(Object.assign(new Error(res?.error?.message ?? 'خطا'), { code: res?.error?.code, data: res?.error }));
        resolve(res.data as T);
      });
  });
}
