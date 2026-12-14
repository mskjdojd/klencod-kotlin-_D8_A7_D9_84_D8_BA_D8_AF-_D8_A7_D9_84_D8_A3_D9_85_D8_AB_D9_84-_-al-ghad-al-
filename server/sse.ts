import type { Response } from 'express';

interface SseClient {
  userId: number;
  role: 'system_admin' | 'school_admin' | 'parent';
  res: Response;
}

const clients = new Set<SseClient>();

export function registerSseClient(client: SseClient): () => void {
  clients.add(client);
  return () => {
    clients.delete(client);
  };
}

export function pushEventToUser(userId: number, eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    if (client.userId === userId) {
      try {
        client.res.write(data);
      } catch {
        clients.delete(client);
      }
    }
  }
}

export function pushEventToStaff(eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    if (client.role === 'system_admin' || client.role === 'school_admin') {
      try {
        client.res.write(data);
      } catch {
        clients.delete(client);
      }
    }
  }
}

export function pushEventToParents(eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    if (client.role === 'parent') {
      try {
        client.res.write(data);
      } catch {
        clients.delete(client);
      }
    }
  }
}
