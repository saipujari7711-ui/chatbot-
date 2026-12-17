require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const crypto = require("node:crypto");
const path = require("node:path");
const db = require("./db");
const providers = require("./providers");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const COOKIE = "myai_session";
const SESSION_TTL = 7 * 24 * 60 * 60;
const secret = process.env.SESSION_SECRET || "";
const appPassword = process.env.APP_PASSWORD || "";

if (secret.length < 32 || !appPassword) {
  console.error("Configuration error: set APP_PASSWORD and SESSION_SECRET (at least 32 characters).");
  process.exit(1);
}

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: {
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", "data:"],
    connectSrc: ["'self'"],
    fontSrc: ["'self'", "https://fonts.gstatic.com"],
    styleSrcElem: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"]
  }
}}));
app.use(express.json({ limit: "8mb" }));

function sign(value) {
  return crypto.createHmac("sha256", secret).update(value).digest("base64url");
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function validSession(req) {
  const raw = req.headers.cookie || "";
  const entry = raw.split(";").map(v => v.trim()).find(v => v.startsWith(COOKIE + "="));
  if (!entry) return false;
  const token = decodeURIComponent(entry.slice(COOKIE.length + 1));
  const parts = token.split(".");
  if (parts.length !== 2 || !safeEqual(sign(parts[0]), parts[1])) return false;
  const [expiry, nonce] = parts[0].split(":");
  return Number(expiry) > Math.floor(Date.now() / 1000) && !!nonce;
}
function setSession(res) {
  const payload = (Math.floor(Date.now() / 1000) + SESSION_TTL) + ":" + crypto.randomBytes(16).toString("hex");
  const token = payload + "." + sign(payload);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: SESSION_TTL * 1000, path: "/" });
}
function requireAuth(req, res, next) {
  if (!validSession(req)) return res.status(401).json({ error: "Please unlock your private chatbot." });
  next();
}
const attempts = new Map();
function loginRateLimit(req, res, next) {
  const now = Date.now(); const ip = req.ip;
  const record = attempts.get(ip) || { count: 0, start: now };
  if (now - record.start > 15 * 60 * 1000) { record.count = 0; record.start = now; }
  if (record.count >= 10) return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  attempts.set(ip, record); next();
}

app.post("/api/login", loginRateLimit, (req, res) => {
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!safeEqual(password, appPassword)) {
    const item = attempts.get(req.ip); if (item) item.count++;
    return res.status(401).json({ error: "Incorrect password." });
  }
  attempts.delete(req.ip); setSession(res); res.json({ ok: true });
});
app.post("/api/logout", (req, res) => {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/" });
  res.json({ ok: true });
});
app.get("/api/session", (req, res) => res.json({ authenticated: validSession(req) }));

app.use("/api", requireAuth);
app.get("/api/chats", (req, res) => {
  const rows = db.prepare("SELECT c.id,c.title,c.created_at,c.updated_at,(SELECT content FROM messages m WHERE m.conversation_id=c.id ORDER BY created_at DESC LIMIT 1) AS preview FROM conversations c ORDER BY c.updated_at DESC").all();
  res.json({ chats: rows });
});
app.post("/api/chats", (req, res) => {
  const id = crypto.randomUUID(); const now = new Date().toISOString();
  const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 80) : "New chat";
  db.prepare("INSERT INTO conversations(id,title,created_at,updated_at) VALUES(?,?,?,?)").run(id, title || "New chat", now, now);
  res.status(201).json({ id, title: title || "New chat" });
});
app.get("/api/chats/:id", (req, res) => {
  const chat = db.prepare("SELECT id,title,created_at,updated_at FROM conversations WHERE id=?").get(req.params.id);
  if (!chat) return res.status(404).json({ error: "Conversation not found." });
  const messages = db.prepare("SELECT id,role,content,provider,image_data,created_at FROM messages WHERE conversation_id=? ORDER BY created_at").all(chat.id);
  res.json({ chat, messages });
});
app.patch("/api/chats/:id", (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 80) : "";
  if (!title) return res.status(400).json({ error: "A conversation title is required." });
  const result = db.prepare("UPDATE conversations SET title=?,updated_at=? WHERE id=?").run(title, new Date().toISOString(), req.params.id);
  if (!result.changes) return res.status(404).json({ error: "Conversation not found." });
  res.json({ ok: true, title });
});
app.delete("/api/chats/:id", (req, res) => {
  const result = db.prepare("DELETE FROM conversations WHERE id=?").run(req.params.id);
  if (!result.changes) return res.status(404).json({ error: "Conversation not found." });
  res.json({ ok: true });
});

app.post("/api/chat", async (req, res) => {
  const { conversationId, message, provider = "kimi" } = req.body || {};
  if (!["kimi", "groq", "flux"].includes(provider)) return res.status(400).json({ error: "Unsupported provider." });
  if (typeof message !== "string" || !message.trim() || message.length > 12000) return res.status(400).json({ error: "Message must contain 1–12,000 characters." });
  let chat = conversationId ? db.prepare("SELECT id,title FROM conversations WHERE id=?").get(conversationId) : null;
  if (conversationId && !chat) return res.status(404).json({ error: "Conversation not found." });
  const now = new Date().toISOString();
  if (!chat) {
    const id = crypto.randomUUID(); const title = message.trim().slice(0, 48);
    db.prepare("INSERT INTO conversations(id,title,created_at,updated_at) VALUES(?,?,?,?)").run(id, title, now, now);
    chat = { id, title };
  }
  const insert = db.prepare("INSERT INTO messages(id,conversation_id,role,content,provider,image_data,created_at) VALUES(?,?,?,?,?,?,?)");
  const userId = crypto.randomUUID();
  insert.run(userId, chat.id, "user", message.trim(), provider, null, now);
  try {
    if (provider === "flux") {
      const image = await providers.generateImage(message.trim());
      const assistantId = crypto.randomUUID(); const done = new Date().toISOString();
      insert.run(assistantId, chat.id, "assistant", "[Generated image]", "flux", image, done);
      db.prepare("UPDATE conversations SET updated_at=? WHERE id=?").run(done, chat.id);
      return res.json({ conversationId: chat.id, title: chat.title, message: { id: assistantId, role: "assistant", content: "[Generated image]", provider: "flux", image_data: image } });
    }
    const history = db.prepare("SELECT role,content FROM messages WHERE conversation_id=? AND image_data IS NULL ORDER BY created_at DESC LIMIT 20").all(chat.id).reverse();
    const answer = await providers.chat(provider, history);
    const assistantId = crypto.randomUUID(); const done = new Date().toISOString();
    insert.run(assistantId, chat.id, "assistant", answer, provider, null, done);
    db.prepare("UPDATE conversations SET updated_at=? WHERE id=?").run(done, chat.id);
    res.json({ conversationId: chat.id, title: chat.title, message: { id: assistantId, role: "assistant", content: answer, provider } });
  } catch (error) {
    res.status(502).json({ error: error.message || "AI provider request failed.", conversationId: chat.id });
  }
});

app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(err.status || 500).json({ error: "An unexpected server error occurred." });
});

app.listen(PORT, () => console.log("My AI is running on port " + PORT));