// Modelos Google Gemini atualizados
const MODELS = [
  "gemini-3.7-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.1-pro-preview",
];

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export async function onRequestPost(context) {
  try {
    const { request, env } = context;
    const body = await request.json();
    const { text } = body;

    if (!text || typeof text !== "string") {
      return new Response(JSON.stringify({ error: "Texto não fornecido." }), { status: 400 });
    }

    const systemInstruction = `Você é um professor especialista em concursos públicos.
Seu objetivo é ler um texto (lei, doutrina, etc) e extrair UMA LISTA SIMPLES E DIRETA dos CONCEITOS-CHAVE presentes nele.
O usuário vai ler essa lista para escolher quais tópicos ele quer que você explique melhor depois.
Retorne um JSON EXATAMENTE neste formato:
{
  "conceitos": [
    "Nome do conceito 1",
    "Nome do conceito 2",
    "Nome do conceito 3"
  ]
}
Seja sucinto, identifique apenas o núcleo de cada ideia abordada no texto.`;

    let resultJson = null;
    let lastError = null;

    for (const model of MODELS) {
      if (resultJson) break;
      const url = `${GEMINI_BASE}/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: "user", parts: [{ text }] }],
            generationConfig: { responseMimeType: "application/json", maxOutputTokens: 2048 }
          })
        });

        const data = await response.json();
        if (response.ok && data.candidates?.[0]?.content?.parts?.[0]?.text) {
          const raw = data.candidates[0].content.parts[0].text;
          const clean = raw.replace(/^```json/m, '').replace(/```$/m, '').trim();
          resultJson = JSON.parse(clean);
        } else {
          lastError = `[${model}] ${data.error?.message || "Erro API"}`;
        }
      } catch (e) { lastError = e.message; }
    }

    if (!resultJson) return new Response(JSON.stringify({ error: lastError }), { status: 500 });
    return new Response(JSON.stringify(resultJson), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Erro interno", details: err.message }), { status: 500 });
  }
}
