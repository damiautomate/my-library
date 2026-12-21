"use client";

import { useEffect, useId, useRef } from "react";
import { X as XIcon } from "lucide-react";

/**
 * Native <dialog> modal implementing `closedby="any"` light-dismiss +
 * mandatory Safari backdrop-click fallback per Modern Web Guidance.
 */
export function StudioDialog({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = "max-w-xl",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {}
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    const handleNativeClose = () => {
      onClose();
    };
    dialog.addEventListener("close", handleNativeClose);

    let handleBackdropClick: ((event: MouseEvent) => void) | null = null;
    if (
      typeof HTMLDialogElement !== "undefined" &&
      !("closedBy" in HTMLDialogElement.prototype)
    ) {
      handleBackdropClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const isDialogContent =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!isDialogContent) {
          dialog.close();
        }
      };
      dialog.addEventListener("click", handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener("close", handleNativeClose);
      if (handleBackdropClick) {
        dialog.removeEventListener("click", handleBackdropClick);
      }
    };
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      className={`studio-modal m-auto max-h-[90vh] w-[94vw] ${maxWidthClass} overflow-hidden rounded-2xl border ml-hairline bg-surface p-0 text-ink-900 shadow-paper-lg open:flex open:flex-col`}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b ml-hairline px-6 py-4">
        <div>
          <h2 id={titleId} className="font-sans text-base font-semibold text-ink-900">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-ink-500">{subtitle}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          aria-label="Close dialog"
          className="rounded-lg p-1.5 text-ink-500 hover:bg-parchment-100 hover:text-ink-900"
        >
          <XIcon size={16} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
    </dialog>
  );
}
