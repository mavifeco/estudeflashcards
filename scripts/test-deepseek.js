(async () => {
  try {
    const API_KEY = process.env.DEEPSEEK_API_KEY || "test";
    const body = JSON.stringify({ model: "deepseek-chat", messages: [{ role: "system", content: "teste de conectividade" }] });
    const res = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${API_KEY}` },
      body,
    });
    console.log("STATUS", res.status);
    const text = await res.text();
    console.log(text.slice(0, 2000));
  } catch (e) {
    console.error("ERR", e && e.message ? e.message : e);
    process.exit(1);
  }
})();
