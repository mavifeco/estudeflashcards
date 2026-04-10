// stage-policy-runner.js - Executor de política por etapa que recebe configuração declarativa (pool/backups/regras), aplica filtros de seleção, controla blacklist por falha, registra telemetria detalhada de tentativas e retorna o primeiro resultado válido preservando a ordem de fallback.
// functions/_lib/stage-policy-runner.js

function classifyFailureType(errStr = "") {
    const normalizedFailure = String(errStr).toLowerCase();
    if (normalizedFailure.includes("http_413") || normalizedFailure.includes("413")) return "http_413";
    if (normalizedFailure.includes("http_429") || normalizedFailure.includes("429")) return "http_429";
    if (normalizedFailure.includes("json_invalid")) return "json_invalid";
    if (normalizedFailure.includes("failed_to_generate_json")) return "failed_to_generate_json";
    if (normalizedFailure.includes("timeout")) return "timeout";
    if (normalizedFailure.includes("provider_internal_error")) return "provider_internal_error";
    return "unknown_error";
}

export async function runStageWithPolicy({
    stageName,
    stageConf,
    messages,
    env,
    logs,
    requestState,
    options = {},
    modelRegistry,
    groqMaxChars,
    groqExamplesMaxChars,
    triggerApiCall,
}) {
    const inputChars = messages.reduce((acc, m) => acc + (m.content ? m.content.length : 0), 0);
    const requiresJson = options.requiresJson || false;

    let pool = [...stageConf.pool];

    if (stageConf.shortInputPool && stageConf.longInputPool) {
        if (inputChars > groqMaxChars) {
            pool.push(...stageConf.longInputPool);
        } else {
            pool.push(...stageConf.shortInputPool);
        }
    }

    const disallowedProviders = new Set(options.disallowedProviders || []);
    const preferredProviders = Array.isArray(options.preferredProviders) ? options.preferredProviders : null;
    let order = [...pool, ...stageConf.backups];
    if (preferredProviders && preferredProviders.length > 0) {
        order = order.sort((a, b) => {
            const aRank = preferredProviders.indexOf(a.provider);
            const bRank = preferredProviders.indexOf(b.provider);
            const normA = aRank === -1 ? Number.MAX_SAFE_INTEGER : aRank;
            const normB = bRank === -1 ? Number.MAX_SAFE_INTEGER : bRank;
            return normA - normB;
        });
    }
    let attempt = 0;

    for (let c of order) {
        attempt += 1;
        const { provider, model } = c;
        const modelInfo = modelRegistry[provider]?.[model];
        if (!modelInfo) continue;

        if (provider === "groq") {
            const maxCharsAllowed = stageName === "examples" ? groqExamplesMaxChars : groqMaxChars;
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

        if (disallowedProviders.has(provider)) {
            if (logs) logs.push({ stage: stageName, provider, model, ok: false, skip: "provider_disallowed_for_stage", ts: Date.now(), attempt });
            continue;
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

            if (logs) logs.push({ stage: stageName, provider, model, ok: true, duration: Date.now() - startTs, attempt, ts: Date.now() });
            if (logs) logs.push({ stage: stageName, provider: "stage-summary", model: "summary", ok: true, stageAttempts: attempt, failures: attempt - 1, successAttempt: attempt, ts: Date.now() });
            return result;
        } catch (e) {
            const errStr = e.message;
            const failureType = classifyFailureType(errStr);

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
