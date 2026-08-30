const OR_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

const PRIMARY_MODEL = "deepseek/deepseek-chat"; // Using standard chat model as it has high context window and good instruction following
const FALLBACK_MODEL = "deepseek-chat";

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

    const systemPrompt = `Você é um especialista em concursos públicos brasileiros. Seu objetivo é analisar o texto bruto extraído de um arquivo PDF de Edital e identificar o "Conteúdo Programático" (Syllabus) das provas objetivas.
Você deve organizar as matérias e tópicos e retornar EXCLUSIVAMENTE um objeto JSON válido, sem markdown, sem explicações adicionais, seguindo EXATAMENTE este formato:
{
  "cargo": "Nome do Cargo Principal (ex: Escrevente Técnico Judiciário)",
  "instituicao": "Nome do Órgão e Banca (ex: TJSP - VUNESP)",
  "blocos": [
    {
      "id": "gerar-id-unico-1",
      "nome": "Nome da Matéria (ex: BLOCO I: Língua Portuguesa)",
      "topicos": [
        {
          "id": "gerar-id-unico-2",
          "numero": "1",
          "descricao": "Ortografia oficial.",
          "dificuldade": "Média", 
          "tempoEstimado": 45,
          "concluido": false
        }
      ]
    }
  ]
}

Regras:
1. Ignore regras de isenção, salários, cronograma de datas. O foco é APENAS no Conteúdo Programático.
2. Defina uma "dificuldade" coerente (Fácil, Média, Difícil) para cada tópico.
3. Defina um "tempoEstimado" em minutos coerente (ex: 30, 45, 60, 90, 120).
4. Retorne apenas o JSON. Se falhar, retorne um objeto JSON vazio com erro.`;

    // Truque: limitar o tamanho do texto para as últimas 40.000 caracteres, onde geralmente fica o Anexo de Conteúdo Programático.
    // Mas para segurança, enviamos até 100k caracteres (cerca de 30k tokens).
    const safeText = text.length > 150000 ? text.slice(-150000) : text;

    let resultJson = null;
    let lastError = null;

    // Tenta OpenRouter
    if (env.OPENROUTER_API_KEY) {
      try {
        const orResponse = await fetch(OR_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
            "HTTP-Referer": "https://estudeflashcards.com",
            "X-Title": "EstudeFlashcards Edital Parser"
          },
          body: JSON.stringify({
            model: PRIMARY_MODEL,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: `Texto do Edital:\n\n${safeText}` }
            ],
            response_format: { type: "json_object" }
          })
        });

        const orData = await orResponse.json();
        if (orResponse.ok && orData.choices?.[0]?.message?.content) {
          resultJson = JSON.parse(orData.choices[0].message.content);
        } else {
          lastError = orData.error?.message || "Erro no OpenRouter";
        }
      } catch (e) {
        lastError = e.message;
      }
    }

    // Fallback DeepSeek
    if (!resultJson && env.DEEPSEEK_API_KEY) {
      try {
        const dsResponse = await fetch(DEEPSEEK_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`
          },
          body: JSON.stringify({
            model: FALLBACK_MODEL,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: `Texto do Edital:\n\n${safeText}` }
            ],
            response_format: { type: "json_object" }
          })
        });

        const dsData = await dsResponse.json();
        if (dsResponse.ok && dsData.choices?.[0]?.message?.content) {
          resultJson = JSON.parse(dsData.choices[0].message.content);
        } else {
          lastError = dsData.error?.message || "Erro no DeepSeek";
        }
      } catch (e) {
        lastError = e.message;
      }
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
