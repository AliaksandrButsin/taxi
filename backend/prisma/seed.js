/**
 * Fills the Role catalog. Run after the profile migration:
 *   npx prisma db seed
 *
 * DRIVER is individual only. CAR_SERVICE, CAR_WASH, and INSURER are companies.
 * LESSOR and TAXI_PARTNER fit both.
 */

const { PrismaClient } = require("@prisma/client");

const ROLES = [
  { code: "DRIVER", allowedProfileType: "INDIVIDUAL" },
  { code: "LESSOR", allowedProfileType: "BOTH" },
  { code: "TAXI_PARTNER", allowedProfileType: "BOTH" },
  { code: "CAR_SERVICE", allowedProfileType: "LEGAL_ENTITY" },
  { code: "CAR_WASH", allowedProfileType: "LEGAL_ENTITY" },
  { code: "INSURER", allowedProfileType: "LEGAL_ENTITY" },
];

async function main() {
  const prisma = new PrismaClient();
  try {
    for (const role of ROLES) {
      await prisma.role.upsert({
        where: { code: role.code },
        update: { allowedProfileType: role.allowedProfileType },
        create: role,
      });
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Role seed failed");
  process.exit(1);
});
