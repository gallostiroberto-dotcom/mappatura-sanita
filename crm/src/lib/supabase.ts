import { createClient } from '@supabase/supabase-js'

/**
 * I link inviati via email (conferma indirizzo, recupero password) riportano all'app con i token
 * nel frammento dell'URL. L'app usa HashRouter, quindi il frammento viene letto qui, prima del
 * router, e poi ripulito: la sessione viene impostata in modo esplicito.
 */
function readAuthFragment() {
  if (typeof window === 'undefined') return null
  const raw = window.location.hash.replace(/^#\/?/, '')
  if (!/(^|&)(access_token|error_description)=/.test(raw)) return null
  const p = new URLSearchParams(raw)
  window.history.replaceState(null, '', window.location.pathname + window.location.search + '#/')
  return {
    access_token: p.get('access_token'),
    refresh_token: p.get('refresh_token'),
    type: p.get('type'),
    error: p.get('error_description'),
  }
}

const fragment = readAuthFragment()

/** Vero quando l'utente arriva dal link di recupero: l'app chiede subito la nuova password. */
export const arrivedFromRecovery = (fragment?.type === 'recovery' || fragment?.type === 'invite') && !!fragment.access_token

/** Errore riportato dal link email (per esempio link scaduto o già usato). */
export const authLinkError = fragment?.error
  ? 'Il link non è più valido o è già stato utilizzato. Richiederne uno nuovo.'
  : null

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY as string

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  { auth: { detectSessionInUrl: false } },
)

/** Sessione ricavata dal link email, se presente: va attesa prima di leggere la sessione corrente. */
export const linkSession: Promise<unknown> =
  fragment?.access_token && fragment.refresh_token
    ? supabase.auth.setSession({ access_token: fragment.access_token, refresh_token: fragment.refresh_token })
    : Promise.resolve()

/** Indirizzo a cui i link email devono riportare l'utente. */
export const appUrl = () => window.location.origin + window.location.pathname

export const MIN_PASSWORD = 10

/** Legge tutte le righe di una query superando il limite di 1.000 righe per richiesta. */
export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  page = 1000,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += page) {
    const { data, error } = await build(from, from + page - 1)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < page) return out
  }
}
