import { redirect } from "next/navigation";
import { getViewer } from "@/lib/session";

/**
 * On the login page: someone already signed in goes straight into the app, or, when Claude
 * is connecting (F31), back to the authorize step.
 */
export async function RedirectIfSignedIn({ resume }: { resume?: string | null } = {}) {
  const viewer = await getViewer();
  if (viewer?.active) {
    redirect(viewer.mustChangePassword ? "/change-password" : (resume ?? "/"));
  }
  return null;
}
