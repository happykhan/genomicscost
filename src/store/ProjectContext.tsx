import React, { createContext, useContext, useState, useMemo, useCallback, useRef, useEffect } from 'react'
import type { Project, SequencerConfig, CostBreakdown, ConsumableWorkflowStep } from '../types'
import { calculateCosts } from '../lib/calculations'
import { createDefaultProject, createDefaultCloudItems, createDefaultInhouseItems, createDefaultEquipment, buildFilteredConsumables, isConsumablesAtDefaults } from '../lib/defaults'
import { getEffectiveCatalogue } from '../lib/catalogue'
import LZString from 'lz-string'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'

const STORAGE_KEY = 'genomicscost-projects'
const DRAFT_KEY = 'genomicscost-tab-draft'

interface ProjectContextValue {
  project: Project
  updateProject: (patch: Partial<Project>) => void
  updateSequencer: (index: number, patch: Partial<SequencerConfig>) => void
  costs: CostBreakdown
  savedProjects: Project[]
  saveProject: () => void
  dirty: boolean
  saveFailed: boolean
  draftReady: boolean
  savedAt?: number
  loadProject: (id: string, duplicate?: boolean) => boolean
  loadProjectFromData: (data: unknown) => boolean
  deleteProject: (id: string) => void
  newProject: () => boolean
}

const ProjectContext = createContext<ProjectContextValue | null>(null)

// ── Migration: handle old saved projects ────────────────────────────────────
function migrateProject(raw: unknown): Project {
  const p = raw as Record<string, unknown>
  // Reject unrelated files before migration can manufacture defaults for them.
  const records = (value: unknown) => Array.isArray(value) && value.every(
    item => item !== null && typeof item === 'object' && !Array.isArray(item),
  )
  if (!p || typeof p.id !== 'string' || !p.id || typeof p.name !== 'string' ||
      !p.bioinformatics || typeof p.bioinformatics !== 'object' || Array.isArray(p.bioinformatics) ||
      !['equipment', 'consumables', 'personnel', 'facility', 'transport', 'qms'].every(key => records(p[key])) ||
      !(records(p.pathogens) || typeof p.pathogenName === 'string') ||
      !(records(p.sequencers) || (p.sequencer && typeof p.sequencer === 'object'))) {
    throw new Error('Invalid project structure')
  }

  // Migrate old single-pathogen fields to pathogens array
  if (!p.pathogens && p.pathogenName !== undefined) {
    p.pathogens = [{
      pathogenName: (p.pathogenName as string) || 'Unknown',
      pathogenType: (p.pathogenType as string) || 'bacterial',
      genomeSizeMb: (p.genomeSizeMb as number) || 5,
      samplesPerYear: (p.samplesPerYear as number) || 100,
    }]
  }
  // Ensure pathogens is always an array
  if (!Array.isArray(p.pathogens) || p.pathogens.length === 0) {
    p.pathogens = [{
      pathogenName: 'SARS-CoV-2',
      pathogenType: 'viral',
      genomeSizeMb: 0.03,
      samplesPerYear: 200,
    }]
  }

  if (!p.sequencers && p.sequencer) {
    const oldSeq = p.sequencer as SequencerConfig
    p.sequencers = [{
      ...oldSeq,
      controlsPerRun: 2,
      enabled: true,
      label: 'Sequencer 1',
      captureAll: false,
      minReadsPerSample: 100_000,
    }]
    delete p.sequencer
  }
  // Ensure sequencers is always an array
  if (!Array.isArray(p.sequencers) || p.sequencers.length === 0) {
    p.sequencers = [createDefaultProject().sequencers[0]]
  }
  // Ensure each sequencer has the new fields (spread first so explicit values win over defaults)
  p.sequencers = (p.sequencers as SequencerConfig[]).map((s, i) => {
    const merged = { ...s }
    if (merged.controlsPerRun === undefined) merged.controlsPerRun = 2
    if (merged.enabled === undefined) merged.enabled = true
    if (!merged.label) merged.label = i === 0 ? 'Sequencer 1' : `Sequencer ${i + 1}`
    if (merged.captureAll === undefined) merged.captureAll = false
    if (merged.minReadsPerSample === undefined) merged.minReadsPerSample = 100_000
    if (!Array.isArray(merged.assignments)) merged.assignments = []
    return merged
  })

  // Feature 8: backfill assignments if none exist on any sequencer
  const seqs = p.sequencers as SequencerConfig[]
  const pathogensList = p.pathogens as Array<{ samplesPerYear: number }>
  const anyHasAssignments = seqs.some(s => Array.isArray(s.assignments) && s.assignments.length > 0)
  if (!anyHasAssignments && pathogensList.length > 0) {
    // Put all pathogens' full samplesPerYear on the first enabled sequencer
    const firstEnabled = seqs.findIndex(s => s.enabled)
    if (firstEnabled >= 0) {
      seqs[firstEnabled].assignments = pathogensList.map((pat, idx) => ({
        pathogenIndex: idx,
        samples: pat.samplesPerYear ?? 0,
      }))
    }
  }

  // Migrate per-person trainingCostUsd to group-level trainingGroupCostUsd
  if (p.trainingGroupCostUsd === undefined) {
    let groupTraining = 5000
    if (Array.isArray(p.personnel)) {
      const personnelArr = p.personnel as Array<Record<string, unknown>>
      const sum = personnelArr.reduce((acc, person) => acc + ((person.trainingCostUsd as number) ?? 0), 0)
      if (sum > 0) groupTraining = sum
    }
    p.trainingGroupCostUsd = groupTraining
  }
  // Strip per-person trainingCostUsd (no longer used in calculations)
  if (Array.isArray(p.personnel)) {
    p.personnel = (p.personnel as Array<Record<string, unknown>>).map(person => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { trainingCostUsd: _legacy, ...rest } = person
      return rest
    })
  }

  // Ensure adminCostPct exists
  if (p.adminCostPct === undefined) {
    p.adminCostPct = 0
  }

  // Ensure facilityPctSequencing exists (migrate from per-item pctSequencing: use first item's value or 50)
  if ((p as Record<string, unknown>).facilityPctSequencing === undefined) {
    const facilityArr = p.facility as Array<{ pctSequencing?: number }> | undefined
    const firstPct = facilityArr?.[0]?.pctSequencing
    ;(p as Record<string, unknown>).facilityPctSequencing = firstPct ?? 100
  }

  // Ensure equipment has lifespanYears
  if (Array.isArray(p.equipment)) {
    p.equipment = (p.equipment as Array<Record<string, unknown>>).map(eq => ({
      lifespanYears: (eq.category as string) === 'sequencing_platform' ? 10 : 5,
      ...eq,
    }))
  }

  // Ensure all lab equipment items are present (pre-populate from catalogue if missing)
  if (Array.isArray(p.equipment)) {
    const equipArr = p.equipment as Array<Record<string, unknown>>
    const hasLabEquipment = equipArr.some(e => e.category === 'lab_equipment')
    if (!hasLabEquipment) {
      const catalogue = getEffectiveCatalogue()
      const defaultLabEquip = createDefaultEquipment(catalogue)
      p.equipment = [...equipArr, ...defaultLabEquip]
    }
  }

  // Migrate old BioinformaticsConfig (flat fields) to new structure with cloudItems/inhouseItems
  if (p.bioinformatics) {
    const bio = p.bioinformatics as Record<string, unknown>
    if (!bio.type) bio.type = 'hybrid'
    if (!Array.isArray(bio.cloudItems)) {
      bio.cloudItems = createDefaultCloudItems()
      // If old config had a cloud platform and cost, enable that item
      if (bio.cloudPlatform && (bio.costPerSampleUsd as number) > 0) {
        const items = bio.cloudItems as Array<Record<string, unknown>>
        const match = items.find(item => (item.name as string) === bio.cloudPlatform)
        if (match) {
          match.pricePerUnit = bio.costPerSampleUsd
          match.quantity = 1
          match.enabled = true
        }
      }
    }
    if (!Array.isArray(bio.inhouseItems)) {
      bio.inhouseItems = createDefaultInhouseItems()
      // If old config had an annual server cost, enable the first in-house item with that cost
      if ((bio.annualServerCostUsd as number) > 0) {
        const items = bio.inhouseItems as Array<Record<string, unknown>>
        if (items.length > 0) {
          items[0].pricePerUnit = bio.annualServerCostUsd
          items[0].enabled = true
        }
      }
    }
  }

  // Ensure facility has the 12 standard items (for existing projects, keep their rows)
  if (!Array.isArray(p.facility) || (p.facility as unknown[]).length === 0) {
    p.facility = createDefaultProject().facility
  }

  // Migrate consumable workflow?: string to workflows?: Record<step, boolean>
  if (Array.isArray(p.consumables)) {
    const VALID_STEPS: ConsumableWorkflowStep[] = [
      'sample_receipt', 'nucleic_acid_extraction', 'pcr_testing', 'ngs_library_preparation', 'sequencing',
    ]
    p.consumables = (p.consumables as Array<Record<string, unknown>>).map(c => {
      // Already migrated — has workflows object and no old workflow string
      if (c.workflows && typeof c.workflows === 'object' && !Array.isArray(c.workflows)) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { workflow: _old, ...rest } = c
        return rest
      }
      // Has old workflow string — convert it
      if (typeof c.workflow === 'string' && VALID_STEPS.includes(c.workflow as ConsumableWorkflowStep)) {
        const { workflow: oldWf, ...rest } = c
        return { ...rest, workflows: { [oldWf as string]: true } }
      }
      // No workflow field at all — leave as-is (no workflows set)
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { workflow: _discard, ...rest } = c
      return rest
    })
  }

  // Existing projects get an empty fixedConsumables array (they keep their per-sample consumables)
  if (!Array.isArray(p.fixedConsumables)) {
    p.fixedConsumables = []
  }

  // WHO methodology defaults for existing projects
  if (typeof p.maintenancePct !== 'number') p.maintenancePct = 15
  if (typeof p.incidentalsPct !== 'number') p.incidentalsPct = 7

  const result = p as unknown as Project
  if (!records(result.bioinformatics.cloudItems) || !records(result.bioinformatics.inhouseItems) ||
      !records(result.fixedConsumables) ||
      result.pathogens.some(ph => typeof ph.pathogenName !== 'string' || !Number.isFinite(ph.samplesPerYear)) ||
      result.sequencers.some(s => typeof s.reagentKitName !== 'string' || !records(s.assignments)) ||
      result.equipment.some(e => typeof e.name !== 'string')) {
    throw new Error('Invalid project rows')
  }
  return result
}

function readProjects(): Project[] {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (raw === null) return []
  return (JSON.parse(raw) as unknown[]).map(migrateProject)
}

function clearDraft() {
  try { sessionStorage.removeItem(DRAFT_KEY) } catch { /* Storage disabled */ }
}

export let shareProjectLoaded = false

function loadInitialProject(): Project {
  try {
    const hash = window.location.hash
    const match = hash.match(/^#share=(.+)$/)
    if (match) {
      // Try lz-string first (new format), fall back to btoa (legacy links)
      let decoded: unknown
      try {
        const raw = LZString.decompressFromEncodedURIComponent(match[1])
        if (!raw) throw new Error('Not a compressed link')
        decoded = JSON.parse(raw)
      } catch {
        decoded = JSON.parse(decodeURIComponent(escape(atob(match[1]))))
      }
      const shared = migrateProject(decoded)
      shareProjectLoaded = true
      return shared
    }
  } catch { /* malformed share URL — fall through */ }
  try {
    const draft = sessionStorage.getItem(DRAFT_KEY)
    if (draft) return migrateProject(JSON.parse(draft))
  } catch { /* Tab storage unavailable */ }
  return migrateProject(createDefaultProject())
}

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const [project, setProject] = useState<Project>(loadInitialProject)
  const { t } = useTranslation()
  const [savedProjects, setSavedProjects] = useState<Project[]>(() => {
    try { return readProjects() } catch { return [] }
  })
  const [checkpoint, setCheckpoint] = useState<Project | null>(() => {
    try { if (!shareProjectLoaded && sessionStorage.getItem(DRAFT_KEY)) return null } catch { /* unavailable */ }
    return project
  })
  const [draft, setDraft] = useState<Project | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const dirty = project !== checkpoint
  const draftReady = dirty && draft === project
  const savedAt = savedProjects.find(p => p.id === project.id)?.savedAt

  // A temporary tab copy survives reloads without overwriting a named checkpoint.
  useEffect(() => {
    if (!dirty) return
    function writeDraft() {
      try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(project))
        setDraft(project)
      } catch { /* Keep the unload guard active when tab storage fails. */ }
    }
    const timer = window.setTimeout(writeDraft, 150)
    window.addEventListener('pagehide', writeDraft)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', writeDraft)
    }
  }, [dirty, project])

  useEffect(() => {
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useEffect(() => {
    if (shareProjectLoaded && window.location.hash.startsWith('#share=')) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  const costs = useMemo(() => calculateCosts(project), [project])

  // Build a fingerprint of pathogen types and enabled sequencer platforms
  // to detect when the consumable filter inputs change.
  const getFilterKey = useCallback((p: Project) => {
    const ptKey = p.pathogens.map(pat => pat.pathogenType).sort().join(',')
    const plKey = p.sequencers
      .filter(s => s.enabled)
      .map(s => s.platformId)
      .sort()
      .join(',')
    return `${ptKey}|${plKey}`
  }, [])

  const prevFilterKeyRef = useRef(getFilterKey(project))

  const updateProject = useCallback((patch: Partial<Project>) => {
    setProject(prev => {
      const next = { ...prev, ...patch }

      // Auto-populate consumables when pathogen types or sequencer platforms change,
      // but only if the user hasn't manually customised their consumables.
      const prevKey = prevFilterKeyRef.current
      const nextKey = getFilterKey(next)
      if (prevKey !== nextKey && isConsumablesAtDefaults(next.consumables)) {
        prevFilterKeyRef.current = nextKey
        return { ...next, consumables: buildFilteredConsumables(next.pathogens, next.sequencers) }
      }
      prevFilterKeyRef.current = nextKey
      return next
    })
  }, [getFilterKey])

  const updateSequencer = useCallback((index: number, patch: Partial<SequencerConfig>) => {
    setProject(prev => {
      const nextSeqs = prev.sequencers.map((s, i) => i === index ? { ...s, ...patch } : s)
      const next = { ...prev, sequencers: nextSeqs }

      // Also check for consumable auto-populate on sequencer changes
      const prevKey = prevFilterKeyRef.current
      const nextKey = getFilterKey(next)
      if (prevKey !== nextKey && isConsumablesAtDefaults(next.consumables)) {
        prevFilterKeyRef.current = nextKey
        return { ...next, consumables: buildFilteredConsumables(next.pathogens, next.sequencers) }
      }
      prevFilterKeyRef.current = nextKey
      return next
    })
  }, [getFilterKey])

  // Read again before writing so a stale tab cannot discard unrelated saves.
  function persist(id: string, replacement?: Project) {
    const next = readProjects().filter(p => p.id !== id)
    if (replacement) next.unshift(replacement)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    setSavedProjects(next)
  }

  function saveProject() {
    try {
      persist(project.id, { ...project, savedAt: Date.now() })
    } catch {
      setSaveFailed(true)
      toast.error(t('save_failed'))
      return
    }
    setCheckpoint(project)
    setSaveFailed(false)
    clearDraft()
    toast.success(t('toast_project_saved'))
  }

  function replaceProject(next: Project, edited = false) {
    if (dirty && !window.confirm(t('discard_changes'))) return false
    clearDraft()
    prevFilterKeyRef.current = getFilterKey(next)
    setSaveFailed(false)
    setCheckpoint(edited ? null : next)
    setProject(next)
    return true
  }

  function loadProject(id: string, duplicate = false) {
    const found = savedProjects.find(p => p.id === id)
    if (!found) return false
    if (!duplicate) return replaceProject(found)
    return replaceProject({
      ...found, id: createDefaultProject().id, savedAt: undefined,
      name: t('copy_name', { name: found.name || t('label_unnamed_project') }),
    }, true)
  }

  function loadProjectFromData(data: unknown) {
    const incoming = migrateProject(data)
    // An exported file may be an older version of an existing checkpoint.
    if (savedProjects.some(saved => saved.id === incoming.id)) {
      incoming.id = createDefaultProject().id
      incoming.name = t('copy_name', { name: incoming.name || t('label_unnamed_project') })
    }
    delete incoming.savedAt
    return replaceProject(incoming, true)
  }

  function deleteProject(id: string) {
    if (!window.confirm(t('confirm_remove'))) return
    try {
      persist(id)
    } catch {
      toast.error(t('remove_failed'))
    }
  }

  function newProject() {
    return replaceProject(migrateProject(createDefaultProject()))
  }

  return (
    <ProjectContext.Provider value={{ project, updateProject, updateSequencer, costs, savedProjects, saveProject, loadProject, loadProjectFromData, deleteProject, newProject, dirty, draftReady, savedAt, saveFailed }}>
      {children}
    </ProjectContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext)
  if (!ctx) throw new Error('useProject must be used inside ProjectProvider')
  return ctx
}
