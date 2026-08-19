/**
 * Prontidão do gabarito de uma prova.
 *
 * O `answer_key` de uma questão MC guarda as opções embutidas no formato
 * `CORRETA:a\nA) op1\nB) op2`. As opções precisam existir para imprimir; só a
 * letra correta (após `CORRETA:`) é o "segredo" que o professor pode preencher
 * depois. Uma questão discursiva guarda a rubrica/resposta como texto puro.
 *
 * Uma prova só pode ser enviada para correção quando TODAS as questões têm
 * gabarito: para MC, a letra correta preenchida; para discursiva, texto.
 */

/** `true` se a questão é múltipla escolha (prefixo `CORRETA:` na 1ª linha). */
function isMc(answerKey: string): boolean {
  const first = answerKey.split("\n", 1)[0]?.trim().toUpperCase() ?? "";
  return first.startsWith("CORRETA:");
}

/** Gabarito de UMA linha de `exam_questions` está completo? */
export function isQuestionKeyComplete(answerKey: string | null | undefined): boolean {
  const ak = (answerKey ?? "").trim();
  if (!ak) return false;
  if (isMc(ak)) {
    // Letra(s) correta(s) após `CORRETA:` na primeira linha (ignora vírgula
    // sentinela usada para preservar o tipo checkbox sem resposta ainda).
    const firstLine = ak.split("\n", 1)[0];
    const letters = firstLine.slice(firstLine.indexOf(":") + 1).trim();
    return letters.replace(/,/g, "").trim().length > 0;
  }
  // Discursiva: basta ter texto.
  return true;
}

/** Todas as questões da prova têm gabarito preenchido? */
export function isAnswerKeyComplete(rows: { answer_key: string | null }[]): boolean {
  return rows.length > 0 && rows.every((r) => isQuestionKeyComplete(r.answer_key));
}

export interface ParsedAnswerKey {
  isMc: boolean;
  correct: string[];
  options: { letter: string; text: string }[];
  text: string;
}

/** Interpreta o `answer_key` para exibição: MC (letras corretas + opções) ou texto. */
export function parseAnswerKey(ak: string | null | undefined): ParsedAnswerKey {
  const raw = (ak ?? "").trim();
  const first = raw.split("\n", 1)[0]?.trim() ?? "";
  if (first.toUpperCase().startsWith("CORRETA:")) {
    const correct = first
      .slice(first.indexOf(":") + 1)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const options = raw
      .split("\n")
      .slice(1)
      .map((line) => {
        const m = line.trim().match(/^([A-Za-z])[).]\s*(.*)$/);
        return m ? { letter: m[1].toLowerCase(), text: m[2] } : null;
      })
      .filter((o): o is { letter: string; text: string } => o !== null);
    return { isMc: true, correct, options, text: "" };
  }
  return { isMc: false, correct: [], options: [], text: raw };
}
