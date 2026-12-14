import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';

/** Thin holder around the Socket.IO server so services can emit without a circular import. */
@Injectable()
export class RealtimeService {
  server: Server | null = null;

  toRoom(roomId: string, event: string, payload: unknown) {
    this.server?.to(`room:${roomId}`).emit(event, payload);
  }
  toUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }
  toLobby(event: string, payload: unknown) {
    this.server?.to('lobby').emit(event, payload);
  }
  toAdmins(event: string, payload: unknown) {
    this.server?.to('admins').emit(event, payload);
  }
  /** Makes every socket of a user leave a Socket.IO room. */
  leaveRoom(userId: string, roomId: string) {
    this.server?.in(`user:${userId}`).socketsLeave(`room:${roomId}`);
  }
  joinRoom(userId: string, roomId: string) {
    this.server?.in(`user:${userId}`).socketsJoin(`room:${roomId}`);
  }
  disconnectUser(userId: string) {
    this.server?.in(`user:${userId}`).disconnectSockets(true);
  }
}
