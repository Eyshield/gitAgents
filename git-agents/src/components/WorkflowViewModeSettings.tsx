import {
  readWorkflowViewMode,
  writeWorkflowViewMode,
  type WorkflowViewMode
} from "@/core/settings/view-mode"
import { useEffect, useState, type KeyboardEvent } from "react"

type WorkflowViewModeSettingsProps = {
  value?: WorkflowViewMode
  onChange?: (mode: WorkflowViewMode) => void
}

const MODE_OPTIONS: Array<{
  value: WorkflowViewMode
  label: string
  description: string
}> = [
  {
    value: "automatic",
    label: "Automatic",
    description: "Automatically replaces JSON with the visual canvas."
  },
  {
    value: "manual",
    label: "Manual",
    description: "Keeps the JSON and shows a button to open the canvas."
  }
]

/** Segmented control for switching between automatic and manual workflow display. */
export function WorkflowViewModeSettings({
  value,
  onChange
}: WorkflowViewModeSettingsProps) {
  const [internalMode, setInternalMode] =
    useState<WorkflowViewMode>("automatic")

  const mode = value ?? internalMode

  useEffect(() => {
    if (value !== undefined) return
    void readWorkflowViewMode().then(setInternalMode)
  }, [value])

  const selectMode = (nextMode: WorkflowViewMode) => {
    if (nextMode === mode) return
    if (value === undefined) {
      setInternalMode(nextMode)
    }
    onChange?.(nextMode)
    void writeWorkflowViewMode(nextMode)
  }

  const handleKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    event.preventDefault()
    const nextIndex =
      event.key === "ArrowRight"
        ? (index + 1) % MODE_OPTIONS.length
        : (index - 1 + MODE_OPTIONS.length) % MODE_OPTIONS.length
    selectMode(MODE_OPTIONS[nextIndex].value)
  }

  const activeOption =
    MODE_OPTIONS.find((option) => option.value === mode) ?? MODE_OPTIONS[0]

  return (
    <section aria-labelledby="display-mode-heading" className="space-y-2.5">
      <h2
        id="display-mode-heading"
        className="text-[14px] font-medium leading-5 text-popup-text">
        Display mode
      </h2>

      <div
        role="radiogroup"
        aria-labelledby="display-mode-heading"
        className="grid grid-cols-2 gap-1 rounded-lg bg-popup-surface p-1">
        {MODE_OPTIONS.map((option, index) => {
          const isSelected = mode === option.value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectMode(option.value)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={`h-7 rounded-md border-0 px-3 text-[13px] font-medium transition-colors duration-120 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-popup-accent focus-visible:ring-offset-2 focus-visible:ring-offset-popup-bg ${
                isSelected
                  ? "bg-popup-accent text-white"
                  : "bg-transparent text-popup-secondary hover:bg-popup-hover hover:text-popup-text"
              }`}>
              {option.label}
            </button>
          )
        })}
      </div>

      <p className="text-[12px] leading-4 text-popup-secondary">
        {activeOption.description}
      </p>
    </section>
  )
}
