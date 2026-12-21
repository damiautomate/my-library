export default function LibraryLoading() {
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 pb-20 pt-6 sm:px-6 lg:pt-8">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-52 animate-pulse rounded-lg bg-parchment-200/70" />
          <div className="h-4 w-72 animate-pulse rounded-md bg-parchment-200/50" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-28 animate-pulse rounded-xl bg-parchment-200/60" />
          <div className="h-9 w-28 animate-pulse rounded-xl bg-parchment-200/60" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="ml-card h-56 animate-pulse p-6 lg:col-span-7" />
        <div className="space-y-4 lg:col-span-5">
          <div className="ml-card h-28 animate-pulse p-5" />
          <div className="ml-card h-24 animate-pulse p-5" />
        </div>
      </div>
    </main>
  );
}
