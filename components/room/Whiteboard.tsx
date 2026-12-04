"use client";

import { ChevronLeft, ChevronRight, Download, Lock, LockOpen, Plus, Trash2, Users } from "lucide-react";
import { DrawCanvas, MenuBtn, NavBtn, NavGroup } from "./DrawCanvas";
import type { BoardController } from "@/lib/client/useBoard";
import { BOARD_H, BOARD_W, canDrawOnBoard, canModerate, type Member } from "@/lib/shared/types";

/** Odanın ortak beyaz tahtası: çok sayfalı, kâğıt arka planlı çizim yüzeyi. */
export function Whiteboard({
  board,
  me,
  members,
  onClearRequest,
}: {
  board: BoardController;
  me: Member;
  members: Member[];
  onClearRequest: (page: number) => void;
}) {
  const { page, pages, locked } = board;
  const canDraw = canDrawOnBoard(me.role, locked);
  const isMod = canModerate(me.role);

  return (
    <DrawCanvas
      board={board}
      me={me}
      members={members}
      paper
      surface={{
        doc: "",
        page,
        W: BOARD_W,
        H: BOARD_H,
        fit: "page",
        exportName: `odakoda-tahta-sayfa-${page + 1}`,
        ready: true,
      }}
      controls={
        <NavGroup>
          <NavBtn icon={ChevronLeft} label="Önceki sayfa" onClick={() => board.setPage(Math.max(0, page - 1))} disabled={page === 0} />
          <span className="min-w-14 text-center font-mono text-[12.5px] tabular-nums text-fg-2">
            {page + 1} / {pages}
          </span>
          <NavBtn
            icon={ChevronRight}
            label="Sonraki sayfa"
            onClick={() => board.setPage(Math.min(pages - 1, page + 1))}
            disabled={page >= pages - 1}
          />
          {canDraw && <NavBtn icon={Plus} label="Yeni sayfa" onClick={() => void board.addPage()} />}
        </NavGroup>
      }
      menu={({ close, exportPng }) => (
        <>
          <MenuBtn icon={Download} onClick={exportPng}>
            Bu sayfayı PNG indir
          </MenuBtn>
          {isMod && (
            <>
              <MenuBtn icon={Users} onClick={() => (close(), void board.bringAll(page))}>
                Herkesi bu sayfaya getir
              </MenuBtn>
              <MenuBtn icon={locked ? LockOpen : Lock} onClick={() => (close(), void board.setLock(!locked))}>
                {locked ? "Çizimi herkese aç" : "Çizimi kilitle (yalnızca modlar)"}
              </MenuBtn>
              <MenuBtn icon={Trash2} danger onClick={() => (close(), onClearRequest(page))}>
                Sayfayı temizle
              </MenuBtn>
            </>
          )}
        </>
      )}
    />
  );
}
