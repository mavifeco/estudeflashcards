// src/components/CardFormModal.jsx
// Modal for creating/editing flashcards

import { memo, useState, useCallback, useMemo } from "react";
import { mkId } from "../utils/appCore";
import ModalBase from "./ModalBase.jsx";

export const CardFormModal = memo(({ card, onSave, onClose, C, allMaterias = [], allSubcatMap = {} }) => {
  const isEdit = !!card;
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [materia, setMateria] = useState(card?.materia ?? "");
  const [submateria, setSubmateria] = useState(card?.submateria ?? "");
  const canSave = front.trim() && back.trim() && materia.trim();

  // Theme-dependent styles - memoized by C
  const inputSt = useMemo(() => ({
    width: "100%",
    background: C.inputBg,
    border: `1px solid ${C.border}`,
    color: C.text,
    padding: "0.85rem",
    fontSize: "0.9rem",
    fontFamily: "'Lora', Georgia, serif",
    lineHeight: 1.75,
    resize: "none",
    outline: "none",
    boxSizing: "border-box",
    borderRadius: "12px",
    transition: "border-color 0.15s, box-shadow 0.15s",
  }), [C]);

  const textSt = useMemo(() => ({
    width: "100%",
    background: C.inputBg,
    border: `1px solid ${C.border}`,
    color: C.text,
    padding: "0.6rem 0.85rem",
    fontSize: "0.82rem",
    fontFamily: "'Inter', sans-serif",
    outline: "none",
    borderRadius: "12px",
    boxSizing: "border-box",
    transition: "border-color 0.15s, box-shadow 0.15s",
  }), [C]);

  const secLbl = useMemo(() => ({
    fontSize: "0.62rem",
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    fontFamily: "var(--font-ui)",
    fontWeight: 600,
    display: "block",
    marginBottom: "0.5rem",
    color: C.textFaint,
  }), [C]);

  const handleSave = useCallback(() => {
    if (!canSave) return;
    onSave(isEdit
      ? { ...card, front: front.trim(), back: back.trim(), materia: materia.trim(), submateria: submateria.trim() }
      : { front: front.trim(), back: back.trim(), materia: materia.trim(), submateria: submateria.trim(), id: mkId(), createdAt: new Date().toISOString() }
    );
  }, [canSave, isEdit, card, front, back, materia, submateria, onSave]);

  const subcatSuggestions = allSubcatMap[materia] || [];

  const handleFocusBorder = useCallback((e) => { e.target.style.borderColor = C.borderStrong; }, [C]);
  const handleBlurBorder = useCallback((e) => { e.target.style.borderColor = C.border; }, [C]);

  return (
    <ModalBase title={isEdit ? "Editar Flashcard" : "Criar Flashcard"} labelId="cf-title" onClose={onClose} C={C}
      footer={<>
        <button
          onClick={onClose}
          style={{
            background: "none",
            border: `1px solid ${C.border}`,
            color: C.textDim,
            padding: "0.6rem 1.2rem",
            fontSize: "0.78rem",
            fontFamily: "'Inter', sans-serif",
            fontWeight: 500,
            cursor: "pointer",
            borderRadius: "999px",
            transition: "all 0.15s"
          }}
        >
          Cancelar
        </button>
        <button
          onClick={handleSave}
          disabled={!canSave}
          style={{
            background: canSave ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.divider,
            color: canSave ? "#fff" : C.textFaint,
            border: "none",
            padding: "0.6rem 1.5rem",
            fontSize: "0.78rem",
            fontFamily: "'Inter', sans-serif",
            cursor: canSave ? "pointer" : "not-allowed",
            fontWeight: 600,
            borderRadius: "999px",
            transition: "all 0.15s"
          }}
        >
          {isEdit ? "Salvar" : "Criar"}
        </button>
      </>}
    >
      <div>
        <label style={secLbl}>Disciplina</label>
        <input
          value={materia}
          onChange={(e) => setMateria(e.target.value)}
          placeholder="Ex: Direito Civil"
          list="cf-mat-list"
          style={textSt}
          onFocus={handleFocusBorder}
          onBlur={handleBlurBorder}
        />
        <datalist id="cf-mat-list">
          {allMaterias.map(m => <option key={m} value={m} />)}
        </datalist>
      </div>
      <div>
        <label style={secLbl}>Categoria</label>
        <input
          value={submateria}
          onChange={(e) => setSubmateria(e.target.value)}
          placeholder="Ex: Contratos, Responsabilidade Civil..."
          list="cf-sub-list"
          style={textSt}
          onFocus={handleFocusBorder}
          onBlur={handleBlurBorder}
        />
        <datalist id="cf-sub-list">
          {subcatSuggestions.map(s => <option key={s} value={s} />)}
        </datalist>
      </div>
      <div>
        <label htmlFor="cf-front" style={secLbl}>Frente</label>
        <textarea
          id="cf-front"
          value={front}
          onChange={(e) => setFront(e.target.value)}
          style={{ ...inputSt, minHeight: "90px" }}
          onFocus={handleFocusBorder}
          onBlur={handleBlurBorder}
        />
      </div>
      <div>
        <label htmlFor="cf-back" style={secLbl}>Verso</label>
        <textarea
          id="cf-back"
          value={back}
          onChange={(e) => setBack(e.target.value)}
          style={{ ...inputSt, minHeight: "90px" }}
          onFocus={handleFocusBorder}
          onBlur={handleBlurBorder}
        />
      </div>
    </ModalBase>
  );
});

export default CardFormModal;