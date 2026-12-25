import { PenLine } from "lucide-react";

/**
 * Reason + password, for actions the audit trail records as signed. Pair with requireSignature() in the action.
 * Side by side only where both fit; on a phone or in a narrow card the password goes under the reason.
 */
export function Signature({ reasonHint = "Reason", className = "" }: { reasonHint?: string; className?: string }) {
  return (
    <div className={`w-full ${className}`}>
      <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-stone-500"><PenLine className="h-3.5 w-3.5" /> Sign with a reason and your password</div>
      <div className="flex flex-wrap gap-2">
        <input name="signReason" required minLength={4} maxLength={300} placeholder={reasonHint} aria-label="Reason" className="input min-w-0 flex-[2_1_17rem] py-2.5" autoComplete="off" />
        <input name="signPassword" type="password" required placeholder="Your password" aria-label="Your password, as your signature" className="input min-w-0 flex-[1_1_10rem] py-2.5" autoComplete="current-password" />
      </div>
    </div>
  );
}
