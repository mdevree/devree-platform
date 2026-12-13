import { Prisma } from "@prisma/client";
import { readFileSync } from "node:fs";
import { prisma } from "../src/lib/prisma";
import { reconcileSales, type Listing } from "../src/lib/saleReconciliation";

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--apply")) throw new Error();
  const preview = !args.length;
  const raw = readFileSync(0, "utf8").trim();
  if (!raw || raw.length > 8388608) throw new Error();
  const listings: Listing[] = raw.split("\n").map(line => JSON.parse(line));
  const ids = new Set<number>();
  for (const r of listings) {
    if (!Number.isSafeInteger(r.id) || r.id < 1 || ids.has(r.id) ||
        ![0,1,true,false].includes(r.ambiguous) ||
        ![r.code,r.status,r.street,r.number,r.postcode,r.city,r.condition,r.published,r.modified]
          .every(s => typeof s === "string" && s.length <= 500)) throw new Error();
    ids.add(r.id);
  }
  const now = new Date();
  const report = await prisma.$transaction(tx => reconcileSales(tx,listings,now,preview), {
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 25000,
  });
  const result = preview ? report : { checked: report.checked, updated: report.changes.length, held: report.held.length };
  console.log(JSON.stringify({ preview, ...result }));
}
main().catch((e) => {
  console.error("Controle verkoopstatus mislukt", e instanceof Prisma.PrismaClientKnownRequestError ? e.code : "");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
