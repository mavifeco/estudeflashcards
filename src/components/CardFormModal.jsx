// src/components/CardFormModal.jsx
// Modal for creating/editing flashcards with formatting toolbar, Cloze, Certo/Errado, citation and tags

import { memo, useState, useCallback, useMemo, useRef } from "react";
import { mkId, hasCloze } from "../utils/appCore";
import ModalBase from "./ModalBase.jsx";

const CARD_TYPES = [
  { key: "basic", label: "Pergunta e Resposta" },
  { key: "cloze", label: "Lacuna (Cloze)" },
  { key: "certo_errado", label: "Certo ou Errado" },
];

export const CardFormModal = memo(({ card, onSave, onClose, C, allMaterias = [], allSubcatMap = {} }) => {
  const isEdit = !!card;
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [citation, setCitation] = useState(card?.citation ?? "");
  const [materia, setMateria] = useState(card?.materia ?? "");
  const [submateria, setSubmateria] = useState(card?.submateria ?? "");
  const [tagsInput, setTagsInput] = useState((card?.tags || []).join(", "));
  const [cardType, setCardType] = useState(
    card?.cardType || (hasCloze(card?.front) ? "cloze" : "basic")
  );
  const canSave = front.trim() && back.trim() && materia.trim();

  const frontRef = useRef(null);
  const backRef = useRef(null);

  const inputSt = useMemo(() => ({
    width: "100%",
    background: C.inputBg,
    border: `1px solid ${C.border}`,
    color: C.text,
    padding: "0.85rem",
    fontSize: "0.9rem",
    fontFamily: "'Lora', Georgia, serif",
    lineHeight: 1.7,
    resize: "vertical",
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
    fontSize: "0.84rem",
    fontFamily: "var(--font-ui, 'DM Sans', sans-serif)",
    outline: "none",
    borderRadius: "12px",
    boxSizing: "border-box",
    minHeight: "42px",
    transition: "border-color 0.15s, box-shadow 0.15s",
  }), [C]);

  const secLbl = useMemo(() => ({
    fontSize: "0.64rem",
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    fontFamily: "var(--font-ui)",
    fontWeight: 600,
    display: "block",
    marginBottom: "0.4rem",
    color: C.textFaint,
  }), [C]);

  const toolbarBtnSt = useMemo(() => ({
    background: C.surface,
    border: `1px solid ${C.border}`,
    color: C.textDim,
    padding: "0.3rem 0.6rem",
    minHeight: "32px",
    borderRadius: "8px",
    fontSize: "0.72rem",
    cursor: "pointer",
    fontFamily: "var(--font-ui, 'DM Sans', sans-serif)",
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
      if (tagOpen.includes("{{c1::") && cardType === "basic") {
        setCardType("cloze");
      }
    } else {
      setBack(nextVal);
    }

    setTimeout(() => {
      textarea.focus();
      const newCursorPos = start + tagOpen.length + selected.length;
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 10);
  }, [front, back, cardType]);

  const handleSave = useCallback(() => {
    if (!canSave) return;
    const parsedTags = tagsInput
      .split(",")
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean);
    const nowIso = new Date().toISOString();
    const trimmedFront = front.trim();
    const resolvedType = hasCloze(trimmedFront) && cardType === "basic" ? "cloze" : cardType;

    onSave(isEdit
      ? {
          ...card,
          front: trimmedFront,
          back: back.trim(),
          citation: citation.trim(),
          materia: materia.trim(),
          submateria: submateria.trim(),
          tags: parsedTags,
          cardType: resolvedType,
          updatedAt: nowIso,
        }
      : {
          front: trimmedFront,
          back: back.trim(),
          citation: citation.trim(),
          materia: materia.trim(),
          submateria: submateria.trim(),
          tags: parsedTags,
          cardType: resolvedType,
          id: mkId(),
          createdAt: nowIso,
          updatedAt: nowIso,
        }
    );
  }, [canSave, isEdit, card, front, back, citation, materia, submateria, tagsInput, cardType, onSave]);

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
        onClick={() => insertFormat(field, "==", "==", "destaque")}
        style={toolbarBtnSt}
        title="Marca-texto (==texto==)"
      >
        Destaque
      </button>
      <button
        type="button"
        onClick={() => insertFormat(field, "{{c1::", "}}", "lacuna")}
        style={{ ...toolbarBtnSt, color: C.goldMid }}
        title="Inserir lacuna Cloze ({{c1::texto}})"
      >
        [...]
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
          type="button"
          onClick={onClose}
          style={{
            background: "none",
            border: `1px solid ${C.border}`,
            color: C.textDim,
            padding: "0.6rem 1.2rem",
            minHeight: "42px",
            fontSize: "0.8rem",
            fontFamily: "var(--font-ui, 'DM Sans', sans-serif)",
            fontWeight: 500,
            cursor: "pointer",
            borderRadius: "999px",
            transition: "all 0.15s"
          }}
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={!canSave}
          style={{
            background: canSave ? `linear-gradient(135deg,${C.gold},${C.goldMid})` : C.divider,
            color: canSave ? "#fff" : C.textFaint,
            border: "none",
            padding: "0.6rem 1.5rem",
            minHeight: "42px",
            fontSize: "0.8rem",
            fontFamily: "var(--font-ui, 'DM Sans', sans-serif)",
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
        <span style={secLbl}>Formato do Card</span>
        <div role="radiogroup" aria-label="Formato do Card" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.35rem" }}>
          {CARD_TYPES.map((t) => {
            const active = cardType === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setCardType(t.key)}
                style={{
                  minHeight: "38px",
                  padding: "0.4rem 0.5rem",
                  borderRadius: "10px",
                  border: `1px solid ${active ? C.goldMid : C.border}`,
                  background: active ? `${C.goldMid}18` : C.surface,
                  color: active ? C.goldMid : C.textDim,
                  fontFamily: "var(--font-ui, 'DM Sans', sans-serif)",
                  fontSize: "0.72rem",
                  fontWeight: active ? 700 : 500,
                  cursor: "pointer",
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        {cardType === "cloze" && (
          <div style={{ fontSize: "0.7rem", color: C.textDim, marginTop: "0.35rem" }}>
            Dica: envolva o termo oculto com {"{{c1::resposta}}"} na Frente (ex.: prazo de {"{{c1::5 anos}}"}).
          </div>
        )}
        {cardType === "certo_errado" && (
          <div style={{ fontSize: "0.7rem", color: C.textDim, marginTop: "0.35rem" }}>
            Dica: escreva uma assertiva na Frente e comece o Verso com **CERTO** ou **ERRADO**.
          </div>
        )}
      </div>

      <div>
        <label htmlFor="cf-materia" style={secLbl}>Disciplina *</label>
        <input
          id="cf-materia"
          value={materia}
          onChange={(e) => setMateria(e.target.value)}
          placeholder="Ex: Direito Constitucional, Português, Contabilidade..."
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
        <label htmlFor="cf-submateria" style={secLbl}>Categoria (Opcional)</label>
        <input
          id="cf-submateria"
          value={submateria}
          onChange={(e) => setSubmateria(e.target.value)}
          placeholder="Ex: Controle de Constitucionalidade, Crase..."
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
        <label htmlFor="cf-tags" style={secLbl}>Tags Livres (Opcional, separadas por vírgula)</label>
        <input
          id="cf-tags"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder="Ex: jurisprudencia, sumula, cebraspe, revisao"
          style={textSt}
          onFocus={handleFocusBorder}
          onBlur={handleBlurBorder}
        />
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.35rem" }}>
          <label htmlFor="cf-front" style={secLbl}>Frente *</label>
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
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.35rem" }}>
          <label htmlFor="cf-back" style={secLbl}>Verso *</label>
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

      <div>
        <label htmlFor="cf-citation" style={secLbl}>Fundamentação / Base Legal / Regra (Opcional)</label>
        <input
          id="cf-citation"
          value={citation}
          onChange={(e) => setCitation(e.target.value)}
          placeholder="Ex: Art. 37, §6º, CF / Súmula 473, STF / Regra de regência"
          style={textSt}
          onFocus={handleFocusBorder}
          onBlur={handleBlurBorder}
        />
      </div>
    </ModalBase>
  );
});

export default CardFormModal;
