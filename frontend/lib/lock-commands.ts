import { toast } from "sonner";

export async function copyCommand(pid: number, action: "cancel" | "terminate") {
  try {
    await navigator.clipboard.writeText(`SELECT pg_${action}_backend(${pid});`);
    toast.success(`Copied ${action} SQL. OptiSchema does not run these.`);
  } catch {
    toast.error("Could not copy SQL to the clipboard.");
  }
}

