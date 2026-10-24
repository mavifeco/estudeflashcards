// tests/cardImportExport.test.js
import { describe, it, expect } from "vitest";
import {
  escapeCsvField,
  exportCardsToCsv,
  exportCardsToAnki,
  parseCardsFromText,
} from "../src/utils/cardImportExport.js";

describe("cardImportExport", () => {
  const sampleCards = [
    {
      id: "c1",
      front: "O que é dolo direto?",
      back: "A vontade livre e consciente de praticar a conduta descrita no tipo penal.",
      citation: "Art. 18, I, CP",
      materia: "Direito Penal",
      submateria: "Teoria do Crime",
    },
    {
      id: "c2",
      front: "Qual o princípio da legalidade?",
      back: "Não há crime sem lei anterior que o defina, nem pena sem prévia cominação legal.",
      citation: "Art. 5º, XXXIX, CF",
      materia: "Direito Constitucional",
      submateria: "Direitos Fundamentais",
    },
  ];

  describe("escapeCsvField", () => {
    it("não altera campos simples", () => {
      expect(escapeCsvField("texto")).toBe("texto");
    });

    it("escapa campos contendo vírgula ou aspas", () => {
      expect(escapeCsvField('Art. 18, I, "CP"')).toBe('"Art. 18, I, ""CP"""');
    });
  });

  describe("exportCardsToCsv", () => {
    it("exporta cabeçalho e linhas em CSV", () => {
      const csv = exportCardsToCsv(sampleCards);
      expect(csv).toContain("Frente,Verso,Fundamentação,Matéria,Submatéria");
      expect(csv).toContain("O que é dolo direto?");
      expect(csv).toContain("Direito Penal");
    });
  });

  describe("exportCardsToAnki", () => {
    it("exporta em formato delimitado por tabulação", () => {
      const anki = exportCardsToAnki(sampleCards);
      const lines = anki.split("\r\n");
      expect(lines.length).toBe(2);
      expect(lines[0]).toContain("\t");
      expect(lines[0].split("\t").length).toBe(5);
    });
  });

  describe("parseCardsFromText", () => {
    it("importa CSV com cabeçalho padrão", () => {
      const csv = `Frente,Verso,Fundamentação,Matéria,Submatéria
Qual a capital do Brasil?,Brasília,CF/88,Geografia,Capitais
Quantos estados tem o Brasil?,26 estados e 1 DF,,Geografia,`;

      const result = parseCardsFromText(csv);
      expect(result.errors.length).toBe(0);
      expect(result.cards.length).toBe(2);
      expect(result.cards[0].front).toBe("Qual a capital do Brasil?");
      expect(result.cards[0].back).toBe("Brasília");
      expect(result.cards[0].materia).toBe("Geografia");
      expect(result.cards[0].submateria).toBe("Capitais");
    });

    it("importa TSV estilo Anki sem cabeçalho", () => {
      const tsv = `Pergunta 1\tResposta 1\tLei 123\tDireito Administrativo\tAtos
Pergunta 2\tResposta 2\t\tDireito Administrativo\t`;

      const result = parseCardsFromText(tsv);
      expect(result.cards.length).toBe(2);
      expect(result.cards[0].front).toBe("Pergunta 1");
      expect(result.cards[0].back).toBe("Resposta 1");
      expect(result.cards[0].materia).toBe("Direito Administrativo");
    });

    it("ignora linhas vazias ou sem frente/verso", () => {
      const text = `Frente,Verso,Matéria
,Resposta sem pergunta,Direito
Pergunta sem resposta,,Direito
Pergunta Válida,Resposta Válida,Direito`;

      const result = parseCardsFromText(text);
      expect(result.cards.length).toBe(1);
      expect(result.cards[0].front).toBe("Pergunta Válida");
      expect(result.errors.length).toBe(2);
    });
  });
});
