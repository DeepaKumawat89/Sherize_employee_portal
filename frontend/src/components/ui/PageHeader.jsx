import { ArrowLeft, ChevronRight } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

export default function PageHeader({ eyebrow, title, description, actions, parent }) {
  const location = useLocation()
  const navigationParent = parent || location.state?.parent

  return <header className="mb-6 flex min-w-0 flex-col gap-4 sm:mb-7 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      {navigationParent && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Link to={navigationParent.to} aria-label={`Back to ${navigationParent.label}`} className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-indigo-600 transition-colors hover:bg-indigo-50 hover:text-indigo-800">
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Link>
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm text-slate-500">
            <Link to={navigationParent.to} className="font-semibold transition-colors hover:text-indigo-700">{navigationParent.label}</Link>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate" aria-current="page">{title}</span>
          </nav>
        </div>
      )}
      {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-600 sm:text-xs sm:tracking-[0.18em]">{eyebrow}</p>}<h1 className={`${eyebrow ? 'mt-2' : ''} break-words text-2xl font-black tracking-tight text-slate-950 sm:text-3xl`}>{title}</h1>{description && <p className="mt-2 max-w-2xl break-words text-sm leading-6 text-slate-500">{description}</p>}
    </div>
    {actions && <div className="flex w-full min-w-0 flex-wrap gap-2 [&>*]:w-full sm:w-auto sm:shrink-0 sm:[&>*]:w-auto">{actions}</div>}
  </header>
}
