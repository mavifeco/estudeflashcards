// tests/cardImportExport.test.js
import { describe, it, expect } from "vitest";
import {
  escapeCsvField,
  exportCardsToCsv,
  exportCardsToAnki,
  parseCardsFromText,
  exportDeckPackage,
  parseDeckPackage,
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
      tags: ["penal", "dolo"],
    },
    {
      id: "c2",
      front: "Qual o princípio da legalidade?",
      back: "Não há crime sem lei anterior que o defina, nem pena sem prévia cominação legal.",
      citation: "Art. 5º, XXXIX, CF",
      materia: "Direito Constitucional",
      submateria: "Direitos Fundamentais",
      tags: ["cf88", "artigo5"],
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
    it("exporta cabeçalho e linhas em CSV incluindo Tags", () => {
      const csv = exportCardsToCsv(sampleCards);
      expect(csv).toContain("Frente,Verso,Fundamentação,Matéria,Submatéria,Tags");
      expect(csv).toContain("O que é dolo direto?");
      expect(csv).toContain("Direito Penal");
      expect(csv).toContain('"penal, dolo"');
    });
  });

  describe("exportCardsToAnki", () => {
    it("exporta em formato delimitado por tabulação", () => {
      const anki = exportCardsToAnki(sampleCards);
      const lines = anki.split("\r\n");
      expect(lines.length).toBe(2);
      expect(lines[0]).toContain("\t");
      expect(lines[0].split("\t").length).toBe(6);
      expect(lines[0].split("\t")[5]).toBe("penal dolo");
    });
  });

  describe("Deck Package (JSON)", () => {
    it("exporta e reimporta um pacote de baralho JSON com tags preservadas", () => {
      const jsonStr = exportDeckPackage("Direito Penal Especial", sampleCards);
      const parsed = parseDeckPackage(jsonStr);

      expect(parsed.valid).toBe(true);
      expect(parsed.name).toBe("Direito Penal Especial");
      expect(parsed.total).toBe(2);
      expect(parsed.cards[0].front).toBe(sampleCards[0].front);
      expect(parsed.cards[0].tags).toEqual(["penal", "dolo"]);
    });

    it("rejeita JSON malformatado", () => {
      const parsed = parseDeckPackage("{ invalid json }");
      expect(parsed.valid).toBe(false);
      expect(parsed.cards).toHaveLength(0);
    });
  });

  describe("parseCardsFromText", () => {
    it("importa CSV com cabeçalho padrão e tags", () => {
      const csv = `Frente,Verso,Fundamentação,Matéria,Submatéria,Tags
Qual a capital do Brasil?,Brasília,CF/88,Geografia,Capitais,"brasil, geografia"
Quantos estados tem o Brasil?,26 estados e 1 DF,,Geografia,,`;

      const result = parseCardsFromText(csv);
      expect(result.errors.length).toBe(0);
      expect(result.cards.length).toBe(2);
      expect(result.cards[0].front).toBe("Qual a capital do Brasil?");
      expect(result.cards[0].tags).toEqual(["brasil", "geografia"]);
    });

    it("importa TSV estilo Anki sem cabeçalho", () => {
      const tsv = `Pergunta 1\tResposta 1\tLei 123\tDireito Administrativo\tAtos\ttag1 tag2
Pergunta 2\tResposta 2\t\tDireito Administrativo\t\t`;

      const result = parseCardsFromText(tsv);
      expect(result.cards.length).toBe(2);
      expect(result.cards[0].front).toBe("Pergunta 1");
      expect(result.cards[0].tags).toEqual(["tag1", "tag2"]);
    });
  });
});
