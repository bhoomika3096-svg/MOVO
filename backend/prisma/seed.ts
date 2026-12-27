import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
const db = new PrismaClient();
async function main() {
  if (await db.user.count()) return console.log("Already seeded");
  const passwordHash = await bcrypt.hash("Demo@1234", 10);
  const user = (name: string, email: string, role: "OWNER" | "CUSTOMER") =>
    db.user.create({ data: { name, email, role, passwordHash } });
  const owner = await user("Demo Owner", "owner@movo.test", "OWNER");
  await user("Demo Customer", "customer@movo.test", "CUSTOMER");
  const rows: [string, string, string, string, number][] = [
    ["Indiranagar Salon (Demo)", "Salon", "Bengaluru", "Haircut", 30],
    ["Lakeview Clinic (Demo)", "Clinic", "Pune", "Consultation", 15],
    ["Spice Table (Demo)", "Restaurant", "Hyderabad", "Table for two", 20],
    ["QuickFix Repairs (Demo)", "Repair", "Chennai", "Phone check", 25],
    ["Advisory Desk (Demo)", "Consultation", "Delhi", "First meeting", 40],
  ];
  for (const [name, category, city, service, minutes] of rows)
    await db.business.create({ data: { name, category, city, ownerId: owner.id, services: { create: { name: service, minutes } } } });
}
main().finally(() => db.$disconnect());
