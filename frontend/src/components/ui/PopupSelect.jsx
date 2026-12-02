import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { inputClass } from './styles'

const MENU_GAP = 8
const MENU_MAX_HEIGHT = 240
const MENU_MIN_HEIGHT = 96
const VIEWPORT_PADDING = 12
const EMPTY_OPTIONS = []
const NAV_KEYS = ['ArrowDown', 'ArrowUp', 'Home', 'End']
const ENABLED_OPTION_SELECTOR = 'button:not(:disabled)'

const normalizeOptions = (options) => options.map((option) => (
  typeof option === 'string' ? { value: option, label: option } : option
))

// Index of the option to focus for a navigation key (-1 means nothing focused yet)
const getNextIndex = (key, currentIndex, lastIndex) => {
  if (key === 'Home') return 0
  if (key === 'End') return lastIndex
  if (key === 'ArrowDown') return Math.min(lastIndex, currentIndex + 1)
  return Math.max(0, currentIndex - 1)
}

export default function PopupSelect({
  value = '',
  onChange,
  options = EMPTY_OPTIONS,
  placeholder = 'Select an option',
  disabled = false,
  required = false,
  name,
  id,
  className = '',
  'aria-label': ariaLabel,
}) {
  const generatedId = useId()
  const triggerId = id || `popup-select-${generatedId}`
  const menuId = `${triggerId}-menu`
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: MENU_MAX_HEIGHT })

  const normalizedOptions = useMemo(() => normalizeOptions(options), [options])
  const selected = useMemo(
    () => normalizedOptions.find((option) => String(option.value) === String(value)),
    [normalizedOptions, value],
  )

  // Places the menu below the trigger, or above it when there is not enough room
  const updatePosition = useCallback(() => {
    const bounds = triggerRef.current?.getBoundingClientRect()
    if (!bounds) return
    const roomBelow = window.innerHeight - bounds.bottom - MENU_GAP - VIEWPORT_PADDING
    const roomAbove = bounds.top - MENU_GAP - VIEWPORT_PADDING
    const openAbove = roomBelow < 150 && roomAbove > roomBelow
    const maxHeight = Math.max(MENU_MIN_HEIGHT, Math.min(MENU_MAX_HEIGHT, openAbove ? roomAbove : roomBelow))
    setPosition({
      top: openAbove ? Math.max(VIEWPORT_PADDING, bounds.top - maxHeight - MENU_GAP) : bounds.bottom + MENU_GAP,
      left: Math.max(VIEWPORT_PADDING, Math.min(bounds.left, window.innerWidth - bounds.width - VIEWPORT_PADDING)),
      width: bounds.width,
      maxHeight,
    })
  }, [])

  useLayoutEffect(() => {
    if (!open) return undefined
    updatePosition()

    const closeIfOutside = (event) => {
      if (!triggerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', closeIfOutside)
    document.addEventListener('keydown', closeOnEscape)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)

    // Focus the selected option (or the first enabled one) once the menu is painted
    const frame = requestAnimationFrame(() => {
      const target = menuRef.current?.querySelector('[aria-selected="true"]')
        || menuRef.current?.querySelector(ENABLED_OPTION_SELECTOR)
      target?.focus()
    })

    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('pointerdown', closeIfOutside)
      document.removeEventListener('keydown', closeOnEscape)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, updatePosition])

  const choose = (option) => {
    if (option.disabled) return
    onChange?.(option.value)
    setOpen(false)
    requestAnimationFrame(() => triggerRef.current?.focus())
  }

  const moveFocus = (event) => {
    if (!NAV_KEYS.includes(event.key)) return
    event.preventDefault()
    const enabledOptions = [...menuRef.current.querySelectorAll(ENABLED_OPTION_SELECTOR)]
    if (!enabledOptions.length) return
    const currentIndex = enabledOptions.indexOf(document.activeElement)
    enabledOptions[getNextIndex(event.key, currentIndex, enabledOptions.length - 1)]?.focus()
  }

  const handleTriggerKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
    }
  }

  return (
    <div className={`relative w-full ${className}`.trim()}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={`${inputClass} flex cursor-pointer items-center justify-between gap-3 text-left disabled:cursor-not-allowed`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={`min-w-0 flex-1 truncate ${selected ? 'text-slate-900' : 'text-slate-400'}`}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown className={`size-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {/* Hidden input keeps native form submission and required validation working */}
      {name && (
        <input
          name={name}
          value={value}
          required={required}
          readOnly
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none absolute size-px opacity-0"
        />
      )}

      {open && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="listbox"
          aria-labelledby={triggerId}
          className="fixed z-[10000] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-1.5 shadow-[0_18px_48px_rgba(23,36,58,0.16)]"
          style={{ top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight }}
          onKeyDown={moveFocus}
        >
          {normalizedOptions.map((option) => {
            const active = String(option.value) === String(value)
            return (
              <button
                key={String(option.value)}
                type="button"
                role="option"
                aria-selected={active}
                disabled={option.disabled}
                className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${active ? 'bg-indigo-50 font-bold text-indigo-700' : 'text-slate-700 hover:bg-slate-50 focus:bg-slate-50 focus:outline-none'}`}
                onClick={() => choose(option)}
              >
                <span>{option.label}</span>
                {active && <Check className="size-4 shrink-0" aria-hidden="true" />}
              </button>
            )
          })}
        </div>,
        document.body,
      )}
    </div>
  )
}