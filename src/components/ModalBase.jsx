// src/components/ModalBase.jsx
// Reusable modal component with focus trap and accessibility

import { memo, useRef, useEffect } from "react";

export const ModalBase = memo(({ title, labelId, onClose, C, maxWidth = "560px", children, footer }) => {
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const prevFocus = document.activeElement;
    const focusable = () => Array.from(el.querySelectorAll('button, input, textarea, select, [tabindex]:not([tabindex="-1"])'));

    setTimeout(() => {
      const first = focusable()[0];
      if (first) first.focus();
    }, 50);

    const trap = (e) => {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;

      const els = focusable();
      if (!els.length) return;

      const first = els[0];
      const last = els[els.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    el.addEventListener("keydown", trap);
    return () => {
      el.removeEventListener("keydown", trap);
      prevFocus?.focus?.();
    };
  }, []);

  return (
    <div style={{
      position: "fixed",
      inset: 0,
      background: "rgba(0,0,0,0.5)",
      backdropFilter: "blur(8px)",
      WebkitBackdropFilter: "blur(8px)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1100,
      padding: "1rem",
      animation: "backdropIn 0.2s ease"
    }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={labelId}
        style={{
          background: C.bg,
          border: `1px solid ${C.border}`,
          borderRadius: "20px",
          boxShadow: "0 28px 56px rgba(0,0,0,0.20)",
          width: "100%",
          maxWidth,
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          animation: "modalIn 0.25s ease"
        }}>
        <div style={{
          padding: "1.1rem 1.5rem",
          borderBottom: `1px solid ${C.divider}`,
          background: C.surface,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexShrink: 0,
          borderRadius: "20px 20px 0 0"
        }}>
          <div id={labelId} style={{
            fontSize: "0.95rem",
            color: C.text,
            fontFamily: "'Inter', sans-serif",
            fontWeight: 600
          }}>{title}</div>
          <button onClick={onClose} aria-label="Fechar" style={{
            background: C.surface,
            border: `1px solid ${C.border}`,
            color: C.textFaint,
            padding: "0.35rem 0.6rem",
            fontSize: "0.85rem",
            cursor: "pointer",
            borderRadius: "10px",
            transition: "all 0.15s"
          }}>✕</button>
        </div>
        <div style={{
          overflowY: "auto",
          flex: 1,
          padding: "1.4rem 1.5rem",
          display: "flex",
          flexDirection: "column",
          gap: "1.1rem"
        }}>{children}</div>
        {footer && (
          <div style={{
            padding: "1rem 1.5rem",
            borderTop: `1px solid ${C.divider}`,
            background: C.surface,
            display: "flex",
            justifyContent: "flex-end",
            gap: "0.6rem",
            flexShrink: 0,
            borderRadius: "0 0 20px 20px"
          }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
});

export default ModalBase;