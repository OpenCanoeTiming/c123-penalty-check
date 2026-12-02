import { AppHeader, Badge, Button } from '@opencanoetiming/timing-design-system'
import { RaceSelector } from '../RaceSelector'
import type { RaceOption } from '../../view/tabletView'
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
  // Actions
  onOpenSettings: () => void
}

export function Header({
  races,
  selectedRaceId,
  onSelectRace,
  onlyRunning,
  onToggleOnlyRunning,
  isConnected,
  onOpenSettings,
}: HeaderProps) {
  return (
    <AppHeader
      compact
      title="C123-PENALTY-CHECK"
      status={
        isConnected && (
          <Badge tone="live" dot>
            LIVE
          </Badge>
        )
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
