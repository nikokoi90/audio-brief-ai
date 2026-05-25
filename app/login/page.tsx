"use client";

import { FormEvent, useState } from "react";
import { LockKeyhole, LogIn } from "lucide-react";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Не удалось войти.");
      }

      window.location.href = "/";
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось войти.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="authShell">
      <form className="authCard" onSubmit={handleSubmit}>
        <span className="authIcon">
          <LockKeyhole size={24} />
        </span>
        <div>
          <p className="sectionLabel">Закрытый доступ</p>
          <h1>Вход в НФ Транскрибатор</h1>
          <p className="lede">Доступ выдаёт администратор. Без входа обработка файлов отключена.</p>
        </div>
        <label className="field">
          <span>Логин</span>
          <input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <label className="field">
          <span>Пароль</span>
          <input
            autoComplete="current-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <button className="primaryButton" disabled={isLoading} type="submit">
          <LogIn size={18} />
          {isLoading ? "Проверяю..." : "Войти"}
        </button>
        {error ? <p className="errorText">{error}</p> : null}
      </form>
    </main>
  );
}
