import { useEffect, useRef } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { cn } from "@/lib/utils";

interface LatexEditorProps {
  value: string;
  onChange: (value: string) => void;
  onEditLatex?: (latex: string, occurrenceIndex: number) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLDivElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLDivElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLDivElement>) => void;
  placeholder?: string;
  className?: string;
  multiline?: boolean;
}

function buildContent(root: HTMLElement, value: string) {
  root.innerHTML = "";
  if (!value) return;
  const parts = value.split(/(\$\$[^$]+\$\$|\$[^$\n]+\$)/g);
  parts.forEach((part) => {
    if (!part) return;
    const isDouble = part.startsWith("$$") && part.endsWith("$$");
    const isSingle = !isDouble && part.startsWith("$") && part.endsWith("$") && part.length > 2;
    if (isDouble || isSingle) {
      const latex = isDouble ? part.slice(2, -2) : part.slice(1, -1);
      const chip = document.createElement("span");
      chip.contentEditable = "false";
      chip.className = "latex-chip";
      chip.dataset.latex = latex;
      chip.dataset.delim = isDouble ? "$$" : "$";
      chip.title = "Clique para editar";
      try {
        katex.render(latex, chip, { throwOnError: false, displayMode: false });
      } catch {
        chip.textContent = latex;
      }
      root.appendChild(chip);
    } else {
      const lines = part.split("\n");
      lines.forEach((line, i) => {
        if (i > 0) root.appendChild(document.createElement("br"));
        if (line) root.appendChild(document.createTextNode(line));
      });
    }
  });
}

function serializeContent(root: Node): string {
  let result = "";
  root.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      result += node.textContent || "";
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (el.dataset && el.dataset.latex !== undefined) {
        const d = el.dataset.delim || "$$";
        result += `${d}${el.dataset.latex}${d}`;
      } else if (el.tagName === "BR") {
        result += "\n";
      } else if (el.tagName === "DIV") {
        if (result && !result.endsWith("\n")) result += "\n";
        result += serializeContent(el);
      } else {
        result += serializeContent(el);
      }
    }
  });
  return result;
}

export default function LatexEditor({
  value,
  onChange,
  onEditLatex,
  onPaste,
  onFocus,
  onBlur,
  placeholder,
  className,
  multiline = false,
}: LatexEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string>("");

  useEffect(() => {
    const root = editorRef.current;
    if (!root) return;
    if (value === lastEmittedRef.current) return;
    buildContent(root, value);
    lastEmittedRef.current = value;
  }, [value]);

  const handleInput = () => {
    const root = editorRef.current;
    if (!root) return;
    const newValue = serializeContent(root);
    lastEmittedRef.current = newValue;
    onChange(newValue);

    // Auto-render: compare expected LaTeX expressions vs existing chips
    const expectedCount = (newValue.match(/\$\$[^$]+\$\$|\$[^$\n]+\$/g) || []).length;
    const actualChips = root.querySelectorAll(".latex-chip").length;
    if (expectedCount > actualChips) {
      buildContent(root, newValue);
      lastEmittedRef.current = newValue;
      // Place cursor at end after rebuild
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(root);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const chip = target.closest<HTMLElement>(".latex-chip");
    if (!chip || !editorRef.current) return;
    if (!onEditLatex) return;
    const chips = Array.from(editorRef.current.querySelectorAll<HTMLElement>(".latex-chip"));
    const occurrenceIndex = chips.indexOf(chip);
    const latex = chip.dataset.latex || "";
    onEditLatex(latex, occurrenceIndex);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!multiline && e.key === "Enter") {
      e.preventDefault();
    }
  };

  return (
    <div
      ref={editorRef}
      contentEditable
      suppressContentEditableWarning
      onInput={handleInput}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
      onBlur={onBlur}
      data-placeholder={placeholder || ""}
      data-empty={!value}
      className={cn("latex-editor focus:outline-none whitespace-pre-wrap break-words", className)}
    />
  );
}
