import { useQueryClient } from '@tanstack/react-query'
import { lazy, type ReactElement, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { isApiError } from '../api/errors'
import { useAuth } from '../auth/AuthProvider'
import { useCan } from '../auth/guards'
import { AppLink } from '../components/AppLink'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { Menu, type MenuItem } from '../components/Menu'
import { Modal } from '../components/Modal'
import { Panel } from '../components/Panel'
import { Skeleton, useSkeleton } from '../components/Skeleton'
import { Tabs } from '../components/Tabs'
import { useToast } from '../components/Toast'
import { Tooltip } from '../components/Tooltip'
import { TopbarPortal } from '../components/TopbarSlot'
import { type Project, useProject } from '../features/projects/api'
import { useAuthedImage } from '../features/projects/useAuthedImage'
import { followJump, peerStatus } from '../features/realtime/follow'
import { RealtimeProvider, useRealtime } from '../features/realtime/RealtimeProvider'
import {
  downloadExport,
  type ExportFormat,
  type Participant,
  type ParticipantInput,
  participantKeys,
  useCreateParticipants,
  useParticipants,
  useUpdateParticipant,
} from '../features/workspace/api'
import { BulkBar } from '../features/workspace/BulkBar'
import { AddRowsDialog, CopyFallbackDialog, ImportDialog } from '../features/workspace/Dialogs'
import { folderSupported } from '../features/workspace/folderSave'
import { WsIcon, type WsIconName } from '../features/workspace/icons'
import { OfflineBanner, useConnectionDown } from '../features/workspace/OfflineBanner'
import { type CommitResult, ParticipantsTable } from '../features/workspace/ParticipantsTable'
import { PhoneToolbar } from '../features/workspace/PhoneToolbar'
import { PrintSheets } from '../features/workspace/PrintSheets'
import { copyShortcutLabel } from '../features/workspace/platform'
import type { RowLockOwner } from '../features/workspace/presence'
import { useRowPresence } from '../features/workspace/presence'
import { BIG_PRINT_THRESHOLD, estimateMs, formatDuration } from '../features/workspace/printEstimate'
import { stepRow } from '../features/workspace/rowStep'
import { SaveButton } from '../features/workspace/SaveButton'
import { HANDLE_PX, Splitter } from '../features/workspace/Splitter'
import { loadSplit, type SplitState, saveSplit, tracks } from '../features/workspace/split'
import { TicketPanel } from '../features/workspace/TicketPanel'
import { filterRows, safeFilePart } from '../features/workspace/tableLogic'
import { downloadBlob } from '../features/workspace/ticketActions'
import { useNarrow, useStacked } from '../features/workspace/useNarrow'
import { useParticipantOps } from '../features/workspace/useParticipantOps'
import { useTicketActions } from '../features/workspace/useTicketActions'
import { WorkspaceTopbar } from '../features/workspace/WorkspaceTopbar'
import { useI18n } from '../i18n'
import { errorText } from '../i18n/apiError'
import type { TicketPlaceholders } from '../lib/ticket'
import { useImageElement } from '../lib/ticket'
import '../features/workspace/workspace.css'
import '../features/workspace/workspace-mobile.css'

type PanelId = 'picture' | 'db'
const StatsDialog = lazy(() => import('../features/stats/StatsDialog'))

const FRESH_MS = 1400
const NO_IDS: ReadonlySet<string> = new Set()

export default function Workspace() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const project = useProject(id)
  const showSkeleton = useSkeleton(project.isPending)

  if (project.isError) {
    return (
      <div className="state-box" role="alert">
        <h2>{t('workspace.error.title')}</h2>
        <p className="muted">{errorText(project.error)}</p>
        <div className="state-actions">
          <Button onClick={() => void project.refetch()}>{t('action.retry')}</Button>
          <AppLink to="/">{t('projects.title')}</AppLink>
        </div>
      </div>
    )
  }
  if (!project.data) {
    return showSkeleton ? (
      <div className="ws-skeleton" role="status" aria-label={t('state.loading')}>
        <Skeleton height={32} width="40%" />
        <Skeleton height={44} />
        <Skeleton height={420} radius={18} />
      </div>
    ) : null
  }
  return (
    <RealtimeProvider projectId={project.data.id}>
      <WorkspaceView project={project.data} />
    </RealtimeProvider>
  )
}

function ToolButton({
  label,
  hint,
  icon,
  variant = 'secondary',
  disabled,
  disabledReason,
  onClick,
  text,
  className,
}: {
  /** Visible text next to the icon; the accessible name stays `label`. */
  text?: string
  label: string
  hint?: string
  icon: WsIconName
  variant?: 'primary' | 'secondary' | 'ghost'
  disabled?: boolean
  disabledReason?: string
  onClick: () => void
  className?: string
}): ReactElement {
  return (
    <Tooltip
      content={disabled && disabledReason ? disabledReason : hint ? `${label} (${hint})` : label}
      side="bottom"
    >
      <Button
        variant={variant}
        className={className}
        iconOnly={!text}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        <WsIcon name={icon} />
        {text && <span className="ws-tool-text">{text}</span>}
      </Button>
    </Tooltip>
  )
}

function WorkspaceView({ project }: { project: Project }) {
  const { t, formatNumber } = useI18n()
  const toast = useToast()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuth()
  const finished = project.status === 'finished'
  const canView = useCan('participant.view')
  const canEditPerm = useCan('participant.edit')
  const canPrint = useCan('participant.print')
  const canExport = useCan('participant.export')
  const canImportPerm = useCan('participant.import')
  const canSettings = useCan('project.update')
  const canFollow = useCan('participant.follow')
  const canStats = useCan('project.stats')
  // null until first opened, so the dialog's code is loaded on demand and it can still animate out.
  const [statsOpen, setStatsOpen] = useState<boolean | null>(null)
  const canEdit = canEditPerm && !finished
  const canImport = canImportPerm && !finished

  const narrow = useNarrow()
  // Phone selection mode: its bulk bar takes the bottom toolbar's place.
  const [selectMode, setSelectMode] = useState(false)

  // Lifts toasts above the table footer / bottom bar (see workspace.css).
  useEffect(() => {
    document.body.dataset.workspace = ''
    return () => {
      delete document.body.dataset.workspace
    }
  }, [])

  // ---- data
  const list = useParticipants(project.id, canView)
  const allRows = list.data?.items
  const rows = useMemo(() => allRows ?? [], [allRows])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [currentId, setCurrentId] = useState<string | null>(null)
  const firstVisible = useMemo(() => filterRows(rows, query)[0], [rows, query])
  const current = rows.find((r) => r.id === currentId) ?? firstVisible ?? null
  // Only rows the search leaves visible count as selected, so print/save never act on hidden rows.
  const selectedRows = useMemo(
    () => filterRows(rows, query).filter((r) => selected.has(r.id)),
    [rows, query, selected],
  )

  const presence = useRowPresence(project.id)
  const rtSnapshot = useRealtime()?.snapshot
  const remoteLeaving = useRealtime()?.leaving
  const remoteFresh = useRealtime()?.remoteFresh
  const people = useMemo(() => {
    const m = new Map<string, RowLockOwner>()
    for (const c of project.contributors) m.set(c.id, c)
    return m
  }, [project.contributors])

  // ---- ticket source
  const blobUrl = useAuthedImage(project.image?.url)
  const imageEl = useImageElement(blobUrl)
  const source = useMemo(
    () => (imageEl ? { image: imageEl, placeholders: project.placeholders as TicketPlaceholders } : null),
    [imageEl, project.placeholders],
  )
  const actions = useTicketActions({
    projectId: project.id,
    projectTitle: project.title,
    source,
    current,
    selectedRows,
    phone: narrow,
  })

  // Cmd/Ctrl+C copies the ticket unless the user is copying text out of a field.
  const copyRef = useRef(actions.copy)
  copyRef.current = actions.copy
  useEffect(() => {
    if (!canPrint) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'c' || e.shiftKey || e.altKey || !(e.metaKey || e.ctrlKey)) return
      const el = document.activeElement
      const typing =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        (el as HTMLElement | null)?.isContentEditable
      if (typing || (window.getSelection()?.toString() ?? '') !== '') return
      e.preventDefault()
      copyRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [canPrint])

  // ---- mutations
  const update = useUpdateParticipant(project.id)
  const create = useCreateParticipants(project.id)
  const chains = useRef(new Map<string, Promise<unknown>>())
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  const [reveal, setReveal] = useState<string | null>(null)
  // Rows added by colleagues glow in the accent colour (the frame does not say who added them).
  const freshAll = useMemo(
    () => (remoteFresh?.size ? new Set([...fresh, ...remoteFresh]) : fresh),
    [fresh, remoteFresh],
  )
  const freshTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(freshTimer.current), [])

  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const pendingCount = useRef(new Map<string, number>())
  const track = useCallback((id: string, delta: 1 | -1) => {
    const n = (pendingCount.current.get(id) ?? 0) + delta
    if (n > 0) pendingCount.current.set(id, n)
    else pendingCount.current.delete(id)
    setPending(new Set(pendingCount.current.keys()))
  }, [])
  const down = useConnectionDown()
  // The failure toast of a row goes away as soon as a retry of that row succeeds.
  const failToasts = useRef(new Map<string, number>())
  const clearFailToast = useCallback(
    (rowId: string) => {
      const id = failToasts.current.get(rowId)
      if (id === undefined) return
      failToasts.current.delete(rowId)
      toast.dismiss(id)
    },
    [toast],
  )

  const attempt = useCallback(
    async (row: Participant, patch: { name?: string; phone?: string }): Promise<CommitResult> => {
      try {
        await update.mutateAsync({ id: row.id, version: row.version, ...patch })
        clearFailToast(row.id)
        return { status: 'ok' }
      } catch (e) {
        if (isApiError(e)) {
          if (e.code === 'VERSION_CONFLICT' && e.details?.current) {
            return { status: 'conflict', current: e.details.current as unknown as Participant }
          }
          if (e.code === 'ROW_LOCKED') return { status: 'locked', by: e.details?.by as string | undefined }
        }
        clearFailToast(row.id)
        failToasts.current.set(
          row.id,
          toast.show({
            message: t('workspace.toast.saveFailed', { number: row.number, reason: errorText(e) }),
            tone: 'error',
          }),
        )
        return { status: 'error' }
      }
    },
    [update, toast, t, clearFailToast],
  )

  // Edits of one row run one after another so each PATCH carries the version the previous one produced.
  const commit = useCallback(
    (row: Participant, patch: { name?: string; phone?: string }): Promise<CommitResult> => {
      const previous = chains.current.get(row.id) ?? Promise.resolve()
      track(row.id, 1)
      const run = previous
        .catch(() => undefined)
        .then(() => {
          const cached = qc.getQueryData<{ items: Participant[] }>(participantKeys.list(project.id))
          const latest = cached?.items.find((r) => r.id === row.id)
          return attempt(latest && latest.version > row.version ? latest : row, patch)
        })
        .finally(() => track(row.id, -1))
      chains.current.set(row.id, run)
      return run
    },
    [attempt, qc, project.id, track],
  )

  const adopt = useCallback(
    (row: Participant) =>
      qc.setQueryData<{ items: Participant[]; rev: number }>(participantKeys.list(project.id), (l) =>
        l ? { ...l, items: l.items.map((r) => (r.id === row.id ? row : r)) } : l,
      ),
    [qc, project.id],
  )

  // Moving the cursor to the first new row must wait until a closing dialog has given focus back.
  const pendingFocus = useRef(false)
  const [focusNonce, setFocusNonce] = useState(0)

  /** Points the ticket, the selection and the table cursor at one row (after a paste or on "Show"). */
  const follow = useCallback(
    (id: string) => {
      setCurrentId(id)
      // On phones the selection is a separate mode; the ticket and the print target follow the current row.
      if (!narrow) setSelected(new Set([id]))
      setReveal(id)
      pendingFocus.current = true
      setFocusNonce((n) => n + 1)
    },
    [narrow],
  )

  const addRows = useCallback(
    async (
      vars: { count: number } | { items: ParticipantInput[] },
      filled?: { count: number; firstId: string; firstNumber: number },
    ) => {
      try {
        const created = await create.mutateAsync(vars)
        setFresh(new Set(created.map((r) => r.id)))
        clearTimeout(freshTimer.current)
        freshTimer.current = setTimeout(() => setFresh(new Set()), FRESH_MS)
        const first = filled?.firstId ?? created[0]?.id
        if (first && 'items' in vars) {
          follow(first)
        } else if (first) {
          setReveal(first)
          pendingFocus.current = true
        }
        const firstNumber = filled?.firstNumber ?? created[0]?.number
        if (first && 'items' in vars && firstNumber !== undefined) {
          toast.show({
            message: t('workspace.toast.pasted', {
              count: created.length + (filled?.count ?? 0),
              number: firstNumber,
            }),
            action: { label: t('workspace.toast.show'), onAction: () => follow(first) },
          })
        } else {
          toast.show({
            message: t('workspace.toast.added', { count: created.length + (filled?.count ?? 0) }),
          })
        }
        return true
      } catch (e) {
        toast.show({ message: errorText(e), tone: 'error' })
        return false
      }
    },
    [create, toast, t, follow],
  )

  // Clearing rows and pasting blocks of text: one batched request each, with Undo.
  const ops = useParticipantOps({ projectId: project.id, follow })

  // ---- dialogs and layout
  const [addOpen, setAddOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  useEffect(() => {
    if (addOpen || !pendingFocus.current) return
    pendingFocus.current = false
    setFocusNonce((n) => n + 1)
  }, [addOpen, reveal])
  const [tab, setTab] = useState<PanelId>('picture')
  const stacked = useStacked()
  const userId = user?.id ?? 'anon'
  const [split, setSplit] = useState<SplitState>(() => loadSplit(userId))
  const gridRef = useRef<HTMLDivElement>(null)
  // The drag itself never touches React state (the Splitter drives the grid directly); only the settled split is saved.
  useEffect(() => {
    saveSplit(userId, split)
  }, [split, userId])
  // On phones the tabs decide what is shown; the splitter state only applies to wider screens.
  const visible = (p: PanelId) =>
    narrow ? tab === p : split.collapsed !== (p === 'picture' ? 'first' : 'second')
  const pictureOnly = !narrow && split.collapsed === 'second'

  // Previous/next participant in picture-only mode (the table is hidden, so the arrows replace it).
  const shownRows = useMemo(() => filterRows(rows, query), [rows, query])
  const prevRow = stepRow(shownRows, current?.id ?? null, -1)
  const nextRow = stepRow(shownRows, current?.id ?? null, 1)
  // True while a held arrow key repeats: the ticket then swaps with no page-turn.
  const instantStep = useRef(false)
  const stepTo = useCallback(
    (row: Participant | null, instant = false) => {
      if (!row) return
      instantStep.current = instant
      setCurrentId(row.id)
      // On phones the selection is its own mode (a swipe must not drop a multi-selection).
      if (!narrow) setSelected(new Set([row.id]))
      setReveal(row.id)
    },
    [narrow],
  )
  const stepRef = useRef({ prev: prevRow, next: nextRow, go: stepTo })
  stepRef.current = { prev: prevRow, next: nextRow, go: stepTo }
  useEffect(() => {
    if (!pictureOnly) return
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey
      ) {
        return
      }
      const el = e.target instanceof HTMLElement ? e.target : null
      if (
        el?.closest(
          'input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"], [role="tablist"], [role="separator"]',
        )
      ) {
        return
      }
      e.preventDefault()
      stepRef.current.go(e.key === 'ArrowLeft' ? stepRef.current.prev : stepRef.current.next, e.repeat)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [pictureOnly])

  // ---- colleagues: a click goes to their row, a double click follows them
  const [followId, setFollowId] = useState<string | null>(null)
  const lastAuto = useRef<string | null>(null)
  const followed = followId ? rtSnapshot?.peers.find((p) => p.id === followId) : undefined
  const followRowId = useMemo(
    () => (followId && rtSnapshot ? peerStatus(followId, rtSnapshot.cursors, rtSnapshot.locks).rowId : null),
    [followId, rtSnapshot],
  )
  const jumpTo = useCallback(
    (rowId: string) => {
      lastAuto.current = rowId
      // A search that hides the row, or a hidden ticket panel, would defeat the jump.
      if (!filterRows(rows, query).some((r) => r.id === rowId)) setQuery('')
      setSplit((s) => (s.collapsed === 'first' ? { ...s, collapsed: null } : s))
      follow(rowId)
    },
    [rows, query, follow],
  )
  const peerRowId = (id: string) => {
    const rowId = rtSnapshot ? peerStatus(id, rtSnapshot.cursors, rtSnapshot.locks).rowId : null
    return rowId && rows.some((r) => r.id === rowId) ? rowId : null
  }
  const selectPeer = (id: string) => {
    // A click on any colleague, the followed one included, ends following (a double click starts it again).
    if (followId) setFollowId(null)
    const rowId = peerRowId(id)
    if (rowId) jumpTo(rowId)
  }
  const followPeer = (id: string) => {
    if (!canFollow || followId === id) return
    const peer = rtSnapshot?.peers.find((p) => p.id === id)
    if (!peer) return
    setFollowId(id)
    lastAuto.current = null
    toast.show({ message: t('realtime.follow.on', { name: peer.displayName }) })
    const rowId = peerRowId(id)
    if (rowId) jumpTo(rowId)
  }
  useEffect(() => {
    if (!followId) return
    const target = followJump(followRowId, lastAuto.current, (rid) => rows.some((r) => r.id === rid))
    if (target) jumpTo(target)
  }, [followId, followRowId, rows, jumpTo])
  // Clicking or moving anywhere in the table ends following. Our own jumps do not go through here.
  const pickRow = useCallback((rowId: string) => {
    setFollowId(null)
    setCurrentId(rowId)
  }, [])
  // The colleague went offline.
  const rtOnline = rtSnapshot?.state === 'online'
  useEffect(() => {
    if (followId && rtOnline && !followed) setFollowId(null)
  }, [followId, rtOnline, followed])
  useEffect(() => {
    if (!followId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setFollowId(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [followId])

  const exportFile = async (format: ExportFormat) => {
    try {
      downloadBlob(
        await downloadExport(project.id, format),
        `${safeFilePart(project.title, 80) || 'participants'}.${format}`,
      )
    } catch (e) {
      toast.show({ message: errorText(e), tone: 'error' })
    }
  }

  const printTargets = selectedRows.length > 0 ? selectedRows : current ? [current] : []
  const [printBig, setPrintBig] = useState<number | null>(null)
  // A huge batch takes minutes to render, so say so before the page turns into a progress bar.
  const startPrint = () => {
    if (printTargets.length > BIG_PRINT_THRESHOLD) setPrintBig(printTargets.length)
    else actions.print()
  }
  const onPrint = startPrint

  const shortcut = copyShortcutLabel()
  const printLabel =
    actions.targetCount > 0
      ? t('workspace.print.withCount', { count: actions.targetCount })
      : t('workspace.print')
  const noPrintReason = !project.image
    ? t('workspace.noImageReason')
    : !current
      ? t('workspace.noRowsReason')
      : undefined
  const notReadyReason = noPrintReason ?? (source ? undefined : t('workspace.toast.notReady'))
  const copyLabel =
    actions.targetCount > 1 ? t('workspace.copy.many', { count: actions.targetCount }) : t('workspace.copy')
  const saveLabel =
    actions.targetCount > 1 ? t('workspace.save.many', { count: actions.targetCount }) : t('workspace.save')
  // Settings preview the ticket of the row on screen, so it carries that row's id (not its personal data).
  const openSettings = () =>
    void navigate(`/projects/${project.id}/settings`, { state: { rowId: current?.id ?? null } })
  // On phones Copy and Save sit in the bar; print, import, export and settings are in the menu.
  const phoneItems: MenuItem[] = []
  if (canPrint) {
    phoneItems.push({
      id: 'print',
      label: printLabel,
      disabled: !!noPrintReason,
      disabledReason: noPrintReason,
      onSelect: onPrint,
    })
  }
  if (canImport) {
    phoneItems.push({
      id: 'import',
      label: t('workspace.import'),
      separatorBefore: phoneItems.length > 0,
      onSelect: () => setImportOpen(true),
    })
  }
  if (canExport) {
    phoneItems.push(
      {
        id: 'xlsx',
        label: t('workspace.exportAs.xlsx'),
        separatorBefore: !canImport && phoneItems.length > 0,
        onSelect: () => void exportFile('xlsx'),
      },
      { id: 'csv', label: t('workspace.exportAs.csv'), onSelect: () => void exportFile('csv') },
    )
  }
  if (canStats) {
    phoneItems.push({
      id: 'stats',
      label: t('workspace.stats'),
      separatorBefore: phoneItems.length > 0,
      onSelect: () => setStatsOpen(true),
    })
  }
  if (canSettings) {
    phoneItems.push({
      id: 'settings',
      label: t('workspace.settings'),
      separatorBefore: phoneItems.length > 0,
      onSelect: openSettings,
    })
  }
  const topbarContent = (
    <WorkspaceTopbar
      projectId={project.id}
      title={project.title}
      followingId={followId}
      canFollow={canFollow}
      onSelectOnline={selectPeer}
      onFollow={followPeer}
    />
  )
  const names = { first: t('workspace.panel.picture'), second: t('workspace.panel.db') }

  const dbPanel = (
    <Panel title={t('workspace.panel.db')} icon="users" className="ws-panel">
      {canView ? (
        <ParticipantsTable
          rows={rows}
          loading={list.isPending}
          error={
            list.isError ? (
              <>
                <h3 className="pt-state-title">{t('workspace.loadError.title')}</h3>
                <p className="muted">{errorText(list.error)}</p>
                <Button onClick={() => void list.refetch()} loading={list.isFetching}>
                  {t('action.retry')}
                </Button>
              </>
            ) : undefined
          }
          canEdit={canEdit}
          selected={selected}
          onSelectedChange={setSelected}
          currentId={current?.id ?? null}
          onCurrentChange={pickRow}
          spotlight={followed && followRowId ? { rowId: followRowId, color: followed.color } : null}
          leaving={remoteLeaving}
          freshIds={freshAll}
          freshColor={remoteFresh?.size ? undefined : user?.color}
          presence={presence}
          people={people}
          onCommit={commit}
          onAdopt={adopt}
          onClear={(ids) => void ops.clear(ids)}
          onAddRows={() => setAddOpen(true)}
          onPaste={(plan) => void ops.paste(plan)}
          revealId={reveal}
          focusNonce={focusNonce}
          unsentIds={down ? pending : NO_IDS}
          query={query}
          onQueryChange={setQuery}
          cards={narrow}
          onNotify={(message) => toast.show({ message })}
          selectMode={selectMode}
          onSelectModeChange={setSelectMode}
          sheetPreview={(row) => (
            <TicketPanel
              compact
              image={imageEl}
              imageLoading={!!project.image && !imageEl}
              hasProjectImage={!!project.image}
              placeholders={project.image ? (project.placeholders as TicketPlaceholders) : null}
              participant={row}
            />
          )}
        />
      ) : (
        <p className="muted pt-state">{t('errors.FORBIDDEN')}</p>
      )}
    </Panel>
  )

  const picturePanel = (
    <Panel title={t('workspace.panel.picture')} icon="pencil" className="ws-panel">
      <TicketPanel
        image={imageEl}
        imageLoading={!!project.image && !imageEl}
        hasProjectImage={!!project.image}
        placeholders={project.image ? (project.placeholders as TicketPlaceholders) : null}
        participant={current}
        morph={`ticket:${project.id}`}
        emptyReason={list.isError ? 'error' : rows.length === 0 && !list.isPending ? 'no-rows' : 'select'}
        onRetry={() => void list.refetch()}
        settingsTo={canSettings ? `/projects/${project.id}/settings` : undefined}
        instantRef={instantStep}
        nav={
          pictureOnly || narrow
            ? {
                hasPrev: !!prevRow,
                hasNext: !!nextRow,
                onPrev: () => stepTo(prevRow),
                onNext: () => stepTo(nextRow),
                prevRow,
                nextRow,
              }
            : undefined
        }
      />
    </Panel>
  )

  return (
    <div className="ws" data-tab={tab} data-morph={`hero:${project.id}`}>
      {/* The page heading for assistive technology and the document title; the visible path is in the top bar. */}
      <h1 className="sr-only">{project.title}</h1>
      <TopbarPortal fallback={<div className="ws-head">{topbarContent}</div>}>{topbarContent}</TopbarPortal>
      <OfflineBanner down={down} />

      {finished && (
        <p className="ws-banner" role="status">
          <Icon name="lock" size={16} />
          {t('workspace.finished')}
        </p>
      )}

      {narrow ? (
        selectMode ? (
          <BulkBar
            count={selectedRows.length}
            canPrint={canPrint}
            printBlocked={project.image ? undefined : t('workspace.noImageReason')}
            canClear={canEdit}
            copyReady={!!source && selectedRows.length >= 1}
            saveReady={!!source}
            onPrint={onPrint}
            onCopy={actions.copy}
            onSave={() => void actions.save()}
            onClear={() => {
              void ops.clear(selectedRows.map((r) => r.id))
              setSelectMode(false)
            }}
            onDone={() => {
              setSelectMode(false)
              setSelected(new Set())
            }}
          />
        ) : (
          <PhoneToolbar
            canPrint={canPrint}
            copyLabel={copyLabel}
            saveLabel={saveLabel}
            disabledReason={notReadyReason}
            items={phoneItems}
            onCopy={actions.copy}
            onSave={() => void actions.save()}
          />
        )
      ) : (
        <div className="ws-toolbar" role="toolbar" aria-label={t('workspace.toolbar')}>
          {canPrint && (
            <>
              <SaveButton
                count={actions.targetCount}
                mode={actions.saveMode}
                folderSupported={folderSupported()}
                disabled={!current || !source}
                disabledReason={notReadyReason}
                onSave={() => void actions.save()}
                onSaveAs={(m) => void actions.saveAs(m)}
              />
              <ToolButton
                icon="copy"
                variant="primary"
                label={copyLabel}
                text={copyLabel}
                hint={`${shortcut}+C`}
                disabled={!current || !source}
                disabledReason={notReadyReason}
                onClick={actions.copy}
              />
            </>
          )}
          {(canImport || canExport) && <span className="ws-sep" aria-hidden="true" />}
          {canImport && (
            <ToolButton
              icon="upload"
              variant="ghost"
              label={t('workspace.import')}
              text={t('workspace.import')}
              onClick={() => setImportOpen(true)}
            />
          )}
          {canExport && (
            <Menu
              label={t('workspace.export')}
              items={[
                { id: 'xlsx', label: t('workspace.export.xlsx'), onSelect: () => void exportFile('xlsx') },
                { id: 'csv', label: t('workspace.export.csv'), onSelect: () => void exportFile('csv') },
              ]}
              trigger={(props) => (
                <Tooltip content={t('workspace.export')} side="bottom">
                  <Button {...props} variant="ghost" aria-label={t('workspace.export')}>
                    <WsIcon name="exportTable" />
                    <span className="ws-tool-text">{t('workspace.export')}</span>
                  </Button>
                </Tooltip>
              )}
            />
          )}
          {canPrint && (
            <>
              <span className="ws-sep" aria-hidden="true" />
              <ToolButton
                icon="print"
                variant="ghost"
                className="ws-print"
                label={printLabel}
                text={printLabel}
                disabled={!current || !project.image}
                disabledReason={noPrintReason}
                onClick={onPrint}
              />
            </>
          )}
          {(canStats || canSettings) && <span className="ws-sep" aria-hidden="true" />}
          {canStats && (
            <ToolButton
              icon="stats"
              variant="ghost"
              label={t('workspace.stats')}
              onClick={() => setStatsOpen(true)}
            />
          )}
          {canSettings && (
            <ToolButton
              icon="gear"
              variant="ghost"
              label={t('workspace.settings')}
              text={t('workspace.settings.short')}
              onClick={openSettings}
            />
          )}
          {canPrint && (
            <span className="ws-hint">
              <span className="ws-hint-in">
                {t('workspace.copyHint')} <kbd>{shortcut}</kbd>+<kbd>C</kbd>
              </span>
            </span>
          )}
        </div>
      )}

      {statsOpen !== null && (
        <Suspense fallback={null}>
          <StatsDialog projectId={project.id} open={statsOpen} onClose={() => setStatsOpen(false)} />
        </Suspense>
      )}
      {actions.sheets && <PrintSheets urls={actions.sheets} onClosed={actions.printClosed} />}
      {actions.progress && (
        <div className="ws-progress" role="status">
          <div
            className="ws-progress-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={actions.progress.total}
            aria-valuenow={actions.progress.done}
            aria-label={t(`workspace.progress.${actions.progress.kind}`)}
          >
            <span style={{ transform: `scaleX(${actions.progress.done / actions.progress.total})` }} />
          </div>
          <span className="muted">
            {t('workspace.progress.count', {
              done: formatNumber(actions.progress.done),
              total: formatNumber(actions.progress.total),
            })}
          </span>
          {actions.progress.cancellable && (
            <Button size="sm" variant="ghost" onClick={actions.cancel}>
              {t('action.cancel')}
            </Button>
          )}
        </div>
      )}

      {narrow && (
        <Tabs
          tabs={[
            { id: 'picture', label: t('workspace.panel.picture') },
            { id: 'db', label: t('workspace.panel.db') },
          ]}
          value={tab}
          onChange={(v) => setTab(v as PanelId)}
          label={t('workspace.tabs')}
        />
      )}

      <div
        className="ws-grid"
        ref={gridRef}
        data-collapsed={narrow ? undefined : (split.collapsed ?? undefined)}
        // The tracks live in a variable so the Splitter can drive them frame by frame during a drag.
        style={
          narrow
            ? undefined
            : ({
                '--ws-tracks': tracks(split, HANDLE_PX),
                [stacked ? 'gridTemplateRows' : 'gridTemplateColumns']: 'var(--ws-tracks)',
              } as React.CSSProperties)
        }
      >
        <div
          className="ws-slot"
          data-panel="picture"
          aria-hidden={!visible('picture') || undefined}
          inert={!visible('picture')}
        >
          {picturePanel}
        </div>
        {!narrow && (
          <Splitter
            orientation={stacked ? 'vertical' : 'horizontal'}
            split={split}
            gridRef={gridRef}
            names={names}
            onSplit={setSplit}
          />
        )}
        <div
          className="ws-slot"
          data-panel="db"
          aria-hidden={!visible('db') || undefined}
          inert={!visible('db')}
        >
          {dbPanel}
        </div>
      </div>

      <AddRowsDialog
        open={addOpen}
        busy={create.isPending}
        onClose={() => setAddOpen(false)}
        onSubmit={async (count) => {
          if (await addRows({ count })) setAddOpen(false)
        }}
      />
      <ImportDialog
        open={importOpen}
        projectId={project.id}
        onClose={() => setImportOpen(false)}
        onDone={(res) => {
          setImportOpen(false)
          toast.show({ message: t('workspace.toast.imported', { count: res.imported }) })
          void qc.invalidateQueries({ queryKey: participantKeys.list(project.id) })
          void qc.invalidateQueries({ queryKey: ['projects', 'detail', project.id] })
        }}
      />
      <Modal
        open={printBig !== null}
        onClose={() => setPrintBig(null)}
        title={t('workspace.printBig.title')}
        actions={
          <>
            <Button variant="ghost" data-autofocus onClick={() => setPrintBig(null)}>
              {t('workspace.printBig.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setPrintBig(null)
                actions.print()
              }}
            >
              {t('workspace.printBig.continue')}
            </Button>
          </>
        }
      >
        <p>
          {t('workspace.printBig.body', {
            count: printBig ?? 0,
            time: formatDuration(estimateMs(printBig ?? 0), t),
          })}
        </p>
      </Modal>
      <CopyFallbackDialog blob={actions.fallback} onClose={actions.closeFallback} />
    </div>
  )
}
