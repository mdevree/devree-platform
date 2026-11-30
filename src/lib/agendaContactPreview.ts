/** Realworks adds this contact section to individual appointments in its day view. */
export function readAgendaContactPreview(html: string, type: string, address: string, status: string, kind: "P" | "B" = "P") {
  if (!html || html.length > 5000) return null;
  const lines = html
    .split(/<br\s*\/?\s*>/i)
    .map((line) =>
      line
        .replace(/<\/?b>/gi, "")
        .replace(/&amp;/g, "&")
        .replace(/&nbsp;/g, " ")
        .trim(),
    )
    .filter(Boolean);
  if (lines[0] !== `${type}: ${address}` || lines[1] !== address || lines[2] !== status) return null;
  const detail = lines.slice(lines[3]?.startsWith("Locatie:") ? 4 : 3);
  const label = detail.shift() ?? "";
  const title = /^(?:de heer|mevrouw|dhr\.|mevr\.)\s+/i;
  const name = (kind === "B" ? label : label.replace(title, "")).trim();
  const valid = kind === "B"
    ? /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .&’'()\-]{1,120}$/u
    : /^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{1,120}$/u;
  if (!valid.test(name)) return null;
  const parts = name.split(/\s+/);
  if (kind === "P" && parts.length < 2 && !title.test(label)) return null;
  let email = "",
    mobile = "",
    phone = "";
  for (const line of detail) {
    const emailMatch = line.match(/^Email:\s*'?([^\s<>@']+@[^\s<>@']+\.[^\s<>@']+)'?$/i);
    const phoneMatch = line.match(/^(Mobiel|Telefoon|Tel\.?):\s*(\+?[\d() .-]{6,23})$/i);
    if (emailMatch && !email) email = emailMatch[1].toLowerCase();
    else if (phoneMatch && /^mobiel$/i.test(phoneMatch[1]) && !mobile) mobile = phoneMatch[2];
    else if (phoneMatch && !/^mobiel$/i.test(phoneMatch[1]) && !phone) phone = phoneMatch[2];
    else return null;
  }
  if (!email) return null;
  if (kind === "B") return { company: name, firstname: "", lastname: "", email, mobile, phone };
  return { firstname: parts.length > 1 ? parts[0] : "", lastname: parts.length > 1 ? parts.slice(1).join(" ") : name, email, mobile, phone };
}
