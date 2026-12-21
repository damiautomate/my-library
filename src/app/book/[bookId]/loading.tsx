export default function BookDetailLoading() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
      <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
        <div className="md:col-span-4">
          <div className="mx-auto aspect-[2/3] w-44 animate-pulse rounded-xl bg-parchment-200/70 md:mx-0 md:w-full" />
        </div>
        <div className="space-y-4 pt-2 md:col-span-8">
          <div className="h-4 w-28 animate-pulse rounded bg-parchment-200/60" />
          <div className="h-10 w-3/4 animate-pulse rounded-lg bg-parchment-200/70" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-parchment-200/60" />
          <div className="flex gap-3 pt-4">
            <div className="h-11 w-36 animate-pulse rounded-xl bg-parchment-200/70" />
            <div className="h-11 w-36 animate-pulse rounded-xl bg-parchment-200/60" />
          </div>
        </div>
      </div>
    </main>
  );
}
