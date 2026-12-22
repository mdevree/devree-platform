import { createHash } from "node:crypto";
import { mauticFetch } from "./mautic";
import {
  contactWrite,
  creationKeys,
  reserveCreation,
  confirmedCreation,
} from "./contactWrite";
import { normalizePhoneNumber, getContactNumber } from "./phone";
import { normalizePbxPhone } from "./pbx/core";

type Input = {
  firstname: string;
  lastname: string;
  email?: string;
  phone?: string;
  mobile?: string;
  company?: string;
};
type Card = {
  id: number;
  name: string;
  realworks: boolean;
  emailMatch: boolean;
};
type Choice = {
  callId?: string;
  selected?: number;
  review?: string;
  different?: boolean;
};
const nameKey = (v: string) =>
  v.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const numberKey = (v: string) =>
  normalizePbxPhone(v) || v.replace(/[^\d]/g, "") || v.trim();

export async function phoneCandidates(input: Input) {
  const numbers = [
    ...new Set(
      [input.phone, input.mobile].filter((x): x is string =>
        Boolean(x?.trim()),
      ),
    ),
  ];
  const variants = new Set<string>();
  for (const raw of numbers) {
    variants.add(raw.trim());
    const n = numberKey(raw);
    variants.add(n);
    if (n.startsWith("+")) {
      variants.add(n.slice(1));
      variants.add("00" + n.slice(1));
    }
    if (/^\+31[1-9]\d{8}$/.test(n)) {
      const { clean, withDash } = normalizePhoneNumber(n);
      if (clean.startsWith("06")) {
        const spaced = clean.slice(2).match(/.{2}/g)?.join(" ");
        variants.add("06 " + spaced);
        variants.add("+31 6 " + spaced);
        variants.add("06-" + spaced);
      }
      variants.add(clean);
      variants.add(withDash);
      variants.add(withDash.replace("-", " "));
    }
  }
  const email = input.email?.trim().toLowerCase();
  const params = new URLSearchParams({ "where[0][expr]": "orX", limit: "20" });
  let i = 0;
  function add(col: string, value: string) {
    const k = "where[0][val][" + i++ + "]";
    params.set(k + "[col]", col);
    params.set(k + "[expr]", "eq");
    params.set(k + "[val]", value);
  }
  for (const v of variants) for (const col of ["phone", "mobile"]) add(col, v);
  if (email) add("email", email);
  if (!i) return [];
  const res = await mauticFetch("/api/contacts?" + params, {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Error("Zoeken mislukt");
  const d = await res.json();
  if (
    d.total == null ||
    !d.contacts ||
    typeof d.contacts !== "object" ||
    Object.keys(d.contacts).length !== Number(d.total) ||
    Number(d.total) > 20
  )
    throw Error("Onvolledige lijst");
  const cards: Card[] = [];
  for (const hit of Object.values(d.contacts) as {
    id: number;
    fields: { all: Record<string, string> };
  }[]) {
    const f = hit.fields.all;
    const emailMatch = Boolean(
      email && email === f.email?.trim().toLowerCase(),
    );
    if (
      !Number.isSafeInteger(Number(hit.id)) ||
      Number(hit.id) < 1 ||
      (!emailMatch &&
        ![f.phone, f.mobile].some(
          (n) => n && numbers.some((v) => numberKey(n) === numberKey(v)),
        ))
    )
      throw Error("Onverwachte kaart");
    cards.push({
      id: Number(hit.id),
      name:
        [f.firstname, f.lastname].filter(Boolean).join(" ").trim() ||
        f.company ||
        "",
      realworks: Boolean(f.realworks_code || f.systemid),
      emailMatch,
    });
  }
  return cards.sort(
    (a, b) => Number(b.realworks) - Number(a.realworks) || a.id - b.id,
  );
}
function denied(error: string) {
  return { status: 409, body: { error } };
}
export async function savePhoneContact(input: Input, choice: Choice) {
  return contactWrite(async (tx) => {
    const id = choice.callId;
    if (
      id &&
      (typeof id !== "string" || id.toLowerCase().startsWith("pbxspraak-"))
    )
      return denied("Ongeldig gesprek.");
    if (id) await tx.$queryRaw`SELECT id FROM calls WHERE id=${id} FOR UPDATE`;
    const call = id ? await tx.call.findUnique({ where: { id } }) : null;
    if (id && (!call || call.mauticContactId))
      return denied("Dit gesprek is gewijzigd. Vernieuw de lijst.");
    if (call) {
      const peer = getContactNumber(
        call.direction,
        call.callerNumber,
        call.destinationNumber,
      );
      if (
        !peer ||
        ![input.phone, input.mobile].some(
          (n) => n && numberKey(n) === numberKey(peer),
        )
      )
        return denied("Laat het gespreksnummer bij telefoon of mobiel staan.");
    }
    const cards = await phoneCandidates(input);
    const review = createHash("sha256")
      .update(JSON.stringify([input, id, cards]))
      .digest("hex");
    let card = cards.find((c) => c.id === choice.selected);
    const name = [input.firstname, input.lastname]
      .filter(Boolean)
      .join(" ")
      .trim();
    const canSeparate =
      cards.length > 0 &&
      !cards.some((c) => c.emailMatch || nameKey(c.name) === nameKey(name));
    if (cards.length || choice.review || choice.selected || choice.different) {
      if (
        !cards.length ||
        choice.review !== review ||
        (!card && !(choice.different && canSeparate && !choice.selected))
      ) {
        return {
          status: 409,
          body: {
            error: cards.length
              ? "Controleer de bestaande contacten."
              : "De lijst is gewijzigd. Controleer opnieuw.",
            cards,
            review,
            canSeparate,
          },
        };
      }
    }
    const existing = Boolean(card);
    const keys = creationKeys([
      id && "call:" + id,
      input.email && "mail:" + input.email,
      ...[input.phone, input.mobile].map((n) => n && "phone:" + numberKey(n)),
    ]);
    if (!card) {
      const canonical = (n?: string) =>
        n ? normalizePbxPhone(n) || n : undefined;
      const data = {
        ...input,
        phone: canonical(input.phone),
        mobile: canonical(input.mobile),
      };
      await reserveCreation(keys);
      const response = await mauticFetch("/api/contacts/new", {
        method: "POST",
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(16000),
      });
      if (!response.ok) throw Error("Opslag mislukt");
      const newId = Number((await response.json()).contact?.id);
      if (!Number.isSafeInteger(newId) || newId < 1)
        throw Error("Geen contactnummer");
      const check = await mauticFetch("/api/contacts/" + newId, {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!check.ok) throw Error("Controle mislukt");
      const saved = (await check.json()).contact;
      const f = saved?.fields?.all;
      if (
        !f ||
        Number(saved.id) !== newId ||
        nameKey([f.firstname, f.lastname].filter(Boolean).join(" ")) !==
          nameKey(name) ||
        (input.email && f.email?.toLowerCase() !== input.email.toLowerCase()) ||
        (["phone", "mobile"] as const).some(
          (k) => input[k] && numberKey(input[k]) !== numberKey(f[k] || ""),
        )
      )
        throw Error("Contact niet bevestigd");
      card = { id: newId, name, realworks: false, emailMatch: false };
    }
    if (call)
      await tx.call.update({
        where: { id: call.id },
        data: { mauticContactId: card.id, contactName: card.name || null },
      });
    await confirmedCreation(tx, keys);
    return { status: 200, body: { success: true, existing, contact: card } };
  });
}
