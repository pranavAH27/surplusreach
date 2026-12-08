import logging
import math
import asyncio
import time
import httpx
from fastapi import HTTPException
from .config import settings

log = logging.getLogger("surplusreach")

# Rough conversion factors used only for impact estimates on dashboards.
KG_FACTORS = {"kg": 1, "g": 0.001, "meal": 0.35, "meals": 0.35, "portion": 0.35, "portions": 0.35, "item": 0.15, "items": 0.15, "box": 4, "boxes": 4}
MEAL_UNITS = {"meal", "meals", "portion", "portions"}


def estimate_kg(quantity, unit: str) -> float:
    return float(quantity) * KG_FACTORS.get((unit or "").lower(), 0)


def estimate_meals(quantity, unit: str) -> int:
    """Meals served: meal-type units count directly, anything weighed is converted at ~0.4 kg per meal."""
    if (unit or "").lower() in MEAL_UNITS:
        return int(float(quantity))
    return int(estimate_kg(quantity, unit) / 0.4)


def distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    radius = 6371
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2-lat1), math.radians(lng2-lng1)
    a = math.sin(dp/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))


_nominatim_cache: dict[str, dict] = {}
_nominatim_lock = asyncio.Lock()
_nominatim_last_request = 0.0


async def geocode(address: str) -> dict:
    """Explicit, cached Nominatim lookup; serialize calls to stay within its public rate limit."""
    global _nominatim_last_request
    key = address.strip().casefold()
    if key in _nominatim_cache:
        return _nominatim_cache[key]
    async with _nominatim_lock:
        if key in _nominatim_cache:
            return _nominatim_cache[key]
        delay = 1.1 - (time.monotonic() - _nominatim_last_request)
        if delay > 0:
            await asyncio.sleep(delay)
        async with httpx.AsyncClient(timeout=10, headers={
            "User-Agent": "SurplusReach/1.0 (https://surplusreach-web.onrender.com)",
            "Accept": "application/json",
        }) as client:
            response = await client.get("https://nominatim.openstreetmap.org/search", params={"q": address, "format": "jsonv2", "limit": 1})
        _nominatim_last_request = time.monotonic()
        response.raise_for_status()
        data = response.json()
        if not data:
            raise HTTPException(422, "Address could not be geocoded")
        item = data[0]
        result = {"formatted_address": item["display_name"], "lat": float(item["lat"]), "lng": float(item["lon"])}
        _nominatim_cache[key] = result
        if len(_nominatim_cache) > 200:
            _nominatim_cache.pop(next(iter(_nominatim_cache)))
        return result


SYSTEM_PROMPT = """You are the SurplusReach assistant, a friendly, practical helper inside a surplus-food redistribution platform that connects food donors, NGOs, volunteers and platform administrators.

You help with:
- Food-safety handling for donated food (temperatures, holding times, packaging, transport, allergens).
- Pickup and delivery logistics, route planning and volunteer coordination.
- How to use SurplusReach for the user's role.

Rules:
- Be concise: short paragraphs or a few bullet points. Use plain text with simple lists; avoid tables and headings.
- Be conservative about food safety. Never certify that food is safe from incomplete information. When in doubt, advise discarding it.
- You are not a health authority. Remind the user to follow local food-safety regulations when the question is about safety limits.
- Only talk about food rescue, food safety, logistics and the platform. Politely steer unrelated requests back.
- Use the platform snapshot below only for facts about the user's own activity; never invent listings, people or numbers.
- Never ask for or repeat passwords, pickup codes or other secrets."""


def build_system_prompt(user_name: str, role: str, snapshot: str) -> str:
    role_label = {"donor": "food donor", "ngo": "NGO / receiving organisation", "volunteer": "volunteer", "admin": "platform administrator"}.get(role, role)
    return f"{SYSTEM_PROMPT}\n\nThe user is {user_name}, a {role_label}.\nPlatform snapshot: {snapshot}"


PROVIDERS = [  # (id, label), also the automatic fallback order
    ("gemini", "Gemini"), ("groq", "Groq (Llama)"), ("openrouter", "OpenRouter (free models)"), ("ollama", "Ollama (on your computer)"),
]


def configured_providers() -> list[dict]:
    ready = {"gemini": bool(settings.gemini_api_key), "groq": bool(settings.groq_api_key), "openrouter": bool(settings.openrouter_api_key), "ollama": bool(settings.ollama_model)}
    return [{"id": pid, "label": label} for pid, label in PROVIDERS if ready[pid]]


async def _gemini(message: str, history: list[dict], system_prompt: str) -> str:
    contents = [{"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]} for m in history[-12:]]
    contents.append({"role": "user", "parts": [{"text": message}]})
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    async with httpx.AsyncClient(timeout=40) as client:
        response = await client.post(url, headers={"x-goog-api-key": settings.gemini_api_key, "Content-Type": "application/json"}, json={"systemInstruction": {"parts": [{"text": system_prompt}]}, "contents": contents})
    if response.status_code >= 400:
        raise RuntimeError(f"Gemini returned {response.status_code}: {response.text[:200]}")
    candidate = (response.json().get("candidates") or [None])[0]
    if not candidate:
        return "I can't answer that one. Try rephrasing your question about food safety or pickups."
    parts = (candidate.get("content") or {}).get("parts") or []
    return "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()


async def _openai_style(url: str, key: str | None, model: str, message: str, history: list[dict], system_prompt: str, extra_headers: dict | None = None) -> str:
    """Groq, OpenRouter and Ollama all speak the OpenAI chat-completions format."""
    messages = [{"role": "system", "content": system_prompt}, *[{"role": m["role"], "content": m["content"]} for m in history[-12:]], {"role": "user", "content": message}]
    headers = {"Content-Type": "application/json", **(extra_headers or {}), **({"Authorization": f"Bearer {key}"} if key else {})}
    async with httpx.AsyncClient(timeout=60) as client:
        response = await client.post(url, headers=headers, json={"model": model, "messages": messages})
    if response.status_code >= 400:
        raise RuntimeError(f"{url} returned {response.status_code}: {response.text[:200]}")
    return (response.json()["choices"][0]["message"].get("content") or "").strip()


async def _call(provider: str, message: str, history: list[dict], system_prompt: str) -> str:
    if provider == "gemini": return await _gemini(message, history, system_prompt)
    if provider == "groq": return await _openai_style("https://api.groq.com/openai/v1/chat/completions", settings.groq_api_key, settings.groq_model, message, history, system_prompt)
    if provider == "openrouter": return await _openai_style("https://openrouter.ai/api/v1/chat/completions", settings.openrouter_api_key, settings.openrouter_model, message, history, system_prompt, {"X-Title": "SurplusReach"})
    return await _openai_style(f"{settings.ollama_url.rstrip('/')}/v1/chat/completions", None, settings.ollama_model, message, history, system_prompt)


async def ask_ai(message: str, history: list[dict], system_prompt: str, preferred: str | None = None) -> tuple[str, str]:
    """Answer with the chosen assistant, falling back to the other configured free ones if it is down or rate limited."""
    available = [p["id"] for p in configured_providers()]
    if not available:
        raise HTTPException(503, "No AI assistant is configured")
    first = preferred if preferred in available else settings.ai_provider if settings.ai_provider in available else None
    order = ([first] if first else []) + [p for p in available if p != first]
    for provider in order:
        try:
            text = await _call(provider, message, history, system_prompt)
            if text:
                return text, provider
        except (httpx.HTTPError, RuntimeError, KeyError, IndexError, ValueError) as exc:
            log.warning("Assistant provider %s failed: %s", provider, exc)
    raise HTTPException(502, "The assistant could not answer right now. Please try again in a minute.")
