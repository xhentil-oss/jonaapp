import { Capacitor } from '@capacitor/core'
import { SocialLogin } from '@capgo/capacitor-social-login'

// ── Çelësat nga Google Cloud Console → APIs & Services → Credentials ─────────
// Lëri bosh deri sa t'i krijosh: butoni Google fshihet automatikisht.
// (Këto ID nuk janë sekrete; sekreti nuk duhet kurrë këtu.)
export const GOOGLE_WEB_CLIENT_ID = '160704543223-fbj6tig7nervbo04v2ftkbb7hlggogtf.apps.googleusercontent.com'   // tipi "Web application" (përdoret në web dhe Android)
export const GOOGLE_IOS_CLIENT_ID = '160704543223-jirf0iprulj5c337sb8jajhs350qfnqb.apps.googleusercontent.com'   // tipi "iOS", bundle ID: com.jonaacademy.app

const platform = Capacitor.getPlatform()

export const googleEnabled =
  platform === 'ios' ? !!GOOGLE_IOS_CLIENT_ID : !!GOOGLE_WEB_CLIENT_ID

// Apple kërkon (rregulli 4.8) "Hyr me Apple" kur ofrohet Google në iPhone.
// Në iOS funksionon me Apple ID-në e pajisjes, pa konfigurim shtesë.
export const appleEnabled = platform === 'ios'

let initPromise: Promise<void> | null = null

function init() {
  if (!initPromise) {
    initPromise = SocialLogin.initialize({
      ...(googleEnabled
        ? {
            google: {
              ...(GOOGLE_WEB_CLIENT_ID ? { webClientId: GOOGLE_WEB_CLIENT_ID } : {}),
              ...(platform === 'ios'
                ? {
                    iOSClientId: GOOGLE_IOS_CLIENT_ID,
                    ...(GOOGLE_WEB_CLIENT_ID ? { iOSServerClientId: GOOGLE_WEB_CLIENT_ID } : {}),
                  }
                : {}),
              mode: 'online' as const,
            },
          }
        : {}),
      ...(appleEnabled ? { apple: { redirectUrl: '' } } : {}),
    }).catch(err => {
      initPromise = null
      throw err
    })
  }
  return initPromise
}

// Kur përdoruesi mbyll dritaren vetë, s'duhet të shfaqim gabim.
export function isCancelled(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err).toLowerCase()
  return /cancel|canceled|cancelled|1001|12501|popup_closed|closed by user/.test(msg)
}

export async function googleIdToken(): Promise<string> {
  await init()
  const res = await SocialLogin.login({ provider: 'google', options: {} })
  const r = res.result as { idToken?: string | null }
  if (!r.idToken) throw new Error('Google nuk ktheu token. Provo sërish.')
  return r.idToken
}

export async function appleIdToken(): Promise<{ idToken: string; fullName: string }> {
  await init()
  const res = await SocialLogin.login({ provider: 'apple', options: { scopes: ['name', 'email'] } })
  const r = res.result as { idToken?: string | null; profile?: { givenName: string | null; familyName: string | null } }
  if (!r.idToken) throw new Error('Apple nuk ktheu token. Provo sërish.')
  const fullName = [r.profile?.givenName, r.profile?.familyName].filter(Boolean).join(' ')
  return { idToken: r.idToken, fullName }
}
