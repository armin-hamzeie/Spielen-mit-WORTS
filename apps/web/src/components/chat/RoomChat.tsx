"use client";
import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import type { ChatEvent } from "@/lib/types";
import { IChat, IClose } from "../Icons";
import { useSocial } from "../social";
import { ChatPanel, UnreadBadge } from "./ChatPanel";

/**
 * Chat button for a game room: unread badge, a short preview of new messages,
 * and a bottom panel with the room chat. Works while waiting, during the game and on the results screen.
 */
export function RoomChatButton({
  roomId,
  meId,
  title,
  className,
}: {
  roomId: string;
  meId: string;
  title: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [peek, setPeek] = useState<{
    id: number;
    name: string;
    text: string;
  } | null>(null);
  const names = useRef(new Map<string, string>());
  const openRef = useRef(open);
  const { refreshUnread } = useSocial();

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  // unread count of this room chat from the server (e.g. after a reload)
  useEffect(() => {
    api<{
      id: string;
      members: { id: string; displayName: string; lastReadId: number }[];
      messages: { id: number; senderId: string }[];
    } | null>(`/chats/room/${roomId}`)
      .then((d) => {
        if (!d) return;
        for (const m of d.members) names.current.set(m.id, m.displayName);
        const mine = d.members.find((m) => m.id === meId);
        if (mine)
          setUnread(
            d.messages.filter(
              (m) => m.id > mine.lastReadId && m.senderId !== meId,
            ).length,
          );
      })
      .catch(() => undefined);
  }, [roomId, meId]);

  useEffect(() => {
    const s = getSocket();
    let t: ReturnType<typeof setTimeout>;
    const onMessage = (e: ChatEvent) => {
      if (e.roomId !== roomId || e.message.senderId === meId || openRef.current)
        return;
      setUnread((u) => u + 1);
      const name = names.current.get(e.message.senderId);
      setPeek({
        id: e.message.id,
        name: name ?? "هم‌اتاقی",
        text: e.message.body,
      });
      clearTimeout(t);
      t = setTimeout(() => setPeek(null), 2800);
      if (!name) {
        api<{ members: { id: string; displayName: string }[] } | null>(
          `/chats/room/${roomId}`,
        )
          .then((d) =>
            d?.members.forEach((m) => names.current.set(m.id, m.displayName)),
          )
          .catch(() => undefined);
      }
    };
    s.on("chat:message", onMessage);
    return () => {
      s.off("chat:message", onMessage);
      clearTimeout(t);
    };
  }, [roomId, meId]);

  return (
    <>
      <div className={clsx("relative", className)}>
        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={() => {
            setOpen(true);
            setUnread(0);
            setPeek(null);
          }}
          aria-label="چت اتاق"
          className="grid size-10 place-items-center rounded-full glass"
          data-room-chat
        >
          <IChat size={20} />
        </motion.button>
        <UnreadBadge
          n={unread}
          className="absolute -top-1 -left-1 ring-brand-600"
        />
        <AnimatePresence>
          {peek && (
            <motion.button
              key={peek.id}
              initial={{ opacity: 0, y: -6, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              onClick={() => {
                setOpen(true);
                setUnread(0);
                setPeek(null);
              }}
              className="absolute top-12 right-0 z-40 w-max max-w-[220px] rounded-2xl rounded-tr-md bg-white px-3 py-2 text-right text-slate-800 shadow-card"
            >
              <span className="block text-[11px] font-extrabold text-brand-600">
                {peek.name}
              </span>
              <span className="line-clamp-2 block text-sm" dir="auto">
                {peek.text}
              </span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* portal: the header uses backdrop-blur, which would trap a fixed panel inside it */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <div className="fixed inset-0 z-50">
                <motion.div
                  className="absolute inset-0 bg-brand-900/50"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setOpen(false)}
                />
                <motion.div
                  role="dialog"
                  aria-modal
                  aria-label="چت اتاق"
                  className="absolute inset-x-0 bottom-0 mx-auto flex h-[78dvh] max-w-md flex-col overflow-hidden rounded-t-[2rem] bg-white shadow-card"
                  initial={{ y: "100%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "100%" }}
                  transition={{ type: "spring", stiffness: 380, damping: 38 }}
                >
                  <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 text-slate-800">
                    <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600">
                      <IChat size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-extrabold">
                        چت · {title}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        بعد از بازی هم از «گفتگوها» در دسترس است
                      </p>
                    </div>
                    <button
                      onClick={() => setOpen(false)}
                      aria-label="بستن چت"
                      className="grid size-9 place-items-center rounded-full bg-slate-100 text-slate-500"
                    >
                      <IClose size={18} />
                    </button>
                  </div>
                  <ChatPanel
                    roomId={roomId}
                    meId={meId}
                    className="flex-1"
                    emptyText="سلامی بده و مسابقه را گرم کن! 🔥"
                  />
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}
      {/* keep the global badge in sync after reading here */}
      <SyncOnClose open={open} onClosed={refreshUnread} />
    </>
  );
}

function SyncOnClose({
  open,
  onClosed,
}: {
  open: boolean;
  onClosed: () => void;
}) {
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) onClosed();
    was.current = open;
  }, [open, onClosed]);
  return null;
}
