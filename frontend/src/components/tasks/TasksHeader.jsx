import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import { ChevronRight, Clock, Search } from 'lucide-react'

function isEditableElement(target) {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

const TasksHeader = memo(function TasksHeader({
  activeTab,
  onTabChange,
  assignedCount = 0,
  marketplaceCount = 0,
  search,
  onSearchChange,
  onHistoryClick,
}) {
  const searchInputRef = useRef(null)
  const tabRefs = useRef([])

  const tabs = useMemo(
    () => [
      { id: 'assigned', label: 'My assignments', count: assignedCount },
      { id: 'marketplace', label: 'Marketplace', count: marketplaceCount },
    ],
    [assignedCount, marketplaceCount],
  )

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key !== '/') return
      if (isEditableElement(event.target)) return

      event.preventDefault()
      searchInputRef.current?.focus()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const handleTabKeyDown = useCallback(
    (event) => {
      if (
        event.key !== 'ArrowRight' &&
        event.key !== 'ArrowLeft' &&
        event.key !== 'Home' &&
        event.key !== 'End'
      ) {
        return
      }

      event.preventDefault()
      const currentIndex = Math.max(0, tabs.findIndex((item) => item.id === activeTab))
      let nextIndex = currentIndex

      if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length
      else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
      else if (event.key === 'Home') nextIndex = 0
      else if (event.key === 'End') nextIndex = tabs.length - 1

      const nextTab = tabs[nextIndex]
      if (!nextTab) return
      onTabChange(nextTab.id)
      tabRefs.current[nextIndex]?.focus()
    },
    [activeTab, onTabChange, tabs],
  )

  return (
    <header className="-mx-3 -mt-4 mb-6 bg-[#F6F8FC] px-4 pt-6 font-sans min-[380px]:-mx-4 sm:-mx-6 sm:-mt-6 md:px-[40px] md:pt-[32px] lg:-mx-8 lg:-mt-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-6">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5">
            <span className="text-[12px] font-bold uppercase tracking-[0.06em] text-[#F06921]">
              Employee operations
            </span>
            <ChevronRight size={14} className="shrink-0 text-[#66758D]" aria-hidden="true" />
            <span className="text-[13px] font-semibold text-[#34445D]">Tasks</span>
          </nav>

          <h1 className="mt-[6px] text-[32px] font-extrabold leading-[40px] tracking-[-0.02em] text-[#17243A]">
            Tasks
          </h1>
        </div>

        <div className="flex w-full min-w-0 items-center gap-[12px] md:w-auto md:shrink-0">
          <div className="relative min-w-0 flex-1 md:w-[320px] md:flex-none">
            <Search
              size={18}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#66758D]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search task or code"
              aria-label="Search task or code"
              className="h-[44px] min-h-[44px] w-full rounded-[10px] border border-[#E3E9F1] bg-[#FFFFFF] pl-10 pr-10 text-[14px] text-[#17243A] placeholder:text-[#98A2B3] transition-colors focus:border-[#F06921] focus:outline-none focus:ring-2 focus:ring-[#F06921]/40"
            />
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 inline-flex h-[22px] min-w-[22px] -translate-y-1/2 items-center justify-center rounded-[6px] border border-[#E3E9F1] bg-[#F6F8FC] px-1.5 font-sans text-[12px] font-semibold text-[#66758D]"
            >
              /
            </kbd>
          </div>

          <button
            type="button"
            onClick={onHistoryClick}
            title="Task history"
            aria-label="Task history"
            className="inline-flex size-[44px] min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[10px] border border-[#E3E9F1] bg-[#FFFFFF] text-[#34445D] transition-colors hover:border-[#D95716]/40 hover:text-[#17243A] focus-visible:border-[#F06921] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06921]/40"
          >
            <Clock size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-[24px] border-b border-[#E3E9F1]">
        <div
          role="tablist"
          aria-label="Task views"
          onKeyDown={handleTabKeyDown}
          className="flex items-center gap-[32px] overflow-x-auto"
        >
          {tabs.map((item, index) => {
            const isActive = activeTab === item.id
            return (
              <button
                key={item.id}
                ref={(element) => {
                  tabRefs.current[index] = element
                }}
                id={`tasks-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls="tasks-tabpanel"
                tabIndex={isActive ? 0 : -1}
                onClick={() => onTabChange(item.id)}
                className={`group relative inline-flex h-[48px] min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-[15px] font-semibold transition-colors focus-visible:rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F06921]/40 ${
                  isActive
                    ? 'text-[#D95716] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#F06921]'
                    : 'text-[#66758D] hover:text-[#34445D]'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`inline-flex items-center justify-center rounded-full px-[8px] py-[2px] text-[12px] font-bold leading-none transition-colors ${
                    isActive
                      ? 'bg-[#FFF0E8] text-[#D95716]'
                      : 'bg-[#E3E9F1] text-[#66758D] group-hover:text-[#34445D]'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </header>
  )
})

export default TasksHeader
