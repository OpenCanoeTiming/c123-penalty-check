import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { GateGroupEditor, type GateGroupEditorProps } from './GateGroupEditor'

function renderEditor(over: Partial<GateGroupEditorProps> = {}) {
  const props: GateGroupEditorProps = {
    totalGates: 18,
    groups: [],
    activeGroupId: null,
    onAddGroup: vi.fn(),
    onUpdateGroup: vi.fn(),
    onRemoveGroup: vi.fn(),
    onSetActiveGroup: vi.fn(),
    onClose: vi.fn(),
    ...over,
  }
  render(<GateGroupEditor {...props} />)
  return props
}

describe('GateGroupEditor: groups from the course sectors', () => {
  it('offers the button for a course with sectors, and it asks for the sector groups', () => {
    const onAddSectorGroups = vi.fn()
    renderEditor({ onAddSectorGroups })

    fireEvent.click(screen.getByRole('button', { name: /From Course Sectors/ }))

    expect(onAddSectorGroups).toHaveBeenCalledTimes(1)
  })

  it('does not offer it for a course without sectors', () => {
    renderEditor()

    expect(screen.queryByRole('button', { name: /From Course Sectors/ })).toBeNull()
  })
})
