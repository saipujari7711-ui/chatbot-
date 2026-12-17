const MODELS = {
  kimi: process.env.KIMI_MODEL || "moonshotai/kimi-k3.1-pro",
  groq: process.env.GROQ_MODEL || "openai/gpt-oss-120b"
};

async function readJsonResponse(response, provider) {
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error(provider + " returned an invalid response."); }
  if (!response.ok) {
    const message = data?.error?.message || data?.detail || data?.message || (provider + " request failed (" + response.status + ")");
    throw new Error(String(message).slice(0, 500));
  }
  return data;
}

async function chat(provider, history) {
  const config = provider === "kimi"
    ? { key: process.env.NVIDIA_KIMI_API_KEY || process.env.NVIDIA_API_KEY, url: process.env.NVIDIA_CHAT_URL || "https://integrate.api.nvidia.com/v1/chat/completions", model: MODELS.kimi, label: "Kimi" }
    : { key: process.env.GROQ_API_KEY, url: process.env.GROQ_CHAT_URL || "https://api.groq.com/openai/v1/chat/completions", model: MODELS.groq, label: "Groq" };
  if (!config.key) throw new Error(config.label + " is not configured on the server.");
  const messages = [
    { role: "system", content: "You are My AI, a helpful, accurate and concise personal assistant. Explain technical topics clearly and admit uncertainty." },
    ...history.slice(-20).map(m => ({ role: m.role, content: m.content }))
  ];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);
  try {
    const response = await fetch(config.url, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + config.key },
      body: JSON.stringify({ model: config.model, messages })
    });
    const data = await readJsonResponse(response, config.label);
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) throw new Error(config.label + " returned an empty answer.");
    return answer;
  } catch (error) {
    if (error.name === "AbortError") throw new Error(config.label + " request timed out. Please try again.");
    throw error;
  } finally { clearTimeout(timeout); }
}

async function generateImage(prompt) {
  const fluxKey = process.env.NVIDIA_FLUX_API_KEY || process.env.NVIDIA_API_KEY;\n  if (!fluxKey) throw new Error("FLUX image generation is not configured on the server.");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  try {
    const response = await fetch(process.env.FLUX_URL || "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev", {
      method: "POST", signal: controller.signal,
      headers: { "Content-Type": "application/json", "Accept": "application/json", "Authorization": "Bearer " + fluxKey },
      body: JSON.stringify({ prompt, mode: "base", cfg_scale: 5, width: 1024, height: 1024, seed: 0, steps: 50 })
    });
    const data = await readJsonResponse(response, "FLUX");
    const base64 = data?.artifacts?.[0]?.base64;
    if (!base64) throw new Error("FLUX did not return an image.");
    return "data:image/jpeg;base64," + base64;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Image generation timed out. Please try again.");
    throw error;
  } finally { clearTimeout(timeout); }
}

module.exports = { chat, generateImage };