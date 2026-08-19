import { describe, expect, it } from "vitest";
import { DEFAULT_SUBJECT_COLOR, getSubjectColor, subjectAccentStyles } from "./subjectColors";

describe("getSubjectColor", () => {
  it("resolve disciplinas com acentos e maiúsculas", () => {
    expect(getSubjectColor("Matemática")).toBe("#7C3AED");
    expect(getSubjectColor("Língua Portuguesa")).toBe("#EA580C");
    expect(getSubjectColor("HISTÓRIA")).toBe("#CA8A04");
    expect(getSubjectColor("física")).toBe("#3B82F6");
  });

  it("resolve todas as 12 disciplinas do ensino médio", () => {
    expect(getSubjectColor("Literatura")).toBe("#8B1E3F");
    expect(getSubjectColor("Inglês")).toBe("#DC2626");
    expect(getSubjectColor("Espanhol")).toBe("#B91C1C");
    expect(getSubjectColor("Biologia")).toBe("#0891B2");
    expect(getSubjectColor("Química")).toBe("#16A34A");
    expect(getSubjectColor("Geografia")).toBe("#166534");
    expect(getSubjectColor("Filosofia")).toBe("#DB2777");
    expect(getSubjectColor("Sociologia")).toBe("#B45309");
  });

  it("cai no azul padrão para disciplina desconhecida, vazia ou nula", () => {
    expect(getSubjectColor("Robótica")).toBe(DEFAULT_SUBJECT_COLOR);
    expect(getSubjectColor("")).toBe(DEFAULT_SUBJECT_COLOR);
    expect(getSubjectColor(null)).toBe(DEFAULT_SUBJECT_COLOR);
    expect(getSubjectColor(undefined)).toBe(DEFAULT_SUBJECT_COLOR);
  });

  it("ignora espaços nas bordas", () => {
    expect(getSubjectColor("  Química  ")).toBe("#16A34A");
  });
});

describe("subjectAccentStyles", () => {
  it("gera estilos de tinta, texto e borda a partir do hex", () => {
    const s = subjectAccentStyles("Matemática");
    expect(s.hex).toBe("#7C3AED");
    expect(s.icon.backgroundColor).toBe("#7C3AED1A");
    expect(s.icon.color).toBe("#7C3AED");
    expect(s.badge.borderColor).toBe("#7C3AED33");
  });

  it("usa o azul padrão quando a disciplina é desconhecida", () => {
    expect(subjectAccentStyles("Desconhecida").hex).toBe(DEFAULT_SUBJECT_COLOR);
  });
});
