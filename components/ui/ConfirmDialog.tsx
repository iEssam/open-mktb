"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import { LoadingStatus } from "@/components/ui/LoadingFeedback";
import { useUI, type ConfirmRequest } from "@/lib/ui";
import { holdPageRef } from "@/lib/holdPageBehind";

export function ConfirmDialog() {
  const t = useTranslations("common");
  const request = useUI((s) => s.confirm);
  const close = useUI((s) => s.closeConfirm);
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const id = useId();
  const [pendingRequest, setPendingRequest] = useState<ConfirmRequest | null>(null);
  const [failedRequest, setFailedRequest] = useState<ConfirmRequest | null>(null);
  const pending = request !== null && request === pendingRequest;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    pressedOutside.current = false;
    if (request && !element.open) element.showModal();
    else if (!request && element.open) element.close();
  }, [request]);

  const outside = (event: React.PointerEvent<HTMLDialogElement>) => {
    const r = event.currentTarget.getBoundingClientRect();
    return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
  };

  const confirm = async (current: ConfirmRequest) => {
    if (!current.pendingLabel) {
      dialog.current?.close();
      close();
      void current.onConfirm();
      return;
    }
    setPendingRequest(current);
    setFailedRequest(null);
    try {
      await current.onConfirm();
      if (useUI.getState().confirm === current) close();
    } catch {
      setFailedRequest(current);
    } finally {
      setPendingRequest(null);
    }
  };

  return (
    <dialog ref={(el) => { dialog.current = el; return holdPageRef(el); }} {...{ closedby: pending ? "none" : "any" }}
      aria-labelledby={`${id}-title`} aria-describedby={request?.body ? `${id}-body` : undefined}
      onClose={() => { if (!dialog.current?.open) close(); }}
      onCancel={(e) => { if (pending) e.preventDefault(); }}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => { pressedOutside.current = outside(e); }}
      onPointerUp={(e) => {
        if (!pending && !("closedBy" in HTMLDialogElement.prototype) && pressedOutside.current && outside(e)) e.currentTarget.close();
        pressedOutside.current = false;
      }}
      className="confirmation-dialog m-auto max-h-[calc(100dvh-2.5rem)] w-[calc(100%-2.5rem)] max-w-sm space-y-4 overflow-x-hidden overflow-y-auto rounded-24 border-[0.5px] border-line-strong bg-surface-overlay p-6 text-text shadow-dialog">
      {request && <>
        <div className="space-y-1.5">
          <h2 id={`${id}-title`} title={request.title} className="display overflow-hidden whitespace-nowrap text-20 [mask-image:linear-gradient(to_right,black_calc(100%-2.5rem),transparent)] rtl:[mask-image:linear-gradient(to_left,black_calc(100%-2.5rem),transparent)]">{request.title}</h2>
          {request.body && <p id={`${id}-body`} className="text-14 leading-7 text-muted wrap-anywhere">{request.body}</p>}
        </div>
        {failedRequest === request && request.errorLabel && <p role="alert" className="text-sm text-red">{request.errorLabel}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" autoFocus variant="ghost" disabled={pending} onClick={() => dialog.current?.close()}>{t("cancel")}</Button>
          <Button type="button" variant={request.danger ? "danger" : "solid"} disabled={pending} aria-label={pending ? request.pendingLabel : undefined} onClick={() => void confirm(request)}>
            {pending && request.pendingLabel ? <LoadingStatus label={request.pendingLabel} /> : request.confirmLabel}
          </Button>
        </div>
      </>}
    </dialog>
  );
}
