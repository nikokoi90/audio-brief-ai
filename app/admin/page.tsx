"use client";

import { FormEvent, useEffect, useState } from "react";
import { KeyRound, Shield, UserPlus } from "lucide-react";
import type { PublicUser, UserRole } from "../lib/types";

type UsersResponse = {
  users?: PublicUser[];
  error?: string;
};

export default function AdminPage() {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("user");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [issuedPassword, setIssuedPassword] = useState("");

  async function loadUsers() {
    const response = await fetch("/api/admin/users");
    const payload = (await response.json()) as UsersResponse;

    if (!response.ok) {
      setError(payload.error ?? "Нет доступа к админке.");
      return;
    }

    setUsers(payload.users ?? []);
  }

  useEffect(() => {
    loadUsers();
  }, []);

  async function createAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setIssuedPassword("");

    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, role })
    });
    const payload = (await response.json()) as { error?: string; password?: string };

    if (!response.ok) {
      setError(payload.error ?? "Не удалось создать пользователя.");
      return;
    }

    setUsername("");
    setPassword("");
    setRole("user");
    setIssuedPassword(payload.password ?? "");
    setMessage("Доступ создан. Пароль показан ниже один раз.");
    await loadUsers();
  }

  function generateLocalPassword() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    const bytes = crypto.getRandomValues(new Uint8Array(14));
    const nextPassword = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");

    setPassword(nextPassword);
    setIssuedPassword(nextPassword);
  }

  async function toggleUser(user: PublicUser) {
    setError("");
    setMessage("");

    const response = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: user.id, active: !user.active })
    });
    const payload = (await response.json()) as { error?: string };

    if (!response.ok) {
      setError(payload.error ?? "Не удалось обновить пользователя.");
      return;
    }

    await loadUsers();
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brandIcon">
            <Shield size={19} />
          </span>
          <span>Управление доступами</span>
        </div>
        <a className="navLink" href="/">
          К транскрибатору
        </a>
      </header>

      <section className="adminGrid">
        <form className="uploadPane" onSubmit={createAccess}>
          <div>
            <p className="sectionLabel">Новый доступ</p>
            <h1>Выдать логин</h1>
            <p className="lede">Создайте пользователя для команды. Пароль показывается только в момент выдачи вами.</p>
          </div>
          <label className="field">
            <span>Логин</span>
            <input value={username} onChange={(event) => setUsername(event.target.value)} />
          </label>
          <label className="field">
            <span>Пароль</span>
            <div className="passwordRow">
              <input
                placeholder="Можно оставить пустым"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button className="secondaryButton" onClick={generateLocalPassword} type="button">
                <KeyRound size={16} />
                Сгенерировать
              </button>
            </div>
          </label>
          <label className="field">
            <span>Роль</span>
            <select value={role} onChange={(event) => setRole(event.target.value as UserRole)}>
              <option value="user">Пользователь</option>
              <option value="admin">Администратор</option>
            </select>
          </label>
          <button className="primaryButton" type="submit">
            <UserPlus size={18} />
            Создать доступ
          </button>
          {message ? <p className="successText">{message}</p> : null}
          {issuedPassword ? (
            <div className="issuedPassword">
              <span>Пароль для передачи пользователю</span>
              <strong>{issuedPassword}</strong>
            </div>
          ) : null}
          {error ? <p className="errorText">{error}</p> : null}
        </form>

        <div className="resultPane adminPane">
          <div className="resultHeader">
            <div>
              <p className="sectionLabel">Пользователи</p>
              <h2>Кому открыт сервис</h2>
            </div>
          </div>
          <div className="userList">
            {users.map((user) => (
              <div className="userRow" key={user.id}>
                <div>
                  <strong>{user.username}</strong>
                  <span>
                    {user.role === "admin" ? "администратор" : "пользователь"} ·{" "}
                    {user.active ? "активен" : "отключён"}
                  </span>
                </div>
                <button className={user.active ? "dangerButton" : "secondaryButton"} onClick={() => toggleUser(user)} type="button">
                  {user.active ? "Отключить" : "Включить"}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
