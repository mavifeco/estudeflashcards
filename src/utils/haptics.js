// src/utils/haptics.js
// Utilitário para feedback tátil (vibração) em dispositivos móveis compatíveis

export const triggerHaptic = (type = "light") => {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return false;
  }

  try {
    switch (type) {
      case "light":
      case "tap":
        return navigator.vibrate(15);
      case "flip":
        return navigator.vibrate(25);
      case "success":
        // Padrão curto duplo para acerto / bom / fácil
        return navigator.vibrate([20, 30, 20]);
      case "warning":
      case "hard":
        return navigator.vibrate(35);
      case "error":
      case "fail":
        // Padrão perceptível para erro
        return navigator.vibrate([40, 50, 40]);
      case "celebrate":
        return navigator.vibrate([30, 40, 30, 40, 60]);
      default:
        return navigator.vibrate(15);
    }
  } catch {
    return false;
  }
};
