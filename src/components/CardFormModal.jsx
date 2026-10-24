// src/components/CardFormModal.jsx
// Modal for creating/editing flashcards with formatting toolbar and tags support

import { memo, useState, useCallback, useMemo, useRef } from "react";
import { mkId } from "../utils/appCore";
import ModalBase from "./ModalBase.jsx";

export const CardFormModal = memo(({ card, onSave, onClose, C, allMaterias = [], allSubcatMap = {} }) => {
  const isEdit = !!card;
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [materia, setMateria] = useState(card?.materia ?? "");
  const [submateria, setSubmateria] = useState(card?.submateria ?? "");
  const [tagsInput, setTagsInput] = useState((card?.tags || []).join(", "));
  const canSave = front.trim() && back.trim() && materia.trim();

  const frontRef = useRef(null);
  const backRef = useRef(null);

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

  const toolbarBtnSt = useMemo(() => ({
    background: C.surface,
    border: `1px solid ${C.border}`,
    color: C.textDim,
    padding: "0.2rem 0.5rem",
    borderRadius: "6px",
    fontSize: "0.72rem",
    cursor: "pointer",
    fontFamily: "'Inter', sans-serif",
    fontWeight: 600,
    transition: "all 0.12s ease",
  }), [C]);

  const insertFormat = useCallback((targetField, tagOpen, tagClose, placeholder = "texto") => {
    const isFrontField = targetField === "front";
    const textarea = isFrontField ? frontRef.current : backRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart || 0;
    const end = textarea.selectionEnd || 0;
    const text = isFrontField ? front : back;
    const selected = text.substring(start, end) || placeholder;
    const replacement = `${tagOpen}${selected}${tagClose}`;
    const nextVal = text.substring(0, start) + replacement + text.substring(end);

    if (isFrontField) {
      setFront(nextVal);
    } else {
      setBack(nextVal);
    }

    // Reposiciona o cursor após o React re-renderizar
    setTimeout(() => {
      textarea.focus();
      const newCursorPos = start + tagOpen.length + selected.length;
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 10);
  }, [front, back]);

  const handleSave = useCallback(() => {
    if (!canSave) return;
    const parsedTags = tagsInput
      .split(",")
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean);

    onSave(isEdit
      ? { ...card, front: front.trim(), back: back.trim(), materia: materia.trim(), submateria: submateria.trim(), tags: parsedTags }
      : { front: front.trim(), back: back.trim(), materia: materia.trim(), submateria: submateria.trim(), tags: parsedTags, id: mkId(), createdAt: new Date().toISOString() }
    );
  }, [canSave, isEdit, card, front, back, materia, submateria, tagsInput, onSave]);

  const subcatSuggestions = allSubcatMap[materia] || [];

  const handleFocusBorder = useCallback((e) => { e.target.style.borderColor = C.borderStrong; }, [C]);
  const handleBlurBorder = useCallback((e) => { e.target.style.borderColor = C.border; }, [C]);

  const renderToolbar = (field) => (
    <div style={{ display: "flex", gap: "0.3rem", alignItems: "center", marginBottom: "0.35rem", flexWrap: "wrap" }}>
      <button
        type="button"
        onClick={() => insertFormat(field, "**", "**", "destaque")}
        style={toolbarBtnSt}
        title="Negrito (**texto**)"
      >
        <b>B</b>
      </button>
      <button
        type="button"
        onClick={() => insertFormat(field, "*", "*", "itálico")}
        style={toolbarBtnSt}
        title="Itálico (*texto*)"
      >
        <i>I</i>
      </button>
      <button
        type="button"
        onClick={() => insertFormat(field, "$", "$", "fórmula")}
        style={{ ...toolbarBtnSt, color: C.goldMid }}
        title="Fórmula KaTeX ($fórmula$)"
      >
        $fx$
      </button>
      <button
        type="button"
        onClick={() => insertFormat(field, "<mark>", "</mark>", "marca-texto")}
        style={toolbarBtnSt}
        title="Marca-texto (<mark>texto</mark>)"
      >
        Destaque
      </button>
      <button
        type="button"
        onClick={() => insertFormat(field, "\n• ", "", "item")}
        style={toolbarBtnSt}
        title="Item de Lista"
      >
        • Lista
      </button>
    </div>
  );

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
        <label style={secLbl}>Tags Livres (Opcional, separadas por vírgula)</label>
        <input
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder="Ex: jurisprudencia, sumula, artigo5, revisão"
          style={textSt}
          onFocus={handleFocusBorder}
          onBlur={handleBlurBorder}
        />
      </div>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <label htmlFor="cf-front" style={secLbl}>Frente</label>
          {renderToolbar("front")}
        </div>
        <textarea
          id="cf-front"
          ref={frontRef}
          value={front}
          onChange={(e) => setFront(e.target.value)}
          style={{ ...inputSt, minHeight: "90px" }}
          onFocus={handleFocusBorder}
          onBlur={handleBlurBorder}
        />
      </div>
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <label htmlFor="cf-back" style={secLbl}>Verso</label>
          {renderToolbar("back")}
        </div>
        <textarea
          id="cf-back"
          ref={backRef}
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
