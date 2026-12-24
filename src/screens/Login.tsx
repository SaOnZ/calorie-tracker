import { useState } from "react";
import { api } from "../api.ts";

export function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [error, setError] = useState("");
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      const token = new FormData(e.currentTarget).get("token");
      try { await api("login", "POST", { token }); await onDone(); }
      catch (err) { setError((err as Error).message); }
    }}>
      <h1>Calorie tracker</h1>
      <div className="card"><label>Access token<input name="token" type="password" autoComplete="current-password" required /></label></div>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="btn">Log in</button>
    </form>
  );
}
