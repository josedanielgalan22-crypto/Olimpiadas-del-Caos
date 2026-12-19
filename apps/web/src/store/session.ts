const key = "caos.session";
export type Credentials = { sessionToken: string; roomCode: string };

// sessionStorage aísla los asientos de dos pestañas del mismo navegador.
export function readSession(): Credentials | undefined {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (typeof data?.sessionToken === "string" && typeof data.roomCode === "string") {
      return { sessionToken: data.sessionToken, roomCode: data.roomCode };
    }
  } catch { /* Se puede jugar sin almacenamiento persistente. */ }
}

export function saveSession(session?: Credentials) {
  try {
    if (session) sessionStorage.setItem(key, JSON.stringify(session));
    else sessionStorage.removeItem(key);
  } catch { /* Socket.io conserva las credenciales en memoria. */ }
}
