import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../../api/http'
import type { components } from '../../api/schema.gen'
import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/Button'
import { Modal } from '../../components/Modal'
import { Skeleton } from '../../components/Skeleton'
import { useI18n } from '../../i18n'
import { dayLabel, filledShare } from './logic'
import './stats.css'

type ProjectStats = components['schemas']['ProjectStats']

interface Props {
  projectId: string
  open: boolean
  onClose: () => void
}

export default function StatsDialog({ projectId, open, onClose }: Props) {
  const { t } = useI18n()
  const stats = useQuery({
    queryKey: ['projects', projectId, 'stats'],
    queryFn: ({ signal }) => api.get<ProjectStats>(`/projects/${projectId}/stats`, { signal }),
    enabled: open,
    staleTime: 0,
  })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('stats.title')}
      actions={
        <Button variant="secondary" data-autofocus="" onClick={onClose}>
          {t('action.close')}
        </Button>
      }
    >
      <div className="stats">
        {stats.data ? (
          <>
            <Gauge filled={stats.data.filled} total={stats.data.total} />
            <Days stats={stats.data} />
            <Users users={stats.data.users} />
          </>
        ) : stats.isError ? (
          <p className="muted" role="alert">
            {t('stats.error')}{' '}
            <Button size="sm" variant="ghost" onClick={() => void stats.refetch()}>
              {t('action.retry')}
            </Button>
          </p>
        ) : (
          <Skeleton height={240} />
        )}
      </div>
    </Modal>
  )
}

function Gauge({ filled, total }: { filled: number; total: number }) {
  const { t, formatNumber } = useI18n()
  const share = filledShare(filled, total)
  const label = t('stats.filledOf', { filled: formatNumber(filled), total: formatNumber(total) })
  return (
    <div className="stats-gauge">
      <svg viewBox="0 0 200 112" role="img" aria-label={label}>
        <path className="stats-gauge-track" d="M16 100a84 84 0 01168 0" />
        {share > 0 && (
          <path
            className="stats-gauge-fill"
            d="M16 100a84 84 0 01168 0"
            pathLength={100}
            strokeDasharray={`${share * 100} 100`}
          />
        )}
      </svg>
      <strong>{Math.round(share * 100)}%</strong>
      <span className="muted">{label}</span>
    </div>
  )
}

/** Up to this many days every column carries its value and date; beyond it they would run into each other. */
const FEW_DAYS = 7
const BAR_MAX_PX = 80

function Days({ stats }: { stats: ProjectStats }) {
  const { t, formatNumber, formatDate } = useI18n()
  // The running day is the last column, so the columns add up to the number of filled tickets.
  const { current, earlier } = stats
  const days = stats.days.length > 0 || current.filled > 0 ? [...stats.days, current] : []
  const [hovered, setHovered] = useState<number | null>(null)
  const max = Math.max(1, ...days.map((d) => d.filled))
  const few = days.length <= FEW_DAYS
  const every = few ? 1 : Math.ceil(days.length / 6)
  const shown = (hovered === null ? undefined : days[hovered]) ?? days[days.length - 1]
  const label = (day: string) => dayLabel(day, formatDate)

  return (
    <section>
      <div className="stats-head">
        <h3>{t('stats.days')}</h3>
        {!few && shown && (
          <span className="stats-readout">
            {label(shown.day)}: <b>{formatNumber(shown.filled)}</b>
          </span>
        )}
      </div>
      {days.length > 0 ? (
        <>
          <div
            className="stats-bars"
            data-few={few || undefined}
            aria-hidden="true"
            onPointerLeave={() => setHovered(null)}
          >
            {days.map((d, i) => (
              <div
                key={d.day}
                className="stats-col"
                data-active={few || d === shown || undefined}
                data-open={d === current || undefined}
                onPointerEnter={() => setHovered(i)}
                onPointerDown={() => setHovered(i)}
              >
                <div className="stats-plot">
                  {few && <b>{formatNumber(d.filled)}</b>}
                  <span style={{ height: Math.round((d.filled / max) * BAR_MAX_PX) }} />
                </div>
                {/* Counted from the newest day, so the last column is always dated. */}
                <small>{(days.length - 1 - i) % every === 0 ? label(d.day) : ''}</small>
              </div>
            ))}
          </div>
          {/* The wrapper is hidden, not the table: a table ignores the 1px box and its caption would show. */}
          <div className="sr-only">
            <table>
              <caption>{t('stats.days')}</caption>
              <tbody>
                {days.map((d) => (
                  <tr key={d.day}>
                    <th scope="row">{label(d.day)}</th>
                    <td>{formatNumber(d.filled)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="muted">{t('stats.days.empty')}</p>
      )}
      <p className="stats-note muted">
        {t('stats.days.note')}
        {earlier > 0 && ` · ${t('stats.days.earlier', { count: formatNumber(earlier) })}`}
      </p>
    </section>
  )
}

function Users({ users }: { users: ProjectStats['users'] }) {
  const { t, formatNumber } = useI18n()
  const max = Math.max(1, ...users.map((u) => u.filled))
  return (
    <section>
      <div className="stats-head">
        <h3>{t('stats.users')}</h3>
      </div>
      {users.length === 0 ? (
        <p className="muted">{t('stats.users.empty')}</p>
      ) : (
        <ul className="stats-users">
          {users.map((u) => {
            const name = u.user?.displayName ?? t('stats.users.unknown')
            return (
              <li key={u.user?.id ?? ''}>
                <Avatar
                  noTitle
                  size={24}
                  user={{
                    displayName: name,
                    color: u.user?.color ?? '#8a8f9c',
                    avatar: u.user?.avatarUrl,
                  }}
                />
                <span className="stats-name">{name}</span>
                <b>{formatNumber(u.filled)}</b>
                <span className="stats-meter" aria-hidden="true">
                  <span className="stats-meter-fill" style={{ transform: `scaleX(${u.filled / max})` }} />
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
