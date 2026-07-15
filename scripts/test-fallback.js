// Teste do fallback DeepSeek API
(async () => {
  try {
    const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
    const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;

    if (!DEEPSEEK_API_KEY) {
      console.log("⚠️ DEEPSEEK_API_KEY não configurada - pulando teste de fallback");
      process.exit(0);
    }

    console.log("🧪 Testando fallback 1: deepseek-chat via DeepSeek API direta");

    // Teste 1: DeepSeek API direta
    const body1 = JSON.stringify({
      model: "deepseek-chat",
      messages: [
        { role: "system", content: "Você é um assistente jurídico. Retorne APENAS JSON válido." },
        { role: "user", content: "Identifique o instituto jurídico: Art. 121, CP" }
      ],
      max_tokens: 500,
      temperature: 0.3,
    });

    const res1 = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      },
      body: body1,
    });

    console.log("DeepSeek API Status:", res1.status);
    const json1 = await res1.json();

    if (json1.error) {
      console.log("❌ DeepSeek API erro:", json1.error.message);
    } else {
      console.log("✅ DeepSeek API funcionando");
      console.log("Resposta:", json1.choices?.[0]?.message?.content?.slice(0, 200));
    }

    // Teste 2: OpenRouter com deepseek-v4-flash
    if (OPENROUTER_API_KEY) {
      console.log("\n🧪 Testando primário: deepseek/deepseek-v4-flash via OpenRouter");

      const body2 = JSON.stringify({
        model: "deepseek/deepseek-v4-flash",
        messages: [
          { role: "system", content: "Você é um assistente jurídico. Retorne APENAS JSON válido." },
          { role: "user", content: "Identifique o instituto jurídico: Art. 121, CP" }
        ],
        max_tokens: 500,
        temperature: 0.3,
      });

      const res2 = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        },
        body: body2,
      });

      console.log("OpenRouter Status:", res2.status);
      const json2 = await res2.json();

      if (json2.error) {
        console.log("❌ OpenRouter erro:", json2.error.message);
      } else {
        console.log("✅ OpenRouter funcionando");
        console.log("Resposta:", json2.choices?.[0]?.message?.content?.slice(0, 200));
      }
    }

    console.log("\n✅ Teste concluído");
  } catch (e) {
    console.error("ERR:", e.message || e);
    process.exit(1);
  }
})();