// model-orchestrator.js - Orquestrador detalhado do pipeline multi-modelo: aplica política de seleção por stage, failover ordenado, filtros por tamanho/erro, parsing robusto de JSON e telemetria de tentativas para manter resiliência nas chamadas de explicação.
// functions/_lib/model-orchestrator.js

import { GROQ_EXAMPLES_MAX_CHARS, GROQ_MAX_CHARS, MODEL_REGISTRY, STAGE_PIPELINE } from "./explain-pipeline-config.js";

/**
 * Função utilitária hiper-robusta para extrair JSON
 */
function extractJson(str) {
    let s = str.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    try { return JSON.parse(s); } catch { /* continua */ }
    s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/m, "").trim();
    try { return JSON.parse(s); } catch { /* continua */ }
    const arrMatch = s.match(/(\[[\s\S]*\])/);
    if (arrMatch) { try { return JSON.parse(arrMatch[1]); } catch { /* continua */ } }
    const objMatch = s.match(/(\{[\s\S]*\})/);
    if (objMatch) { try { return JSON.parse(objMatch[1]); } catch { /* continua */ } }
    const sanitize = (t) => {
        let r = ""; let inStr = false; let esc = false;
        for (const ch of t) {
            if (esc) { r += ch; esc = false; continue; }
            if (ch === "\\\\" && inStr) { r += ch; esc = true; continue; }
            if (ch === '"') { r += ch; inStr = !inStr; continue; }
            if (inStr && ch === "\\n") { r += "\\\\n"; continue; }
            if (inStr && ch === "\\r") { r += "\\\\r"; continue; }
            if (inStr && ch === "\\t") { r += "\\\\t"; continue; }
            r += ch;
        }
        return r;
    };
    const san = sanitize(s);
    try { return JSON.parse(san); } catch { /* continua */ }
    const sanArr = san.match(/(\[[\s\S]*\])/);
    if (sanArr) { try { return JSON.parse(sanArr[1]); } catch { /* continua */ } }
    const suffixes = ['"}]', '"}', '"]}', '"]', ']'];
    for (const suf of suffixes) { try { return JSON.parse(san + suf); } catch { /* continua */ } }
    for (const suf of suffixes) { try { return JSON.parse(s + suf); } catch { /* continua */ } }
    throw new Error("No JSON found");
}

/**
 * Chamada à API
 */
async function triggerApiCall(modelInfo, modelId, apiKey, messages, temp, maxTokens, requiresJson) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), requiresJson ? 40000 : 30000);
    
    try {
        let url = modelInfo.url;
        let bodyPayload = {};
        let headers = { "Content-Type": "application/json" };
        
        if (modelInfo.apiType === "openai") {
            headers["Authorization"] = "Bearer " + apiKey;
            let isStructured = requiresJson && !['qwen/qwen3-32b'].includes(modelId);
            bodyPayload = { 
                model: modelId, 
                messages, 
                temperature: temp, 
                max_tokens: maxTokens 
            };
            if (isStructured && !url.includes("openrouter.ai")) {
                bodyPayload.response_format = { type: "json_object" };
            }
        } else if (modelInfo.apiType === "gemini") {
            url = url.replace("{model}", modelId) + "?key=" + apiKey;
            const geminiContents = messages.map(m => {
                if (m.role === 'system') return null;
                return { role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] };
            }).filter(Boolean);
            
            const sys = messages.find(m => m.role === 'system');
            bodyPayload = { 
                contents: geminiContents,
                generationConfig: { temperature: temp, maxOutputTokens: maxTokens }
            };
            if (sys) bodyPayload.systemInstruction = { parts: [{ text: sys.content }] };
            if (requiresJson) bodyPayload.generationConfig.responseMimeType = "application/json";
        }

        const fetchInit = { method: "POST", signal: ctrl.signal, headers, body: JSON.stringify(bodyPayload) };
        if (modelInfo.apiType === "openai" && url.includes("openrouter.ai")) {
             headers["HTTP-Referer"] = "https://estudeflashcards.com";
             headers["X-Title"] = "estudeflashcards";
        }

        const res = await fetch(url, fetchInit);
        clearTimeout(timer);
        
        if (res.status === 413) throw new Error("http_413");
        if (res.status === 429) throw new Error("http_429");
        if (res.status === 400 && String(url).includes("groq.com")) throw new Error("failed_to_generate_json");
        if (!res.ok) {
            let desc = "";
            try { const errText = await res.text(); desc = errText.substring(0,100); } catch { desc = ""; }
            if (res.status >= 500) throw new Error("provider_internal_error");
            throw new Error("HTTP_" + res.status + " " + desc.replace(/\n/g, ' '));
        }
        
        const json = await res.json();
        
        let contentRaw = "";
        if (modelInfo.apiType === "openai") {
            if (json.error) throw new Error(json.error.message || "Erro openAI");
            contentRaw = json.choices?.[0]?.message?.content || "";
        } else if (modelInfo.apiType === "gemini") {
            if (json.error) throw new Error(json.error.message);
            contentRaw = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
        }

        if (requiresJson) {
            try {
                let parsed = extractJson(contentRaw);
                return Array.isArray(parsed) ? parsed : [parsed];
            } catch {
                throw new Error("json_invalid");
            }
        }
        return contentRaw;

    } catch (e) {
        clearTimeout(timer);
        if (e.name === "AbortError") throw new Error("timeout");
        throw e;
    }
}

/**
 * Runner dinâmico de stage
 */
export async function runStage(stageName, messages, env, logs, requestState, options = {}) {
    const stageConf = STAGE_PIPELINE[stageName];
    if (!stageConf) throw new Error("Unknown stage: " + stageName);

    const inputChars = messages.reduce((acc, m) => acc + (m.content ? m.content.length : 0), 0);
    const requiresJson = options.requiresJson || false;

    let pool = [...stageConf.pool];

    if (stageConf.shortInputPool && stageConf.longInputPool) {
        if (inputChars > GROQ_MAX_CHARS) {
            pool.push(...stageConf.longInputPool);
        } else {
            pool.push(...stageConf.shortInputPool);
        }
    }

    const order = [...pool, ...stageConf.backups];
    let attempt = 0;

    for (let c of order) {
        attempt += 1;
        const { provider, model } = c;
        const modelInfo = MODEL_REGISTRY[provider]?.[model];
        if (!modelInfo) continue;

        if (provider === "groq") {
            const maxCharsAllowed = stageName === "examples" ? GROQ_EXAMPLES_MAX_CHARS : GROQ_MAX_CHARS;
            if (inputChars > maxCharsAllowed) {
                if (logs) logs.push({ stage: stageName, provider, model, ok: false, skip: "input_too_large_for_provider", chars: inputChars, maxAllowed: maxCharsAllowed, attempt, ts: Date.now() });
                continue;
            }
        }

        const blacklistKey = provider + ":" + model;
        if (!requestState.stageBlacklist) requestState.stageBlacklist = {};
        if (!requestState.stageBlacklist[stageName]) requestState.stageBlacklist[stageName] = new Set();
        if (requestState.stageBlacklist[stageName].has(blacklistKey)) {
            if (logs) logs.push({ stage: stageName, provider, model, ok: false, skip: "blacklisted_for_stage", attempt, ts: Date.now() });
            continue;
        }
        
        const isParallelExplanationStage = stageName === "explanationA" || stageName === "explanationB" || stageName === "explanationC";
        if (isParallelExplanationStage) {
            if (!requestState.explanationFamiliesUsed) requestState.explanationFamiliesUsed = new Set();
            if (requestState.explanationFamiliesUsed.has(provider)) {
                // Evita usar o mesmo provider em explicações paralelas quando há alternativas viáveis
                const alternatives = order.filter(opt => opt.provider !== provider);
                if (alternatives.length > 0) {
                    if (logs) logs.push({ stage: stageName, provider, model, ok: false, skip: "same_family_already_used_in_parallel_stage", ts: Date.now(), attempt });
                    continue;
                }
            }
        }

        let apiKey = null;
        if (Array.isArray(modelInfo.requiresKey)) {
            for (const keyName of modelInfo.requiresKey) {
                if (env[keyName]) {
                    apiKey = env[keyName];
                    break;
                }
            }
        } else {
            apiKey = env[modelInfo.requiresKey];
        }
        if (!apiKey) continue;

        const startTs = Date.now();
        try {
            const temp = options.temperature || 0.4;
            const maxTokens = options.maxTokens || 5000;
            let result = await triggerApiCall(modelInfo, model, apiKey, messages, temp, maxTokens, requiresJson);
            
            if (isParallelExplanationStage) {
                requestState.explanationAFamily = requestState.explanationAFamily || provider;
                requestState.explanationFamiliesUsed.add(provider);
            }
            
            if (logs) logs.push({ stage: stageName, provider, model, ok: true, duration: Date.now() - startTs, attempt, ts: Date.now() });
            if (logs) logs.push({ stage: stageName, provider: "stage-summary", model: "summary", ok: true, stageAttempts: attempt, failures: attempt - 1, successAttempt: attempt, ts: Date.now() });
            return result;
        } catch (e) {
            const errStr = e.message;
            const normalizedFailure = errStr.toLowerCase();
            let failureType = null;
            if (normalizedFailure.includes("http_413") || normalizedFailure.includes("413") ) failureType = "http_413";
            else if (normalizedFailure.includes("http_429") || normalizedFailure.includes("429")) failureType = "http_429";
            else if (normalizedFailure.includes("json_invalid")) failureType = "json_invalid";
            else if (normalizedFailure.includes("failed_to_generate_json")) failureType = "failed_to_generate_json";
            else if (normalizedFailure.includes("timeout")) failureType = "timeout";
            else if (normalizedFailure.includes("provider_internal_error")) failureType = "provider_internal_error";
            else failureType = "unknown_error";

            if (logs) logs.push({
                stage: stageName,
                provider,
                model,
                ok: false,
                error: errStr,
                failureType,
                duration: Date.now() - startTs,
                attempt,
                ts: Date.now(),
            });
            
            if (["http_413", "http_429", "json_invalid", "failed_to_generate_json", "timeout"].includes(failureType)) {
                requestState.stageBlacklist[stageName].add(blacklistKey);
            }
        }
    }

    if (logs) logs.push({ stage: stageName, provider: "stage-summary", model: "summary", ok: false, stageAttempts: attempt, failures: attempt, ts: Date.now() });
    throw new Error("[" + stageName + "] Todos os modelos falharam.");
}
