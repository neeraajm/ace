// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, X } from "lucide-react";
import {
  PASSWORD_POLICY_DESCRIPTION,
  validateNewPassword,
} from "@/features/auth/password-policy";

interface ChangePasswordDialogProps {
  open: boolean;
  onClose: () => void;
}

export function ChangePasswordDialog({
  open,
  onClose,
}: ChangePasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const currentInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    currentInputRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, open, submitting]);

  if (!open) return null;

  const handleClose = () => {
    if (submitting) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setError(null);
    setSuccessMessage(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const check = validateNewPassword({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!check.ok) {
      setError(check.error);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        message?: string;
      } | null;

      if (!res.ok) {
        setError(data?.error ?? "Unable to update password.");
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMessage(
        data?.message ?? "Password updated cleanly.",
      );
    } catch {
      setError("Network error while updating password. Please retry.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        className="w-full max-w-md rounded-t-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 pb-7 shadow-2xl sm:rounded-3xl sm:pb-5 dark:border-[#262626] dark:bg-[#111111]"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound
              aria-hidden="true"
              className="h-4 w-4 text-[#52525B] dark:text-[#9CA3AF]"
            />
            <h2
              id="change-password-title"
              className="text-sm font-bold text-[#111111] dark:text-white"
            >
              Change password
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close change password"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[#52525B] transition hover:bg-[#F5F6F8] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:bg-[#1F1F1F] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#EF4444]/35 bg-[#EF4444]/10 px-3 py-2.5 text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]"
            >
              {error}
            </div>
          )}

          {successMessage && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#16A34A]/35 bg-[#16A34A]/10 px-3 py-2.5 text-xs font-medium text-[#166534] dark:text-[#4ADE80]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="pwd-current"
              className="block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]"
            >
              Current password
            </label>
            <div className="relative">
              <input
                ref={currentInputRef}
                id="pwd-current"
                type={showCurrent ? "text" : "password"}
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 py-2.5 pr-10 text-sm text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-white dark:focus:border-white dark:focus:bg-[#111111]"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                aria-label={
                  showCurrent ? "Hide current password" : "Show current password"
                }
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[#52525B] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
              >
                {showCurrent ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="pwd-new"
              className="block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]"
            >
              New password
            </label>
            <div className="relative">
              <input
                id="pwd-new"
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 py-2.5 pr-10 text-sm text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-white dark:focus:border-white dark:focus:bg-[#111111]"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={
                  showNew ? "Hide new password" : "Show new password"
                }
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[#52525B] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
              >
                {showNew ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
              {PASSWORD_POLICY_DESCRIPTION}
            </p>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="pwd-confirm"
              className="block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]"
            >
              Confirm new password
            </label>
            <div className="relative">
              <input
                id="pwd-confirm"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 py-2.5 pr-10 text-sm text-[#111111] focus:border-[#111111] focus:bg-white focus:outline-none dark:border-[#262626] dark:bg-[#1A1A1A] dark:text-white dark:focus:border-white dark:focus:bg-[#111111]"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={
                  showConfirm
                    ? "Hide confirm new password"
                    : "Show confirm new password"
                }
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[#52525B] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
              >
                {showConfirm ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting}
              className="rounded-xl border border-[#E5E7EB] px-4 py-2 text-xs font-semibold text-[#52525B] transition hover:text-[#111111] dark:border-[#262626] dark:text-[#9CA3AF] dark:hover:text-white"
            >
              {successMessage ? "Done" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#111111] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60 dark:bg-white dark:text-[#111111]"
            >
              {submitting ? "Updating…" : "Update password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
