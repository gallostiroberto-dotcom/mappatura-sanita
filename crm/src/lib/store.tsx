import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { arrivedFromRecovery, fetchAll, linkSession, supabase } from './supabase'
import type { Activity, ActivityType, Deal, Profile, Row, Rule, Stage, StageChange, Task } from './types'

const ROW_COLS =
  'id,denominazione,comune,provincia,regione,perimetro,tipo_cat,regime_cat,tier,fatturato,utile,ebitda,contendibilita,gruppo,msk,' +
  'deal:deals(id,company_id,stage,stage_since,priority,owner_id,note,next_action,next_action_due,probability,ev_offerta,ebitda_normalizzato,pfn,referente,docs)'

const isoDaysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString()

interface Store {
  session: Session | null
  profile: Profile | null
  booting: boolean
  loading: boolean
  /** Vero dopo l'arrivo dal link di recupero, finché non viene impostata la nuova password. */
  recovery: boolean
  endRecovery: () => void
  error: string | null
  profiles: Profile[]
  stages: Stage[]
  rows: Row[]
  tasks: Task[]
  activities: Activity[]
  history: StageChange[]
  rules: Rule[]
  canWrite: boolean
  isAdmin: boolean
  stageMap: Map<string, Stage>
  rowMap: Map<string, Row>
  userName: (id: string | null | undefined) => string
  reload: () => Promise<void>
  refreshTasks: () => Promise<void>
  updateDeal: (companyId: string, patch: Partial<Deal>) => Promise<string | null>
  addActivity: (a: { company_id: string; type: ActivityType; occurred_at: string; esito: number | null; testo: string }) => Promise<string | null>
  addTask: (t: { company_id: string; title: string; kind: Task['kind']; due_date: string; assignee_id: string | null }) => Promise<string | null>
  setTaskDone: (id: string, done: boolean) => Promise<void>
  removeTask: (id: string) => Promise<void>
  setRules: (r: Rule[]) => void
  setStages: (s: Stage[]) => void
  setProfiles: (p: Profile[]) => void
}

const Ctx = createContext<Store | null>(null)
export const useStore = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error('StoreProvider mancante')
  return s
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [booting, setBooting] = useState(true)
  const [loading, setLoading] = useState(false)
  const [recovery, setRecovery] = useState(arrivedFromRecovery)
  const [error, setError] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [stages, setStages] = useState<Stage[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [activities, setActivities] = useState<Activity[]>([])
  const [history, setHistory] = useState<StageChange[]>([])
  const [rules, setRules] = useState<Rule[]>([])

  useEffect(() => {
    void linkSession.then(() => supabase.auth.getSession()).then(({ data }) => { setSession(data.session); if (!data.session) setBooting(false) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const uid = session?.user.id ?? null

  const refreshTasks = useCallback(async () => {
    const data = await fetchAll<Task>((a, b) =>
      supabase.from('tasks').select('id,company_id,title,kind,due_date,assignee_id,done_at,source,created_at')
        .or(`done_at.is.null,done_at.gte.${isoDaysAgo(120)}`).order('due_date').order('id').range(a, b))
    setTasks(data)
  }, [])

  const reload = useCallback(async () => {
    if (!uid) return
    setLoading(true); setError(null)
    try {
      const { data: me, error: e1 } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle()
      if (e1) throw new Error(e1.message)
      setProfile(me as Profile | null)
      if (!me || (me as Profile).role === 'pending') return
      const [p, s, r, ru, act, hist] = await Promise.all([
        fetchAll<Profile>((a, b) => supabase.from('profiles').select('*').order('created_at').range(a, b)),
        fetchAll<Stage>((a, b) => supabase.from('pipeline_stages').select('*').order('position').range(a, b)),
        fetchAll<Row & { deal: Deal | null }>((a, b) => supabase.from('companies').select(ROW_COLS).order('id').range(a, b)),
        fetchAll<Rule>((a, b) => supabase.from('automation_rules').select('*').order('created_at').range(a, b)),
        fetchAll<Activity>((a, b) => supabase.from('activities').select('id,company_id,type,occurred_at,esito,testo,author_id,author_name')
          .gte('occurred_at', isoDaysAgo(120)).order('occurred_at', { ascending: false }).order('id').range(a, b)),
        fetchAll<StageChange>((a, b) => supabase.from('stage_history').select('*').order('changed_at', { ascending: false }).order('id').range(a, b)),
      ])
      setProfiles(p); setStages(s); setRules(ru); setActivities(act); setHistory(hist)
      setRows(r.filter((x): x is Row => x.deal != null))
      await refreshTasks()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false); setBooting(false)
    }
  }, [uid, refreshTasks])

  useEffect(() => {
    if (uid) void reload()
    else { setProfile(null); setRows([]) }
  }, [uid, reload])

  const stageMap = useMemo(() => new Map(stages.map(s => [s.key, s])), [stages])
  const rowMap = useMemo(() => new Map(rows.map(r => [r.id, r])), [rows])
  const nameMap = useMemo(() => new Map(profiles.map(p => [p.id, p.full_name || p.email])), [profiles])
  const userName = useCallback((id: string | null | undefined) => (id ? nameMap.get(id) ?? 'Utente rimosso' : 'Non assegnato'), [nameMap])

  const updateDeal = useCallback(async (companyId: string, patch: Partial<Deal>) => {
    const prev = rows.find(r => r.id === companyId)
    if (!prev) return 'Struttura non trovata'
    const stageChanged = patch.stage != null && patch.stage !== prev.deal.stage
    // aggiornamento ottimistico, ripristinato in caso di errore
    setRows(rs => rs.map(r => (r.id === companyId ? { ...r, deal: { ...r.deal, ...patch, ...(stageChanged ? { stage_since: new Date().toISOString() } : {}) } } : r)))
    const { data, error } = await supabase.from('deals').update(patch).eq('company_id', companyId).select().single()
    if (error) {
      setRows(rs => rs.map(r => (r.id === companyId ? prev : r)))
      return error.message
    }
    setRows(rs => rs.map(r => (r.id === companyId ? { ...r, deal: data as Deal } : r)))
    if (stageChanged) {
      setHistory(h => [{ id: -Date.now(), company_id: companyId, from_stage: prev.deal.stage, to_stage: patch.stage!, changed_by: uid, changed_at: new Date().toISOString() }, ...h])
      await refreshTasks() // le automazioni possono aver creato nuovi task
    }
    return null
  }, [rows, uid, refreshTasks])

  const addActivity: Store['addActivity'] = useCallback(async a => {
    const { data, error } = await supabase.from('activities')
      .insert({ ...a, author_id: uid, author_name: profile?.full_name || profile?.email || null })
      .select('id,company_id,type,occurred_at,esito,testo,author_id,author_name').single()
    if (error) return error.message
    setActivities(xs => [data as Activity, ...xs])
    return null
  }, [uid, profile])

  const addTask: Store['addTask'] = useCallback(async t => {
    const { error } = await supabase.from('tasks').insert({ ...t, created_by: uid })
    if (error) return error.message
    await refreshTasks()
    return null
  }, [uid, refreshTasks])

  const setTaskDone = useCallback(async (id: string, done: boolean) => {
    const done_at = done ? new Date().toISOString() : null
    setTasks(ts => ts.map(t => (t.id === id ? { ...t, done_at } : t)))
    const { error } = await supabase.from('tasks').update({ done_at }).eq('id', id)
    if (error) { setError(error.message); await refreshTasks() }
  }, [refreshTasks])

  const removeTask = useCallback(async (id: string) => {
    const { error } = await supabase.from('tasks').delete().eq('id', id)
    if (error) setError(error.message)
    else setTasks(ts => ts.filter(t => t.id !== id))
  }, [])

  const role = profile?.role
  const value: Store = {
    session, profile, booting, loading, recovery, endRecovery: () => setRecovery(false), error, profiles, stages, rows, tasks, activities, history, rules,
    canWrite: role === 'admin' || role === 'member', isAdmin: role === 'admin',
    stageMap, rowMap, userName, reload, refreshTasks, updateDeal, addActivity, addTask, setTaskDone, removeTask,
    setRules, setStages, setProfiles,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
