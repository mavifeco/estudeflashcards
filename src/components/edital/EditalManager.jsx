import { useState, useRef, useEffect } from "react";
import Icons from "../Icons.jsx";
import EditalView from "./EditalView.jsx";
import { mockEdital } from "./mockEdital.js";
import { extractTextFromPDF } from "../../utils/pdfParser.js";

export default function EditalManager({ C, isMobile }) {
  // Inicializa a partir do localStorage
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
  const fileInputRef = useRef(null);

  // Salva no localStorage sempre que mudar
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
      // 1. Extrair texto do PDF no navegador
      const text = await extractTextFromPDF(file);
      
      // 2. Enviar para a API fazer o parsing
      const res = await fetch("/api/parse-edital", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      });

      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.error || "Erro ao processar edital.");
      }

      // Adiciona um ID para o edital recém-criado se a IA não gerou
      const newEdital = {
        ...data,
        id: data.id || `edital-${Date.now()}`
      };

      setEditais(prev => [newEdital, ...prev]);
    } catch (err) {
      console.error(err);
      setError(err.message || "Erro desconhecido ao processar o arquivo.");
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Se um edital estiver selecionado, renderiza o View
  if (activeEdital) {
    return <EditalView edital={activeEdital} onBack={() => setActiveEditalId(null)} onUpdate={handleUpdateEdital} C={C} />;
  }

  // Senão, renderiza a lista de Editais (caixas)
  return (
    <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", boxShadow: C.shadowCard, display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      
      {/* HEADER DA LISTA */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontFamily: "'Inter', sans-serif", fontSize: "0.62rem", letterSpacing: "0.12em", color: C.gold, textTransform: "uppercase", fontWeight: 700 }}>
          <span style={{ display: "inline-block", width: "6px", height: "6px", borderTop: `1.5px solid ${C.gold}`, borderRight: `1.5px solid ${C.gold}`, transform: "rotate(45deg)", flexShrink: 0 }} />
          Meus Editais Verticalizados
        </div>
        
        <input 
          type="file" 
          accept="application/pdf" 
          ref={fileInputRef} 
          style={{ display: "none" }} 
          onChange={onFileChange}
        />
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

      {/* AVISO / INFO */}
      <div style={{ background: `${C.border}33`, padding: "1rem", borderRadius: "8px", fontSize: "0.8rem", color: C.textDim, lineHeight: 1.4 }}>
        Faça o upload do seu edital em PDF e a Inteligência Artificial fará a leitura, separação por blocos e montagem automática do cronograma de estudos. (Até 10 editais).
      </div>

      {/* GRID DE CAIXAS (EDITAIS) */}
      {editais.length === 0 ? (
        <div style={{ padding: "2rem", textAlign: "center", color: C.textFaint, fontSize: "0.85rem" }}>
          Você ainda não possui nenhum edital verticalizado. Clique em "Novo Edital" para enviar o PDF.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(2, 1fr)", gap: "1rem" }}>
          {editais.map((edital) => {
            // Calcula % rápido para a caixa
            const total = edital.blocos?.reduce((acc, b) => acc + (b.topicos?.length || 0), 0) || 0;
            const concluidos = edital.blocos?.reduce((acc, b) => acc + (b.topicos?.filter(t => t.concluido).length || 0), 0) || 0;
            const pct = total > 0 ? Math.round((concluidos / total) * 100) : 0;

            return (
              <div 
                key={edital.id}
                onClick={() => setActiveEditalId(edital.id)}
                style={{ position: "relative", background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "1rem", cursor: "pointer", transition: "transform 0.2s, border-color 0.2s", ":hover": { transform: "translateY(-2px)", borderColor: C.gold } }}
              >
                <button 
                  onClick={(e) => handleDeleteEdital(e, edital.id)}
                  style={{ position: "absolute", top: "8px", right: "8px", background: "transparent", border: "none", color: C.textFaint, cursor: "pointer", padding: "4px" }}
                  title="Excluir"
                >
                  <Icons.Trash size={14} />
                </button>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem", paddingRight: "20px" }}>
                  <h3 style={{ fontSize: "1rem", fontWeight: 700, color: C.text, margin: 0, lineHeight: 1.2 }}>{edital.cargo}</h3>
                </div>
                
                <span style={{ display: "inline-block", background: `${C.gold}22`, color: C.gold, padding: "2px 6px", borderRadius: "4px", fontSize: "0.6rem", fontWeight: "bold", marginBottom: "0.8rem" }}>
                  {edital.instituicao}
                </span>

                <div style={{ fontSize: "0.75rem", color: C.textDim, display: "flex", alignItems: "center", gap: "6px", marginBottom: "1rem" }}>
                  <Icons.BookOpen size={12} /> {edital.blocos?.length || 0} Matérias | {total} Tópicos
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
