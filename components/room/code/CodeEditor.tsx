"use client";

import { useEffect, useRef } from "react";
import * as Y from "yjs";
import type { Awareness } from "y-protocols/awareness";
import { basicSetup } from "codemirror";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
// ySyncAnnotation: uzaktan gelen değişiklikler (sınır filtresi bunlara dokunmaz)
import { yCollab, ySyncAnnotation as Y_REMOTE } from "y-codemirror.next";
import { CODE_LIMITS, type CodeLang } from "@/lib/shared/code";

/** Tek seferde eklenebilecek en fazla karakter (Türkçe harfler 2 bayt: soket sınırının altında kalsın) */
const PASTE_MAX = 20_000;

function langExt(lang: CodeLang): Extension {
  switch (lang) {
    case "python":
      return [python(), indentUnit.of("    ")];
    case "javascript":
      return javascript();
    case "typescript":
      return javascript({ typescript: true });
    case "html":
      return html();
    case "css":
      return css();
    default:
      return [];
  }
}

const theme = EditorView.theme(
  {
    "&": { height: "100%", backgroundColor: "var(--color-ink)", color: "var(--color-fg)", fontSize: "13.5px" },
    ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "1.6" },
    ".cm-content": { caretColor: "var(--color-focus)", paddingBottom: "40vh" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--color-focus)", borderLeftWidth: "2px" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "#ff6b4a33 !important" },
    ".cm-gutters": { backgroundColor: "var(--color-ink)", color: "var(--color-faint)", border: "none" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-fg-2)" },
    ".cm-activeLine": { backgroundColor: "#ffffff06" },
    ".cm-matchingBracket": { backgroundColor: "#ffffff14", outline: "1px solid #ffffff30" },
    ".cm-foldPlaceholder": { backgroundColor: "var(--color-panel-3)", border: "none", color: "var(--color-muted)" },
    ".cm-tooltip": { backgroundColor: "var(--color-panel-2)", border: "1px solid var(--color-line)", borderRadius: "8px" },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--color-panel-3)", color: "var(--color-fg)" },
    ".cm-panels": { backgroundColor: "var(--color-panel)", color: "var(--color-fg)" },
    ".cm-searchMatch": { backgroundColor: "#ffc15c33" },
    ".cm-ySelectionInfo": {
      fontFamily: "var(--font-sans)",
      fontSize: "10.5px",
      fontWeight: "600",
      padding: "1px 5px",
      borderRadius: "4px 4px 4px 0",
      opacity: "1",
      color: "#0a0c11",
      top: "-1.35em",
    },
  },
  { dark: true },
);

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: "#ff8f6b" },
  { tag: [t.definitionKeyword, t.modifier], color: "#ff8f6b" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#9be29a" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "#ffc15c" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#6b7590", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#7cc4ff" },
  { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: "#eceef4" },
  { tag: [t.className, t.typeName, t.namespace], color: "#c9a6ff" },
  { tag: [t.propertyName, t.attributeName], color: "#8fd3e8" },
  { tag: [t.tagName], color: "#ff8f6b" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "#b6bccb" },
  { tag: [t.self, t.special(t.variableName)], color: "#ff9fb4" },
  { tag: t.invalid, color: "#ff5470" },
]);

export function CodeEditor({
  ytext,
  awareness,
  lang,
  readOnly,
  onRun,
  onSelection,
  onTooBig,
  room,
}: {
  ytext: Y.Text;
  awareness: Awareness;
  lang: CodeLang;
  readOnly: boolean;
  onRun: () => void;
  onSelection?: (text: string) => void;
  onTooBig: (msg: string) => void;
  /** Toplam belgede kalan karakter (dosya sınırından bağımsız) */
  room: () => number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const roCompartment = useRef(new Compartment());
  const cb = useRef({ onRun, onSelection, onTooBig, room });
  cb.current = { onRun, onSelection, onTooBig, room };

  useEffect(() => {
    const undoManager = new Y.UndoManager(ytext);
    const limit = EditorState.transactionFilter.of((tr) => {
      if (!tr.docChanged || tr.annotation(Y_REMOTE)) return tr;
      let inserted = 0;
      tr.changes.iterChanges((_fa, _ta, _fb, _tb, text) => (inserted += text.length));
      const grow = tr.newDoc.length - tr.startState.doc.length;
      if (inserted > PASTE_MAX) {
        cb.current.onTooBig(`Tek seferde en fazla ${PASTE_MAX.toLocaleString("tr-TR")} karakter eklenebilir.`);
        return [];
      }
      if (grow > 0 && tr.newDoc.length > CODE_LIMITS.fileChars) {
        cb.current.onTooBig(`Bir dosya en fazla ${CODE_LIMITS.fileChars.toLocaleString("tr-TR")} karakter olabilir.`);
        return [];
      }
      if (grow > 0 && grow > cb.current.room()) {
        cb.current.onTooBig("Kod belgesi dolu: tüm dosyaların toplamı sınıra ulaştı.");
        return [];
      }
      return tr;
    });

    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: ytext.toString(),
        extensions: [
          // Önce: geri al/yinele ortak belgede yalnızca kendi değişikliklerimi geri alsın
          yCollab(ytext, awareness, { undoManager }),
          keymap.of([
            { key: "Mod-Enter", run: () => (cb.current.onRun(), true), preventDefault: true },
            { key: "Shift-Enter", run: () => (cb.current.onRun(), true), preventDefault: true },
          ]),
          basicSetup,
          keymap.of([indentWithTab]),
          theme,
          syntaxHighlighting(highlight),
          langExt(lang),
          limit,
          roCompartment.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          EditorView.updateListener.of((u) => {
            if (!u.selectionSet || !cb.current.onSelection) return;
            const r = u.state.selection.main;
            cb.current.onSelection(r.empty ? "" : u.state.sliceDoc(r.from, r.to));
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      undoManager.destroy();
      view.current = null;
    };
    // readOnly ayrı güncellenir; dil veya belge değişince editör yeniden kurulur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ytext, awareness, lang]);

  useEffect(() => {
    view.current?.dispatch({
      effects: roCompartment.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
    });
  }, [readOnly]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden [&_.cm-editor]:outline-none" />;
}
