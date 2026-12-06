/** Skeleton that occupies the same boxes as the overview, so nothing shifts. */
export default function DashboardLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="space-y-2">
        <div className="studio-skeleton h-7 w-56" />
        <div className="studio-skeleton h-4 w-72" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="studio-card space-y-2 p-4">
            <div className="studio-skeleton h-3 w-24" />
            <div className="studio-skeleton h-7 w-16" />
            <div className="studio-skeleton h-3 w-20" />
          </div>
        ))}
      </div>
      <div className="studio-skeleton h-52 w-full" />
      <span className="sr-only">Loading your dashboard</span>
    </div>
  )
}
