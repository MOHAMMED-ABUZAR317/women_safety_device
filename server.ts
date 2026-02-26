import express from "express";
import { createServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const wss = new WebSocketServer({ server: httpServer });

  const PORT = 3000;

  // Store active sessions: pairingCode -> { victim: ws, guardian: ws }
  const sessions = new Map<string, { victim?: WebSocket; guardian?: WebSocket }>();

  wss.on("connection", (ws) => {
    let currentPairingCode: string | null = null;
    let currentRole: "victim" | "guardian" | null = null;

    ws.on("message", (data) => {
      try {
        const message = JSON.parse(data.toString());

        switch (message.type) {
          case "JOIN": {
            const { pairingCode, role } = message;
            currentPairingCode = pairingCode;
            currentRole = role;

            if (!sessions.has(pairingCode)) {
              sessions.set(pairingCode, {});
            }

            const session = sessions.get(pairingCode)!;
            if (role === "victim") {
              session.victim = ws;
            } else {
              session.guardian = ws;
            }

            console.log(`User joined as ${role} for code ${pairingCode}`);
            
            // Notify both if they are now paired
            if (session.victim && session.guardian) {
              const pairedMsg = JSON.stringify({ type: "PAIRED" });
              session.victim.send(pairedMsg);
              session.guardian.send(pairedMsg);
            }
            break;
          }

          case "ALERT": {
            if (currentPairingCode && currentRole === "victim") {
              const session = sessions.get(currentPairingCode);
              if (session?.guardian) {
                session.guardian.send(JSON.stringify({
                  type: "ALERT",
                  payload: message.payload // impact data, location, etc.
                }));
              }
            }
            break;
          }

          case "LOCATION_UPDATE": {
            if (currentPairingCode && currentRole === "victim") {
              const session = sessions.get(currentPairingCode);
              if (session?.guardian) {
                session.guardian.send(JSON.stringify({
                  type: "LOCATION_UPDATE",
                  payload: message.payload
                }));
              }
            }
            break;
          }
        }
      } catch (err) {
        console.error("WS Message Error:", err);
      }
    });

    ws.on("close", () => {
      if (currentPairingCode) {
        const session = sessions.get(currentPairingCode);
        if (session) {
          if (currentRole === "victim") session.victim = undefined;
          if (currentRole === "guardian") session.guardian = undefined;
          
          if (!session.victim && !session.guardian) {
            sessions.delete(currentPairingCode);
          } else {
            // Notify the other party about disconnection
            const other = currentRole === "victim" ? session.guardian : session.victim;
            if (other) {
              other.send(JSON.stringify({ type: "DISCONNECTED", role: currentRole }));
            }
          }
        }
      }
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
