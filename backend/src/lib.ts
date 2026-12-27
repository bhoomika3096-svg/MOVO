import { PrismaClient } from "@prisma/client";
import { Request, Response, NextFunction, RequestHandler } from "express";
import jwt from "jsonwebtoken";

export const db = new PrismaClient();
const secret = process.env.JWT_SECRET;
if (!secret) throw new Error("JWT_SECRET is required");

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export type Session = { id: number; role: "CUSTOMER" | "OWNER" };
export const sign = (s: Session) => jwt.sign(s, secret, { expiresIn: "7d" });
export const verify = (t: string) => jwt.verify(t, secret) as Session;

export const handle = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next: NextFunction) => fn(req, res).then(data => { res.json({ data }); }).catch(next);

export const auth = (role?: Session["role"]): RequestHandler => (req, res, next) => {
  try {
    const token = /(?:^|; )token=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
    res.locals.user = verify(token ?? "");
  } catch { return next(new HttpError(401, "Please log in")); }
  if (role && res.locals.user.role !== role) return next(new HttpError(403, "Not allowed"));
  next();
};
