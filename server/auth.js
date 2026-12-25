import crypto from "crypto";
import fs from "fs";
import path from "path";

// Self-contained cookie-session auth: email+password accounts, no external deps/services.
// Devices are claimed by a user and only their owner can see their data.
export function createAuth(dataDir) {
  const USERS_FILE = path.join(dataDir, "users.json");
  const DEVICES_FILE = path.join(dataDir, "devices.json");
  const SESSION_SECRET = process.env.SESSION_SECRET || "change-me-session-secret";

  const loadJson = (file, fallback) => {
    try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
  };
  let users = loadJson(USERS_FILE, []);          // [{ id, email, salt, hash, googleId, createdAt }]
  let devices = loadJson(DEVICES_FILE, {});      // { [deviceId]: { owner, claimedAt } }
  const saveUsers = () => fs.writeFile(USERS_FILE, JSON.stringify(users), () => {});
  const saveDevices = () => fs.writeFile(DEVICES_FILE, JSON.stringify(devices), () => {});

  const hashPassword = (password, salt = crypto.randomBytes(16).toString("hex")) => {
    const hash = crypto.scryptSync(password, salt, 64).toString("hex");
    return { salt, hash };
  };
  const verifyPassword = (password, salt, hash) => {
    const check = crypto.scryptSync(password, salt, 64).toString("hex");
    return crypto.timingSafeEqual(Buffer.from(check), Buffer.from(hash));
  };

  const sign = value => crypto.createHmac("sha256", SESSION_SECRET).update(value).digest("hex");
  const issueToken = userId => {
    const payload = `${userId}.${Date.now() + 1000 * 60 * 60 * 24 * 30}`; // 30 days
    return `${payload}.${sign(payload)}`;
  };
  const readToken = token => {
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [userId, expiry, sig] = parts;
    const payload = `${userId}.${expiry}`;
    if (sign(payload) !== sig) return null;
    if (Date.now() > Number(expiry)) return null;
    return userId;
  };

  const parseCookies = req => {
    const header = req.headers.cookie;
    const out = {};
    if (!header) return out;
    for (const part of header.split(";")) {
      const i = part.indexOf("=");
      if (i === -1) continue;
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    }
    return out;
  };

  const isProd = process.env.NODE_ENV === "production";
  const setSessionCookie = (res, token) => {
    const maxAge = 60 * 60 * 24 * 30;
    res.setHeader("Set-Cookie",
      `fs_session=${token}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${isProd ? "; Secure" : ""}`);
  };
  const clearSessionCookie = res => {
    res.setHeader("Set-Cookie", `fs_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${isProd ? "; Secure" : ""}`);
  };

  const userPublic = u => ({ id: u.id, email: u.email });

  const parseState = req => parseCookies(req).google_oauth_state;
  const setStateCookie = (res, state) => {
    res.setHeader("Set-Cookie",
      `google_oauth_state=${state}; HttpOnly; Path=/; Max-Age=600; SameSite=Lax${isProd ? "; Secure" : ""}`);
  };
  const clearStateCookie = res => {
    res.setHeader("Set-Cookie", `google_oauth_state=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${isProd ? "; Secure" : ""}`);
  };
  const redirectUriFor = req => `${req.protocol}://${req.get("host")}/api/auth/google/callback`;

  // attaches req.userId / req.user if a valid session cookie is present; never blocks the request
  function attachUser(req, res, next) {
    const token = parseCookies(req).fs_session;
    const userId = readToken(token);
    req.userId = userId;
    req.user = userId ? users.find(u => u.id === userId) ?? null : null;
    next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: "not signed in" });
    next();
  }

  function register(req, res) {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "invalid email" });
    if (password.length < 6) return res.status(400).json({ error: "password must be at least 6 characters" });
    if (users.some(u => u.email === email)) return res.status(409).json({ error: "an account with that email already exists" });

    const { salt, hash } = hashPassword(password);
    const user = { id: crypto.randomUUID(), email, salt, hash, createdAt: Date.now() };
    users.push(user);
    saveUsers();
    setSessionCookie(res, issueToken(user.id));
    res.json({ user: userPublic(user) });
  }

  function login(req, res) {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const user = users.find(u => u.email === email);
    if (!user || !user.hash || !verifyPassword(password, user.salt, user.hash))
      return res.status(401).json({ error: "wrong email or password" });
    setSessionCookie(res, issueToken(user.id));
    res.json({ user: userPublic(user) });
  }

  // ---- Google sign-in (Authorization Code flow, no external deps) ----
  function googleAuthStart(req, res) {
    if (!process.env.GOOGLE_CLIENT_ID)
      return res.status(500).send("Google sign-in is not configured on this server.");
    const state = crypto.randomBytes(16).toString("hex");
    setStateCookie(res, state);
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUriFor(req),
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  }

  async function googleAuthCallback(req, res) {
    try {
      const { code, state } = req.query;
      const expected = parseState(req);
      clearStateCookie(res);
      if (!code || !state || !expected || state !== expected)
        return res.status(400).send("Google sign-in failed (invalid state). Please try again.");

      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: String(code),
          client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirectUriFor(req),
          grant_type: "authorization_code",
        }),
      });
      const tokenBody = await tokenRes.json();
      if (!tokenRes.ok || !tokenBody.access_token)
        return res.status(502).send("Google sign-in failed (token exchange). Please try again.");

      const infoRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${tokenBody.access_token}` },
      });
      const info = await infoRes.json();
      const googleId = info.sub;
      const email = String(info.email || "").trim().toLowerCase();
      if (!googleId || !email)
        return res.status(502).send("Google sign-in failed (no profile). Please try again.");

      let user = users.find(u => u.googleId === googleId) || users.find(u => u.email === email);
      if (!user) {
        user = { id: crypto.randomUUID(), email, googleId, createdAt: Date.now() };
        users.push(user);
      } else if (!user.googleId) {
        user.googleId = googleId;
      }
      saveUsers();
      setSessionCookie(res, issueToken(user.id));
      res.redirect("/");
    } catch {
      res.status(500).send("Google sign-in failed. Please try again.");
    }
  }

  function logout(req, res) {
    clearSessionCookie(res);
    res.json({ ok: true });
  }

  function me(req, res) {
    res.json({ user: req.user ? userPublic(req.user) : null });
  }

  // ---- device claiming ----
  function myDeviceIds(userId) {
    return Object.entries(devices).filter(([, d]) => d.owner === userId).map(([id]) => id);
  }

  function claimDevice(req, res) {
    const deviceId = String(req.body?.deviceId || "").trim().slice(0, 32);
    if (!deviceId) return res.status(400).json({ error: "deviceId required" });
    const existing = devices[deviceId];
    if (existing && existing.owner !== req.userId)
      return res.status(409).json({ error: "that device is already registered to another account" });
    if (existing && existing.owner === req.userId)
      return res.json({ ok: true, alreadyOwned: true });
    devices[deviceId] = { owner: req.userId, claimedAt: Date.now() };
    saveDevices();
    res.json({ ok: true });
  }

  function releaseDevice(req, res) {
    const deviceId = String(req.body?.deviceId || "").trim().slice(0, 32);
    if (devices[deviceId]?.owner === req.userId) {
      delete devices[deviceId];
      saveDevices();
    }
    res.json({ ok: true });
  }

  function listMyDevices(req, res) {
    res.json({ devices: myDeviceIds(req.userId) });
  }

  function isOwnedByOther(deviceId, userId) {
    const d = devices[deviceId];
    return Boolean(d) && d.owner !== userId;
  }
  function isOwnedBy(deviceId, userId) {
    return devices[deviceId]?.owner === userId;
  }
  function isClaimed(deviceId) {
    return Boolean(devices[deviceId]);
  }

  return {
    attachUser, requireAuth,
    register, login, logout, me,
    googleAuthStart, googleAuthCallback,
    claimDevice, releaseDevice, listMyDevices,
    myDeviceIds, isOwnedByOther, isOwnedBy, isClaimed,
  };
}
