import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import { ChevronLeftIcon, LockIcon, CreditCardIcon } from '../components/Icons'
import { fetchCourse, fetchEnrollments, fetchSubscription, createCheckoutSession, type ApiCourse } from '../services/api'
import { useAuth } from '../context/AuthContext'

const subPlanIds: Record<string, number> = { 'sub-mujor': 1, 'sub-vjetor': 2 }

const subPlans: Record<string, { emri: string; cmimi: string; periudha: string; desc: string }> = {
  'sub-mujor': { emri: 'Abonim Mujor', cmimi: '€9.99', periudha: '/muaj', desc: 'Akses i plotë në të gjitha kurset premium' },
  'sub-vjetor': { emri: 'Abonim Vjetor', cmimi: '€59.99', periudha: '/vit', desc: 'Akses i plotë — kursej 50% krahasuar me mujor' },
}

type Stage = 'idle' | 'redirecting' | 'waiting' | 'checking' | 'success' | 'pending' | 'canceled' | 'error'

export default function CheckoutScreen() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { refreshEnrollments } = useAuth()

  const isSub = id?.startsWith('sub-') ?? false
  const subPlan = isSub ? subPlans[id!] ?? subPlans['sub-vjetor'] : null
  const [course, setCourse] = useState<ApiCourse | null>(null)
  const [stage, setStage] = useState<Stage>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const checkingRef = useRef(false)

  useEffect(() => {
    if (!isSub && id) fetchCourse(Number(id)).then(setCourse).catch(console.error)
  }, [id, isSub])

  const price = isSub ? subPlan!.cmimi : (course?.price ?? '€0')
  const itemTitle = isSub ? subPlan!.emri : (course?.title ?? '')

  // Stripe e konfirmon pagesën te serveri (webhook) — kontrollojmë disa herë derisa aksesi të shfaqet
  const checkAccess = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true
    setStage('checking')
    try {
      for (let i = 0; i < 8; i++) {
        const hasAccess = isSub
          ? (await fetchSubscription().catch(() => null))?.status === 'aktiv'
          : (await fetchEnrollments().catch(() => [])).some(e => String(e.id) === String(id))
        if (hasAccess) {
          await refreshEnrollments()
          setStage('success')
          return
        }
        await new Promise(r => setTimeout(r, 2000))
      }
      setStage('pending')
    } finally {
      checkingRef.current = false
    }
  }, [id, isSub, refreshEnrollments])

  // Web: Stripe kthen te /checkout/:id?status=success|cancel
  useEffect(() => {
    const status = searchParams.get('status')
    if (status === 'success') checkAccess()
    else if (status === 'cancel') setStage('canceled')
  }, [searchParams, checkAccess])

  // Aplikacioni mobil: kur përdoruesi mbyll dritaren e pagesës, kontrollojmë aksesin
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const handle = Browser.addListener('browserFinished', () => { checkAccess() })
    return () => { handle.then(h => h.remove()) }
  }, [checkAccess])

  const handlePay = async () => {
    setStage('redirecting')
    setErrorMsg('')
    try {
      const { url } = await createCheckoutSession(isSub ? { plan_id: subPlanIds[id!] ?? 2 } : { course_id: course!.id })
      if (Capacitor.isNativePlatform()) {
        setStage('waiting')
        await Browser.open({ url, presentationStyle: 'popover' })
      } else {
        window.location.href = url
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Pagesa nuk mund të niste')
      setStage('error')
    }
  }

  if (!isSub && !course) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)' }}>
      <p style={{ color: 'var(--text-muted)' }}>Duke ngarkuar...</p>
    </div>
  )

  if (stage === 'success') {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 24px', textAlign: 'center' }}>
        <div style={{ width: 80, height: 80, borderRadius: '50%', background: 'linear-gradient(135deg, #4A9B6F, #3a8a5f)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px', boxShadow: '0 8px 24px rgba(74,155,111,0.3)' }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 10 }}>{isSub ? 'Abonimi u aktivizua!' : 'Pagesa u krye!'}</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: 15, marginBottom: 8, lineHeight: 1.6 }}>{isSub ? 'Mirë se erdhe! Ke akses të plotë në të gjitha kurset premium.' : 'Faleminderit! Keni blerë me sukses kursin:'}</p>
        <p style={{ color: 'var(--primary)', fontSize: 15, fontWeight: 700, marginBottom: 32, lineHeight: 1.4 }}>{itemTitle}</p>
        <button className="btn btn-primary btn-full" style={{ padding: '16px' }} onClick={() => isSub ? navigate('/courses') : navigate(`/course/${course!.id}`)}>
          {isSub ? 'Shfleto Kurset' : 'Shko te Kursi'}
        </button>
        <button onClick={() => navigate('/home')} style={{ marginTop: 14, background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 14, cursor: 'pointer' }}>Kthehu në Kryefaqe</button>
      </div>
    )
  }

  const busy = stage === 'redirecting' || stage === 'checking'
  const notice: Partial<Record<Stage, { text: string; color: string }>> = {
    waiting: { text: 'Përfundo pagesën në dritaren e Stripe. Pasi ta mbyllësh, do të kontrollojmë pagesën automatikisht.', color: 'var(--text-secondary)' },
    pending: { text: 'Nuk e morëm ende konfirmimin e pagesës. Nëse e ke paguar, prit pak dhe shtyp "Kontrollo pagesën".', color: '#B7791F' },
    canceled: { text: 'Pagesa u anulua. Nuk u tarifua asgjë.', color: 'var(--text-secondary)' },
    error: { text: errorMsg, color: '#C0392B' },
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-secondary)', paddingBottom: 40 }}>

      {/* Header */}
      <div style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border)', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 12, position: 'sticky', top: 'env(safe-area-inset-top)', zIndex: 10, boxShadow: '0 1px 8px rgba(28,23,20,0.06)' }}>
        <button onClick={() => navigate(-1)} style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--bg-secondary)', border: '1px solid var(--border)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-primary)', flexShrink: 0 }}>
          <ChevronLeftIcon size={18} strokeWidth={2} />
        </button>
        <h2 style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>Pagesa</h2>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5, color: '#4A9B6F', fontSize: 12, fontWeight: 600 }}>
          <LockIcon size={13} color="#4A9B6F" strokeWidth={2} /> Pagesë e sigurt
        </div>
      </div>

      <div style={{ padding: '20px' }}>

        {/* Order summary */}
        <div style={{ background: 'var(--bg-primary)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)', padding: '14px', marginBottom: 20, boxShadow: 'var(--shadow-card)', display: 'flex', gap: 12, alignItems: 'center' }}>
          {isSub ? (
            <div style={{ width: 56, height: 56, borderRadius: 14, background: 'linear-gradient(145deg, #5C3317 0%, #7A4F2D 50%, #A0673A 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: '0 4px 14px rgba(122,79,45,0.4)' }}>
              <svg width="26" height="22" viewBox="0 0 26 22" fill="none">
                <path d="M2 17.5L5 6L9.5 12L13 2L16.5 12L21 6L24 17.5H2Z" fill="white" fillOpacity="0.95"/>
                <rect x="2" y="19" width="22" height="2.5" rx="1.25" fill="rgba(255,255,255,0.6)"/>
              </svg>
            </div>
          ) : (
            <div style={{ width: 56, height: 56, borderRadius: 10, overflow: 'hidden', flexShrink: 0 }}>
              <img src={course!.image} alt={course!.title} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center top' }} />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.35, marginBottom: 2, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{itemTitle}</p>
            <p style={{ fontSize: 11, color: 'var(--text-muted)' }}>{isSub ? subPlan!.desc : course!.instructor}</p>
            {isSub && <p style={{ fontSize: 10, color: '#4A9B6F', fontWeight: 600, marginTop: 2 }}>Ripërtërihet automatikisht {subPlan!.periudha}</p>}
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <p style={{ fontSize: 20, fontWeight: 800, color: 'var(--primary)' }}>{price}</p>
            {isSub && <p style={{ fontSize: 10, color: 'var(--text-muted)' }}>{subPlan!.periudha}</p>}
          </div>
        </div>

        {/* Stripe info */}
        <div style={{ background: 'var(--bg-primary)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)', padding: '16px', marginBottom: 20, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(99,91,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <CreditCardIcon size={20} color="#635BFF" strokeWidth={1.8} />
          </div>
          <div>
            <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Paguaj me kartë përmes Stripe</p>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.55, margin: 0 }}>
              Visa, Mastercard, Apple Pay dhe Google Pay. Të dhënat e kartës futen te Stripe dhe nuk ruhen nga Jona Academy.
            </p>
          </div>
        </div>

        {notice[stage] && (
          <p style={{ fontSize: 13, color: notice[stage]!.color, lineHeight: 1.55, marginBottom: 16, textAlign: 'center' }}>{notice[stage]!.text}</p>
        )}

        {/* Total */}
        <div style={{ background: 'rgba(122,79,45,0.06)', border: '1px solid rgba(122,79,45,0.15)', borderRadius: 'var(--radius-md)', padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <span style={{ fontSize: 15, color: 'var(--text-secondary)' }}>Total</span>
          <span style={{ fontSize: 22, fontWeight: 800, color: 'var(--primary)' }}>{price}</span>
        </div>

        <button
          className="btn btn-primary btn-full"
          style={{ padding: '17px', fontSize: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: busy ? 0.7 : 1 }}
          onClick={stage === 'waiting' || stage === 'pending' ? checkAccess : handlePay}
          disabled={busy}
        >
          {busy ? (
            <>
              <div style={{ width: 18, height: 18, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
              {stage === 'checking' ? 'Duke kontrolluar pagesën...' : 'Duke hapur Stripe...'}
            </>
          ) : stage === 'waiting' || stage === 'pending' ? (
            'Kontrollo pagesën'
          ) : (
            <>
              <LockIcon size={15} color="white" strokeWidth={2.2} />
              Paguaj {price}
            </>
          )}
        </button>

        {(stage === 'waiting' || stage === 'pending') && (
          <button onClick={handlePay} style={{ display: 'block', margin: '14px auto 0', background: 'none', border: 'none', color: 'var(--primary)', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
            Hap përsëri pagesën
          </button>
        )}

        <p style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-muted)', marginTop: 14, lineHeight: 1.6 }}>
          Pagesat procesohen në mënyrë të sigurt nga Stripe.
        </p>
      </div>
    </div>
  )
}
