import express, { ErrorRequestHandler } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import { createServer } from "http";
import { Server } from "socket.io";
import { parse } from "cookie";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db, auth, handle, sign, verify, HttpError, Session } from "./lib";
import { queueView, join, move, callNext } from "./queue";

const app = express();
app.use(helmet(), express.json({ limit: "10kb" }));
const http = createServer(app);
const io = new Server(http);

// Each socket joins only its own room, taken from the signed cookie.
io.use((socket, next) => {
  try {
    socket.join(`user:${verify(parse(socket.handshake.headers.cookie ?? "").token ?? "").id}`);
    next();
  } catch { next(new Error("Unauthorized")); }
});

// Tell the owner and everyone in the queue to refetch.
async function notify(businessId: number, extra?: number) {
  const b = await db.business.findUniqueOrThrow({ where: { id: businessId } });
  const ids = (await queueView(businessId)).entries.map(e => e.userId);
  for (const id of new Set([b.ownerId, ...ids, ...(extra ? [extra] : [])])) io.to(`user:${id}`).emit("queue:changed");
}

const id = z.coerce.number().int().positive();
const creds = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(8).max(72) });
function login(res: express.Response, u: { id: number; name: string; role: Session["role"] }) {
  res.cookie("token", sign({ id: u.id, role: u.role }), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 7 * 864e5,
  });
  return { id: u.id, name: u.name, role: u.role };
}
const limit = rateLimit({ windowMs: 15 * 60_000, limit: 30 });

app.post("/api/auth/register", limit, handle(async (req, res) => {
  const { password, ...d } = creds.extend({ name: z.string().trim().min(2).max(60) }).parse(req.body);
  return login(res, await db.user.create({ data: { ...d, passwordHash: await bcrypt.hash(password, 10) } }));
}));
app.post("/api/auth/login", limit, handle(async (req, res) => {
  const d = creds.parse(req.body);
  const u = await db.user.findUnique({ where: { email: d.email } });
  if (!u || !(await bcrypt.compare(d.password, u.passwordHash))) throw new HttpError(401, "Wrong email or password");
  return login(res, u);
}));
app.post("/api/auth/logout", handle(async (_req, res) => { res.clearCookie("token"); return true; }));
app.get("/api/auth/me", auth(), handle(async (_req, res) =>
  db.user.findUnique({ where: { id: res.locals.user.id }, select: { id: true, name: true, role: true } })));

app.get("/api/businesses", handle(async req => {
  const q = z.string().max(50).default("").parse(req.query.q);
  const has = { contains: q, mode: "insensitive" as const };
  const list = await db.business.findMany({
    where: { OR: [{ name: has }, { category: has }, { city: has }] }, take: 50,
    select: { id: true, category: true, city: true, services: { select: { id: true, name: true, minutes: true } } },
  });
  return Promise.all(list.map(async b => {
    const { entries, ...v } = await queueView(b.id);
    return { ...b, ...v };
  }));
}));

app.get("/api/me/queue", auth("CUSTOMER"), handle(async (_req, res) => {
  const mine = await db.queueEntry.findMany({ where: { userId: res.locals.user.id, activeKey: { not: null } } });
  return Promise.all(mine.map(async m => {
    const v = await queueView(m.businessId);
    return { business: v.name, ...v.entries.find(e => e.id === m.id)! };
  }));
}));
app.post("/api/businesses/:id/join", auth("CUSTOMER"), handle(async (req, res) => {
  const businessId = id.parse(req.params.id);
  const entry = await join(res.locals.user.id, businessId, id.parse(req.body.serviceId));
  await notify(businessId);
  return { token: entry.token };
}));
app.post("/api/me/queue/:id/leave", auth("CUSTOMER"), handle(async (req, res) => {
  const e = await db.queueEntry.findFirst({ where: { id: id.parse(req.params.id), userId: res.locals.user.id } });
  if (!e) throw new HttpError(404, "Not found");
  await move(e.id, e.status, "CANCELLED");
  await notify(e.businessId, e.userId);
  return true;
}));

// Every owner route checks ownership in the database query.
async function owned(businessId: number, ownerId: number) {
  const b = await db.business.findFirst({ where: { id: businessId, ownerId } });
  if (!b) throw new HttpError(404, "Not found");
  return b;
}
app.get("/api/owner", auth("OWNER"), handle(async (_req, res) => {
  const list = await db.business.findMany({ where: { ownerId: res.locals.user.id }, orderBy: { id: "asc" } });
  return Promise.all(list.map(async b => ({
    ...(await queueView(b.id)),
    served: await db.queueEntry.count({ where: { businessId: b.id, status: "COMPLETED" } }),
  })));
}));
app.post("/api/owner/:id/next", auth("OWNER"), handle(async (req, res) => {
  const b = await owned(id.parse(req.params.id), res.locals.user.id);
  await callNext(b.id);
  await notify(b.id);
  return true;
}));
app.post("/api/owner/:id/open", auth("OWNER"), handle(async (req, res) => {
  const b = await owned(id.parse(req.params.id), res.locals.user.id);
  await db.business.update({ where: { id: b.id }, data: { isOpen: z.boolean().parse(req.body.isOpen) } });
  await notify(b.id);
  return true;
}));
app.post("/api/owner/entries/:id", auth("OWNER"), handle(async (req, res) => {
  const status = z.enum(["SERVING", "COMPLETED", "SKIPPED", "CANCELLED"]).parse(req.body.status);
  const e = await db.queueEntry.findFirst({
    where: { id: id.parse(req.params.id), business: { ownerId: res.locals.user.id } },
  });
  if (!e) throw new HttpError(404, "Not found");
  await move(e.id, e.status, status);
  await notify(e.businessId, e.userId);
  return true;
}));

const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  const [status, message] =
    err instanceof HttpError ? [err.status, err.message] :
    err instanceof z.ZodError ? [400, "Check your details (password needs 8+ characters)"] :
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" ? [409, "That already exists"] :
    [500, "Something went wrong"];
  if (status === 500) console.error(err);
  res.status(status).json({ error: message });
};
app.use(errors);
http.listen(Number(process.env.PORT ?? 4000), () => console.log("MOVO API ready"));
