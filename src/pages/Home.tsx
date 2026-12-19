import { useNavigate } from 'react-router-dom'
import { useProject } from '../store/ProjectContext'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { parseGctWorkbook } from '../utils/importGct'
import { calculateCosts } from '../lib/calculations'

export default function Home() {
  const navigate = useNavigate()
  const { savedProjects, loadProject, loadProjectFromData, deleteProject, newProject, project, dirty } = useProject()
  const { t } = useTranslation()

  function handleLoadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => {
      try {
        const raw = JSON.parse(ev.target?.result as string)
        if (!loadProjectFromData(raw)) return
        toast.success(t('toast_project_loaded', { name: raw.name || 'project' }))
        navigate('/wizard/1')
      } catch {
        toast.error(t('toast_project_load_error'))
      }
    }
    reader.onerror = () => toast.error(t('toast_project_load_error'))
    reader.readAsText(file)
    e.target.value = ''
  }

  async function handleImportExcel(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const XLSX = await import('xlsx')
      const data = await file.arrayBuffer()
      const wb = XLSX.read(data, { type: 'array' })
      const imported = parseGctWorkbook(wb)
      const fieldCount = (imported as Record<string, unknown>)._importedFieldCount ?? 0
      delete (imported as Record<string, unknown>)._importedFieldCount
      if (!loadProjectFromData(imported)) return
      toast.success(t('toast_excel_imported', { count: fieldCount }))
      navigate('/wizard/1')
    } catch (err) {
      console.error('Excel import failed:', err)
      toast.error(t('toast_excel_import_error'))
    }
    e.target.value = ''
  }

  const STEP_DESCRIPTIONS = [
    { n: 1, label: t('step1_label'), desc: t('step1_desc') },
    { n: 2, label: t('step2_label'), desc: t('step2_desc') },
    { n: 3, label: t('step3_label'), desc: t('step3_desc') },
    { n: 4, label: t('step4_label'), desc: t('step4_desc') },
    { n: 5, label: t('step5_label'), desc: t('step5_desc') },
    { n: 6, label: t('step6_label'), desc: t('step6_desc') },
    { n: 7, label: t('step7_label'), desc: t('step7_desc') },
    { n: 8, label: t('step8_label'), desc: t('step8_desc') },
  ]

  function handleNewProject() {
    if (newProject()) navigate('/wizard/1')
  }

  function handleLoadProject(id: string, duplicate = false) {
    if (loadProject(id, duplicate)) navigate('/wizard/1')
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-12">
      {/* Hero */}
      <div className="text-center mb-12">
        <h1 className="text-4xl font-bold mb-3" style={{ color: 'var(--gx-text)' }}>
          {t('home_title')}
        </h1>
        <p className="text-lg mb-6" style={{ color: 'var(--gx-text-muted)' }}>
          {t('home_subtitle')}
        </p>
        <p className="text-sm mb-8 max-w-xl mx-auto" style={{ color: 'var(--gx-text-muted)' }}>
          {t('home_based_on')}
        </p>
        {dirty && (
          <button className="mb-5 underline cursor-pointer break-all" onClick={() => navigate('/wizard/1')}>
            {t('resume_draft')}: {project.name || t('label_unnamed_project')}
          </button>
        )}
        <div className="flex justify-center gap-3 flex-wrap">
          <button
            onClick={handleNewProject}
            className="px-8 py-3 rounded-lg text-base font-semibold"
            style={{ background: 'var(--gx-accent)', color: 'var(--gx-bg)', border: 'none', cursor: 'pointer' }}
          >
            {t('home_start')}
          </button>
          <label
            className="px-8 py-3 rounded-lg text-base font-semibold"
            style={{ background: 'var(--gx-bg-alt)', color: 'var(--gx-text)', border: '1px solid var(--gx-border)', cursor: 'pointer', display: 'inline-block' }}
          >
            {t('btn_load_project')}
            <input type="file" accept=".json" onChange={handleLoadFile} style={{ display: 'none' }} />
          </label>
          <label
            className="px-8 py-3 rounded-lg text-base font-semibold"
            style={{ background: 'var(--gx-bg-alt)', color: 'var(--gx-text)', border: '1px solid var(--gx-border)', cursor: 'pointer', display: 'inline-block' }}
          >
            {t('btn_import_excel')}
            <input type="file" accept=".xlsx" onChange={handleImportExcel} style={{ display: 'none' }} />
          </label>
        </div>
      </div>

      {/* Step overview */}
      <div className="card p-6 mb-10">
        <h2 className="text-sm uppercase tracking-wider mb-4 font-semibold" style={{ color: 'var(--gx-text-muted)' }}>
          {t('home_what_configure')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {STEP_DESCRIPTIONS.map(s => (
            <div
              key={s.n}
              className="flex gap-3 items-start p-3 rounded-lg"
              style={{ background: 'var(--gx-bg-alt)' }}
            >
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 mt-0.5"
                style={{ background: 'var(--gx-accent)', color: 'var(--gx-bg)' }}
              >
                {s.n}
              </div>
              <div>
                <div className="text-sm font-medium" style={{ color: 'var(--gx-text)' }}>{s.label}</div>
                {s.desc && <div className="text-xs mt-0.5" style={{ color: 'var(--gx-text-muted)' }}>{s.desc}</div>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Saved projects */}
      {savedProjects.length > 0 && (
        <div>
          <h2 className="text-sm uppercase tracking-wider mb-4 font-semibold" style={{ color: 'var(--gx-text-muted)' }}>
            {t('home_load')}
          </h2>
          {savedProjects.length > 1 && (
            <details className="mb-4 text-sm">
              <summary className="cursor-pointer font-medium">{t('compare')} (USD)</summary>
              <div className="overflow-x-auto" role="region" aria-label={t('compare')} tabIndex={0}>
                <table className="w-full text-right tabular-nums">
                  <thead><tr>
                    <th className="text-left py-3">{t('field_project_name')}</th>
                    <th>{t('label_samples_per_yr')}</th>
                    <th>{t('label_cost_per_sample')}</th>
                    <th>{t('label_annual_total')}</th>
                    <th>{t('label_establishment')}</th>
                  </tr></thead>
                  <tbody>{savedProjects.map(p => {
                    const costs = calculateCosts(p)
                    return <tr key={p.id} style={{ borderTop: '1px solid var(--gx-border)' }}>
                      <th className="text-left py-2 break-words max-w-48">{p.name || t('label_unnamed_project')}</th>
                      <td>{p.pathogens.reduce((n, ph) => n + ph.samplesPerYear, 0)}</td>
                      {[costs.costPerSample, costs.total, costs.establishmentCost].map((amount, i) =>
                        <td className="pl-3" key={i}>{amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>)}
                    </tr>
                  })}</tbody>
                </table>
              </div>
            </details>
          )}
          <div className="flex flex-col gap-2">
            {savedProjects.map(p => (
              <div
                key={p.id}
                className="card p-4 flex flex-wrap items-center justify-between gap-4 break-words"
              >
                <div className="min-w-0 max-w-full">
                  <div className="font-medium text-sm" style={{ color: 'var(--gx-text)' }}>
                    {p.name || t('label_unnamed_project')}
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--gx-text-muted)' }}>
                    {p.country || t('label_no_country')} · {p.pathogens.map(ph => ph.pathogenName).filter(Boolean).join(', ') || t('label_no_pathogen')} · {p.pathogens.reduce((sum, ph) => sum + ph.samplesPerYear, 0)} {t('label_samples_per_yr')} · {p.year}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="px-3 py-1.5 min-h-10 rounded text-xs font-medium underline cursor-pointer"
                    aria-label={`${t('duplicate')}: ${p.name || t('label_unnamed_project')}`}
                    onClick={() => handleLoadProject(p.id, true)}>
                    {t('duplicate')}
                  </button>
                  <button
                    onClick={() => handleLoadProject(p.id)}
                    aria-label={`${t('btn_open')}: ${p.name || t('label_unnamed_project')}`}
                    className="px-3 py-1.5 rounded text-xs font-medium"
                    style={{ background: 'var(--gx-accent)', color: 'var(--gx-bg)', border: 'none', cursor: 'pointer' }}
                  >
                    {t('btn_open')}
                  </button>
                  <button
                    onClick={() => deleteProject(p.id)}
                    aria-label={`${t('btn_remove')}: ${p.name || t('label_unnamed_project')}`}
                    className="px-3 py-1.5 rounded text-xs font-medium"
                    style={{ background: 'var(--gx-bg-alt)', color: 'var(--gx-text-muted)', border: '1px solid var(--gx-border)', cursor: 'pointer' }}
                  >
                    {t('btn_remove')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
