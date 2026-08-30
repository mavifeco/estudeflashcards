export const mockEdital = {
  id: "mock-123",
  cargo: "ESCREVENTE TJSP 2025",
  instituicao: "VUNESP",
  progresso: { concluidos: 0, total: 54 },
  tempoEstimado: 34 * 60, // em minutos
  blocos: [
    {
      id: "b1",
      nome: "BLOCO I: Língua Portuguesa",
      topicos: [
        {
          id: "t1",
          numero: "1",
          descricao: "Análise, compreensão e interpretação de diversos tipos de textos verbais, não verbais, literários e não literários.",
          dificuldade: "Média",
          tempoEstimado: 75,
          concluido: false
        },
        {
          id: "t2",
          numero: "2",
          descricao: "Informações literais e inferências possíveis.",
          dificuldade: "Média",
          tempoEstimado: 60,
          concluido: false
        },
        {
          id: "t3",
          numero: "3",
          descricao: "Ponto de vista do autor.",
          dificuldade: "Fácil",
          tempoEstimado: 30,
          concluido: false
        }
      ]
    },
    {
      id: "b2",
      nome: "BLOCO II: Conhecimentos em Direito",
      topicos: [
        {
          id: "t4",
          numero: "1",
          descricao: "Direito Penal: artigos 293 a 305; 311-A a 333; 336 e 337; 339 a 347.",
          dificuldade: "Difícil",
          tempoEstimado: 120,
          concluido: false
        },
        {
          id: "t5",
          numero: "2",
          descricao: "Direito Constitucional: Título II – Capítulos I, II e III; e Título III – Capítulo VII com seções I e II.",
          dificuldade: "Média",
          tempoEstimado: 90,
          concluido: false
        }
      ]
    }
  ]
};
