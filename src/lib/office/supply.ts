import { prisma } from "../prisma";
import { Hold } from "../profile/serviceContext";
import { findWoningByRealworksId } from "../wordpressWoning";
import { replyResources } from "../whatsappRecommendationContext";
import { parseMarketSearch, type MarketSearch } from "../whatsappMarketHomes";
import { digest } from "./moveRules";

export function listingHash(
  code: string | null,
  address: string,
  city: string | undefined,
  price: unknown,
  status: string | undefined,
  change: unknown,
) {
  return digest([code, address, city, price, status, change]);
}
export async function listingBasis(
  code: string | null,
  when: Date,
  fallback: string | null,
  now: Date,
) {
  const listing = code ? await findWoningByRealworksId(code) : null;
  if (listing?.errorStatus)
    throw new Hold("Woninginformatie tijdelijk niet beschikbaar.");
  const acf = listing?.woning?.acf;
  const address =
    (acf?.straat && acf.huisnummer
      ? acf.straat + " " + acf.huisnummer
      : fallback) || "";
  const change =
    acf?.straat &&
    acf.huisnummer &&
    acf.plaats &&
    acf.koopsom &&
    acf.status?.toLowerCase() === "beschikbaar"
      ? await prisma.realworksObjectMutation.findFirst({
          where: {
            street: acf.straat,
            houseNumber: String(acf.huisnummer),
            city: acf.plaats,
            mutationDate: { gt: when, lte: now },
          },
          orderBy: [
            { mutationDate: "desc" },
            { receivedAt: "desc" },
            { id: "desc" },
          ],
          select: { id: true, mutationType: true, askingPrice: true },
        })
      : null;
  return {
    address,
    hash: listingHash(
      code,
      address,
      acf?.plaats,
      acf?.koopsom,
      acf?.status,
      change,
    ),
    price:
      change?.mutationType === "price_changed" &&
      change.askingPrice === Number(acf?.koopsom)
        ? change.askingPrice
        : undefined,
  };
}
type Proof = {
  hash: string;
  query?: MarketSearch;
  marketHash?: string | null;
  own?: string;
};
export async function verifySupply(
  stored: string | null,
  contact: number,
  source: {
    agobjcode: string | null;
    project: { woningAdres: string | null; realworksId: string | null } | null;
  },
  when: Date,
  report: string,
) {
  const proof: Proof = JSON.parse(stored || "{}");
  const basis = await listingBasis(
    source.project?.realworksId || source.agobjcode,
    when,
    source.project?.woningAdres || null,
    new Date(),
  );
  if (proof.hash !== basis.hash)
    throw new Hold(
      "De woning of prijs is gewijzigd. Controleer het oorspronkelijke aanbod.",
    );
  if (proof.query || proof.own) {
    const resources = await replyResources(
      { mauticContactId: contact, conversationId: null },
      [report],
      basis.address,
    );
    if (
      proof.query &&
      (!resources.findMarket ||
        digest(await resources.findMarket(parseMarketSearch(proof.query))) !==
          proof.marketHash)
    )
      throw new Hold("De marktselectie is veranderd. Controleer de woningtip.");
    if (proof.own && digest(resources.homes) !== proof.own)
      throw new Hold("Het aanbod is gewijzigd. Controleer de woningtip.");
  }
}
