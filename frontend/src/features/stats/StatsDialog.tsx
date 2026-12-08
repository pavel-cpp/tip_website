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
            <Days days={stats.data.days} />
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
      <strong>{formatNumber(share, { style: 'percent', maximumFractionDigits: 0 })}</strong>
      <span className="muted">{label}</span>
    </div>
  )
}

function Days({ days }: { days: ProjectStats['days'] }) {
  const { t, formatNumber, formatDate } = useI18n()
  const [hovered, setHovered] = useState<number | null>(null)
  const max = Math.max(1, ...days.map((d) => d.filled))
  const first = days[0]
  const last = days[days.length - 1]
  const shown = (hovered === null ? undefined : days[hovered]) ?? last
  const label = (day: string) => dayLabel(day, formatDate)

  return (
    <section>
      <div className="stats-head">
        <h3>{t('stats.days')}</h3>
        {shown && (
          <span className="stats-readout">
            {label(shown.day)}: <b>{formatNumber(shown.filled)}</b>
          </span>
        )}
      </div>
      {first && last ? (
        <>
          <div className="stats-bars" aria-hidden="true" onPointerLeave={() => setHovered(null)}>
            {days.map((d, i) => (
              <div
                key={d.day}
                className="stats-col"
                data-active={d === shown || undefined}
                onPointerEnter={() => setHovered(i)}
                onPointerDown={() => setHovered(i)}
              >
                <span style={{ height: `${(d.filled / max) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="stats-axis muted" aria-hidden="true">
            <span>{label(first.day)}</span>
            {last !== first && <span>{label(last.day)}</span>}
          </div>
          <table className="sr-only">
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
        </>
      ) : (
        <p className="muted">{t('stats.days.empty')}</p>
      )}
      <p className="stats-note muted">{t('stats.days.note')}</p>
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
