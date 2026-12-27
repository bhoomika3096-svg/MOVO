import { Status } from "@prisma/client";
import { db, HttpError } from "./lib";

const ACTIVE: Status[] = ["WAITING", "CALLED", "SERVING"];
const NEXT: Record<Status, Status[]> = {
  WAITING: ["CANCELLED"], CALLED: ["SERVING", "SKIPPED", "CANCELLED"], SERVING: ["COMPLETED"],
  COMPLETED: [], SKIPPED: [], CANCELLED: [],
};

export async function queueView(businessId: number) {
  const b = await db.business.findUniqueOrThrow({ where: { id: businessId } });
  const rows = await db.queueEntry.findMany({
    where: { businessId, status: { in: ACTIVE } }, orderBy: { token: "asc" },
    include: { service: true, user: { select: { name: true } } },
  });
  // Minutes of work already with a counter, then add each waiting customer in order.
  let work = rows.filter(r => r.status !== "WAITING").reduce((sum, r) => {
    const spent = r.startedAt ? (Date.now() - r.startedAt.getTime()) / 60000 : 0;
    return sum + Math.max(r.service.minutes - spent, 1);
  }, 0);
  let position = 0;
  const entries = rows.map(r => {
    const waiting = r.status === "WAITING";
    const eta = waiting ? Math.ceil(work / b.counters) : 0;
    if (waiting) work += r.service.minutes;
    return { id: r.id, userId: r.userId, token: r.token, status: r.status, name: r.user.name,
      service: r.service.name, position: waiting ? ++position : 0, eta };
  });
  return { id: b.id, name: b.name, isOpen: b.isOpen, waiting: position, newWait: Math.ceil(work / b.counters), entries };
}

export async function join(userId: number, businessId: number, serviceId: number) {
  return db.$transaction(async tx => {
    // This update locks the business row, so simultaneous joins get tokens one at a time.
    const b = await tx.business.update({ where: { id: businessId }, data: { lastToken: { increment: 1 } } });
    if (!b.isOpen) throw new HttpError(409, "This queue is closed");
    if (!(await tx.service.findFirst({ where: { id: serviceId, businessId } })))
      throw new HttpError(400, "Unknown service");
    const activeKey = `${userId}:${businessId}`;
    if (await tx.queueEntry.findUnique({ where: { activeKey } }))
      throw new HttpError(409, "You are already in this queue");
    return tx.queueEntry.create({ data: { userId, businessId, serviceId, token: b.lastToken, activeKey } });
  });
}

export async function move(id: number, from: Status, to: Status) {
  if (!NEXT[from].includes(to)) throw new HttpError(409, `Cannot change ${from} to ${to}`);
  const done = !ACTIVE.includes(to);
  const r = await db.queueEntry.updateMany({
    where: { id, status: from },
    data: { status: to, ...(to === "SERVING" && { startedAt: new Date() }), ...(done && { activeKey: null }) },
  });
  if (!r.count) throw new HttpError(409, "The queue changed. Try again");
}

export async function callNext(businessId: number) {
  return db.$transaction(async tx => {
    const b = await tx.business.update({ where: { id: businessId }, data: { counters: { increment: 0 } } });
    const busy = await tx.queueEntry.count({ where: { businessId, status: { in: ["CALLED", "SERVING"] } } });
    if (busy >= b.counters) throw new HttpError(409, "All counters are busy");
    const next = await tx.queueEntry.findFirst({ where: { businessId, status: "WAITING" }, orderBy: { token: "asc" } });
    if (!next) throw new HttpError(409, "No one is waiting");
    await tx.queueEntry.update({ where: { id: next.id }, data: { status: "CALLED" } });
  });
}
