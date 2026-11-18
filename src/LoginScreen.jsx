// src/LoginScreen.jsx
// Tela de login/landing exibida quando o usuário não está autenticado.
// Renderizada via lazy import em App.jsx e apresenta o fluxo OAuth com o Google.

import { useGoogleLogin } from '@react-oauth/google'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import BalancaIcon from './components/ui/BalancaIcon.jsx'

/* Color palette (light) */
const C = {
  bg: '#f8f7f4', surface: '#ffffff', card: '#ffffff',
  border: 'rgba(0,0,0,0.12)', divider: 'rgba(0,0,0,0.07)',
  gold: '#9a7209', goldMid: '#b8860b', goldLight: '#d4a520',
  text: '#1a1208', textMid: '#3d352b', textDim: '#54493b', textFaint: '#6e6252',
  green: '#16a34a', red: '#dc2626',
  cream2: '#f5f0e4',
}

const GoogleGIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path fill="#fff" d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5c-.2 1.2-1 2.3-2.1 3v2.5h3.4c2-1.8 3-4.5 3-7.3z" />
    <path fill="#fff" fillOpacity="0.9" d="M12 22c2.8 0 5.1-.9 6.8-2.5l-3.4-2.5c-.9.6-2.1 1-3.4 1-2.6 0-4.9-1.8-5.7-4.2H2.8v2.6C4.5 19.8 8 22 12 22z" />
    <path fill="#fff" fillOpacity="0.85" d="M6.3 13.8c-.2-.6-.3-1.2-.3-1.8s.1-1.2.3-1.8V7.6H2.8C2.1 9 1.8 10.5 1.8 12s.3 3 1 4.4l3.5-2.6z" />
    <path fill="#fff" d="M12 6c1.5 0 2.9.5 3.9 1.5l2.9-2.9C17.1 2.9 14.8 2 12 2 8 2 4.5 4.2 2.8 7.6l3.5 2.6C7.1 7.8 9.4 6 12 6z" />
  </svg>
)

const FloatingCard = ({ tag, front, back, citation, delay = 0 }) => {
  const [flipped, setFlipped] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setFlipped(true), 1400 + delay)
    return () => clearTimeout(t)
  }, [delay])

  const handleToggle = () => setFlipped(f => !f)
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      handleToggle()
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={flipped}
      aria-label={`Flashcard de exemplo: ${front}. Pressione Enter ou toque para virar.`}
      onClick={handleToggle}
      onKeyDown={handleKeyDown}
      style={{ perspective: '800px', cursor: 'pointer', width: '100%', height: '100%', outline: 'none' }}
    >
      <div style={{
        position: 'relative', transformStyle: 'preserve-3d',
        transition: 'transform 0.6s ease',
        transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
        width: '100%', height: '100%',
      }}>
        <div style={{
          position: 'absolute', inset: 0, backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden',
          background: '#ffffff', border: `1.5px solid ${C.border}`,
          borderRadius: '14px', padding: '14px 16px',
          boxShadow: '0 8px 30px rgba(0,0,0,0.09)',
          display: 'flex', flexDirection: 'column', gap: '6px',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '9px', letterSpacing: '.12em', textTransform: 'uppercase', color: C.textFaint, fontFamily: "'DM Sans', sans-serif", fontWeight: 700 }}>Frente</span>
            {tag && <span style={{ fontSize: '9px', color: C.gold, background: 'rgba(184,134,11,0.1)', padding: '2px 7px', borderRadius: '999px', fontWeight: 600 }}>{tag}</span>}
          </div>
          <div style={{ fontSize: '12.5px', lineHeight: 1.55, color: C.text, fontFamily: "'Lora', Georgia, serif", marginTop: 'auto', marginBottom: 'auto' }}>{front}</div>
        </div>
        <div style={{
          position: 'absolute', inset: 0, backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden',
          transform: 'rotateY(180deg)',
          background: '#fdfaf3', border: '1.5px solid rgba(184,134,11,.35)', borderRadius: '14px', padding: '14px 16px',
          boxShadow: '0 8px 30px rgba(0,0,0,0.09)', display: 'flex', flexDirection: 'column', gap: '6px',
        }}>
          <div style={{ fontSize: '9px', letterSpacing: '.12em', textTransform: 'uppercase', color: C.goldMid, fontFamily: "'DM Sans', sans-serif", fontWeight: 700 }}>Verso</div>
          <div style={{ fontSize: '12px', lineHeight: 1.5, color: C.textMid, fontFamily: "'Lora', Georgia, serif", marginTop: 'auto', marginBottom: 'auto' }}>{back}</div>
          {citation && (
            <div style={{ fontSize: '10px', color: C.gold, fontWeight: 600, borderTop: `1px solid ${C.divider}`, paddingTop: '5px' }}>
              {citation}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const GoogleOAuthBridge = ({ onSuccess, onError, registerTrigger }) => {
  const login = useGoogleLogin({
    onSuccess,
    onError,
    flow: 'implicit',
  })

  useEffect(() => {
    registerTrigger(() => login)
    return () => registerTrigger(null)
  }, [login, registerTrigger])

  return null
}

const LoginScreen = memo(({ onLoginSuccess }) => {
  const [loginLoading, setLoginLoading] = useState(false)
  const [loginError, setLoginError] = useState(null)
  const [accessKey, setAccessKey] = useState('')
  const [devClickCount, setDevClickCount] = useState(0)
  const heroRef = useRef(null)
  const googleLoginTriggerRef = useRef(null)

  const hasDevParam = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dev') === '1'
  const showDevAccess = import.meta.env.DEV || hasDevParam || devClickCount >= 5

  // O client ID é público (vai no bundle). Valores fictícios ou vazios
  // indicam build sem credencial real configurada.
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  const googleConfigured = Boolean(googleClientId) && !/dummy|your-|example|placeholder/i.test(googleClientId)

  const handleGoogleSuccess = useCallback(async (codeResponse) => {
    setLoginLoading(true); setLoginError(null)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: codeResponse.access_token, loginMethod: 'google' }),
      })
      if (!res.ok) throw new Error('Não foi possível entrar. Tente novamente.')
      const data = await res.json()
      onLoginSuccess(data)
    } catch (err) {
      setLoginError(err?.message || 'Não foi possível entrar. Tente novamente.')
      setLoginLoading(false)
    }
  }, [onLoginSuccess])

  const handleGoogleError = useCallback((err) => {
    console.error('[login] Falha no Google OAuth:', err)
    setLoginError('Não foi possível conectar com o Google agora. Tente novamente em instantes.')
    setLoginLoading(false)
  }, [])

  const registerTrigger = useCallback((fn) => {
    googleLoginTriggerRef.current = fn
  }, [])

  const handleLogin = () => {
    if (!googleConfigured || !googleLoginTriggerRef.current) {
      setLoginError('Login com Google temporariamente indisponível neste ambiente. Tente novamente mais tarde.')
      return
    }
    setLoginLoading(true)
    googleLoginTriggerRef.current()
  }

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
      heroRef.current.style.transform = `translateY(${window.scrollY * 0.16}px)`
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <div className="login-screen" style={{ fontFamily: "'DM Sans', sans-serif", background: C.bg, color: C.text, overflowX: 'hidden', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      {googleConfigured && (
        <GoogleOAuthBridge
          onSuccess={handleGoogleSuccess}
          onError={handleGoogleError}
          registerTrigger={registerTrigger}
        />
      )}

      <style>{`
        .login-screen, .login-screen * { box-sizing: border-box; }
        @keyframes fadeUp   { from { opacity:0; transform:translateY(18px) } to { opacity:1; transform:translateY(0) } }
        @keyframes fadeIn   { from { opacity:0 } to { opacity:1 } }
        @keyframes floatA   { 0%,100%{transform:translateY(0) rotate(-2deg)} 50%{transform:translateY(-10px) rotate(-2deg)} }
        @keyframes floatB   { 0%,100%{transform:translateY(0) rotate( 2.5deg)} 50%{transform:translateY(-12px) rotate( 2.5deg)} }
        @keyframes floatC   { 0%,100%{transform:translateY(0) rotate(-1deg)} 50%{transform:translateY(-8px) rotate(-1deg)} }
        @keyframes spin     { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }

        .btn-google { display:inline-flex; align-items:center; justify-content:center; gap:12px; background:linear-gradient(180deg,#b8860b,#9a7209); color:#fff; border:none; border-radius:14px; padding:14px 28px; min-height:48px; font-size:15px; font-weight:600; font-family:'DM Sans',sans-serif; cursor:pointer; box-shadow:0 4px 16px rgba(154,114,9,.28); transition: transform 0.15s, box-shadow 0.15s; }
        .btn-google:hover:not(:disabled) { transform: translateY(-1px); box-shadow:0 6px 22px rgba(154,114,9,.34); }
        .btn-google:active:not(:disabled) { transform: translateY(1px); }
        .nav-btn { background: linear-gradient(180deg,#b8860b,#9a7209); color:#fff; border:none; border-radius:10px; padding:10px 22px; min-height:44px; cursor:pointer; font-family:'DM Sans',sans-serif; font-weight:600; font-size:14px; transition: opacity 0.15s; }
        .nav-btn:hover:not(:disabled) { opacity: 0.92; }
        .feature-card { background: #ffffff; border: 1px solid rgba(0,0,0,0.08); border-radius: 16px; padding: 22px; text-align: left; transition: transform 0.2s, box-shadow 0.2s; box-shadow: 0 4px 14px rgba(0,0,0,0.06); }
        .feature-card:hover { transform: translateY(-3px); box-shadow: 0 12px 28px rgba(0,0,0,0.09); }
        .hero-cards-mobile { display: block; width: 100%; max-width: 360px; margin: 4px auto 0; }
        .hero-cards-desktop { display: none; }
        @media (min-width: 768px) {
          .hero-cards-mobile { display: none; }
          .hero-cards-desktop { display: block; }
        }
      `}</style>

      {/* ── Navbar ── */}
      <nav style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 clamp(16px,4vw,64px)', height: '64px', background: 'rgba(248,247,244,.92)', backdropFilter: 'blur(14px)', borderBottom: '1px solid rgba(0,0,0,0.06)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <BalancaIcon size={28} color={C.goldMid} />
          <span style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: '20px', fontWeight: 700, color: C.text }}>EstudeFlashcards</span>
        </div>
        <button className="nav-btn" onClick={handleLogin} disabled={loginLoading}>{loginLoading ? 'Entrando…' : 'Entrar'}</button>
      </nav>

      {/* ── Hero Section ── */}
      <section style={{ padding: 'clamp(92px,13vh,132px) clamp(16px,5vw,72px) clamp(36px,7vh,72px)', maxWidth: '1200px', width: '100%', margin: '0 auto', position: 'relative' }}>
        <div ref={heroRef} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '40px', flexWrap: 'wrap' }}>

          <div style={{ flex: '1 1 340px', maxWidth: '600px', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'rgba(184,134,11,0.1)', border: '1px solid rgba(184,134,11,0.32)', borderRadius: '999px', padding: '6px 12px', width: 'fit-content', marginBottom: '18px', animation: 'fadeUp 0.5s ease both' }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: C.goldMid, display: 'inline-block' }} />
              <span style={{ fontSize: '11px', letterSpacing: '.08em', textTransform: 'uppercase', color: C.gold, fontWeight: 700 }}>IA para Concursos Públicos e OAB</span>
            </div>

            <h1 style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 'clamp(34px,5.2vw,54px)', fontWeight: 600, lineHeight: 1.08, color: C.text, marginBottom: '16px', animation: 'fadeUp 0.5s ease 0.08s both' }}>
              Memorize o que cai na prova,{' '}
              <span style={{ color: C.gold }}>card por card</span>
            </h1>

            <p style={{ fontSize: 'clamp(14.5px,1.15vw,16.5px)', lineHeight: 1.7, color: C.textDim, fontFamily: "'Lora', Georgia, serif", marginBottom: '24px', maxWidth: '58ch', animation: 'fadeUp 0.5s ease 0.16s both' }}>
              Cole lei seca, informativos STF/STJ ou questões erradas: a IA gera flashcards com fundamentação e repetição espaçada para carreiras Jurídicas, Fiscais, Policiais, Tribunais e Gerais.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'flex-start', animation: 'fadeUp 0.5s ease 0.24s both' }}>
              <button className="btn-google" onClick={handleLogin} disabled={loginLoading}>
                {loginLoading ? (
                  <>
                    <div style={{ width: '18px', height: '18px', border: '2px solid rgba(255,255,255,.4)', borderTop: '2px solid #fff', borderRadius: '50%', animation: 'spin .8s linear infinite' }} />
                    <span>Entrando…</span>
                  </>
                ) : (
                  <>
                    <GoogleGIcon />
                    <span>Entrar com Google — é grátis</span>
                  </>
                )}
              </button>
              {loginError && <div role="alert" style={{ fontSize: '13px', color: C.red, fontWeight: 500 }}>{loginError}</div>}
              <div style={{ fontSize: '12px', color: C.textFaint }}>Sem cartão de crédito · Baralho inicial gratuito incluso</div>
              <div style={{ fontSize: '11px', color: C.textFaint }}>
                Ao continuar, você concorda com os <a href="/termos.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Termos</a> e a <a href="/privacidade.html" target="_blank" rel="noreferrer" style={{ color: C.goldMid }}>Privacidade</a>.
              </div>
            </div>
          </div>

          {/* Mobile interactive demo card */}
          <div className="hero-cards-mobile">
            <div style={{ height: '168px' }}>
              <FloatingCard
                tag="Lei Seca"
                front="A Administração pode anular seus próprios atos ilegais ou apenas revogá-los?"
                back="Pode anular os eivados de ilegalidade (ex tunc) e revogar os convenientes/oportunos (ex nunc)."
                citation="Súmula 473, STF"
                delay={200}
              />
            </div>
            <div style={{ fontSize: '11px', color: C.textFaint, textAlign: 'center', marginTop: '8px' }}>
              toque no card acima para virar ↑
            </div>
          </div>

          {/* Desktop floating interactive cards */}
          <div className="hero-cards-desktop" style={{ flex: '0 0 390px', position: 'relative', height: '420px' }}>
            <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: '280px', height: '280px', borderRadius: '50%', background: 'radial-gradient(circle, rgba(212,165,32,0.12) 0%, transparent 70%)', pointerEvents: 'none' }} />

            <div style={{ position: 'absolute', top: '16px', left: '6px', width: '232px', height: '158px', animation: 'floatA 5s ease-in-out 1s infinite' }}>
              <FloatingCard
                tag="Direito Penal"
                front="O que caracteriza o crime de peculato-desvio?"
                back="Desviar, em proveito próprio ou alheio, bem móvel público de que tem a posse em razão do cargo."
                citation="Art. 312, CP"
              />
            </div>

            <div style={{ position: 'absolute', top: '148px', right: '0', width: '220px', height: '150px', animation: 'floatB 6.5s ease-in-out 0s infinite' }}>
              <FloatingCard
                tag="Jurisprudência"
                front="Qual a responsabilidade civil do Estado por ato comissivo?"
                back="Objetiva (risco administrativo), bastando conduta, dano e nexo causal."
                citation="Art. 37, §6º, CF"
                delay={350}
              />
            </div>

            <div style={{ position: 'absolute', bottom: '12px', left: '28px', width: '216px', height: '138px', animation: 'floatC 4.5s ease-in-out 2s infinite' }}>
              <FloatingCard
                tag="Cebraspe · Cloze"
                front="Antes de verbos no infinitivo, o uso da crase é [vedado / obrigatório]?"
                back="Vedado — não ocorre crase antes de verbo."
                citation="Regra geral de crase"
                delay={650}
              />
            </div>

            <div style={{ position: 'absolute', bottom: '-10px', left: '50%', transform: 'translateX(-50%)', fontSize: '11px', color: C.textFaint, whiteSpace: 'nowrap', animation: 'fadeIn 1s ease 2s both' }}>
              clique nos cards para testar ↑
            </div>
          </div>

        </div>
      </section>

      {/* ── Features Grid ── */}
      <section style={{ padding: '0 clamp(16px,5vw,72px) clamp(40px,7vh,68px)', maxWidth: '1100px', width: '100%', margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <h2 style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 'clamp(22px,3vw,32px)', fontWeight: 600, color: C.text, marginBottom: '6px' }}>Feito para a rotina de quem presta concurso</h2>
          <p style={{ fontSize: '14px', color: C.textDim, fontFamily: "'Lora', Georgia, serif" }}>Menos tempo formatando baralhos, mais tempo retendo o que cai na prova</p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
          {[
            { icon: '⚡', title: 'Modos de IA por Prova', desc: 'Gere cards para Lei Seca (Cloze), Jurisprudência STF/STJ, Caderno de Erros e estilo Cebraspe C/E.' },
            { icon: '🔁', title: 'SRS Inteligente', desc: 'Algoritmo espaçado com reforço na sessão ao errar e foco nas lacunas que você mais esquece.' },
            { icon: '📚', title: 'Multidisciplinar e Anki', desc: 'Direito, Português, RLM, Contabilidade, TI e muito mais — com importação de baralhos do Anki.' },
            { icon: '🎯', title: 'Modo Foco Mobile-First', desc: 'Estude no celular ou PC com gestos, atalhos de teclado, leitura em voz alta (TTS) e metas diárias.' },
          ].map((f, i) => (
            <div key={i} className="feature-card" style={{ animation: `fadeUp 0.5s ease ${0.08 * i}s both` }}>
              <div style={{ fontSize: '26px', marginBottom: '10px' }}>{f.icon}</div>
              <h3 style={{ fontFamily: "'DM Sans', sans-serif", fontSize: '15px', fontWeight: 700, color: C.text, marginBottom: '6px' }}>{f.title}</h3>
              <p style={{ fontSize: '13px', lineHeight: 1.6, color: C.textDim }}>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── CTA Final ── */}
      <section style={{ padding: 'clamp(24px,5vh,44px) clamp(16px,5vw,72px) clamp(40px,6vh,56px)', maxWidth: '720px', width: '100%', margin: '0 auto', textAlign: 'center' }}>
        <h2 style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: 'clamp(22px,3vw,30px)', fontWeight: 600, color: C.text, marginBottom: '10px' }}>Pronto para começar?</h2>
        <p style={{ fontSize: '14px', color: C.textDim, marginBottom: '20px', fontFamily: "'Lora', Georgia, serif" }}>Entre com sua conta Google, carregue o baralho inicial gratuito e comece a revisar em segundos.</p>
        <button className="btn-google" onClick={handleLogin} disabled={loginLoading}>
          <GoogleGIcon />
          <span>{loginLoading ? 'Entrando…' : 'Começar grátis com Google'}</span>
        </button>
      </section>

      {/* ── Footer ── */}
      <footer style={{ marginTop: 'auto', padding: '22px clamp(16px,4vw,64px)', borderTop: '1px solid rgba(0,0,0,0.06)', color: C.textDim }}>
        <div style={{ maxWidth: '1100px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BalancaIcon size={18} color={C.goldMid} />
            <span style={{ fontSize: '13px', fontWeight: 500 }}>EstudeFlashcards</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <a href="/termos.html" target="_blank" rel="noreferrer" style={{ color: C.textFaint, textDecoration: 'none', fontSize: '12px' }}>Termos</a>
            <a href="/privacidade.html" target="_blank" rel="noreferrer" style={{ color: C.textFaint, textDecoration: 'none', fontSize: '12px' }}>Privacidade</a>
            <span
              onClick={() => setDevClickCount((c) => c + 1)}
              style={{ color: C.textFaint, fontSize: '12px', userSelect: 'none' }}
            >
              © {new Date().getFullYear()}
            </span>
            {showDevAccess && (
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
                      padding: '10px 12px',
                      minHeight: '40px',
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
            )}
          </div>
        </div>
      </footer>

    </div>
  )
})

LoginScreen.displayName = 'LoginScreen'
export default LoginScreen
