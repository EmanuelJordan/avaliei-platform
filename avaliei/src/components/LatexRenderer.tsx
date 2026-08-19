import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

interface LatexRendererProps {
  text: string;
  className?: string;
  /**
   * When true, `$$...$$` blocks render inline (displayMode off) instead of as a
   * centered display block. Use in compact/one-line contexts (list previews,
   * mid-sentence fragments) where a centered block would break the flow.
   */
  inline?: boolean;
}

/**
 * Renders text with LaTeX equations wrapped in $$ (display) or $ (inline) delimiters.
 * E.g. "Resolva $\frac{1}{2}$ da equação" or "$$\frac{1}{2}$$"
 */
export default function LatexRenderer({ text, className, inline = false }: LatexRendererProps) {
  const html = useMemo(() => {
    if (!text) return "";
    // Split by $$...$$ (display) or $...$ (inline) delimiters
    // $$...$$ is matched first to avoid being consumed by $...$
    const parts = text.split(/(\$\$[^$]+\$\$|\$[^$\n]+\$)/g);
    return parts
      .map((part) => {
        if (part.startsWith("$$") && part.endsWith("$$")) {
          const latex = part.slice(2, -2);
          try {
            return katex.renderToString(latex, {
              throwOnError: false,
              displayMode: !inline,
            });
          } catch {
            const escaped = latex.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            return `<code>${escaped}</code>`;
          }
        }
        if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
          const latex = part.slice(1, -1);
          try {
            return katex.renderToString(latex, {
              throwOnError: false,
              displayMode: false,
            });
          } catch {
            const escaped = latex.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
            return `<code>${escaped}</code>`;
          }
        }
        // Escape HTML for plain text parts
        return part.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      })
      .join("");
  }, [text, inline]);

  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
