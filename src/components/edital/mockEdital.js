export const mockEdital = {
  id: "mock-123",
  cargo: "ESCREVENTE TJSP 2025",
  instituicao: "VUNESP",
  categorias: [
    {
      id: "c1",
      nome: "Conhecimentos Gerais",
      disciplinas: [
        {
          id: "d1",
          nome: "Língua Portuguesa",
          topicos: [
            {
              id: "t1",
              nome: "Análise, compreensão e interpretação de diversos tipos de textos.",
              dificuldade: "Média",
              tempoEstimado: 75,
              concluido: false,
              tempoGasto: 0
            },
            {
              id: "t2",
              nome: "Ortografia oficial.",
              dificuldade: "Fácil",
              tempoEstimado: 30,
              concluido: false,
              tempoGasto: 0
            }
          ]
        }
      ]
    },
    {
      id: "c2",
      nome: "Conhecimentos Específicos",
      disciplinas: [
        {
          id: "d2",
          nome: "Direito Penal",
          topicos: [
            {
              id: "t3",
              nome: "Crimes contra a Fé Pública (falsidade documental).",
              dificuldade: "Difícil",
              tempoEstimado: 120,
              concluido: false,
              tempoGasto: 0
            }
          ]
        }
      ]
    }
  ]
};
