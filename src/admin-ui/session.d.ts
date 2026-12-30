import 'express-session';

declare module 'express-session' {
  interface SessionData {
    /** Epoch ms after which this login is over, however active it is. Absent when logged out. */
    adminUntil?: number;
    flash?: { type: 'success' | 'error'; text: string };
  }
}
