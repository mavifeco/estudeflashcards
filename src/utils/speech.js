// src/utils/speech.js
// Utilitário de Text-to-Speech (leitura em voz alta) via Web Speech API nativa

/**
 * Converte HTML / marcações do card em texto limpo para o sintetizador de voz.
 * Remove tags HTML, ajusta quebras de linha e simplifica fórmulas KaTeX.
 */
export const cleanTextForSpeech = (rawText = "") => {
  if (!rawText) return "";

  let cleaned = String(rawText);

  // Substitui tags KaTeX inline ($...$) e display ($$...$$) deixando o conteúdo interno
  cleaned = cleaned.replace(/\$\$([^$]+?)\$\$/g, " $1 ");
  cleaned = cleaned.replace(/\$([^$\n]+?)\$/g, " $1 ");

  // Substitui <br> por quebra de linha/espaço
  cleaned = cleaned.replace(/<br\s*\/?>/gi, ". ");

  // Remove tags HTML
  cleaned = cleaned.replace(/<[^>]+>/g, " ");

  // Decodifica entidades HTML comuns
  cleaned = cleaned
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "e")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  // Remove espaços duplicados e linhas vazias excessivas
  return cleaned.replace(/\s+/g, " ").trim();
};

export const isTtsSupported = () => {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
};

let _currentUtterance = null;

export const getCurrentUtterance = () => _currentUtterance;

export const stopSpeech = () => {
  if (!isTtsSupported()) return;
  try {
    window.speechSynthesis.cancel();
    _currentUtterance = null;
  } catch {
    // Falha silenciosa
  }
};

export const isSpeaking = () => {
  if (!isTtsSupported()) return false;
  return window.speechSynthesis.speaking;
};

export const speakText = (text, { lang = "pt-BR", rate = 1.0, pitch = 1.0, onStart, onEnd, onError } = {}) => {
  if (!isTtsSupported()) {
    if (onError) onError(new Error("TTS_NOT_SUPPORTED"));
    return false;
  }

  stopSpeech();

  const plainText = cleanTextForSpeech(text);
  if (!plainText) {
    if (onEnd) onEnd();
    return false;
  }

  try {
    const utterance = new SpeechSynthesisUtterance(plainText);
    utterance.lang = lang;
    utterance.rate = rate;
    utterance.pitch = pitch;

    // Tenta encontrar uma voz pt-BR nativa instalada no dispositivo
    const voices = window.speechSynthesis.getVoices();
    const ptVoice = voices.find(
      (v) => (v.lang === "pt-BR" || v.lang.startsWith("pt")) && (v.localService || v.name.includes("Brazil") || v.name.includes("Português"))
    ) || voices.find((v) => v.lang.startsWith("pt"));

    if (ptVoice) {
      utterance.voice = ptVoice;
    }

    utterance.onstart = () => {
      if (onStart) onStart();
    };

    utterance.onend = () => {
      _currentUtterance = null;
      if (onEnd) onEnd();
    };

    utterance.onerror = (e) => {
      _currentUtterance = null;
      if (onError) onError(e);
    };

    _currentUtterance = utterance;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch (err) {
    _currentUtterance = null;
    if (onError) onError(err);
    return false;
  }
};
