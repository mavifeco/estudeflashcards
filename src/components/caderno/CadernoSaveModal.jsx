import React, { useState, useEffect } from 'react';
import ModalBase from '../ModalBase';
import { safeHtml } from '../../utils/appCore';

const ST = {
  secLblBase: {
    fontSize: "0.62rem",
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    fontFamily: "var(--font-ui)",
    fontWeight: 600,
    display: "block",
    marginBottom: "0.5rem",
  },
};

export default function CadernoSaveModal({
  modalData,
  onClose,
  onConfirm,
  allMaterias,
  derivedSubcatMap,
  C
}) {
  const [data, setData] = useState({ ...modalData, _artigoError: false });

  // Update internal state if modalData changes
  useEffect(() => {
    setData({ ...modalData, _artigoError: false });
  }, [modalData]);

  const handleConfirm = () => {
    if (!data.artigo?.trim()) {
      setData(prev => ({ ...prev, _artigoError: true }));
      return;
    }
    onConfirm(data);
  };

  if (!modalData) return null;

  return (
    <ModalBase title="Salvar no Caderno" labelId="caderno-save-title" onClose={onClose} C={C} maxWidth="480px"
      footer={<>
        <button onClick={onClose} style={{ background: "none", border: `1px solid ${C.border}`, color: C.textDim, padding: "0.6rem 1.2rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", fontWeight: 500, cursor: "pointer", borderRadius: "999px" }}>Cancelar</button>
        <button
          onClick={handleConfirm}
          style={{ background: `linear-gradient(135deg,${C.gold},${C.goldMid})`, color: "#fff", border: "none", padding: "0.6rem 1.5rem", fontSize: "0.78rem", fontFamily: "'Inter', sans-serif", cursor: "pointer", fontWeight: 600, borderRadius: "999px" }}
        >
          📓 Confirmar
        </button>
      </>}
    >
      <div>
        <label style={{ ...ST.secLblBase, color: C.textFaint }}>Disciplina</label>
        <select
          className="custom-select"
          value={data.materia || ""}
          onChange={(e) => setData(prev => ({ ...prev, materia: e.target.value }))}
          style={{ background: C.inputBg, borderColor: C.border, color: data.materia ? C.text : C.textFaint }}
        >
          <option value="">Selecione uma disciplina</option>
          {allMaterias.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>

      <div>
        <label style={{ ...ST.secLblBase, color: C.textFaint }}>Categoria</label>
        <input value={data.categoria || ""} onChange={(e) => setData(prev => ({ ...prev, categoria: e.target.value }))}
          placeholder="Opcional"
          list="caderno-save-sub-list"
          style={{ width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.5rem 0.75rem", fontSize: "0.84rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "12px", boxSizing: "border-box" }} />
        <datalist id="caderno-save-sub-list">
          {(derivedSubcatMap[data.materia] || []).map(s => <option key={s} value={s} />)}
        </datalist>
      </div>

      <div>
        <label style={{ ...ST.secLblBase, color: C.textFaint }}>Artigo</label>
        <input value={data.artigo || ""} onChange={(e) => setData(prev => ({ ...prev, artigo: e.target.value, _artigoError: false }))}
          style={{ width: "100%", background: C.inputBg, border: `1px solid ${data._artigoError ? C.red : C.border}`, color: C.text, padding: "0.5rem 0.75rem", fontSize: "0.84rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "12px", boxSizing: "border-box" }}
        />
        {data._artigoError && <div style={{ fontSize: "0.65rem", color: C.red, marginTop: "0.2rem", fontFamily: "'Inter', sans-serif" }}>Artigo é obrigatório</div>}
      </div>

      <div>
        <label style={{ ...ST.secLblBase, color: C.textFaint }}>Legislação</label>
        <input placeholder="Opcional" value={data.lei || ""} onChange={(e) => setData(prev => ({ ...prev, lei: e.target.value }))}
          style={{ width: "100%", background: C.inputBg, border: `1px solid ${C.border}`, color: C.text, padding: "0.5rem 0.75rem", fontSize: "0.84rem", fontFamily: "'Inter', sans-serif", outline: "none", borderRadius: "12px", boxSizing: "border-box" }} />
      </div>

      <div style={{ padding: "0.7rem 0.9rem", background: C.surface, borderRadius: "10px", borderLeft: `3px solid ${C.goldMid}`, fontSize: "0.78rem", lineHeight: 1.7, color: C.textMid, fontFamily: "'Lora', Georgia, serif", fontStyle: "italic" }}
        dangerouslySetInnerHTML={{ __html: safeHtml(data.item?.dispositivo || '') }}
      />
    </ModalBase>
  );
}
