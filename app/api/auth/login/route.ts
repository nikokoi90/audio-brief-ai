import { NextResponse } from "next/server";
import { createSessionCookie, login } from "../../../lib/auth";

export async function POST(request: Request) {
  const body = (await request.json()) as { username?: string; password?: string };
  const user = await login(body.username ?? "", body.password ?? "");

  if (!user) {
    return NextResponse.json({ error: "Неверный логин или пароль." }, { status: 401 });
  }

  return NextResponse.json(
    { user },
    {
      headers: {
        "Set-Cookie": createSessionCookie(user)
      }
    }
  );
}
