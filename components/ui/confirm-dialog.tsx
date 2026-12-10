"use client";
import { useRef, type ReactNode, type Ref } from "react";
import { Button } from "./button";
import { Sheet, SheetActions } from "./sheet";
export type ConfirmActionsProps = {
  confirmLabel: string; cancelLabel: string; onConfirm: () => void; onCancel: () => void;
  danger?: boolean; pending?: boolean; cancelRef?: Ref<HTMLButtonElement>; confirmRef?: Ref<HTMLButtonElement>;
  /** Which answer the app recommends: it gets the filled button and the first focus. Default "confirm". */
  recommended?: "confirm" | "cancel";
};
export function ConfirmActions({ confirmLabel, cancelLabel, onConfirm, onCancel, danger = false, pending = false, cancelRef, confirmRef, recommended = "confirm" }: ConfirmActionsProps) {
  const cancelFirst = recommended === "cancel";
  return <SheetActions><Button ref={cancelRef} variant={cancelFirst ? "default" : "outline"} block className="sm:flex-1" onClick={onCancel}>{cancelLabel}</Button><Button ref={confirmRef} variant={danger ? "destructive" : cancelFirst ? "outline" : "default"} block className="sm:flex-1" disabled={pending} onClick={onConfirm}>{confirmLabel}</Button></SheetActions>;
}
/** Controlled state belongs to the app; no global listener, product messages or window dialog. */
export function ConfirmDialog({ open, title, message, closeLabel, confirmLabel, cancelLabel, onConfirm, onCancel, danger = false, pending = false, desktopFrom = "md", recommended = "confirm" }: Omit<ConfirmActionsProps, "cancelRef" | "confirmRef"> & { open: boolean; title: ReactNode; message?: ReactNode; closeLabel: string; desktopFrom?: "sm" | "md" }) {
  const cancel = useRef<HTMLButtonElement>(null); const confirm = useRef<HTMLButtonElement>(null);
  return <Sheet open={open} title={title} subtitle={message} closeLabel={closeLabel} onRequestClose={onCancel} desktopFrom={desktopFrom} size="sm" initialFocus={danger || pending || recommended === "cancel" ? cancel : confirm} footer={<ConfirmActions confirmLabel={confirmLabel} cancelLabel={cancelLabel} onConfirm={onConfirm} onCancel={onCancel} danger={danger} pending={pending} cancelRef={cancel} confirmRef={confirm} recommended={recommended} />}>{null}</Sheet>;
}
