import { useEffect } from "react";
import { useAuth } from "./auth";

/**
 * Lab and pharmacy accounts register themselves but stay hidden from
 * patients until an administrator approves them. Tell the account owner
 * where they stand instead of letting a publish fail with no context.
 */
export function ApprovalBanner() {
  const { profile, refreshProfile } = useAuth();

  useEffect(() => {
    void refreshProfile();
    // Read the latest decision once per visit to the workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const status = profile?.approval?.status || "approved";
  if (status === "approved") return null;
  if (status === "rejected") {
    return (
      <p className="chipAlert" role="alert">
        Your account was not approved, so patients cannot find or book you.
        {profile?.approval?.note ? ` Reason: ${profile.approval.note}.` : ""} Contact the Samba
        Health team to correct your details.
      </p>
    );
  }
  return (
    <p className="chipSoft" role="status">
      Your account is waiting for approval by the Samba Health team. You can prepare your profile
      now; patients will see it once the account is approved and you publish it.
    </p>
  );
}
