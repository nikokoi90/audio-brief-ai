import { NextResponse } from "next/server";
import { createUser, listUsers, requireAdmin, setUserActive } from "../../../lib/auth";
import type { UserRole } from "../../../lib/types";

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
    return NextResponse.json({ users: await listUsers() });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error && error.message === "FORBIDDEN" ? "Нет прав." : "Нужен вход администратора." }, { status: 403 });
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = (await request.json()) as { username?: string; password?: string; role?: UserRole };
    const result = await createUser({
      username: body.username ?? "",
      password: body.password ?? "",
      role: body.role === "admin" ? "admin" : "user"
    });

    return NextResponse.json({ user: result.user, password: result.password });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Ошибка создания пользователя." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin(request);
    const body = (await request.json()) as { userId?: string; active?: boolean };

    if (!body.userId || typeof body.active !== "boolean") {
      return NextResponse.json({ error: "Передайте userId и active." }, { status: 400 });
    }

    const user = await setUserActive(body.userId, body.active);

    return NextResponse.json({ user });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Ошибка обновления пользователя." }, { status: 400 });
  }
}
