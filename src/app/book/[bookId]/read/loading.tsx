import { Loader2 } from "lucide-react";

export default function ReaderLoading() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-parchment-100/75 text-ink-500">
      <Loader2 size={24} className="animate-spin text-oxblood-600" />
      <p className="text-xs font-medium">Opening Studio Reader…</p>
    </div>
  );
}
