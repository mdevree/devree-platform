import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ProposalWatch, ProposalWatchItem } from "@/lib/proposalWatch";
import { Offerteoverzicht, VerwachteOpdrachten } from "./Offertecontrole";

const now = "2026-07-14T11:00:00Z";
const mailSignal = { kind: "other_broker", receivedAt: now } as const;

const offer: ProposalWatchItem = {
  projectId: "test",
  proposalId: "1",
  address: "Voorbeeldstraat 1",
  createdAt: "2026-04-04T10:00:00Z",
  expiresAt: "2026-06-07T10:00:00Z",
  expired: true,
  state: "none",
  reason: "Geen exacte adresmatch.",
  blockers: [],
  evidence: [],
};

function render(input: Partial<ProposalWatch>) {
  const data = { checkedAt: now, sourceAt: now, mailCheckedAt: now, fresh: true, items: [], ...input };
  return renderToStaticMarkup(createElement(Offerteoverzicht, { data }));
}

test("mail telt ook zonder adresmatch en telt samen met een marktsignaal maar één keer", () => {
  const html = render({
    items: [
      offer,
      { ...offer, projectId: "2", proposalId: "2", address: "Adres controleren", mailSignal },
      {
        ...offer,
        projectId: "3",
        proposalId: "3",
        state: "signal",
        mailSignal,
        reason: "Controleer makelaar.",
      },
    ],
  });
  assert.match(html, /2 te beoordelen van 3/);
  assert.match(
    html,
    /13:00.*Mogelijke keuze voor andere makelaar per e-mail. Lees het antwoord in de mailbox\./,
  );
  assert.ok(html.indexOf("Adres controleren") < html.indexOf("Voorbeeldstraat 1"));
  assert.match(html, /href="\/projecten\/2\?tab=dossier"/);
  assert.doesNotMatch(html, /<form|<button|\/annuleren/);
});

test("een afwijkende afzender vraagt alleen om controle van identiteit en e-mail", () => {
  const html = render({
    items: [{ ...offer, mailSignal: { kind: "verify_sender", receivedAt: now } }],
  });
  assert.match(html, /1 te beoordelen van 1/);
  assert.match(
    html,
    /13:00.*Afwijkende afzender\. Adres en offertelink komen overeen\. Controleer identiteit en e-mail vóór beoordeling\./,
  );
  assert.doesNotMatch(html, /Mogelijke keuze voor andere makelaar per e-mail/);
});

test("verlopen link en eigen aanbod zijn geen afwijzing, blokkades vragen aandacht", () => {
  const html = render({
    items: [
      offer,
      { ...offer, proposalId: "2", state: "own" },
      { ...offer, proposalId: "3", blockers: ["Controleer ondertekening."] },
      { ...offer, proposalId: "4", state: "review", reason: "Meerdere objectnummers." },
    ],
  });
  assert.match(html, /2 te beoordelen van 4/);
  assert.match(html, /Link verlopen op/);
  assert.match(html, /Eigen aanbod/);
  assert.match(html, /Controleer ondertekening/);
  assert.match(html, /Meerdere objectnummers/);
  assert.match(html, /alle open voorstellen in dat project/);
});

test("actualiteit van mailbox en mutatiebron worden los van elkaar getoond", () => {
  for (const mailCheckedAt of [undefined, null, "ongeldig", "2026-07-14T08:59:59Z", "2026-07-14T11:01:00Z"]) {
    const html = render({ mailCheckedAt });
    assert.match(html, /E-mailcontrole niet actueel\. Controleer de mailbox handmatig\./);
    assert.doesNotMatch(html, /Actualiteit mutaties onzeker/);
  }
  const html = render({ fresh: false, mailCheckedAt: "2026-07-14T09:00:00Z" });
  assert.doesNotMatch(html, /E-mailcontrole niet actueel/);
  assert.match(html, /Actualiteit mutaties onzeker/);
  assert.match(html, /Geen verkoopoffertes binnen de selectie/);
});

test("bewijs onderscheidt mutatiedag, bron en ontvangst zonder actieve inhoud", () => {
  const html = render({
    items: [
      {
        ...offer,
        state: "review",
        evidence: [
          {
            objectId: "123",
            broker: "<test>",
            type: "price_changed",
            kind: "Appartement",
            date: null,
            sourceAt: "2026-07-14T08:30:00Z",
            receivedAt: now,
            label: "Prijswijziging",
            askingPrice: null,
            transactionPrice: null,
          },
        ],
      },
    ],
  });
  assert.match(html, /Prijswijziging · Appartement · &lt;test&gt;/);
  assert.match(html, /Object 123 · mutatiedatum onbekend · bron .*10:30 · ontvangen .*13:00/);
});

test("verwachte opdracht blijft apart, met bronwaarschuwing en dossierlink", () => {
  const html = renderToStaticMarkup(createElement(VerwachteOpdrachten, { data: {
    checkedAt: now, fresh: true, sourceAt: now, count: 1,
    items: [{ projectId: "p", address: "Test 3", verbalAgreementAt: now, warnings: [], signals: [] }]
  }}));
  assert.match(html, /Verwachte verkoopopdrachten \(1\)/);
  assert.match(html, /Geen automatische offerteherinnering/);
  assert.match(html, /E-mailcontrole onvolledig/);
  assert.match(html, /projecten\/p\?tab=dossier/);
  assert.doesNotMatch(html, /Offerte aangemaakt/);
});
