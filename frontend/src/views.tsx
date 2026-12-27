import { useEffect, useState } from "react";
import { api, Business, Entry, Owned } from "./api";
type Props = { tick: number; run: (p: Promise<unknown>) => void };

function useData<T>(path: string, tick: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<T>(path).then(d => { if (live) { setData(d); setError(""); } }, e => live && setError(e.message));
    return () => { live = false; };
  }, [path, tick]);
  return { data, error };
}

export function Customer({ tick, run }: Props) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Record<number, number>>({});
  const mine = useData<Entry[]>("/me/queue", tick);
  const list = useData<Business[]>(`/businesses?q=${encodeURIComponent(q)}`, tick);
  return <>
    {mine.data?.map(e => <div className="ticket" key={e.id} aria-live="polite">
      <b>{e.token}</b>
      <div><strong>{e.business}</strong>
        <div>{e.status === "WAITING" ? `Position ${e.position}, about ${e.eta} min` :
          e.status === "CALLED" ? "It’s your turn. Please go to the counter." : "Your service is in progress"}</div>
        {e.status !== "SERVING" && <button onClick={() => run(api(`/me/queue/${e.id}/leave`, {}))}>Leave queue</button>}
      </div>
    </div>)}
    <h2>Find a business</h2>
    <input placeholder="Name, category or city" value={q} onChange={e => setQ(e.target.value)} />
    {list.error && <p className="error">{list.error}</p>}
    {!list.data ? <p>Loading…</p> : !list.data.length ? <p>No matches. Try a city or category.</p> :
      list.data.map(b => <div className="row" key={b.id}>
        <div><strong>{b.name}</strong><div>{b.category} in {b.city}</div>
          <div>{b.isOpen ? `${b.waiting} waiting, about ${b.newWait} min` : "Queue closed"}</div></div>
        <select aria-label="Service" value={picked[b.id] ?? b.services[0]?.id}
          onChange={e => setPicked({ ...picked, [b.id]: Number(e.target.value) })}>
          {b.services.map(s => <option key={s.id} value={s.id}>{s.name} ({s.minutes} min)</option>)}
        </select>
        <button disabled={!b.isOpen} onClick={() => run(api(`/businesses/${b.id}/join`, { serviceId: picked[b.id] ?? b.services[0]?.id }))}>Join queue</button>
      </div>)}
  </>;
}

const ACTIONS: Record<string, [string, string][]> = {
  WAITING: [["CANCELLED", "Cancel"]],
  CALLED: [["SERVING", "Start service"], ["SKIPPED", "Skip"]],
  SERVING: [["COMPLETED", "Complete"]],
};
export function Owner({ tick, run }: Props) {
  const { data, error } = useData<Owned[]>("/owner", tick);
  const [current, setCurrent] = useState(0);
  if (error) return <p className="error">{error}</p>;
  const b = data?.find(x => x.id === current) ?? data?.[0];
  if (!b) return <p>{data ? "No businesses yet." : "Loading…"}</p>;
  return <>
    <h2>Live queue</h2>
    <select aria-label="Business" value={b.id} onChange={e => setCurrent(Number(e.target.value))}>
      {data!.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
    <p>{b.waiting} waiting, {b.served} served in total, queue {b.isOpen ? "open" : "paused"}</p>
    <button onClick={() => run(api(`/owner/${b.id}/next`, {}))}>Call next</button>{" "}
    <button className="quiet" onClick={() => run(api(`/owner/${b.id}/open`, { isOpen: !b.isOpen }))}>
      {b.isOpen ? "Pause queue" : "Open queue"}</button>
    {!b.entries.length && <p>No one is in the queue.</p>}
    {b.entries.map(e => <div className="row" key={e.id}>
      <div><strong>Token {e.token}, {e.name}</strong><div>{e.service}, {e.status.toLowerCase()}</div></div>
      {ACTIONS[e.status]?.map(([status, label]) =>
        <button key={status} onClick={() => run(api(`/owner/entries/${e.id}`, { status }))}>{label}</button>)}
    </div>)}
  </>;
}
