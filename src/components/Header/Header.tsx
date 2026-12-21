import { AppHeader, Badge, Button } from '@opencanoetiming/timing-design-system'
import { RaceSelector } from '../RaceSelector'
import type { RaceOption } from '../../view/tabletView'
import { useEffect, useState } from 'react'
import { useClock } from '../../clock/clockContext'
import styles from './Header.module.css'

interface HeaderProps {
  // Race selection
  races: RaceOption[]
  selectedRaceId: string | null
  onSelectRace: (raceId: string) => void
  // Filter
  onlyRunning: boolean
  onToggleOnlyRunning: () => void
  // Connection status
  isConnected: boolean
  /** When the data shown last arrived, while it stands in an outage; null otherwise. */
  staleSince: number | null
  // Actions
  onOpenSettings: () => void
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Seconds under a minute, then whole minutes. */
function ageText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`
}

/** The time of the last message and its age on the injected Clock; the age advances while the outage lasts. */
function StaleBadge({ since }: { since: number }) {
  const clock = useClock()
  const [now, setNow] = useState(clock.now())
  useEffect(() => {
    let handle: number
    const tick = () => {
      setNow(clock.now())
      handle = clock.setTimeout(tick, 1000)
    }
    tick()
    return () => clock.clearTimeout(handle)
  }, [clock, since])
  const at = new Date(since)
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
  return (
    <Badge tone="warning" dot>
      {`No connection · data from ${time} · ${ageText(now - since)}`}
    </Badge>
  )
}

export function Header({
  races,
  selectedRaceId,
  onSelectRace,
  onlyRunning,
  onToggleOnlyRunning,
  isConnected,
  staleSince,
  onOpenSettings,
}: HeaderProps) {
  return (
    <AppHeader
      compact
      title="C123-PENALTY-CHECK"
      status={
        isConnected ? (
          <Badge tone="live" dot>
            LIVE
          </Badge>
        ) : staleSince !== null ? (
          <StaleBadge since={staleSince} />
        ) : null
      }
      actions={
        <Button
          variant="ghost"
          size="sm"
          icon
          onClick={onOpenSettings}
          aria-label="Settings"
          title="Settings (Ctrl+,)"
          className={styles.settingsButton}
        >
          ⚙
        </Button>
      }
    >
      <div className={styles.raceSelector}>
        <RaceSelector
          races={races}
          selectedRaceId={selectedRaceId}
          onSelectRace={onSelectRace}
          onlyRunning={onlyRunning}
          onToggleOnlyRunning={onToggleOnlyRunning}
        />
      </div>
    </AppHeader>
  )
}
