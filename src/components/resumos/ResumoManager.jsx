import { useState, useEffect } from "react";
import Icons from "../Icons.jsx";
import ModalBase from "../ModalBase.jsx";
import { mkId, safeHtml } from "../../utils/appCore.js";

export default function ResumoManager({ C, isMobile }) {
  const [resumos, setResumos] = useState(() => {
    try { return JSON.parse(localStorage.getItem("user_resumos")) || []; }
    catch { return []; }
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  
  // Step 1 states
  const [inputText, setInputText] = useState("");
  const [disciplina, setDisciplina] = useState("");
  const [subcategoria, setSubcategoria] = useState("");
  
  // Step 2 states
  const [conceitos, setConceitos] = useState([]);
  const [selectedConceitos, setSelectedConceitos] = useState([]);

  // Viewing states
  const [viewingResumo, setViewingResumo] = useState(null);

  useEffect(() => {
    localStorage.setItem("user_resumos", JSON.stringify(resumos));
  }, [resumos]);

  const handleAnalyze = async () => {
    if (!inputText.trim()) return alert("Cole o texto para analisar.");
    if (!disciplina.trim() || !subcategoria.trim()) return alert("Preencha Disciplina e Subcategoria.");
    
    setLoading(true);
    try {
      const res = await fetch("/api/analyze-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: inputText })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      setConceitos(data.conceitos || []);
      setSelectedConceitos([]);
      setStep(2);
    } catch (err) {
      alert("Erro ao analisar: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/generate-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: inputText, focusConcepts: selectedConceitos })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      const newResumo = {
        id: mkId(),
        disciplina: disciplina.trim(),
        subcategoria: subcategoria.trim(),
        html: data.html,
        data: new Date().toISOString()
      };
      
      setResumos(prev => [newResumo, ...prev]);
      setIsModalOpen(false);
      setViewingResumo(newResumo);
    } catch (err) {
      alert("Erro ao gerar: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleConceito = (c) => {
    setSelectedConceitos(prev => 
      prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]
    );
  };

  const deleteResumo = (e, id) => {
    e.stopPropagation();
    if(confirm("Excluir este resumo?")) {
      setResumos(prev => prev.filter(r => r.id !== id));
      if(viewingResumo?.id === id) setViewingResumo(null);
    }
  };

  const openNewModal = () => {
    setStep(1);
    setInputText("");
    setDisciplina("");
    setSubcategoria("");
    setConceitos([]);
    setSelectedConceitos([]);
    setIsModalOpen(true);
  };

  if (viewingResumo) {
    return (
      <div style={{ padding: "1.2rem", background: C.surface, border: `1px solid ${C.border}`, borderRadius: "14px", display: "flex", flexDirection: "column", gap: "1rem" }}>
        <button onClick={() => setViewingResumo(null)} style={{ alignSelf: "flex-start", background: "transparent", border: "none", color: C.textDim, cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.8rem" }}>
          <Icons.ChevronLeft size={14} /> Voltar para lista
        </button>
        <div>
          <h2 style={{ color: C.text, margin: "0 0 4px 0", fontSize: "1.4rem" }}>{viewingResumo.subcategoria}</h2>
          <span style={{ color: C.gold, fontSize: "0.8rem", fontWeight: "bold", textTransform: "uppercase" }}>{viewingResumo.disciplina}</span>
        </div>
        <div 
          style={{ color: C.text, lineHeight: 1.6, fontSize: "0.95rem", padding: "1rem", background: C.card, borderRadius: "10px", border: `1px solid ${C.border}` }}
          dangerouslySetInnerHTML={{ __html: safeHtml(viewingResumo.html) }} 
        />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem", padding: "0.5rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontSize: "0.8rem", color: C.textDim, fontWeight: 600 }}>Meus Resumos Inteligentes</div>
        <button onClick={openNewModal} style={{ background: C.gold, color: C.bg, border: "none", padding: "8px 16px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.8rem" }}>
          <Icons.Plus size={14} /> Novo Resumo
        </button>
      </div>

      {resumos.length === 0 ? (
        <div style={{ textAlign: "center", padding: "3rem", color: C.textFaint, fontSize: "0.9rem" }}>Nenhum resumo criado ainda.</div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(2, 1fr)", gap: "1rem" }}>
          {resumos.map(r => (
            <div key={r.id} onClick={() => setViewingResumo(r)} style={{ position: "relative", background: C.card, border: `1px solid ${C.border}`, borderRadius: "10px", padding: "1.2rem", cursor: "pointer", transition: "transform 0.2s", ":hover": { transform: "translateY(-2px)", borderColor: C.gold } }}>
              <button onClick={(e) => deleteResumo(e, r.id)} style={{ position: "absolute", top: "10px", right: "10px", background: "none", border: "none", color: C.textFaint, cursor: "pointer" }}><Icons.Trash size={14} /></button>
              <h3 style={{ margin: "0 0 6px 0", color: C.text, fontSize: "1.1rem" }}>{r.subcategoria}</h3>
              <span style={{ fontSize: "0.75rem", color: C.gold, fontWeight: "bold", background: `${C.gold}22`, padding: "4px 8px", borderRadius: "6px" }}>{r.disciplina}</span>
              <div style={{ fontSize: "0.75rem", color: C.textDim, marginTop: "1rem" }}>{new Date(r.data).toLocaleDateString('pt-BR')}</div>
            </div>
          ))}
        </div>
      )}

      {isModalOpen && (
        <ModalBase title={step === 1 ? "Criar Novo Resumo (Passo 1/2)" : "Focar nos Detalhes (Passo 2/2)"} onClose={() => setIsModalOpen(false)} labelId="modal-resumo" C={C}>
          <div style={{ padding: "1rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
            
            {step === 1 && (
              <>
                <p style={{ fontSize: "0.85rem", color: C.textDim, margin: 0 }}>Cole o texto que você não entendeu ou precisa resumir. A IA irá analisá-lo primeiro.</p>
                
                <div style={{ display: "flex", gap: "10px" }}>
                  <input placeholder="Disciplina (ex: Direito Administrativo)" value={disciplina} onChange={e => setDisciplina(e.target.value)} style={{ flex: 1, padding: "10px", borderRadius: "8px", border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, outline: "none", fontSize: "0.9rem" }} />
                  <input placeholder="Subcategoria (ex: Atos Administrativos)" value={subcategoria} onChange={e => setSubcategoria(e.target.value)} style={{ flex: 1, padding: "10px", borderRadius: "8px", border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, outline: "none", fontSize: "0.9rem" }} />
                </div>

                <textarea 
                  placeholder="Cole o texto aqui..." 
                  value={inputText} onChange={e => setInputText(e.target.value)} 
                  style={{ width: "100%", height: "200px", padding: "12px", borderRadius: "8px", border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, resize: "vertical", outline: "none", fontFamily: "inherit", fontSize: "0.9rem" }} 
                />

                <button onClick={handleAnalyze} disabled={loading} style={{ background: loading ? C.border : C.gold, color: C.bg, padding: "12px", borderRadius: "8px", fontWeight: "bold", border: "none", cursor: loading ? "not-allowed" : "pointer" }}>
                  {loading ? "Analisando..." : "Analisar Conceitos ➔"}
                </button>
              </>
            )}

            {step === 2 && (
              <>
                <p style={{ fontSize: "0.85rem", color: C.textDim, margin: 0 }}>Abaixo estão os conceitos encontrados. <strong>Selecione aqueles que você teve mais dificuldade</strong> para a IA explicar melhor. Se nenhum, basta prosseguir.</p>
                
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "300px", overflowY: "auto", padding: "10px", background: C.surface, borderRadius: "8px", border: `1px solid ${C.border}` }}>
                  {conceitos.length === 0 && <span style={{color: C.textDim, fontSize: "0.8rem"}}>Nenhum conceito extraído.</span>}
                  {conceitos.map(c => {
                    const isSelected = selectedConceitos.includes(c);
                    return (
                      <label key={c} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "8px", background: isSelected ? `${C.gold}22` : C.card, border: `1px solid ${isSelected ? C.gold : C.border}`, borderRadius: "6px", cursor: "pointer", fontSize: "0.85rem", color: C.text, transition: "all 0.2s" }}>
                        <input type="checkbox" checked={isSelected} onChange={() => toggleConceito(c)} style={{ accentColor: C.gold, cursor: "pointer" }} />
                        {c}
                      </label>
                    );
                  })}
                </div>

                <div style={{ display: "flex", gap: "10px", marginTop: "10px" }}>
                  <button onClick={() => setStep(1)} style={{ flex: 1, padding: "12px", borderRadius: "8px", background: "transparent", border: `1px solid ${C.border}`, color: C.textDim, cursor: "pointer" }}>Voltar</button>
                  <button onClick={handleGenerate} disabled={loading} style={{ flex: 2, background: loading ? C.border : C.gold, color: C.bg, padding: "12px", borderRadius: "8px", fontWeight: "bold", border: "none", cursor: loading ? "not-allowed" : "pointer" }}>
                    {loading ? "Gerando Resumo..." : "✨ Gerar Resumo em Tópicos"}
                  </button>
                </div>
              </>
            )}
          </div>
        </ModalBase>
      )}
    </div>
  );
}
