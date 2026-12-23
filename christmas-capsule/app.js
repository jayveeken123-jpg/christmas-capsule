// Christmas Capsule — login-free Supabase app.
// The publishable key is intended for browser use. Never put a service-role/secret key here.
const SUPABASE_URL = "https://djnexnuzglvzvuhugswn.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_bLcEDnL90luJ3b7iMlFYZQ_RZk_Cltn";
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_URL.includes("YOUR_") && !SUPABASE_ANON_KEY.includes("YOUR_");
const sb = configured && window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
const $ = id => document.getElementById(id);
let publicCapsule = null, giftType = "message", ownerCapsule = null, ownerToken = null;

function toast(message) {
  const el = $("toast"); el.textContent = message; el.style.display = "block";
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.style.display = "none", 3500);
}
function show(view) {
  ["homeView", "createView", "ownerView", "publicView"].forEach(id => $(id).classList.toggle("hidden", id !== view));
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function escapeHtml(v = "") {
  return String(v).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
function updateCountdown() {
  const now = new Date(); let target = new Date(now.getFullYear(), 11, 25);
  if (now >= target) target = new Date(now.getFullYear() + 1, 11, 25);
  let s = Math.max(0, Math.floor((target - now) / 1000));
  $("days").textContent = Math.floor(s / 86400);
  $("hours").textContent = String(Math.floor(s % 86400 / 3600)).padStart(2, "0");
  $("minutes").textContent = String(Math.floor(s % 3600 / 60)).padStart(2, "0");
  $("seconds").textContent = String(s % 60).padStart(2, "0");
}
function requireBackend() {
  if (!sb) { toast("Supabase is not configured. Check the URL and publishable key in app.js."); return false; }
  return true;
}
function randomToken() {
  const bytes = new Uint8Array(32); crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
function getPublicUrl(slug) {
  const u = new URL(location.href); u.search = ""; u.hash = ""; u.searchParams.set("capsule", slug); return u.toString();
}
function getOwnerUrl(slug, token) {
  const u = new URL(location.href); u.search = ""; u.hash = ""; u.searchParams.set("owner", slug); u.searchParams.set("key", token); return u.toString();
}
async function uploadQr(file) {
  if (!file) return null;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Use a PNG, JPG, or WebP image.");
  if (file.size > 4 * 1024 * 1024) throw new Error("Please choose a QR image under 4 MB.");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from("capsule-qr").upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw error;
  return sb.storage.from("capsule-qr").getPublicUrl(path).data.publicUrl;
}
async function createCapsule(e) {
  e.preventDefault(); if (!requireBackend()) return;
  const display_name = $("displayName").value.trim();
  const slug = $("slug").value.trim().toLowerCase();
  const gcash_label = $("gcashDetails").value.trim();
  if (!/^[a-z0-9-]{3,30}$/.test(slug)) { toast("Capsule link must be 3–30 characters: letters, numbers, or hyphens."); return; }
  const btn = $("createCapsuleBtn"); btn.disabled = true; btn.textContent = "Creating...";
  try {
    const qr_url = await uploadQr($("qrFile").files[0]);
    const token = randomToken(), tokenHash = await sha256Hex(token);
    const { data, error } = await sb.rpc("create_capsule", {
      p_display_name: display_name, p_slug: slug, p_gcash_label: gcash_label,
      p_qr_url: qr_url, p_owner_token_hash: tokenHash
    });
    if (error) throw error;
    ownerCapsule = data; ownerToken = token;
    history.replaceState({}, "", getOwnerUrl(slug, token));
    toast("Your capsule is ready! Save your private owner link.");
    renderOwner(data, token, []);
  } catch (err) {
    toast(err.message || "Could not create capsule.");
  } finally {
    btn.disabled = false; btn.textContent = "Create my capsule";
  }
}
async function openPublic(slug) {
  if (!requireBackend()) return;
  const clean = String(slug || "").trim().replace(/^@/, "").toLowerCase();
  const { data, error } = await sb.rpc("get_public_capsule", { p_slug: clean });
  if (error || !data) { toast(error?.message || "Capsule not found. Check the link."); return; }
  publicCapsule = data; renderPublic();
}
function renderPublic() {
  show("publicView");
  $("publicName").textContent = publicCapsule.display_name;
  $("publicIntro").textContent = "Leave a little joy in " + publicCapsule.display_name + "'s Christmas Capsule.";
  $("publicQr").classList.toggle("hidden", !publicCapsule.qr_url);
  $("noQrText").classList.toggle("hidden", !!publicCapsule.qr_url);
  if (publicCapsule.qr_url) $("publicQr").src = publicCapsule.qr_url;
  $("gcashLabel").textContent = publicCapsule.gcash_label || "";
  $("giftThanks").textContent = "";
  setGiftType("message");
}
function setGiftType(type) {
  giftType = type;
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.type === type));
  $("messageFields").classList.toggle("hidden", type !== "message");
  $("gcashFields").classList.toggle("hidden", type !== "gcash");
  $("sendGiftBtn").textContent = type === "message" ? "Seal this message" : "Save my GCash gift note";
}
async function sendGift(e) {
  e.preventDefault(); if (!requireBackend() || !publicCapsule) return;
  const sender_name = $("senderName").value.trim() || "Anonymous";
  const message = (giftType === "message" ? $("giftMessage").value : $("gcashMessage").value).trim();
  if (giftType === "message" && !message) { toast("Please write a message first."); return; }
  const btn = $("sendGiftBtn"); btn.disabled = true;
  try {
    const { error } = await sb.rpc("submit_capsule_gift", {
      p_slug: publicCapsule.slug, p_sender_name: sender_name,
      p_gift_type: giftType, p_message: message
    });
    if (error) throw error;
    $("giftForm").reset(); $("giftThanks").textContent = "Your gift has been sealed. Thank you! 🎄";
    toast("Your gift has been sealed!");
  } catch (err) { toast(err.message || "Could not send your gift."); }
  finally { btn.disabled = false; }
}
function renderOwner(capsule, token, gifts) {
  ownerCapsule = capsule; ownerToken = token; show("ownerView");
  $("ownerName").textContent = "Private owner access · no account required";
  $("dashName").textContent = capsule.display_name;
  $("dashUrl").textContent = getPublicUrl(capsule.slug);
  $("giftTotal").textContent = gifts.length;
  const unlocked = capsule.unlocked === true;
  $("unlockStatus").textContent = unlocked ? "Open" : "Locked";
  $("lockNotice").textContent = unlocked ? "Your Christmas gifts are unlocked. Enjoy!" : "Your gifts will be revealed on December 25.";
  $("ownerGiftList").innerHTML = unlocked
    ? (gifts.length ? gifts.map(g => `<article class="gift-card"><strong>🎉 ${g.gift_type === "message" ? "Christmas message" : "GCash gift"} · ${escapeHtml(g.sender_name || "Anonymous")}</strong><p>${escapeHtml(g.message || "A GCash gift was sent your way.")}</p><small class="muted">${new Date(g.created_at).toLocaleString()}</small></article>`).join("")
      : '<p class="muted small">No gifts yet. Share your link to invite surprises.</p>')
    : '<p class="muted small">🔒 Your surprises are sealed until December 25. Your gift count is hidden too.</p>';
}
async function openOwner(slug, token) {
  if (!requireBackend()) return;
  if (!slug || !token || token.length < 40) { toast("That private owner link is incomplete."); return; }
  try {
    const tokenHash = await sha256Hex(token);
    const { data, error } = await sb.rpc("get_owner_capsule", { p_slug: slug, p_owner_token_hash: tokenHash });
    if (error) throw error;
    if (!data) throw new Error("Private owner link not found or invalid.");
    renderOwner(data.capsule, token, data.gifts || []);
  } catch (err) { toast(err.message || "Could not open your capsule."); }
}
async function copyText(value, success) {
  try { await navigator.clipboard.writeText(value); toast(success); }
  catch { window.prompt("Copy this link:", value); }
}
$("createHeroBtn").onclick = () => { if (requireBackend()) show("createView"); };
$("ownerBtn").onclick = () => {
  const params = new URLSearchParams(location.search);
  if (params.get("owner") && params.get("key")) openOwner(params.get("owner"), params.get("key"));
  else toast("Open your private owner link on this device to manage your capsule.");
};
$("homeBtn").onclick = () => show("homeView");
$("homeFromOwnerBtn").onclick = () => show("homeView");
$("findHeroBtn").onclick = () => $("capsuleLink").focus();
$("openLinkForm").onsubmit = e => {
  e.preventDefault(); const value = $("capsuleLink").value.trim();
  try { const u = new URL(value); const slug = u.searchParams.get("capsule"); if (slug) return openPublic(slug); } catch {}
  openPublic(value);
};
$("capsuleForm").onsubmit = createCapsule;
$("giftForm").onsubmit = sendGift;
document.querySelectorAll(".tab").forEach(b => b.onclick = () => setGiftType(b.dataset.type));
document.querySelectorAll("[data-go=home]").forEach(b => b.onclick = () => show("homeView"));
$("copyLinkBtn").onclick = () => copyText(getPublicUrl(ownerCapsule.slug), "Sharing link copied!");
$("copyOwnerBtn").onclick = () => copyText(getOwnerUrl(ownerCapsule.slug, ownerToken), "Private owner link copied. Keep it secret!");
$("qrFile").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const reader = new FileReader(); reader.onload = () => { $("qrOwnerPreview").src = reader.result; $("qrOwnerPreview").classList.remove("hidden"); }; reader.readAsDataURL(f);
};
(async () => {
  updateCountdown(); setInterval(updateCountdown, 1000);
  if (!sb) { toast("Setup needed: check Supabase URL and publishable key in app.js."); return; }
  const params = new URLSearchParams(location.search);
  const slug = params.get("capsule"), owner = params.get("owner"), key = params.get("key");
  if (owner && key) await openOwner(owner, key);
  else if (slug) await openPublic(slug);
})();
