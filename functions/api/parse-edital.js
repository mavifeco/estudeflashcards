export async function onRequestPost(context) {
  try {
    const { request, env } = context;
    const body = await request.json();
    const { text } = body;

    if (!text || typeof text !== "string") {
      return new Response(JSON.stringify({ error: "Texto do PDF não fornecido ou inválido." }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (!env.GEMINI_API_KEY) {
      return new Response(JSON.stringify({ error: "GEMINI_API_KEY não configurada no ambiente." }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }

    // gemini-1.5-flash é o melhor custo-benefício. 
    // Possui 1 Milhão de tokens de contexto (permite ler PDFs imensos) e é extremamente rápido e barato.
    const MODEL = "gemini-1.5-flash"; 
    const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${env.GEMINI_API_KEY}`;

    const systemInstruction = `Você é um especialista em concursos públicos brasileiros. Seu objetivo é analisar o texto bruto extraído de um arquivo PDF de Edital e extrair o "Conteúdo Programático" (Syllabus) das provas objetivas para TODOS os cargos descritos no edital.

Muitas vezes, um edital possui mais de um cargo. Você deve identificar TODOS eles e separar os conteúdos de forma independente.

A estrutura hierárquica do conteúdo de cada cargo deve ser estritamente:
CATEGORIA (ex: Conhecimentos Gerais) -> DISCIPLINA (ex: Língua Portuguesa) -> TÓPICO/SUBCATEGORIA (ex: Ortografia oficial).

Você deve retornar EXCLUSIVAMENTE um objeto JSON válido, sem markdown, sem explicações adicionais, seguindo EXATAMENTE este formato:
{
  "instituicao": "Nome do Órgão e Banca (ex: TJSP - VUNESP)",
  "cargos": [
    {
      "id": "gerar-id-cargo-1",
      "nome": "Nome Completo do Cargo",
      "categorias": [
        {
          "id": "gerar-id-categoria-1",
          "nome": "Conhecimentos Gerais",
          "disciplinas": [
            {
              "id": "gerar-id-disciplina-1",
              "nome": "Língua Portuguesa",
              "topicos": [
                {
                  "id": "gerar-id-topico-1",
                  "nome": "Ortografia oficial",
                  "dificuldade": "Média", 
                  "tempoEstimado": 45,
                  "concluido": false,
                  "tempoGasto": 0
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}

Regras IMPORTANTÍSSIMAS:
1. Ignore isenção, salários, cronograma. Foco APENAS no Conteúdo Programático.
2. A CATEGORIA é o agrupamento mais alto do edital (ex: "Conhecimentos Básicos/Gerais", "Conhecimentos Específicos", "Conhecimentos em Legislação"). NÃO coloque Direito, Matemática, Informática etc. como categoria — esses são DISCIPLINAS dentro de uma categoria. Respeite a separação exata que o edital faz entre esses blocos.
3. Se o edital separar "Conhecimentos Gerais" e "Conhecimentos Específicos", JAMAIS os misture numa única categoria. Cada bloco do edital deve virar uma CATEGORIA distinta.
4. Defina uma "dificuldade" coerente (Fácil, Média, Difícil).
5. Defina um "tempoEstimado" em minutos (30, 45, 60, 90, 120).
6. Retorne apenas o JSON puro. Não aborte a geração antes de terminar o JSON.`;

    // Limitando para os últimos 200 mil caracteres (Contexto gigante do Gemini aguenta tranquilo, evita estourar RAM do worker)
    const safeText = text.length > 200000 ? text.slice(-200000) : text;

    let resultJson = null;
    let lastError = null;

    try {
      const response = await fetch(GEMINI_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: systemInstruction }]
          },
          contents: [
            {
              role: "user",
              parts: [{ text: `Texto do Edital:\n\n${safeText}` }]
            }
          ],
          generationConfig: {
            responseMimeType: "application/json",
            maxOutputTokens: 8192 // Limite máximo do Flash, previne o erro "Unterminated string"
          }
        })
      });

      const data = await response.json();

      if (response.ok && data.candidates?.[0]?.content?.parts?.[0]?.text) {
        const raw = data.candidates[0].content.parts[0].text;
        // O responseMimeType do Gemini já garante que o retorno seja apenas o JSON, mas fazemos um clean basico por segurança
        const clean = raw.replace(/^```json/m, '').replace(/```$/m, '').trim();
        resultJson = JSON.parse(clean);
      } else {
        lastError = data.error?.message || "Resposta inválida da API do Google.";
      }
    } catch (e) {
      lastError = e.message;
    }

    if (!resultJson) {
      return new Response(JSON.stringify({ error: `Falha ao processar o Edital. Detalhe: ${lastError}` }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify(resultJson), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: "Erro interno do servidor.", details: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }
}
