// src/LoginScreen.jsx
// Tela de login/landing exibida quando o usuário não está autenticado.
// Renderizada via lazy import em App.jsx e apresenta o fluxo OAuth com o Google.

import { useGoogleLogin } from '@react-oauth/google'
import { memo, useEffect, useRef, useState } from 'react'

/* Color palette (light) */
const C = {
  bg: '#f8f7f4', surface: '#ffffff', card: '#ffffff',
  border: 'rgba(0,0,0,0.12)', divider: 'rgba(0,0,0,0.07)',
  gold: '#9a7209', goldMid: '#b8860b', goldLight: '#d4a520',
  text: '#1a1a1a', textMid: '#3a3a3a', textDim: '#555555', textFaint: '#888888',
  green: '#16a34a', red: '#dc2626',
  cream2: '#f5f0e4',
}

const BalancaIcon = ({ size = 40, color = C.goldMid }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
    <rect x="22" y="56" width="20" height="4" rx="2" fill={color} />
    <rect x="30" y="18" width="4" height="40" rx="2" fill={color} />
    <circle cx="32" cy="16" r="4" fill={color} />
    <rect x="6" y="14" width="52" height="4" rx="2" fill={color} />
    <line x1="12" y1="18" x2="8"  y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round"/>
    <line x1="12" y1="18" x2="16" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round"/>
    <path d="M4 32 Q12 42 20 32" stroke={color} strokeWidth="2.5" fill={color} fillOpacity=".15" strokeLinecap="round"/>
    <line x1="52" y1="18" x2="48" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round"/>
    <line x1="52" y1="18" x2="56" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round"/>
    <path d="M44 32 Q52 42 60 32" stroke={color} strokeWidth="2.5" fill={color} fillOpacity=".15" strokeLinecap="round"/>
  </svg>
)

const FloatingCard = ({ front, back, delay = 0 }) => {
  const [flipped, setFlipped] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setFlipped(true), 1200 + delay)
    return () => clearTimeout(t)
  }, [delay])
  return (
    <div onClick={() => setFlipped(f => !f)} style={{ perspective: '800px', cursor: 'pointer', width: '100%', height: '100%' }}>
      <div style={{
        position: 'relative', transformStyle: 'preserve-3d',
        transition: 'transform 0.6s ease',
        transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
        width: '100%', height: '100%',
      }}>
        <div style={{
          position: 'absolute', inset: 0, backfaceVisibility: 'hidden',
          background: '#ffffff', border: `1.5px solid ${C.border}`,
          borderRadius: '14px', padding: '16px',
          boxShadow: '0 8px 32px rgba(0,0,0,0.10)',
          display: 'flex', flexDirection: 'column', gap: '8px',
        }}>
          <div style={{ fontSize: '9px', letterSpacing: '.12em', textTransform: 'uppercase', color: C.textFaint, fontFamily: "'DM Sans', sans-serif", fontWeight: 600 }}>Frente</div>
          <div style={{ fontSize: '12px', lineHeight: 1.6, color: C.text, fontFamily: "'Lora', Georgia, serif" }}>{front}</div>
        </div>
        <div style={{
          position: 'absolute', inset: 0, backfaceVisibility: 'hidden',
          transform: 'rotateY(180deg)',
          background: '#fdfaf3', border: `1.5px solid rgba(184,134,11,.3)`, borderRadius: '14px', padding: '16px',
          boxShadow: '0 8px 32px rgba(0,0,0,0.10)', display: 'flex', flexDirection: 'column', gap: '8px',
        }}>
          <div style={{ fontSize: '9px', letterSpacing: '.12em', textTransform: 'uppercase', color: C.goldMid, fontFamily: "'DM Sans', sans-serif", fontWeight: 600 }}>Verso</div>
          <div style={{ fontSize: '11.5px', lineHeight: 1.6, color: C.textMid, fontFamily: "'Lora', Georgia, serif" }}>{back}</div>
        </div>
      </div>
    </div>
  )
}

const LoginScreen = memo(({ onLoginSuccess }) => {
  const [loginLoading, setLoginLoading] = useState(false)
  const [loginError, setLoginError] = useState(null)
  const [accessKey, setAccessKey] = useState('')
  const heroRef = useRef(null)

  const login = useGoogleLogin({
    onSuccess: async (codeResponse) => {
      setLoginLoading(true); setLoginError(null)
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: codeResponse.access_token, loginMethod: 'google' }),
        })
        if (!res.ok) throw new Error('Erro ao fazer login')
        const data = await res.json()
        onLoginSuccess(data)
      } catch {
        setLoginError('Não foi possível entrar. Tente novamente.')
        setLoginLoading(false)
      }
    },
    onError: () => { setLoginError('Login falhou. Tente novamente.'); setLoginLoading(false) },
    flow: 'implicit',
  })

  const handleLogin = () => { setLoginLoading(true); login() }

  const handleAccessKeyLogin = async () => {
    const cleanKey = accessKey.trim()
    if (!cleanKey) {
      setLoginError('Informe a chave de acesso.')
      return
    }

    setLoginLoading(true)
    setLoginError(null)

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: cleanKey, loginMethod: 'access_key' }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        throw new Error(data?.error || 'Erro ao fazer login')
      }
      const data = await res.json()
      onLoginSuccess(data)
    } catch (err) {
      setLoginError(err?.message || 'Não foi possível entrar com a chave. Tente novamente.')
      setLoginLoading(false)
    }
  }

  useEffect(() => {
    const onScroll = () => {
      if (!heroRef.current) return
      heroRef.current.style.transform = `translateY(${window.scrollY * 0.25}px)`
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <div style={{ fontFamily: "'DM Sans', sans-serif", background: C.bg, color: C.text, overflowX: 'hidden' }}>

      <style>{`
        * { box-sizing: border-box; margin: 0; padding: 0; }
        html { scroll-behavior: smooth; }

        @keyframes fadeUp   { from { opacity:0; transform:translateY(22px) } to { opacity:1; transform:translateY(0) } }
        @keyframes fadeIn   { from { opacity:0 } to { opacity:1 } }
        @keyframes floatA   { 0%,100%{transform:translateY(0) rotate(-2deg)} 50%{transform:translateY(-12px) rotate(-2deg)} }
        @keyframes floatB   { 0%,100%{transform:translateY(0) rotate( 3deg)} 50%{transform:translateY(-16px) rotate( 3deg)} }
        @keyframes floatC   { 0%,100%{transform:translateY(0) rotate(-1deg)} 50%{transform:translateY(-10px) rotate(-1deg)} }
        @keyframes spin     { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }

        .btn-google { display:flex; align-items:center; gap:12px; background:linear-gradient(135deg,#9a7209,#b8860b,#d4a520); color:#fff; border:none; border-radius:14px; padding:15px 32px; font-size:15px; font-weight:600; font-family:'DM Sans',sans-serif; cursor:pointer; box-shadow:0 4px 20px rgba(154,114,9,.35); transition: transform 0.15s, box-shadow 0.15s; }
        .btn-google:hover { transform: translateY(-1px); box-shadow:0 6px 28px rgba(154,114,9,.4); }
        .btn-google:active { transform: translateY(0); }
        .nav-btn { background: linear-gradient(135deg,#9a7209,#b8860b); color:#fff; border:none; border-radius:10px; padding:9px 22px; cursor:pointer; font-family:'DM Sans',sans-serif; font-weight:600; font-size:14px; transition: opacity 0.15s; }
        .nav-btn:hover { opacity: 0.9; }
        .feature-card { background: #ffffff; border: 1px solid rgba(0,0,0,0.08); border-radius: 16px; padding: 24px; text-align: center; transition: transform 0.2s, box-shadow 0.2s; box-shadow: 0 6px 18px rgba(0,0,0,0.12); }
        .feature-card:hover { transform: translateY(-4px); box-shadow: 0 16px 40px rgba(0,0,0,0.14); }
      `}</style>

      <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0, opacity: .018, backgroundImage: "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)' opacity='1'/%3E%3C/svg%3E\")" }} />

      {/* ── Navbar ── */}
      <nav style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 clamp(16px,4vw,64px)', height: '60px', background: 'rgba(248,247,244,.88)', backdropFilter: 'blur(14px)', borderBottom: '1px solid rgba(0,0,0,0.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <BalancaIcon size={28} color={C.goldMid} />
          <span style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: '18px', fontWeight: 600, color: C.text }}>EstudeFlashcards</span>
        </div>
        <button className="nav-btn" onClick={handleLogin} disabled={loginLoading}>{loginLoading ? 'Entrando…' : 'Entrar'}</button>
      </nav>

      {/* ── Hero Section ── */}
      <section style={{ padding: 'clamp(100px,14vh,140px) clamp(16px,5vw,72px) clamp(40px,8vh,80px)', maxWidth: '1200px', margin: '0 auto', position: 'relative' }}>
        <div ref={heroRef} style={{ display: 'flex', alignItems: 'center', gap: '48px', flexWrap: 'wrap' }}>

          <div style={{ flex: '1 1 340px', maxWidth: '600px', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: `${C.goldLight}18`, border: `1px solid ${C.goldLight}55`, borderRadius: '999px', padding: '6px 12px', width: 'fit-content', marginBottom: '18px', animation: 'fadeUp 0.6s ease both' }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: C.goldMid, display: 'inline-block' }} />
              <span style={{ fontSize: '11px', letterSpacing: '.1em', textTransform: 'uppercase', color: C.gold, fontWeight: 600 }}>IA para concurseiros e OAB</span>
            </div>

            <h1 style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 'clamp(32px,5.5vw,56px)', fontWeight: 600, lineHeight: 1.1, color: C.text, marginBottom: '18px', animation: 'fadeUp 0.6s ease 0.1s both' }}>
              Domine o Direito<br />
              <span style={{ background: `linear-gradient(135deg, ${C.gold}, ${C.goldMid}, ${C.goldLight})`, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>card por card</span>
            </h1>

            <p style={{ fontSize: 'clamp(14px,1.1vw,16px)', lineHeight: 1.8, color: C.textDim, fontFamily: "'Lora', Georgia, serif", marginBottom: '24px', animation: 'fadeUp 0.6s ease 0.2s both' }}>
              Flashcards gerados por IA, repetição espaçada e explicações detalhadas de Lei Seca — tudo o que você precisa para estudar de forma mais inteligente.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'flex-start', animation: 'fadeUp 0.6s ease 0.3s both' }}>
              <button className="btn-google" onClick={handleLogin} disabled={loginLoading} style={{ fontSize: '15px', padding: '14px 32px' }}>
                {loginLoading ? <> <div style={{ width: '18px', height: '18px', border: '2px solid rgba(255,255,255,.4)', borderTop: '2px solid #fff', borderRadius: '50%', animation: 'spin .8s linear infinite' }} /> Entrando…</> : <><span style={{ fontSize: '18px' }}>🔐</span> Entrar com Google — é grátis</>}
              </button>
              {loginError && <div style={{ fontSize: '13px', color: C.red }}>{loginError}</div>}
              <div style={{ fontSize: '12px', color: C.textFaint }}>Sem cartão de crédito · Comece grátis</div>
              <div style={{ fontSize: '11px', color: C.textFaint }}>
                Ao continuar, você concorda com os <a href="/termos.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Termos</a> e a <a href="/privacidade.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Privacidade</a>.
              </div>
            </div>
          </div>

          {/* Floating cards — hidden on small screens, shown on ≥768px */}
          <div style={{ flex: '0 0 380px', position: 'relative', height: '420px', display: 'none' }} className="hero-cards">
            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: '280px', height: '280px', borderRadius: '50%', background: `radial-gradient(circle, ${C.goldLight}18 0%, transparent 70%)`, pointerEvents: 'none' }} />

            <div style={{ position: 'absolute', top: '24px', left: '10px', width: '220px', height: '150px', animation: 'floatA 5s ease-in-out 1s infinite' }}>
              <FloatingCard front="O que caracteriza o crime de peculato-desvio?" back="Desviar, em proveito próprio ou alheio, bem móvel público — Art. 312, §1º, CP." />
            </div>

            <div style={{ position: 'absolute', top: '150px', right: '0', width: '200px', height: '140px', animation: 'floatB 6.5s ease-in-out 0s infinite' }}>
              <FloatingCard front="Prazo prescricional — pena máxima entre 4 e 8 anos?" back="Prescreve em 12 anos — art. 109, IV, CP." />
            </div>

            <div style={{ position: 'absolute', bottom: '20px', left: '40px', width: '190px', height: '128px', animation: 'floatC 4.5s ease-in-out 2s infinite' }}>
              <FloatingCard front="Natureza jurídica do mandado de segurança coletivo?" back="Ação constitucional de rito especial — art. 5º, LXX, CF." />
            </div>

            <div style={{ position: 'absolute', bottom: '-4px', left: '50%', transform: 'translateX(-50%)', fontSize: '10px', color: C.textFaint, whiteSpace: 'nowrap', animation: 'fadeIn 1s ease 2.2s both' }}>toque nos cards para virar ↑</div>
          </div>

        </div>
      </section>

      {/* ── Features Grid ── */}
      <section style={{ padding: '0 clamp(16px,5vw,72px) clamp(48px,8vh,80px)', maxWidth: '1100px', margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: '32px' }}>
          <h2 style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 'clamp(22px,3vw,32px)', fontWeight: 600, color: C.text, marginBottom: '8px' }}>Como funciona</h2>
          <p style={{ fontSize: '14px', color: C.textDim, fontFamily: "'Lora', Georgia, serif" }}>Ferramentas pensadas para quem estuda Direito</p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
          {[
            { icon: '⚡', title: 'Flashcards com IA', desc: 'Cole qualquer conteúdo jurídico e a IA gera flashcards prontos para revisão.' },
            { icon: '📖', title: 'Lei Seca Explicada', desc: 'Explicações detalhadas de artigos, incisos e parágrafos com exemplos práticos.' },
            { icon: '🔁', title: 'Repetição Espaçada', desc: 'Algoritmo SRS que agenda revisões no momento ideal para fixar o conteúdo.' },
            { icon: '📓', title: 'Caderno de Artigos', desc: 'Salve e organize artigos por disciplina e categoria, tudo em um só lugar.' },
          ].map((f, i) => (
            <div key={i} className="feature-card" style={{ animation: `fadeUp 0.5s ease ${0.1 * i}s both` }}>
              <div style={{ fontSize: '28px', marginBottom: '12px' }}>{f.icon}</div>
              <h3 style={{ fontFamily: "'DM Sans', sans-serif", fontSize: '15px', fontWeight: 600, color: C.text, marginBottom: '8px' }}>{f.title}</h3>
              <p style={{ fontSize: '13px', lineHeight: 1.6, color: C.textDim }}>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* AI disclaimer removed from login page; retained only in public/termos.html */}

      {/* ── CTA Final ── */}
      <section style={{ padding: 'clamp(32px,5vh,48px) clamp(16px,5vw,72px)', maxWidth: '700px', margin: '0 auto', textAlign: 'center' }}>
        <h2 style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 'clamp(20px,3vw,28px)', fontWeight: 600, color: C.text, marginBottom: '12px' }}>Pronto para começar?</h2>
        <p style={{ fontSize: '14px', color: C.textDim, marginBottom: '20px', fontFamily: "'Lora', Georgia, serif" }}>Crie sua conta gratuita em segundos e comece a estudar agora.</p>
        {/* Removed duplicate CTA button to keep top-right nav and main hero CTA only */}
      </section>

      {/* ── Footer ── */}
      <footer style={{ padding: '24px clamp(16px,4vw,64px)', borderTop: '1px solid rgba(0,0,0,0.06)', color: C.textDim }}>
        <div style={{ maxWidth: '1100px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BalancaIcon size={18} color={C.goldMid} />
            <span style={{ fontSize: '13px' }}>EstudeFlashcards</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <a href="/termos.html" target="_blank" rel="noreferrer" style={{ color: C.textFaint, textDecoration: 'none', fontSize: '12px' }}>Termos</a>
            <a href="/privacidade.html" target="_blank" rel="noreferrer" style={{ color: C.textFaint, textDecoration: 'none', fontSize: '12px' }}>Privacidade</a>
            <span style={{ color: C.textFaint, fontSize: '12px' }}>© {new Date().getFullYear()}</span>
            <details style={{ position: 'relative' }}>
              <summary style={{ listStyle: 'none', cursor: 'pointer', fontSize: '11px', color: C.textFaint, userSelect: 'none' }}>Acesso dev</summary>
              <div style={{ position: 'absolute', right: 0, bottom: '24px', width: 'min(320px, 78vw)', background: '#fff', border: `1px solid ${C.border}`, borderRadius: '12px', padding: '10px', boxShadow: '0 12px 28px rgba(0,0,0,0.12)', display: 'flex', flexDirection: 'column', gap: '8px', zIndex: 10 }}>
                <input
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAccessKeyLogin()}
                  placeholder="Chave de acesso"
                  autoComplete="off"
                  spellCheck="false"
                  style={{
                    width: '100%',
                    border: `1px solid ${C.border}`,
                    borderRadius: '10px',
                    padding: '10px 12px',
                    fontSize: '13px',
                    fontFamily: "'DM Sans', sans-serif",
                    background: '#fff',
                    color: C.text,
                  }}
                />
                <button
                  onClick={handleAccessKeyLogin}
                  disabled={loginLoading}
                  style={{
                    border: 'none',
                    borderRadius: '10px',
                    padding: '9px 12px',
                    background: '#1f1f1f',
                    color: '#fff',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {loginLoading ? 'Entrando…' : 'Entrar'}
                </button>
              </div>
            </details>
          </div>
        </div>
      </footer>

      {/* Responsive: show hero cards on wider screens */}
      <style>{`
        @media (min-width: 768px) {
          .hero-cards { display: block !important; }
        }
      `}</style>

    </div>
  )
})

LoginScreen.displayName = 'LoginScreen'
export default LoginScreen
