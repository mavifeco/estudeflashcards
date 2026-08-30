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
    const { text, focusConcepts } = body;

    if (!text || typeof text !== "string") {
      return new Response(JSON.stringify({ error: "Texto não fornecido." }), { status: 400 });
    }

    const focusText = focusConcepts && focusConcepts.length > 0 
      ? `\nATENÇÃO ESPECIAL PARA ESTES CONCEITOS (reforce a explicação neles):\n- ${focusConcepts.join("\n- ")}\n` 
      : "";

    const systemInstruction = `Você é um professor especialista em concursos públicos focando em produtividade extrema.
Sua missão é gerar um RESUMO RÁPIDO E OBJETIVO sobre o texto fornecido.
O resumo DEVE:
1. Ser organizado em tópicos (bullet points) curtos.
2. Trazer explicações rápidas, não aprofundadas. O usuário quer revisar, não ler uma doutrina inteira.
3. Incluir mnemônicos *apenas* se forem mnemônicos consagrados (ex: LIMPE) ou se você conseguir criar um muito bom do zero para memorizar listas difíceis.
4. Focar naquilo que mais cai em provas.
${focusText}

Formatação: Responda em HTML limpo, usando <h3>, <ul>, <li>, <strong>, e <p>. Não use blocos de código markdown (como \`\`\`html). Não coloque <style>.`;

    let resultHtml = null;
    let lastError = null;

    for (const model of MODELS) {
      if (resultHtml) break;
      const url = `${GEMINI_BASE}/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: "user", parts: [{ text }] }],
            generationConfig: { maxOutputTokens: 4096 }
          })
        });

        const data = await response.json();
        if (response.ok && data.candidates?.[0]?.content?.parts?.[0]?.text) {
          resultHtml = data.candidates[0].content.parts[0].text.replace(/^```html/m, '').replace(/```$/m, '').trim();
        } else {
          lastError = `[${model}] ${data.error?.message || "Erro API"}`;
        }
      } catch (e) { lastError = e.message; }
    }

    if (!resultHtml) return new Response(JSON.stringify({ error: lastError }), { status: 500 });
    
    return new Response(JSON.stringify({ html: resultHtml }), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Erro interno", details: err.message }), { status: 500 });
  }
}
