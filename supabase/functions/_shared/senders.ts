// Server-only policy for both the newsroom and Supabase Auth.
export const domain = "mail.hindustanjanmat.com";
export const senders = {
  general: "Hindustan Janmat <notifications@" + domain + ">",
  authentication: "Hindustan Janmat <accounts@" + domain + ">",
  security: "Hindustan Janmat Security <security@" + domain + ">",
  editorial: "Hindustan Janmat Editorial <editorial@" + domain + ">",
  administration: "Hindustan Janmat Admin <admin@" + domain + ">",
  system: "Hindustan Janmat <noreply@" + domain + ">",
} as const;

export function sender(kind: string, event = "", story = false) {
  if (["security", "suspension", "restoration", "deletion", "removal", "profile"].includes(event))
    return senders.security;
  if (event === "invitation_reminder") return senders.authentication;
  if (event === "welcome") return senders.general;
  if (story || ["daily", "weekly", "breaking", "custom"].includes(kind)) return senders.editorial;
  if (["confirmation", "receipt", "unsubscribe", "system"].includes(kind)) return senders.system;
  if (
    ["direct", "test"].includes(kind) ||
    ["activation", "announcement", "role", "permission", "contact"].includes(event)
  )
    return senders.administration;
  return senders.general;
}
