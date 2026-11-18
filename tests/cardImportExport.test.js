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

    it("neutraliza fórmulas de planilha (CSV injection)", () => {
      expect(escapeCsvField("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
      expect(escapeCsvField("+1")).toBe("'+1");
      expect(escapeCsvField("-1")).toBe("'-1");
      expect(escapeCsvField("@cmd")).toBe("'@cmd");
      expect(escapeCsvField("\tfoo")).toBe("'\tfoo");
      expect(escapeCsvField('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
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
    it("exporta em formato delimitado por tabulação e escapa quebras de linha em citation", () => {
      const multilineCards = [
        {
          ...sampleCards[0],
          front: "Linha 1\nLinha 2",
          back: "Resp 1\nResp 2",
          citation: "Art. 18, I\nSúmula X",
        },
      ];
      const anki = exportCardsToAnki(multilineCards);
      const lines = anki.split("\r\n");
      expect(lines.length).toBe(1);
      expect(lines[0]).toContain("\t");
      expect(lines[0].split("\t").length).toBe(6);
      expect(lines[0].split("\t")[0]).toBe("Linha 1<br>Linha 2");
      expect(lines[0].split("\t")[2]).toBe("Art. 18, I<br>Súmula X");
      expect(lines[0].split("\t")[5]).toBe("penal dolo");
    });
  });

  describe("Deck Package (JSON)", () => {
    it("exporta e reimporta um pacote de baralho JSON com tags e cardType preservados", () => {
      const jsonStr = exportDeckPackage("Direito Penal Especial", [
        ...sampleCards,
        {
          id: "c3",
          front: "Prazo de {{c1::120 dias}}.",
          back: "120 dias",
          materia: "Direito Constitucional",
          cardType: "cloze",
          tags: ["cloze"],
        },
      ]);
      const parsed = parseDeckPackage(jsonStr);

      expect(parsed.valid).toBe(true);
      expect(parsed.name).toBe("Direito Penal Especial");
      expect(parsed.total).toBe(3);
      expect(parsed.cards[0].front).toBe(sampleCards[0].front);
      expect(parsed.cards[0].tags).toEqual(["penal", "dolo"]);
      expect(parsed.cards[2].cardType).toBe("cloze");
    });

    it("rejeita JSON malformatado", () => {
      const parsed = parseDeckPackage("{ invalid json }");
      expect(parsed.valid).toBe(false);
      expect(parsed.cards).toHaveLength(0);
    });

    it("rejeita pacote acima de 10 MB", () => {
      const huge = JSON.stringify({ cards: [{ front: "x".repeat(10 * 1024 * 1024), back: "y" }] });
      const parsed = parseDeckPackage(huge);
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
      expect(result.cards[0].cardType).toBe("basic");
    });

    it("importa TSV estilo Anki sem cabeçalho e faz round-trip sem <br> literal", () => {
      const exported = exportCardsToAnki([
        {
          front: "Pergunta\nMultilinha",
          back: "Resposta\nDetalhada",
          citation: "Art. 5º\nInciso I",
          materia: "Direito Administrativo",
          submateria: "Atos",
          tags: ["tag1", "tag2"],
        },
      ]);

      const result = parseCardsFromText(exported);
      expect(result.errors).toHaveLength(0);
      expect(result.cards).toHaveLength(1);
      expect(result.cards[0].front).toBe("Pergunta\nMultilinha");
      expect(result.cards[0].back).toBe("Resposta\nDetalhada");
      expect(result.cards[0].citation).toBe("Art. 5º\nInciso I");
      expect(result.cards[0].tags).toEqual(["tag1", "tag2"]);
    });

    it("importa arquivo do Anki moderno com diretivas #separator:tab, #html:true e HTML básico", () => {
      const ankiModern = [
        "#separator:tab",
        "#html:true",
        "#notetype column:1",
        "#deck column:2",
        "#tags column:5",
        "Basic\tDireito Constitucional::Remédios\t<div>Qual o prazo do <b>MS</b>?</div>\t<p>Prazo de <i>120 dias</i>.<br/>Ver <mark>Art. 23</mark>.</p>\tcf88 ms",
        "Cloze\tDireito Penal\tO agente só responde pelos {{c1::atos já praticados}}.\t\tcp art15",
      ].join("\n");

      const result = parseCardsFromText(ankiModern);
      expect(result.errors).toHaveLength(0);
      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].materia).toBe("Direito Constitucional");
      expect(result.cards[0].submateria).toBe("Remédios");
      expect(result.cards[0].front).toBe("Qual o prazo do **MS**?");
      expect(result.cards[0].back).toContain("*120 dias*");
      expect(result.cards[0].back).toContain("==Art. 23==");
      expect(result.cards[0].tags).toEqual(["cf88", "ms"]);
      expect(result.cards[1].cardType).toBe("cloze");
      expect(result.cards[1].back).toContain("{{c1::atos já praticados}}");
    });

    it("não corrompe TSV quando há aspas soltas não fechadas", () => {
      const tsv = [
        'Art. 5º "Todos são iguais\tVerdadeiro\tCF/88\tDireito Constitucional\t\t',
        'Segunda pergunta\tSegunda resposta\tLei 1\tDireito Penal\t\t',
      ].join("\n");

      const result = parseCardsFromText(tsv);
      expect(result.errors).toHaveLength(0);
      expect(result.cards).toHaveLength(2);
      expect(result.cards[0].front).toBe('Art. 5º "Todos são iguais');
      expect(result.cards[1].front).toBe("Segunda pergunta");
    });

    it("remove apóstrofo de neutralização CSV injection ao reimportar CSV exportado", () => {
      const original = [
        {
          front: "- Não cabe recurso especial contra súmula",
          back: "=Atenção ao enunciado",
          citation: "+5 anos",
          materia: "Processo Civil",
          submateria: "Recursos",
          tags: ["stj"],
        },
      ];
      const csv = exportCardsToCsv(original);
      const result = parseCardsFromText(csv);
      expect(result.cards[0].front).toBe("- Não cabe recurso especial contra súmula");
      expect(result.cards[0].back).toBe("=Atenção ao enunciado");
      expect(result.cards[0].citation).toBe("+5 anos");
    });

    it("gera IDs únicos sem colisão ao importar lote grande no mesmo milissegundo", () => {
      const lines = Array.from({ length: 1000 }, (_, i) => `P${i}\tR${i}`).join("\n");
      const result = parseCardsFromText(lines);
      const uniqueIds = new Set(result.cards.map((c) => c.id));
      expect(uniqueIds.size).toBe(1000);
    });

    it("rejeita arquivo acima de 10 MB", () => {
      const huge = "a".repeat(10 * 1024 * 1024 + 1);
      const result = parseCardsFromText(huge);
      expect(result.cards).toHaveLength(0);
      expect(result.errors[0]).toMatch(/10 MB/);
    });

    it("limita a importação a 15000 cards", () => {
      const lines = Array.from({ length: 15001 }, (_, i) => `Pergunta ${i}\tResposta ${i}`).join("\n");
      const result = parseCardsFromText(lines);
      expect(result.cards).toHaveLength(15000);
      expect(result.errors.some((error) => error.includes("15000"))).toBe(true);
    });

    it("trunca campos com mais de 5000 caracteres", () => {
      const csv = `Frente,Verso\n${"a".repeat(6000)},${"b".repeat(6000)}`;
      const result = parseCardsFromText(csv);
      expect(result.cards[0].front).toHaveLength(5000);
      expect(result.cards[0].back).toHaveLength(5000);
    });
  });
});
