"use client";
import { useRef, useState } from "react";
import { ApiError, MvpApiClient } from "@beauty-platform/types";
import { LaunchInterestPanel } from "../customer/LaunchInterestPanel";
export function WaitlistAccount({ apiBase }: { apiBase: string }) {
  const [api] = useState(() => new MvpApiClient(apiBase)),
    [actor, setActor] = useState(""),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [mode, setMode] = useState<"login" | "register">("login"),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const lock = useRef(false);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        api.clear();
        setActor("");
      }
      setNotice("İşlem doğrulanamadı. Durumu yeniden kontrol edin.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return actor ? (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setActor("");
            await api.logout();
          })
        }
      >
        Çıkış yap
      </button>
      <LaunchInterestPanel
        key={actor}
        api={api}
        actorId={actor}
        busy={busy}
        run={run}
      />
      {notice && <p role="alert">{notice}</p>}
    </>
  ) : (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          try {
            const user = await api.signIn(mode, email, password);
            if (
              user.role !== "CUSTOMER" ||
              !/^[A-Za-z0-9_-]{1,64}$/.test(user.id)
            ) {
              await api.logout();
              throw new Error("Customer required");
            }
            setActor(user.id);
          } finally {
            setPassword("");
          }
        });
      }}
    >
      <p>
        İlgi kaydınızı yönetmek için müşteri hesabınızla giriş yapın. Hesap
        açmak tek başına bekleme listesine katılım değildir.
      </p>
      <label>
        E-posta
        <input
          required
          type="email"
          autoComplete="username"
          value={email}
          disabled={busy}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label>
        Parola
        <input
          required
          type="password"
          autoComplete={
            mode === "register" ? "new-password" : "current-password"
          }
          minLength={mode === "register" ? 12 : 1}
          value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <button disabled={busy}>
        {mode === "register" ? "Hesap oluştur" : "Giriş yap"}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setMode(mode === "login" ? "register" : "login");
          setPassword("");
        }}
      >
        {" "}
        {mode === "login" ? "Yeni hesap" : "Mevcut hesap"}
      </button>
      {notice && <p role="alert">{notice}</p>}
    </form>
  );
}
