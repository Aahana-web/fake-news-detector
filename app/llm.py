import json
import re

from anthropic import AsyncAnthropic

from . import config

_client: AsyncAnthropic | None = None


def client() -> AsyncAnthropic:
    global _client
    if _client is None:
        if not config.ANTHROPIC_API_KEY:
            raise RuntimeError("ANTHROPIC_API_KEY is not set")
        _client = AsyncAnthropic(api_key=config.ANTHROPIC_API_KEY)
    return _client


def parse_json(raw: str) -> dict:
    """Parse a JSON object out of a model reply, tolerating code fences."""
    raw = raw.strip()
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.MULTILINE).strip()
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            raise
        return json.loads(match.group(0))


async def ask(system: str, content, max_tokens: int = 2000) -> str:
    """`content` is a string or a list of content blocks (for images)."""
    resp = await client().messages.create(
        model=config.ANTHROPIC_MODEL,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": content}],
    )
    return "".join(b.text for b in resp.content if b.type == "text")


async def ask_json(system: str, content, max_tokens: int = 2000) -> dict:
    return parse_json(await ask(system, content, max_tokens))
