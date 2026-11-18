// src/mockAuth.js
// Mock de autenticação e APIs usado em desenvolvimento (DEV only).
// Intercepta chamadas `fetch` para rotas `/api/*` e fornece respostas simuladas locais.
const MOCK_DEV_KEY = import.meta.env.VITE_DEV_ACCESS_KEY || '';
const DEV_USER = {
  id: 'dev-user-id',
  email: 'dev@estudeflashcards.local',
  name: 'Usuário Dev',
  google_id: 'dev-access-key',
};

const MOCK_PLAN_LIMITS = { dev: null, test: 50, paid: 30, free: 3 };
const MOCK_CLOUD_KEY = 'mock_cloud_state';
const MOCK_KEY_TYPE_KEY = 'mock_key_type';

function readMockCloudState() {
  try {
    const raw = localStorage.getItem(MOCK_CLOUD_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return {
    cards: [],
    archived: [],
    deletedCardIds: [],
    streak: { count: 0, lastDate: null },
    dark: 'light',
    dailyGoal: 20,
    lastFails: [],
    statsActivityByDay: {},
    statsLastGoalEdit: null,
    revisoes: [],
    caderno: [],
    statsResetAt: null,
    _updatedAt: new Date().toISOString(),
  };
}

function writeMockCloudState(state) {
  try {
    localStorage.setItem(MOCK_CLOUD_KEY, JSON.stringify(state));
  } catch { /* ignore */ }
}

function getMockKeyType() {
  try {
    return localStorage.getItem(MOCK_KEY_TYPE_KEY) || 'dev';
  } catch {
    return 'dev';
  }
}

function setMockKeyType(val) {
  try {
    localStorage.setItem(MOCK_KEY_TYPE_KEY, val);
  } catch { /* ignore */ }
}

const MOCK_ADMIN_USERS = [
  {
    id: 'dev-user-id',
    email: 'dev@estudeflashcards.local',
    name: 'Usuário Dev',
    key: 'DEV00-00000-00000-00000-00000-00001',
    keyType: 'dev',
    expiresAt: null,
    usedToday: 0,
    cardCount: 10,
  },
  {
    id: 'user-aluno-1',
    email: 'concurseiro@exemplo.com.br',
    name: 'Ana Concurseira',
    key: 'PAID1-ABCDE-12345-FGHIJ-67890-KLMNO',
    keyType: 'paid',
    expiresAt: new Date(Date.now() + 180 * 86400_000).toISOString(),
    usedToday: 6,
    cardCount: 142,
  },
];

function getMockCardsByMode(studyMode = 'padrao') {
  if (studyMode === 'cebraspe') {
    return [
      {
        frente: 'Julgue o item (Cebraspe): A administração pública pode anular seus próprios atos, quando eivados de vícios que os tornam ilegais, porque deles não se originam direitos.',
        verso_resposta: '**CERTO**. A autotutela administrativa obriga a anulação de atos ilegais, ressalvados os direitos adquiridos de terceiros de boa-fé.',
        verso_fundamentacao: 'Súmula 473, STF',
        tipo: 'certo_errado',
      },
      {
        frente: 'Julgue o item (Cebraspe): O prazo prescricional para a ação de improbidade administrativa é de 5 anos contados da posse do agente público.',
        verso_resposta: '**ERRADO**. O prazo prescricional é de **8 anos**, contados a partir da ocorrência do fato ou, no caso de infrações permanentes, do dia em que cessou a permanência.',
        verso_fundamentacao: 'Art. 23, Lei 8.429/1992',
        tipo: 'certo_errado',
      },
    ];
  }

  if (studyMode === 'lei_seca') {
    return [
      {
        frente: 'A Administração pode revogar seus atos por motivo de {{c1::conveniência ou oportunidade}}, respeitados os {{c2::direitos adquiridos}}.',
        verso_resposta: 'Revogação atinge atos legais discricionários por mérito administrativo, com efeitos ex nunc.',
        verso_fundamentacao: 'Súmula 473, STF',
      },
      {
        frente: 'O prazo geral para a Administração anular atos favoráveis ao destinatário de boa-fé decai em {{c1::5 anos}}.',
        verso_resposta: 'Decadência administrativa quinquenal, salvo comprovada má-fé.',
        verso_fundamentacao: 'Art. 54, Lei 9.784/1999',
      },
    ];
  }

  if (studyMode === 'jurisprudencia') {
    return [
      {
        frente: 'É lícita a acumulação remunerada de dois cargos privativos de profissionais de saúde com carga horária superior a 60 horas semanais?',
        verso_resposta: '**Sim**, desde que haja **compatibilidade de horários** comprovada no caso concreto, não podendo norma infraconstitucional limitar a jornada máxima.',
        verso_fundamentacao: 'STF, Tema 1081 (Repercussão Geral)',
      },
    ];
  }

  if (studyMode === 'caderno_erros') {
    return [
      {
        frente: 'Pegadinha recorrente: Qual a diferença entre prescrição e decadência no prazo de 5 anos para anulação de ato administrativo favorável?',
        verso_resposta: 'Trata-se de prazo **decadencial** (e não prescricional) de **5 anos**, contado da data em que foi praticado o ato, salvo comprovada má-fé.',
        verso_fundamentacao: 'Art. 54, Lei 9.784/1999',
      },
    ];
  }

  return [
    {
      frente: 'Qual é a Lei de Improbidade Administrativa?',
      verso_resposta: 'É a **Lei nº 8.429/1992**, que define e pune atos de improbidade administrativa praticados por agentes públicos.',
      verso_fundamentacao: 'Lei 8.429/1992',
    },
    {
      frente: 'O que é erro grosseiro em responsabilização de agente público?',
      verso_resposta: 'Aquele que viola **regra clara e objetiva** com culpa grave, sem necessidade de interpretação complexa.',
      verso_fundamentacao: 'Art. 28, LINDB',
    },
    {
      frente: 'Qual o prazo de prescrição para ato de improbidade administrativa?',
      verso_resposta: '**8 anos**, contados da data do fato ou da cessação da infração permanente.',
      verso_fundamentacao: 'Art. 23, Lei 8.429/1992',
    },
  ];
}

export function setupMockAuth() {
  const originalFetch = window.fetch;

  window.fetch = function(...args) {
    const [url, options = {}] = args;
    const urlStr = typeof url === 'string' ? url : url.toString();
    const method = (options.method || 'GET').toUpperCase();

    // Mock: /api/auth/login
    if (urlStr === '/api/auth/login' && method === 'POST') {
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
            setMockKeyType('dev');
            resolve(new Response(JSON.stringify({ user: DEV_USER }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
            return;
          }

          resolve(
            new Response(
              JSON.stringify({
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
        }, 350);
      });
    }

    // Mock: /api/auth/me
    if (urlStr === '/api/auth/me') {
      const stored = localStorage.getItem('user_profile');
      if (stored) {
        return Promise.resolve(new Response(JSON.stringify({ user: JSON.parse(stored) }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      return Promise.resolve(new Response(JSON.stringify({ user: DEV_USER }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }

    // Mock: /api/auth/logout
    if (urlStr === '/api/auth/logout' && method === 'POST') {
      return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }

    // Mock: /api/activate
    if (urlStr === '/api/activate') {
      if (method === 'GET') {
        const type = getMockKeyType();
        const limit = type === 'dev' ? null : (MOCK_PLAN_LIMITS[type] ?? 3);
        const expiresAt = (type === 'paid' || type === 'test')
          ? new Date(Date.now() + 365 * 86400_000).toISOString()
          : null;
        return Promise.resolve(new Response(JSON.stringify({
          hasKey: type !== 'free',
          type,
          limit,
          planLimits: MOCK_PLAN_LIMITS,
          usedToday: 0,
          expiresAt,
          expired: false,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      if (method === 'POST') {
        const body = options.body ? JSON.parse(options.body) : {};
        const key = String(body.key || '').trim().toUpperCase();
        const type = key.startsWith('DEV') ? 'dev' : key.startsWith('TEST') ? 'test' : 'paid';
        setMockKeyType(type);
        const limit = type === 'dev' ? null : (MOCK_PLAN_LIMITS[type] ?? 30);
        const expiresAt = type === 'dev' ? null : new Date(Date.now() + 365 * 86400_000).toISOString();
        return Promise.resolve(new Response(JSON.stringify({
          success: true,
          type,
          limit,
          expiresAt,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      if (method === 'DELETE') {
        setMockKeyType('free');
        return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
    }

    // Mock: /api/sync (v2 delta e full)
    if (urlStr.startsWith('/api/sync')) {
      if (method === 'GET') {
        const parsedUrl = new URL(urlStr, window.location.origin);
        const since = parsedUrl.searchParams.get('since');
        const state = readMockCloudState();
        if (since) {
          return Promise.resolve(new Response(JSON.stringify({
            version: 2,
            fullSync: false,
            upsertedCards: [],
            deletedCardIds: [],
            settings: null,
            updatedAt: state._updatedAt || new Date().toISOString(),
          }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        }
        return Promise.resolve(new Response(JSON.stringify({
          version: 2,
          fullSync: true,
          ...state,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }

      if (method === 'POST') {
        const body = options.body ? JSON.parse(options.body) : {};
        const nowIso = new Date().toISOString();
        const current = readMockCloudState();
        let nextState = current;
        if (body.mode === 'delta') {
          const map = new Map((current.cards || []).map((c) => [c.id, c]));
          const archMap = new Map((current.archived || []).map((c) => [c.id, c]));
          (body.upserts || []).forEach((c) => {
            if (c.status === 'archived' || c.archivedAt) {
              map.delete(c.id);
              archMap.set(c.id, c);
            } else {
              archMap.delete(c.id);
              map.set(c.id, c);
            }
          });
          const deletedSet = new Set([...(current.deletedCardIds || []), ...(body.deletedIds || [])]);
          (body.deletedIds || []).forEach((id) => {
            map.delete(id);
            archMap.delete(id);
          });
          nextState = {
            ...current,
            ...(body.settings || {}),
            cards: [...map.values()],
            archived: [...archMap.values()],
            deletedCardIds: [...deletedSet],
            _updatedAt: nowIso,
          };
        } else {
          nextState = { ...current, ...body, _updatedAt: nowIso };
        }
        writeMockCloudState(nextState);
        return Promise.resolve(new Response(JSON.stringify({ success: true, updatedAt: nowIso }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
    }

    // Mock: /api/account (LGPD)
    if (urlStr === '/api/account' && method === 'DELETE') {
      const body = options.body ? JSON.parse(options.body) : {};
      if (body.confirm !== 'EXCLUIR') {
        return Promise.resolve(new Response(JSON.stringify({ error: 'Confirmação inválida.' }), { status: 400, headers: { 'Content-Type': 'application/json' } }));
      }
      localStorage.removeItem(MOCK_CLOUD_KEY);
      localStorage.removeItem(MOCK_KEY_TYPE_KEY);
      return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }

    // Mock: /api/admin/users
    if (urlStr.startsWith('/api/admin/users')) {
      if (method === 'GET') {
        const parsedUrl = new URL(urlStr, window.location.origin);
        const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();
        const list = q
          ? MOCK_ADMIN_USERS.filter((u) => u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q))
          : MOCK_ADMIN_USERS;
        return Promise.resolve(new Response(JSON.stringify({ users: list }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      if (method === 'POST') {
        const body = options.body ? JSON.parse(options.body) : {};
        if (body.action === 'create_key') {
          const prefix = body.keyType === 'paid' ? 'PAIDM' : 'TESTM';
          const generatedKey = `${prefix}-MOCK1-MOCK2-MOCK3-MOCK4-MOCK5`;
          return Promise.resolve(new Response(JSON.stringify({
            success: true,
            key: generatedKey,
            type: body.keyType || 'test',
            expiresAt: body.expiresInDays ? new Date(Date.now() + Number(body.expiresInDays) * 86400_000).toISOString() : null,
          }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        }
        return Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
    }

    // Mock: /api/admin/housekeeping
    if (urlStr === '/api/admin/housekeeping' && method === 'POST') {
      return Promise.resolve(new Response(JSON.stringify({
        success: true,
        purged: { rateLimitCounters: 2, aiMetrics: 5, analyticsEvents: 3, revokedTokens: 1 },
        timestamp: new Date().toISOString(),
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }

    // Mock: /api/generate
    if (urlStr === '/api/generate' && method === 'POST') {
      const body = options.body ? JSON.parse(options.body) : {};
      const mockCards = getMockCardsByMode(body.studyMode || 'padrao');

      if (body.stream) {
        const stream = new ReadableStream({
          start(controller) {
            const encoder = new TextEncoder();
            mockCards.forEach((card, idx) => {
              setTimeout(() => {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "card", card })}\n\n`));
                if (idx === mockCards.length - 1) {
                  setTimeout(() => {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "done", total: mockCards.length, provider: "MockDEV" })}\n\n`));
                    controller.close();
                  }, 250);
                }
              }, (idx + 1) * 300);
            });
          }
        });
        return Promise.resolve(new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' }
        }));
      }

      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(
            new Response(JSON.stringify(mockCards), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          );
        }, 700);
      });
    }

    // Para outras requisições, usa fetch real
    return originalFetch.apply(this, args);
  };
}
