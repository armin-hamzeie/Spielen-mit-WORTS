import { ForbiddenException, HttpException, Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import { config } from '../config';
import { SessionsService } from '../auth/sessions.service';
import { blockedReason, isAdmin, UsersService } from '../auth/users.service';
import type { User } from '../db/schema';
import { ChatService, MAX_MESSAGE } from '../social/chat.service';
import { GameService } from './game.service';
import { PresenceService } from './presence.service';
import { RealtimeService } from './realtime.service';

function parseCookie(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

type AuthedSocket = Socket & { data: { user: User; isAdmin: boolean } };

const roomRef = z.object({ roomId: z.string().uuid(), code: z.string().regex(/^\d{4}$/).optional() });
const chatSend = z.object({ conversationId: z.string().uuid(), body: z.string().min(1).max(MAX_MESSAGE * 2), clientId: z.string().regex(/^[\w-]{6,64}$/).optional() });
const chatRef = z.object({ conversationId: z.string().uuid(), messageId: z.number().int().min(0).optional() });
const answerSchema = z.object({ roomId: z.string().uuid(), index: z.number().int().min(0).max(100), choice: z.number().int().min(-1).max(10) });

/** Turns thrown HTTP errors into `{ error }` acks the client can show. */
async function ack<T>(fn: () => Promise<T>) {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof HttpException) {
      const r = e.getResponse();
      return { ok: false, error: typeof r === 'string' ? { message: r } : r };
    }
    if (e instanceof z.ZodError) return { ok: false, error: { message: 'ورودی نامعتبر است' } };
    new Logger('Gateway').error(e);
    return { ok: false, error: { message: 'خطای سرور' } };
  }
}

@WebSocketGateway({
  cors: { origin: config.webOrigin, credentials: true },
  pingInterval: 10000,
  pingTimeout: 8000,
  connectionStateRecovery: { maxDisconnectionDuration: 60_000 },
})
export class GameGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly log = new Logger('Gateway');

  constructor(
    private readonly rt: RealtimeService,
    private readonly sessions: SessionsService,
    private readonly users: UsersService,
    private readonly game: GameService,
    private readonly presence: PresenceService,
    private readonly chat: ChatService,
  ) {}

  afterInit(server: Server) {
    this.rt.server = server;
    // Authenticate during the handshake so unauthenticated sockets never connect.
    server.use(async (socket, next) => {
      try {
        const cookies = parseCookie(socket.handshake.headers.cookie ?? '');
        const userId = await this.sessions.resolve(cookies[config.sessionCookie]);
        const user = userId ? await this.users.byId(userId) : null;
        if (!user) return next(new Error('UNAUTHENTICATED'));
        const blocked = blockedReason(user);
        if (blocked) return next(new Error(blocked));
        socket.data.user = user;
        socket.data.isAdmin = isAdmin(user);
        next();
      } catch (e) {
        next(e as Error);
      }
    });
  }

  async handleConnection(socket: AuthedSocket) {
    const { user, isAdmin } = socket.data;
    if (!user) return;
    socket.join([`user:${user.id}`, 'lobby']);
    if (isAdmin) socket.join('admins');
    await this.presence.connected(user);
    await this.users.touch(user.id);
    const roomId = await this.game.currentRoomOf(user.id);
    if (roomId) socket.join(`room:${roomId}`);
    socket.emit('hello', { serverNow: Date.now(), currentRoomId: roomId });
  }

  async handleDisconnect(socket: AuthedSocket) {
    const user = socket.data?.user;
    if (!user) return;
    const gone = await this.presence.disconnected(user.id);
    if (gone) {
      // tell the room so the avatar dims
      const roomId = await this.game.currentRoomOf(user.id);
      if (roomId) this.rt.toRoom(roomId, 'room:presence', { userId: user.id, connected: false });
    }
  }

  /**
   * The user as stored now: the socket keeps the user loaded at connect time, so a name or
   * avatar picked afterwards (onboarding, profile) would otherwise show up stale in rooms.
   */
  private async fresh(s: AuthedSocket) {
    const u = await this.users.byId(s.data.user.id);
    if (u) {
      const blocked = blockedReason(u);
      if (blocked) {
        s.disconnect(true);
        throw new ForbiddenException({ message: 'حساب شما مسدود است', code: blocked });
      }
      s.data.user = u;
      s.data.isAdmin = isAdmin(u);
    }
    return s.data.user;
  }

  @SubscribeMessage('lobby:list')
  lobby() {
    return ack(() => this.game.listLobby());
  }

  @SubscribeMessage('room:join')
  join(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(async () => {
      const { roomId, code } = roomRef.parse(body);
      const res = await this.game.join(await this.fresh(s), roomId, { code, isAdmin: s.data.isAdmin });
      s.join(`room:${roomId}`);
      this.rt.toRoom(roomId, 'room:presence', { userId: s.data.user.id, connected: true });
      return res;
    });
  }

  @SubscribeMessage('room:sync')
  sync(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(() => this.game.sync(s.data.user, roomRef.parse(body).roomId, s.data.isAdmin));
  }

  @SubscribeMessage('room:leave')
  leave(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(() => this.game.leave(s.data.user.id, roomRef.parse(body).roomId));
  }

  @SubscribeMessage('room:start')
  start(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(async () => this.game.start(await this.fresh(s), roomRef.parse(body).roomId, s.data.isAdmin));
  }

  @SubscribeMessage('room:rematch')
  rematch(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(async () => this.game.rematch(await this.fresh(s), roomRef.parse(body).roomId, s.data.isAdmin));
  }

  @SubscribeMessage('game:answer')
  answer(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(async () => {
      const { roomId, index, choice } = answerSchema.parse(body);
      return this.game.answer(s.data.user.id, roomId, index, choice);
    });
  }

  // ── chat ──

  @SubscribeMessage('chat:send')
  chatSend(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(async () => {
      const d = chatSend.parse(body);
      return this.chat.send(await this.fresh(s), s.data.isAdmin, d.conversationId, d.body, d.clientId);
    });
  }

  @SubscribeMessage('chat:read')
  chatRead(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(() => {
      const d = chatRef.parse(body);
      return this.chat.markRead(s.data.user.id, d.conversationId, d.messageId ?? 0);
    });
  }

  @SubscribeMessage('chat:typing')
  chatTyping(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: unknown) {
    return ack(() => this.chat.typing(s.data.user, chatRef.parse(body).conversationId));
  }

  @SubscribeMessage('time')
  time() {
    return { serverNow: Date.now() };
  }
}
