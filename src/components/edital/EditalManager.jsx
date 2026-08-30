import { useState, useRef, useEffect } from "react";
import Icons from "../Icons.jsx";
import EditalView from "./EditalView.jsx";
import { mockEdital } from "./mockEdital.js";
import { extractTextFromPDF } from "../../utils/pdfParser.js";
import ModalBase from "../ModalBase.jsx";

export default function EditalManager({ C, isMobile }) {
  const [editais, setEditais] = useState(() => {
    try {
      const saved = localStorage.getItem("user_editais");
      return saved ? JSON.parse(saved) : [mockEdital];
    } catch {
      return [mockEdital];
    }
  });

  const [activeEditalId, setActiveEditalId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [pendingCargos, setPendingCargos] = useState(null); // Para modal de seleção de cargos
  const fileInputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem("user_editais", JSON.stringify(editais));
  }, [editais]);

  const activeEdital = editais.find(e => e.id === activeEditalId);

  const handleUpdateEdital = (updatedEdital) => {
    setEditais(prev => prev.map(e => e.id === updatedEdital.id ? updatedEdital : e));
  };

  const handleDeleteEdital = (e, id) => {
    e.stopPropagation();
    if (confirm("Tem certeza que deseja excluir este edital?")) {
      setEditais(prev => prev.filter(ed => ed.id !== id));
      if (activeEditalId === id) setActiveEditalId(null);
    }
  };

  const saveSelectedCargo = (cargoObj, instituicao) => {
    const newEdital = {
      ...cargoObj,
      instituicao,
      id: cargoObj.id || `edital-${Date.now()}`
    };
    setEditais(prev => [newEdital, ...prev]);
    setPendingCargos(null);
  };

  const onFileChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (editais.length >= 10) {
      alert("Você atingiu o limite máximo de 10 editais.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const text = await extractTextFromPDF(file);
      const res = await fetch("/api/parse-edital", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao processar edital.");

      if (data.cargos && data.cargos.length > 1) {
        setPendingCargos({ instituicao: data.instituicao, cargos: data.cargos });
      } else if (data.cargos && data.cargos.length === 1) {
        saveSelectedCargo(data.cargos[0], data.instituicao);
      } else {
        throw new Error("Nenhum cargo encontrado no edital.");
      }
    } catch (err) {
      console.error(err);
      setError(err.message || "Erro desconhecido ao processar o arquivo.");
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  if (activeEdital) {
    return <EditalView edital={activeEdital} onBack={() => setActiveEditalId(null)} onUpdate={handleUpdateEdital} C={C} />;
  }

  return (
    <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontFamily: "'Inter', sans-serif", fontSize: "0.62rem", letterSpacing: "0.12em", color: C.gold, textTransform: "uppercase", fontWeight: 700 }}>
          <span style={{ display: "inline-block", width: "6px", height: "6px", borderTop: `1.5px solid ${C.gold}`, borderRight: `1.5px solid ${C.gold}`, transform: "rotate(45deg)", flexShrink: 0 }} />
          Meus Editais Verticalizados
        </div>
        
        <input type="file" accept="application/pdf" ref={fileInputRef} style={{ display: "none" }} onChange={onFileChange} />
        <button 
          onClick={() => fileInputRef.current && fileInputRef.current.click()}
          disabled={loading}
          style={{ display: "flex", alignItems: "center", gap: "6px", background: loading ? C.border : C.gold, color: C.bg, border: "none", padding: "6px 12px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: "bold", cursor: loading ? "not-allowed" : "pointer", transition: "opacity 0.2s" }}
        >
          {loading ? "Processando IA..." : <><Icons.Plus size={14} /> Novo Edital</>}
        </button>
      </div>

      {error && (
        <div style={{ background: `${C.red}22`, color: C.red, padding: "0.8rem", borderRadius: "8px", fontSize: "0.8rem", border: `1px solid ${C.red}44` }}>
          <strong>Erro:</strong> {error}
        </div>
      )}

      {/* Modal Seleção de Cargos */}
      {pendingCargos && (
        <ModalBase title="Selecione o Cargo" labelId="cargo-select" onClose={() => setPendingCargos(null)} C={C}>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "1rem" }}>
            <p style={{ fontSize: "0.85rem", color: C.textDim, margin: "0 0 10px 0" }}>O edital <strong>{pendingCargos.instituicao}</strong> possui múltiplos cargos. Selecione qual deseja salvar:</p>
            {pendingCargos.cargos.map((cargo, idx) => (
              <button 
                key={idx}
                onClick={() => saveSelectedCargo(cargo, pendingCargos.instituicao)}
                style={{ padding: "12px", background: C.card, border: `1px solid ${C.border}`, borderRadius: "8px", color: C.text, textAlign: "left", cursor: "pointer", fontSize: "0.9rem", transition: "background 0.2s", ":hover": { background: `${C.gold}22` } }}
              >
                {cargo.nome}
              </button>
            ))}
          </div>
        </ModalBase>
      )}

      {editais.length === 0 ? (
        <div style={{ padding: "2rem", textAlign: "center", color: C.textFaint, fontSize: "0.85rem" }}>
          Você ainda não possui nenhum edital verticalizado. Clique em "Novo Edital" para enviar o PDF.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(2, 1fr)", gap: "1rem" }}>
          {editais.map((edital) => {
            let total = 0; let concluidos = 0;
            edital.categorias?.forEach(c => {
              c.disciplinas?.forEach(d => {
                d.topicos?.forEach(t => {
                  total++;
                  if (t.concluido) concluidos++;
                });
              });
            });
            const pct = total > 0 ? Math.round((concluidos / total) * 100) : 0;
            const materiasCount = edital.categorias?.reduce((acc, c) => acc + (c.disciplinas?.length || 0), 0) || 0;

            return (
              <div 
                key={edital.id}
                onClick={() => setActiveEditalId(edital.id)}
                style={{ position: "relative", background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "1rem", cursor: "pointer", transition: "transform 0.2s, border-color 0.2s", ":hover": { transform: "translateY(-2px)", borderColor: C.gold } }}
              >
                <button 
                  onClick={(e) => handleDeleteEdital(e, edital.id)}
                  style={{ position: "absolute", top: "8px", right: "8px", background: "transparent", border: "none", color: C.textFaint, cursor: "pointer", padding: "4px" }}
                >
                  <Icons.Trash size={14} />
                </button>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem", paddingRight: "20px" }}>
                  <h3 style={{ fontSize: "1rem", fontWeight: 700, color: C.text, margin: 0, lineHeight: 1.2 }}>{edital.cargo || edital.nome}</h3>
                </div>
                
                <span style={{ display: "inline-block", background: `${C.gold}22`, color: C.gold, padding: "2px 6px", borderRadius: "4px", fontSize: "0.6rem", fontWeight: "bold", marginBottom: "0.8rem" }}>
                  {edital.instituicao}
                </span>

                <div style={{ fontSize: "0.75rem", color: C.textDim, display: "flex", alignItems: "center", gap: "6px", marginBottom: "1rem" }}>
                  <Icons.BookOpen size={12} /> {materiasCount} Matérias | {total} Tópicos
                </div>

                <div style={{ width: "100%", height: "6px", background: C.border, borderRadius: "3px", overflow: "hidden", marginBottom: "4px" }}>
                  <div style={{ width: `${pct}%`, height: "100%", background: C.green }}></div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.65rem", color: C.textFaint }}>
                  <span>Progresso</span>
                  <span>{pct}%</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
