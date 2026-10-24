// src/mockAuth.js
// Mock de autenticação usado em desenvolvimento (DEV only).
// Intercepta chamadas `fetch` para rotas de API (ex: /api/auth/login, /api/generate)
// e fornece respostas fake para facilitar testes locais sem backend.
const MOCK_DEV_KEY = import.meta.env.VITE_DEV_ACCESS_KEY || '';
const DEV_USER = {
  id: 'dev-user-id',
  email: 'dev@estudeflashcards.local',
  name: 'Usuário Dev',
  google_id: 'dev-access-key',
};

export function setupMockAuth() {
  const originalFetch = window.fetch;

  window.fetch = function(...args) {
    const [url, options = {}] = args;
    const urlStr = typeof url === 'string' ? url : url.toString();

    // Mock: /api/auth/login
    if (urlStr === '/api/auth/login' && options.method === 'POST') {
      return new Promise((resolve) => {
        const body = options.body ? JSON.parse(options.body) : {};
        const loginMethod = body.loginMethod || 'google';
        const credential = body.credential;
        setTimeout(() => {
          if (loginMethod === 'access_key') {
            if (MOCK_DEV_KEY && credential !== MOCK_DEV_KEY) {
              resolve(new Response(JSON.stringify({ error: 'Chave de acesso inválida.' }), { status: 401, headers: { 'Content-Type': 'application/json' } }));
              return;
            }

            resolve(
              new Response(
                JSON.stringify({
                  token: `mock-jwt-${Date.now()}`,
                  user: DEV_USER,
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              )
            );
            return;
          }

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
          );
        }, 500);
      });
    }

    // Mock: /api/generate
    if (urlStr === '/api/generate' && options.method === 'POST') {
      return new Promise((resolve) => {
        setTimeout(() => {
          const mockCards = [
            {
              frente: 'Qual é a Lei de Improbidade Administrativa?',
              verso_resposta: 'É a **Lei nº 8.429/1992**, que define e pune atos de improbidade administrativa praticados por agentes públicos.',
              verso_fundamentacao: 'Lei 8.429/1992',
            },
            {
              frente: 'O que é erro grosseiro em licitação?',
              verso_resposta: 'Aquele que viola **regra clara e objetiva** da Lei de Licitações, sem necessidade de interpretação complexa.',
              verso_fundamentacao: 'Art. 28, LINDB',
            },
            {
              frente: 'Qual o prazo de prescrição para ato de improbidade?',
              verso_resposta: '**8 anos**, contados da data do fato ou da cessação da infração.',
              verso_fundamentacao: 'Art. 23, Lei 8.429/1992',
            },
          ];
          resolve(
            new Response(JSON.stringify(mockCards), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          );
        }, 1000);
      });
    }

    // Para outras requisições, usa fetch real
    return originalFetch.apply(this, args);
  };
}
