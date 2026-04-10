// explain-pipeline-config.js - Define centralizada e detalhada da orquestração do pipeline de explicação (thresholds, catálogo de modelos/provedores com requisitos de chave e a ordem exata de tentativa/backup por etapa), para manter comportamento estável e facilitar manutenção sem alterar lógica de execução.
// functions/_lib/explain-pipeline-config.js

export const GROQ_MAX_CHARS = 10000; // Requisições acima disso pulam Groq para evitar 413
export const GROQ_EXAMPLES_MAX_CHARS = 8000; // Mais conservador para o stage examples

export const MODEL_REGISTRY = {
    groq: {
        "llama-3.3-70b-versatile": { requiresKey: "VITE_GROQ_KEY", apiType: "openai", url: "https://api.groq.com/openai/v1/chat/completions", costClass: "free", speedClass: "fast", jsonReliability: "high" },
        "llama-3.1-8b-instant": { requiresKey: "VITE_GROQ_KEY", apiType: "openai", url: "https://api.groq.com/openai/v1/chat/completions", costClass: "free", speedClass: "fastest", jsonReliability: "medium", goodForExamples: true },
        "qwen/qwen3-32b": { requiresKey: "VITE_GROQ_KEY", apiType: "openai", url: "https://api.groq.com/openai/v1/chat/completions", costClass: "free", speedClass: "fast", jsonReliability: "high" },
        "meta-llama/llama-4-scout-17b-16e-instruct": { requiresKey: "VITE_GROQ_KEY", apiType: "openai", url: "https://api.groq.com/openai/v1/chat/completions", costClass: "free", speedClass: "fast", jsonReliability: "medium" },
        "openai/gpt-oss-120b": { requiresKey: "VITE_GROQ_KEY", apiType: "openai", url: "https://api.groq.com/openai/v1/chat/completions", costClass: "free", speedClass: "fast", jsonReliability: "high", longContextClass: true }
    },
    openrouter: {
        "nvidia/nemotron-3-super-120b-a12b:free": { requiresKey: ["VITE_OPENROUTER_KEY", "VITE_NVIDIA_KEY"], apiType: "openai", url: "https://openrouter.ai/api/v1/chat/completions", costClass: "free", speedClass: "medium", jsonReliability: "high" },
        "google/gemma-4-31b-it:free": { requiresKey: "VITE_OPENROUTER_KEY", apiType: "openai", url: "https://openrouter.ai/api/v1/chat/completions", costClass: "free", speedClass: "medium", jsonReliability: "high" },
        "google/gemma-4-26b-a4b-it:free": { requiresKey: "VITE_OPENROUTER_KEY", apiType: "openai", url: "https://openrouter.ai/api/v1/chat/completions", costClass: "free", speedClass: "medium", jsonReliability: "high" },
        "x-ai/grok-4-fast": { requiresKey: "VITE_OPENROUTER_KEY", apiType: "openai", url: "https://openrouter.ai/api/v1/chat/completions", costClass: "paid", speedClass: "fast", jsonReliability: "high", goodForAudit: true }
    },
    gemini: {
        "gemini-2.5-flash": { requiresKey: "VITE_GEMINI_KEY", apiType: "gemini", url: "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", costClass: "free", speedClass: "medium", jsonReliability: "high" }
    },
    deepseek: {
        "deepseek-chat": { requiresKey: "VITE_DEEPSEEK_KEY", apiType: "openai", url: "https://api.deepseek.com/chat/completions", costClass: "paid", speedClass: "medium", jsonReliability: "extremely_high" },
        "deepseek-reasoner": { requiresKey: "VITE_DEEPSEEK_KEY", apiType: "openai", url: "https://api.deepseek.com/chat/completions", costClass: "paid", speedClass: "slow", jsonReliability: "extremely_high", goodForAudit: true }
    },
    mistral: {
        "mistral-small-latest": { requiresKey: "VITE_MISTRAL_KEY", apiType: "openai", url: "https://api.mistral.ai/v1/chat/completions", costClass: "paid", speedClass: "fast", jsonReliability: "high" },
        "open-mistral-nemo": { requiresKey: "VITE_MISTRAL_KEY", apiType: "openai", url: "https://api.mistral.ai/v1/chat/completions", costClass: "paid", speedClass: "fast", jsonReliability: "high" },
        "mistral-large-latest": { requiresKey: "VITE_MISTRAL_KEY", apiType: "openai", url: "https://api.mistral.ai/v1/chat/completions", costClass: "premium", speedClass: "medium", jsonReliability: "extremely_high", disabledByDefault: true }
    }
};

export const STAGE_PIPELINE = {
    structure: {
        pool: [
            { provider: "openrouter", model: "nvidia/nemotron-3-super-120b-a12b:free" },
            { provider: "groq", model: "openai/gpt-oss-120b" },
            { provider: "openrouter", model: "google/gemma-4-31b-it:free" },
            { provider: "groq", model: "llama-3.3-70b-versatile" },
            { provider: "openrouter", model: "google/gemma-4-26b-a4b-it:free" }
        ],
        backups: [
            { provider: "gemini", model: "gemini-2.5-flash" },
            { provider: "deepseek", model: "deepseek-chat" }
        ]
    },
    explanationA: {
        pool: [
            { provider: "gemini", model: "gemini-2.5-flash" }
        ],
        backups: [
            { provider: "openrouter", model: "nvidia/nemotron-3-super-120b-a12b:free" },
            { provider: "groq", model: "llama-3.3-70b-versatile" },
            { provider: "deepseek", model: "deepseek-chat" }
        ]
    },
    explanationB: {
        pool: [],
        shortInputPool: [{ provider: "groq", model: "openai/gpt-oss-120b" }],
        longInputPool: [{ provider: "openrouter", model: "google/gemma-4-31b-it:free" }],
        backups: [
            { provider: "groq", model: "qwen/qwen3-32b" },
            { provider: "mistral", model: "mistral-small-latest" },
            { provider: "deepseek", model: "deepseek-chat" }
        ]
    },
    explanationC: {
        pool: [
            { provider: "openrouter", model: "google/gemma-4-31b-it:free" }
        ],
        backups: [
            { provider: "groq", model: "llama-3.3-70b-versatile" },
            { provider: "mistral", model: "mistral-small-latest" },
            { provider: "deepseek", model: "deepseek-chat" }
        ]
    },
    audit: {
        pool: [
            { provider: "openrouter", model: "x-ai/grok-4-fast" }
        ],
        backups: [
            { provider: "deepseek", model: "deepseek-reasoner" },
            { provider: "deepseek", model: "deepseek-chat" },
            { provider: "gemini", model: "gemini-2.5-flash" },
            { provider: "mistral", model: "mistral-small-latest" },
            { provider: "openrouter", model: "nvidia/nemotron-3-super-120b-a12b:free" }
        ]
    },
    examples: {
        pool: [
            { provider: "gemini", model: "gemini-2.5-flash" },
            { provider: "openrouter", model: "google/gemma-4-31b-it:free" }
        ],
        backups: [
            { provider: "deepseek", model: "deepseek-chat" },
            { provider: "groq", model: "qwen/qwen3-32b" },
            { provider: "openrouter", model: "nvidia/nemotron-3-super-120b-a12b:free" }
        ]
    },
    fallbackTotal: {
        pool: [
            { provider: "deepseek", model: "deepseek-chat" }
        ],
        backups: [
            { provider: "gemini", model: "gemini-2.5-flash" }
        ]
    }
};
