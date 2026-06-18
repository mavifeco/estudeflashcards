// src/mockAuth.js
// Mock de autenticação usado em desenvolvimento (DEV only).
// Intercepta chamadas `fetch` para rotas de API (ex: /api/auth/login, /api/generate, /api/explain)
// e fornece respostas fake para facilitar testes locais sem backend.
export function setupMockAuth() {
  const originalFetch = window.fetch

  window.fetch = function(...args) {
    const [url, options = {}] = args
    const urlStr = typeof url === 'string' ? url : url.toString()

    // Mock: /api/auth/login
    if (urlStr === '/api/auth/login' && options.method === 'POST') {
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(
            new Response(
              JSON.stringify({
                token: `mock-jwt-${Date.now()}`,
                user: {
                  id: `user-${Date.now()}`,
                  email: 'test@example.com',
                  name: 'Usuário Teste',
                  google_id: 'mock-google-id',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          )
        }, 500)
      })
    }

    // Mock: /api/generate
    if (urlStr === '/api/generate' && options.method === 'POST') {
      return new Promise((resolve) => {
        setTimeout(() => {
          const mockCards = `
Qual é a Lei de Improbidade Administrativa?

É a Lei nº 8.429/1992, que define e pune atos de improbidade administrativa praticados por agentes públicos.

---

O que é erro grosseiro em licitação?

Aquele que viola regra clara e objetiva da Lei de Licitações, sem necessidade de interpretação complexa.

---

Qual o prazo de prescrição para ato de improbidade?

8 anos, contados da data do ato de improbidade ou de sua descoberta.
`
          resolve(
            new Response(mockCards, { 
              status: 200, 
              headers: { 'Content-Type': 'text/plain' } 
            })
          )
        }, 1000)
      })
    }

    // Mock: /api/explain
    if (urlStr === '/api/explain' && options.method === 'POST') {
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(
            new Response(
              JSON.stringify([
                {
                  dispositivo: "Art. 121 - Matar alguém: Pena - reclusão, de seis a vinte anos.",
                  traducao: "Quem **tira a vida** de outra pessoa comete homicídio simples e pode ser preso por 6 a 20 anos.",
                  razao: "O direito à vida é o bem jurídico mais fundamental. Sem essa proteção, a convivência social seria impossível.",
                  exemplo: "*Caio, durante uma discussão, desfere golpes fatais em Tício. Caio responde por homicídio simples (art. 121, caput).*",
                  armadilhas: "Erro comum: confundir homicídio simples com qualificado. O caput trata apenas do ato de matar sem circunstâncias especiais. Qualificadoras (motivo torpe, meio cruel, etc.) estão nos parágrafos seguintes.",
                  fundamentacao: "Art. 121, caput, do Código Penal (Decreto-Lei nº 2.848/1940)."
                }
              ]),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          )
        }, 1500)
      })
    }

    // Para outras requisições, usa fetch real
    return originalFetch.apply(this, args)
  }
}