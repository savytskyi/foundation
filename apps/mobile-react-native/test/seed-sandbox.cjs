const process = require("node:process");
const {
  connectToTestServer,
} = require("../../api/src/__tests__/integration/testDatabase");

process.env.JEST_WORKER_ID = "sandbox";
require("../../api/src/__tests__/integration/env");

async function seed() {
  const admin = await connectToTestServer();
  await admin.end();
  const {
    makeUser,
    prisma,
  } = require("../../api/src/__tests__/integration/helpers");
  try {
    await prisma.user.findUniqueOrThrow({
      where: { email: "customer@example.com" },
      select: { id: true },
    });
    const peer = await prisma.user.findUnique({
      where: { email: "mobile-peer@example.com" },
    });
    if (!peer)
      await makeUser(
        {
          id: "8071ba80-a42a-4bbb-ac0a-b11cc88ddaa7",
          name: "Mobile Peer",
          email: "mobile-peer@example.com",
        },
        "sandbox-password",
      );
    await prisma.product.upsert({
      where: { id: "credits" },
      update: {},
      create: {
        id: "credits",
        name: "Sandbox credits",
        priceCents: 499,
        value: 100,
        stripeProductId: "prod_mobile_sandbox",
      },
    });
  } finally {
    await prisma.$disconnect();
  }
}

void seed().catch((error) => {
  process.stderr.write(String(error) + "\n");
  process.exitCode = 1;
});
