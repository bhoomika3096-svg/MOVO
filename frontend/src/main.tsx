import { createRoot } from "react-dom/client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { io } from "socket.io-client";
import { api, User } from "./api";
import { Customer, Owner } from "./views";
import "./styles.css";

function Auth({ done }: { done: (u: User) => void }) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try { done(await api<User>(`/auth/${register ? "register" : "login"}`, data)); }
    catch (x) { setError((x as Error).message); }
  }
  return <>
    <h1>Move through your day, without the wait.</h1>
    <form onSubmit={submit}>
      {register && <input name="name" placeholder="Your name" required />}
      <input name="email" type="email" placeholder="Email" required />
      <input name="password" type="password" placeholder="Password (8+ characters)" minLength={8} required />
      {error && <div className="error" role="alert">{error}</div>}
      <button>{register ? "Create account" : "Log in"}</button>
      <button type="button" className="quiet" onClick={() => setRegister(!register)}>
        {register ? "I already have an account" : "New here? Create a customer account"}</button>
    </form>
  </>;
}

function App() {
  const [user, setUser] = useState<User | null>();
  const [tick, setTick] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => { api<User>("/auth/me").then(setUser, () => setUser(null)); }, []);
  useEffect(() => {
    if (!user) return;
    const socket = io();
    const refresh = () => setTick(t => t + 1);
    socket.on("queue:changed", refresh).on("connect", refresh);
    const timer = setInterval(refresh, 30_000); // keeps time estimates fresh
    return () => { socket.disconnect(); clearInterval(timer); };
  }, [user]);
  const run = useCallback(async (p: Promise<unknown>) => {
    setError("");
    try { await p; } catch (x) { setError((x as Error).message); }
    setTick(t => t + 1);
  }, []);
  if (user === undefined) return <main>Loading…</main>;
  return <main>
    <header><strong>MOVO</strong>
      {user && <button className="quiet" onClick={() => run(api("/auth/logout", {}).then(() => setUser(null)))}>Log out</button>}
    </header>
    {error && <div className="error" role="alert">{error}</div>}
    {!user ? <Auth done={setUser} /> : user.role === "OWNER" ? <Owner tick={tick} run={run} /> : <Customer tick={tick} run={run} />}
  </main>;
}
createRoot(document.getElementById("root")!).render(<App />);
